"""Os rascunhos de campanha do editor: o que se escreve antes de finalizar, mesmo com erros.

Moram no banco, e não na pasta de campanhas: um rascunho nunca chega ao catálogo nem às mesas. O conteúdo é o JSON que a tela
mandou, guardado como veio e devolvido só a ela; quem o confere é o editor, ao finalizar. Como as outras rotas do editor, só
atende a própria máquina. Uma campanha tem no máximo um rascunho; campanhas novas, quantos se quiser até ``MAX_DRAFTS``.
"""

from __future__ import annotations

import contextlib
import json
import re
import uuid
from collections.abc import Callable
from hashlib import sha256
from typing import Any

from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, defer

from .catalog import Catalog
from .errors import ApiFailure
from .models import DraftDeleted, DraftRef, DraftState, DraftSummary, SavedDraft
from .orm import CampaignDraftRow
from .storage import Storage

MAX_DRAFTS = 50  # com o teto do corpo do editor, contém o crescimento do banco
MAX_CONTENT = 1024 * 1024
MAX_TITLE = 120
DRAFT_ID = re.compile(r"[a-f0-9]{32}")


def _not_found() -> ApiFailure:
    return ApiFailure(404, "draft_not_found", "esse rascunho não existe mais")


def _changed() -> ApiFailure:
    return ApiFailure(409, "draft_changed", "o rascunho mudou em outra aba")


def _store(
    row: CampaignDraftRow,
    data: dict[str, Any],
    content: str,
    errors: int,
    now: float,
    *,
    revision: int,
) -> CampaignDraftRow:
    """Guarda por cima da ``revision`` que a tela conhece; repetir o mesmo salvamento não muda nada."""
    if row.content == content and row.revision in (revision, revision + 1):
        return row
    if row.revision != revision:
        raise _changed()
    row.title, row.content, row.errors = _title(data), content, errors
    row.revision, row.updated_at = revision + 1, now
    return row


def _title(data: dict[str, Any]) -> str:
    """O título para a lista: uma linha curta, ou vazio se o rascunho ainda não tem um texto ali."""
    title = data.get("title")
    if not isinstance(title, str):
        return ""
    visible = "".join(ch if ch.isprintable() else " " for ch in title)
    return " ".join(visible.split())[:MAX_TITLE]


def _encode(data: dict[str, Any]) -> str:
    try:
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        size = len(text.encode("utf-8"))
    except ValueError:  # NaN, infinito ou um caractere que não existe em UTF-8
        raise ApiFailure(
            422, "campaign_invalid", "o rascunho tem um número ou caractere que não se guarda"
        ) from None
    if size > MAX_CONTENT:  # o corpo tem teto, mas um número curto como 1e15 cresce por extenso
        raise ApiFailure(413, "payload_too_large", "o rascunho é grande demais")
    return text


class CampaignDrafts:
    """Listar, ler, guardar e apagar os rascunhos, sem HTTP. ``count_errors`` diz quantos erros impedem de finalizar."""

    def __init__(
        self, catalog: Catalog, storage: Storage, count_errors: Callable[[dict[str, Any]], int]
    ) -> None:
        self._catalog = catalog
        self._storage = storage
        self._db = storage.database
        self._count_errors = count_errors

    def list(self) -> list[DraftSummary]:
        """Os rascunhos, o mais recente primeiro. Uma linha adulterada fica de fora, sem esconder as outras."""

        def read(session: Session) -> list[CampaignDraftRow]:
            return list(
                session.scalars(
                    select(CampaignDraftRow)
                    .options(defer(CampaignDraftRow.content))
                    .order_by(CampaignDraftRow.updated_at.desc(), CampaignDraftRow.id)
                )
            )

        rows = self._db.read(read)
        used = self._storage.campaigns_in_use()
        found: list[DraftSummary] = []
        for row in rows:
            with contextlib.suppress(ValidationError):
                found.append(self._summary(row, used))
        return found

    def read(self, draft_id: str) -> SavedDraft:
        """O rascunho inteiro, como foi guardado."""
        row = self._db.read(lambda session: self._find(session, draft_id))
        try:
            campaign = json.loads(row.content)
            if isinstance(campaign, dict):
                used = self._storage.campaigns_in_use()
                return SavedDraft(draft=self._summary(row, used), campaign=campaign)
        except (ValueError, RecursionError):
            pass
        raise ApiFailure(409, "draft_unreadable", "não foi possível ler esse rascunho")

    def create(
        self,
        data: dict[str, Any],
        *,
        campaign_id: str | None,
        base_version: str | None,
        draft_id: str | None = None,
    ) -> DraftSummary:
        """Começa um rascunho: de uma campanha finalizada (``campaign_id`` e a versão de que partiu) ou de uma nova.

        Com ``draft_id``, escolhido pela tela, repetir a criação cuja resposta se perdeu não faz um segundo rascunho: guarda por
        cima do primeiro, se ninguém o salvou desde então (senão ``409 draft_changed``).
        """
        if campaign_id is not None and self._catalog.path(campaign_id) is None:
            raise ApiFailure(404, "not_found", "campanha desconhecida")
        content, errors = _encode(data), self._count_errors(data)
        # Lido antes de gravar: ocupado aqui, a pessoa tenta de novo sem nada ter mudado.
        used, now = self._storage.campaigns_in_use(), self._storage.wall_time()

        def write(session: Session) -> CampaignDraftRow:
            repeated = session.get(CampaignDraftRow, draft_id) if draft_id is not None else None
            if repeated is not None:
                return _store(repeated, data, content, errors, now, revision=1)
            if campaign_id is not None and session.scalar(
                select(CampaignDraftRow.id).where(CampaignDraftRow.campaign_id == campaign_id)
            ):
                raise ApiFailure(409, "draft_exists", "essa campanha já tem um rascunho")
            count = session.scalar(select(func.count()).select_from(CampaignDraftRow)) or 0
            if count >= MAX_DRAFTS:
                raise ApiFailure(
                    409, "draft_limit", f"já há {MAX_DRAFTS} rascunhos; apague algum para continuar"
                )
            row = CampaignDraftRow(
                id=draft_id or uuid.uuid4().hex,
                campaign_id=campaign_id,
                base_version=base_version,
                title=_title(data),
                content=content,
                errors=errors,
                revision=1,
                created_at=now,
                updated_at=now,
            )
            session.add(row)
            return row

        return self._summary(self._db.write(write), used)

    def save(self, draft_id: str, data: dict[str, Any], *, revision: int) -> DraftSummary:
        """Guarda por cima; ``409 draft_changed`` se ``revision`` não é a última (outra aba salvou no meio).

        Repetir um salvamento cuja resposta se perdeu não é mudança de outra aba: devolve o que já está guardado.
        """
        content, errors = _encode(data), self._count_errors(data)
        # Lido antes de gravar: ocupado aqui, a pessoa tenta de novo sem nada ter mudado.
        used, now = self._storage.campaigns_in_use(), self._storage.wall_time()

        def write(session: Session) -> CampaignDraftRow:
            row = _store(
                self._find(session, draft_id), data, content, errors, now, revision=revision
            )
            identifier = data.get("id")
            if isinstance(identifier, str) and identifier != row.campaign_id:
                # Virou cópia de uma campanha travada: não é mais um rascunho dela.
                row.campaign_id = row.base_version = None
            return row

        return self._summary(self._db.write(write), used)

    def delete(self, draft_id: str, *, revision: int | None = None) -> DraftDeleted:
        """Apaga de vez. Com ``revision``, só o que a tela viu: ``409 draft_changed`` se outra aba salvou depois."""

        def write(session: Session) -> None:
            row = self._find(session, draft_id)
            if revision is not None and row.revision != revision:
                raise _changed()
            session.delete(row)

        self._db.write(write)
        return DraftDeleted(id=draft_id)

    def check(self, ref: DraftRef, *, campaign_id: str | None) -> None:
        """Confere, antes de finalizar, que a tela tem a última versão do rascunho: senão ``409 draft_changed``.

        Com ``campaign_id``, o rascunho precisa ser dessa campanha (``404``). Um que já não existe passa: quem protege a campanha
        é a versão de que a tela partiu.
        """

        def read(session: Session) -> tuple[str | None, int] | None:
            row = session.execute(
                select(CampaignDraftRow.campaign_id, CampaignDraftRow.revision).where(
                    CampaignDraftRow.id == ref.id
                )
            ).one_or_none()
            return (row.campaign_id, row.revision) if row is not None else None

        found = self._db.read(read)
        if found is None:
            return
        owner, revision = found
        if campaign_id is not None and owner != campaign_id:
            raise _not_found()
        if revision != ref.revision:
            raise _changed()

    def finish(self, ref: DraftRef) -> None:
        """Tira o rascunho que virou campanha finalizada; um salvamento mais novo que ele fica."""
        self._db.write(
            lambda session: session.execute(
                delete(CampaignDraftRow).where(
                    CampaignDraftRow.id == ref.id, CampaignDraftRow.revision == ref.revision
                )
            )
        )

    @staticmethod
    def _find(session: Session, draft_id: str) -> CampaignDraftRow:
        row = session.get(CampaignDraftRow, draft_id) if DRAFT_ID.fullmatch(draft_id) else None
        if row is None:
            raise _not_found()
        return row

    def _summary(self, row: CampaignDraftRow, used: set[str]) -> DraftSummary:
        return DraftSummary(
            id=row.id,
            campaign_id=row.campaign_id,
            base_version=row.base_version,
            title=row.title,
            errors=row.errors,
            state=self._state(row, used),
            revision=row.revision,
            updated_at=row.updated_at,
        )

    def _state(self, row: CampaignDraftRow, used: set[str]) -> DraftState:
        if row.campaign_id is None:
            return "ready"
        path = self._catalog.path(row.campaign_id)
        if path is None:
            return "missing"
        if self._catalog.relative(path) in used:
            return "locked"
        if row.base_version != version_of(self._catalog, row.campaign_id):
            return "overtaken"
        return "ready"


def version_of(catalog: Catalog, campaign_id: str) -> str:
    """A impressão digital do arquivo da campanha: muda a cada vez que ela é finalizada. Vazia se não dá para lê-lo."""
    path = catalog.path(campaign_id)
    try:
        return sha256(path.read_bytes()).hexdigest() if path is not None else ""
    except OSError:
        return ""

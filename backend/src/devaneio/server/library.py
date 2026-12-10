"""A biblioteca de personagens da conta (fatia 4 das contas): cópias guardadas para usar em outras mesas.

Guardar copia o estado de agora; editar um lado nunca muda o outro. Só a conta dona lê, edita ou apaga. O que se guarda
é o que a pessoa escolheu (nome, atributos, texto dos campos visíveis a ela, inventário); vida, recursos e kit a campanha
de destino calcula. Usar numa mesa é só uma proposta (``fit``): quem cria o personagem continua sendo o ``entrar``.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Callable

from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from devaneio.engine import SavedCharacter, fit_saved_character
from devaneio.schema import can_see

from .app import TableService
from .auth import AccountPass
from .errors import ApiFailure
from .models import LibraryCharacterView, LibraryEdit, LibraryFit
from .orm import LibraryCharacter
from .turns import authenticate

MAX_CHARACTERS = 30  # personagens por conta: contém o crescimento do banco


def _not_found() -> ApiFailure:
    return ApiFailure(404, "library_not_found", "esse personagem não está na sua biblioteca")


def _view(row: LibraryCharacter) -> LibraryCharacterView:
    return LibraryCharacterView(
        id=row.id,
        name=row.name,
        system_id=row.system_id,
        attributes=json.loads(row.attributes),
        sheet=json.loads(row.sheet),
        inventory=json.loads(row.inventory),
        origin_title=row.origin_title,
        updated_at=row.updated_at,
    )


class Library:
    """Guardar, listar, editar, apagar e propor o encaixe dos personagens de uma conta."""

    def __init__(self, service: TableService, clock: Callable[[], float]) -> None:
        self._service = service
        self._clock = clock
        self._db = service.storage.database

    def of(self, account_id: str) -> list[LibraryCharacterView]:
        """A biblioteca da conta, a cópia mais recente primeiro."""

        def read(db: Session) -> list[LibraryCharacterView]:
            rows = db.scalars(
                select(LibraryCharacter)
                .where(LibraryCharacter.account_id == account_id)
                .order_by(LibraryCharacter.updated_at.desc(), LibraryCharacter.id)
            )
            found: list[LibraryCharacterView] = []
            for row in rows:
                try:
                    found.append(_view(row))
                except (ValueError, ValidationError):
                    continue  # linha ilegível fica de fora, sem derrubar a biblioteca inteira
            return found

        return self._db.read(read)

    def save(self, account_id: str, table_id: str, character_id: str) -> LibraryCharacterView:
        """Copia para a biblioteca um personagem que a conta tem nesta mesa. Cada chamada cria uma entrada nova."""
        storage = self._service.storage
        if not storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        with storage.lock(table_id):
            session = self._service.load_session(table_id)
            _, _, player = authenticate(session, AccountPass(account_id))
            character = session.state.characters.get(character_id)
            if character_id not in player.character_ids or character is None:
                raise ApiFailure(404, "character_not_found", "esse personagem não é seu")
            host = player.role == "host"
            visible = {f.id for f in session.campaign.sheet if can_see(f, host=host, owner=True)}
            sheet = {k: v for k, v in character.sheet.items() if k in visible}
            now = self._clock()
            fields = {
                "id": uuid.uuid4().hex,
                "account_id": account_id,
                "name": character.name,
                "system_id": session.rules.id,
                "attributes": json.dumps(character.attributes),
                "sheet": json.dumps(sheet),
                "inventory": json.dumps(character.inventory),
                "origin_title": session.campaign.title,
                "created_at": now,
                "updated_at": now,
            }

        def write(db: Session) -> LibraryCharacterView:
            count = db.scalar(
                select(func.count())
                .select_from(LibraryCharacter)
                .where(LibraryCharacter.account_id == account_id)
            )
            if (count or 0) >= MAX_CHARACTERS:
                raise ApiFailure(
                    409,
                    "library_full",
                    f"a biblioteca guarda até {MAX_CHARACTERS} personagens; apague algum antes",
                )
            row = LibraryCharacter(**fields)
            db.add(row)
            return _view(row)

        return self._db.write(write)

    def edit(self, account_id: str, library_id: str, request: LibraryEdit) -> LibraryCharacterView:
        """Troca nome, texto da ficha e inventário da cópia; atributos não mudam, como na mesa."""
        now = self._clock()

        def write(db: Session) -> LibraryCharacterView:
            row = self._own(db, account_id, library_id)
            row.name = request.name
            row.sheet = json.dumps(request.sheet)
            row.inventory = json.dumps(request.inventory)
            row.updated_at = now
            return _view(row)

        return self._db.write(write)

    def delete(self, account_id: str, library_id: str) -> None:
        """Apaga só a cópia; mesas em que o personagem já foi usado não mudam."""

        def write(db: Session) -> None:
            self._own(db, account_id, library_id)
            db.execute(delete(LibraryCharacter).where(LibraryCharacter.id == library_id))

        self._db.write(write)

    def fit(self, account_id: str, library_id: str, table_id: str) -> LibraryFit:
        """A proposta para o formulário de criação desta mesa (não cria nada). Exige assento da conta nela."""
        mine = self._db.read(lambda db: self._own(db, account_id, library_id))
        saved = _view(mine)
        storage = self._service.storage
        if not storage.exists(table_id):
            raise ApiFailure(404, "table_not_found", "mesa não encontrada")
        with storage.lock(table_id):
            session = self._service.load_session(table_id)
            table, _, player = authenticate(session, AccountPass(account_id))
        if table.phase == "ended":
            raise ApiFailure(409, "table_ended", "a partida foi encerrada")
        fit = fit_saved_character(
            SavedCharacter(
                name=saved.name,
                system_id=saved.system_id,
                attributes=saved.attributes,
                sheet=saved.sheet,
                inventory=saved.inventory,
            ),
            session.rules,
            session.campaign,
            host=player.role == "host",
        )
        return LibraryFit(
            name=fit.name,
            attributes=fit.attributes,
            sheet=fit.sheet,
            inventory=fit.inventory,
            left_out=fit.left_out,
        )

    @staticmethod
    def _own(db: Session, account_id: str, library_id: str) -> LibraryCharacter:
        row = db.scalar(
            select(LibraryCharacter).where(
                LibraryCharacter.id == library_id, LibraryCharacter.account_id == account_id
            )
        )
        if row is None:
            raise _not_found()
        return row

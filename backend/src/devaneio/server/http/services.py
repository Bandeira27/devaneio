"""As partes do servidor que as rotas usam; ``None`` é uma parte desligada, e as rotas dela dão ``404``."""

from __future__ import annotations

from dataclasses import dataclass, field

from ..app import TableService
from ..direct_invites import DirectInvites
from ..editor import EditorService
from ..library import Library
from .body import BodyReads
from .waits import Waits


@dataclass(frozen=True)
class Services:
    """O que ``create_app`` guarda no app para as dependências entregarem."""

    tables: TableService
    editor: EditorService | None = None  # desligado por ``--sem-editor``
    invites: DirectInvites | None = None  # sem contas não há convite direto nem biblioteca
    library: Library | None = None
    body_reads: BodyReads = field(default_factory=BodyReads)
    waits: Waits = field(default_factory=Waits)

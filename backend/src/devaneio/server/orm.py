"""Modelos do ORM (SQLAlchemy): como o servidor guarda; não são os modelos do contrato (Pydantic).

O esquema real do arquivo vem das migrações (``migrations/``), que o Alembic rascunha comparando estes modelos com a última
versão; um teste confere que os dois não se afastam.
"""

from __future__ import annotations

from sqlalchemy import REAL, ForeignKey, Index, Integer, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Base declarativa dos modelos do servidor."""


class Setting(Base):
    """Uma configuração não secreta da máquina (chave e valor em texto). Segredos não ficam aqui."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


class GameTable(Base):
    """Uma mesa: a partida (estado em JSON, com os eventos dentro) e a mesa em grupo (jogadores, fase, hashes).

    ``state`` é o ``GameState`` e ``meta`` a ``TableMeta``, ambos JSON de texto, validados pelos modelos do jogo ao
    abrir. ``campaign_path`` é relativo à pasta de campanhas. Tokens e convites só existem aqui como hash.
    """

    __tablename__ = "tables"
    __table_args__ = (Index("ix_tables_campaign_path", "campaign_path"),)

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    campaign_path: Mapped[str] = mapped_column(Text, nullable=False)
    state: Mapped[str] = mapped_column(Text, nullable=False)
    meta: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)
    updated_at: Mapped[float] = mapped_column(REAL, nullable=False)
    # Nulo = ativa. Arquivada: fora da lista, do jogo, do limite e da trava da campanha; estado e log ficam.
    archived_at: Mapped[float | None] = mapped_column(REAL, nullable=True)


class ChatMessage(Base):
    """Uma mensagem do chat da mesa (só para o grupo; não é evento nem entra no estado da partida).

    ``name`` e ``role`` são os do jogador na hora de enviar. ``seq`` sobe de 1 em 1 por mesa e continua depois de um
    reinício. Some junto com a mesa apagada de vez.
    """

    __tablename__ = "chat_messages"

    table_id: Mapped[str] = mapped_column(
        Text, ForeignKey("tables.id", ondelete="CASCADE"), primary_key=True
    )
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    player_id: Mapped[str] = mapped_column(Text, nullable=False)
    # Nulo = mensagem para a mesa toda; preenchido = sussurro, visto só por quem enviou e por este jogador.
    to_player_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)


class Account(Base):
    """Uma conta: a pessoa neste servidor (o ``id`` vale só neste banco).

    ``password_hash`` é o texto do scrypt (ou ``!``, conta trancada); ``recovery_hash`` é o sha256 do código de
    recuperação. Nenhum dos dois segredos existe aqui em claro.
    """

    __tablename__ = "accounts"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    handle: Mapped[str] = mapped_column(Text, nullable=False, unique=True, index=True)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    recovery_hash: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)


class SignupInvite(Base):
    """Um convite de cadastro: o código só existe aqui como sha256; vale uma vez (``used_at``) e vence (``expires_at``)."""

    __tablename__ = "signup_invites"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    code_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)
    expires_at: Mapped[float] = mapped_column(REAL, nullable=False)
    used_at: Mapped[float | None] = mapped_column(REAL, nullable=True)


class AccountSession(Base):
    """Uma sessão de conta, uma por navegador; o token só existe aqui como sha256.

    Revogada (``revoked_at``) ou expirada, deixa de valer; a linha fica até a conta sumir.
    """

    __tablename__ = "account_sessions"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    account_id: Mapped[str] = mapped_column(
        Text, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True, index=True)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)
    last_seen_at: Mapped[float] = mapped_column(REAL, nullable=False)
    revoked_at: Mapped[float | None] = mapped_column(REAL, nullable=True)


class Friendship(Base):
    """Um vínculo entre duas contas: ``pending`` (``requester_id`` pediu, ``addressee_id`` ainda não aceitou) ou ``accepted``.

    Um par tem no máximo uma linha, em qualquer ordem: quem escreve confere isso na mesma transação. Recusar, cancelar e
    remover apagam a linha.
    """

    __tablename__ = "friendships"

    requester_id: Mapped[str] = mapped_column(
        Text, ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True
    )
    addressee_id: Mapped[str] = mapped_column(
        Text, ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)


class TableInvite(Base):
    """Um convite direto: o anfitrião ``invited_by`` chamou a conta ``account_id`` para a mesa ``table_id``.

    Um por mesa e conta. Não vence sozinho; some quando alguém responde ou quando a mesa ou a conta somem. O que fica velho
    (mesa encerrada ou arquivada, conta que já tem assento) é ignorado na leitura (``direct_invites.py``).
    """

    __tablename__ = "table_invites"

    table_id: Mapped[str] = mapped_column(
        Text, ForeignKey("tables.id", ondelete="CASCADE"), primary_key=True
    )
    account_id: Mapped[str] = mapped_column(
        Text, ForeignKey("accounts.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    invited_by: Mapped[str] = mapped_column(
        Text, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False
    )
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)


class LibraryCharacter(Base):
    """Um personagem da biblioteca de uma conta: uma cópia (instantâneo), nunca um vínculo com o personagem da mesa.

    ``attributes``, ``sheet`` e ``inventory`` são JSON de texto, gravados só por ``library.py``; ao ler, linha ilegível é ignorada. Vida, recursos
    e kit não ficam aqui: a campanha de destino os calcula. ``system_id`` diz em que sistema de regras os atributos valem.
    """

    __tablename__ = "library_characters"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    account_id: Mapped[str] = mapped_column(
        Text, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    system_id: Mapped[str] = mapped_column(Text, nullable=False)
    attributes: Mapped[str] = mapped_column(Text, nullable=False)
    sheet: Mapped[str] = mapped_column(Text, nullable=False)
    inventory: Mapped[str] = mapped_column(Text, nullable=False)
    origin_title: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)
    updated_at: Mapped[float] = mapped_column(REAL, nullable=False)


class CampaignDraftRow(Base):
    """Um rascunho de campanha: ``content`` é o JSON que a tela mandou, sem conferir; nunca vai ao catálogo nem às mesas.

    ``campaign_id`` nulo é uma campanha nova; preenchido, a campanha finalizada que ele muda, e ``base_version`` a versão dela
    de que partiu. ``title`` e ``errors`` são cópias para a lista. ``revision`` sobe a cada vez que se salva.
    """

    __tablename__ = "campaign_drafts"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    campaign_id: Mapped[str | None] = mapped_column(Text, nullable=True, unique=True)
    base_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    errors: Mapped[int] = mapped_column(Integer, nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[float] = mapped_column(REAL, nullable=False)
    updated_at: Mapped[float] = mapped_column(REAL, nullable=False)

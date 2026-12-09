"""Tokens e convite da mesa.

Gerados com ``secrets``, guardados só como hash, comparados em tempo constante. Nada aqui sabe de
HTTP além do formato do cabeçalho ``Authorization``.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass

from devaneio.game import Player, TableMeta


def new_token() -> str:
    """Um token novo e imprevisível para um jogador."""
    return secrets.token_urlsafe(32)


def new_invite() -> str:
    """Um código de convite novo e imprevisível."""
    return secrets.token_urlsafe(12)


def hash_secret(secret: str) -> str:
    """O hash de um token ou convite; só ele é guardado."""
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def bearer_token(header: str | None) -> str | None:
    """O token de um cabeçalho `Authorization: Bearer <token>`.

    Devolve ``None`` sem cabeçalho ou com outro esquema.
    """
    scheme, _, token = (header or "").strip().partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


@dataclass(frozen=True)
class AccountPass:
    """A credencial de quem entrou com a conta: a sessão já foi verificada, falta achar o assento na mesa."""

    account_id: str


type Credential = str | AccountPass
"""Quem pede acesso à mesa: o token de convidado (texto) ou a sessão de uma conta."""


def find_player(table: TableMeta, credential: Credential) -> tuple[str, Player] | None:
    """O jogador de uma credencial.

    Token de convidado: percorre todos os jogadores sempre (sem sair no primeiro acerto), para o tempo não depender
    de qual bateu; assento sem token (reivindicado) nunca bate. Conta: o assento que tem aquele ``account_id``.
    """
    if isinstance(credential, AccountPass):
        for player_id, player in table.players.items():
            if player.account_id == credential.account_id:
                return player_id, player
        return None
    digest = hash_secret(credential)
    found: tuple[str, Player] | None = None
    for player_id, player in table.players.items():
        if player.token_hash is not None and hmac.compare_digest(digest, player.token_hash):
            found = (player_id, player)
    return found

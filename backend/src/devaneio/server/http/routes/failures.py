"""Os erros que uma rota pode devolver, como a referência da API os descreve, e os rótulos que agrupam as rotas."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Failure:
    """Um erro documentado: o status e o motivo, com o código estável entre crases."""

    status: int
    meaning: str


BAD_BODY = Failure(400, "`bad_request`: corpo inválido")
NO_TABLE = Failure(404, "`table_not_found`: mesa inexistente")
STALE = Failure(409, "`stale_revision`: a revisão do cliente ficou velha, leia de novo")
NO_ACTION = Failure(409, "`paused`, `ended` ou `not_started`: a fase da mesa não permite")
UNREADABLE = Failure(409, "`table_unreadable`: a mesa não pôde ser lida")
NOT_LOCAL = Failure(404, "`not_found`: fora da própria máquina, ou servidor sem editor")
NO_CAMPAIGN_OR_DRAFT = Failure(
    404, "`not_found` (campanha desconhecida) ou `draft_not_found` (o rascunho é de outra campanha)"
)
NO_CAMPAIGN = Failure(404, "`not_found`: campanha desconhecida")
NO_CAMPAIGN_TABLES = Failure(404, "`campaign_not_found`: campanha inexistente")
INVALID = Failure(422, "`campaign_invalid`: a campanha tem erros; corrija antes de salvar")
NO_DRAFT = Failure(404, "`draft_not_found`: rascunho inexistente")
UNSTORABLE = Failure(422, "`campaign_invalid`: há um número que o JSON não tem (como 1e999)")
NO_ARCHIVED = Failure(404, "`table_not_found`: mesa arquivada inexistente")
SECURE = Failure(
    403,
    "`https_required`: conta só em conexão segura (HTTPS por proxy declarado, ou o próprio localhost); "
    "`csrf`: falta o cabeçalho `X-Devaneio: 1` num pedido que muda algo; "
    "`origin_not_allowed`: o `Origin` não é o do próprio servidor",
)
NO_SESSION = Failure(401, "`unauthorized`: sem sessão (cookie ausente, vencido ou revogado)")
BAD_CREDENTIALS = Failure(
    401, "`invalid_credentials`: usuário ou senha incorretos (a mesma resposta para os dois)"
)
RATE = Failure(
    429,
    "`rate_limited`: tentativas demais, espere o `Retry-After`; `busy`: o servidor está conferindo outras senhas",
)
BAD_PASSWORD = Failure(
    422, "`bad_password`: a senha precisa ter de 8 a 128 caracteres, sem controle nem invisíveis"
)

ACCOUNT = "Conta"
CATALOG = "Catálogo"
SERVER = "Servidor"
TABLE = "Mesa"
PLAY = "Jogo"
HOST = "Anfitrião"
INVITE_HOST_FAILURES = (
    NO_TABLE,
    Failure(401, "`unauthorized`: sem credencial de jogador da mesa"),
    Failure(
        403,
        "`forbidden` (não é o anfitrião) ou `account_required` (o anfitrião não está com a conta)",
    ),
)
EDITOR_CAMPAIGNS = "Editor: campanhas"
EDITOR_DRAFTS = "Editor: rascunhos"
EDITOR_TABLES = "Editor: mesas"
EDITOR_SYSTEMS = "Editor: sistemas de regras"
EDITOR_LLM = "Editor: mestre de IA"

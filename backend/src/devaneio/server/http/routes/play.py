"""As rotas de jogo: comandos, ficha, texto livre, eventos e chat."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Query, Request

from ...models import (
    CharacterPreview,
    CharacterPreviewRequest,
    ChatMessageView,
    ChatRequest,
    ChatView,
    CommandRequest,
    CommandResult,
    EventsView,
    InventoryEdit,
    SayRequest,
    SayResult,
    SheetEdit,
    TalkRequest,
    TalkResult,
)
from .common import (
    Asked,
    CharacterId,
    CurrentWaits,
    Index,
    Sequence,
    Service,
    TableId,
    Wait,
    fails,
    refuse_repeated_query,
    router,
)
from .failures import BAD_BODY, NO_ACTION, NO_TABLE, PLAY, STALE, Failure

players = router("bearer")
ROUTERS = (players,)


@players.post(
    "/tables/{table_id}/commands",
    tags=[PLAY],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(
            403,
            "`forbidden` (comando do anfitrião ou personagem alheio) ou `no_character` (ainda sem personagem)",
        ),
        STALE,
        NO_ACTION,
        Failure(409, "`already_acted`, `game_over` ou `character_limit`"),
        Failure(
            422,
            "`command_refused` (o motor recusou) ou `actor_required` (diga o personagem: `id: comando`)",
        ),
    ),
)
def command(
    table_id: TableId, body: CommandRequest, service: Service, asked: Asked
) -> CommandResult:
    """Envia um comando do CLI.

    `line` é um comando do CLI, sem `id:` para o seu personagem.
    """
    return service.run_command(table_id, asked.credential, body)


@players.post(
    "/tables/{table_id}/character-preview",
    tags=[PLAY],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(422, "`command_refused`: atributo desconhecido ou fora dos limites"),
    ),
)
def preview_character(
    table_id: TableId, body: CharacterPreviewRequest, service: Service, asked: Asked
) -> CharacterPreview:
    """A vida que os atributos escolhidos dariam.

    Só calcula: não grava nada nem gasta sorteio. `max_hp` vem vazio quando a fórmula tem dados (a vida é
    sorteada ao criar). Vale em qualquer fase.
    """
    return service.preview_character(table_id, asked.credential, body)


@players.put(
    "/tables/{table_id}/characters/{character_id}/sheet",
    tags=[PLAY],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(403, "`forbidden`: o personagem não é seu (nem o anfitrião edita o de outro)"),
        Failure(409, "`paused`, `ended` ou `game_over`: a mesa não aceita edição agora"),
        Failure(
            422,
            "`command_refused`: campo que não existe ou que o seu papel não alcança, opção fora da escolha ou texto grande demais",
        ),
    ),
)
def edit_sheet(
    table_id: TableId, character_id: CharacterId, body: SheetEdit, service: Service, asked: Asked
) -> CommandResult:
    """Grava os campos da ficha do seu personagem.

    Só os campos enviados mudam; texto vazio limpa o campo. Gera o evento `character_edited` (sem o valor),
    exceto se nada mudou. Vale na sala de espera e com a partida rodando.
    """
    return service.edit_sheet(table_id, asked.credential, character_id, body)


@players.put(
    "/tables/{table_id}/characters/{character_id}/inventory",
    tags=[PLAY],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(403, "`forbidden`: o personagem não é seu (nem o anfitrião edita o de outro)"),
        Failure(409, "`paused`, `ended` ou `game_over`: a mesa não aceita edição agora"),
        Failure(
            422,
            "`command_refused`: mais de 30 itens, item inválido ou arma do sistema que o personagem não tinha",
        ),
    ),
)
def edit_inventory(
    table_id: TableId,
    character_id: CharacterId,
    body: InventoryEdit,
    service: Service,
    asked: Asked,
) -> CommandResult:
    """Reorganiza o inventário do seu personagem.

    A lista inteira substitui a atual. Largar item vale; guardar um novo, só se não for arma do sistema. Gera
    `character_edited`, nunca `item_gained` ou `item_lost` (as regras do autor não disparam).
    """
    return service.edit_inventory(table_id, asked.credential, character_id, body)


@players.post(
    "/tables/{table_id}/say",
    tags=[PLAY],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        STALE,
        NO_ACTION,
        Failure(
            409,
            "`llm_disabled` (sem LLM), `say_busy` (já há uma chamada) ou `say_stale` (a mesa andou e a ação não vale mais)",
        ),
        Failure(
            429,
            "`say_rate_limited` (intervalo mínimo entre textos) ou `llm_budget_exhausted` (teto diário do servidor)",
        ),
        Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
    ),
)
def say(table_id: TableId, body: SayRequest, service: Service, asked: Asked) -> SayResult:
    """Texto livre: o LLM propõe e o servidor aplica."""
    return service.say(table_id, asked.credential, body)


@players.post(
    "/tables/{table_id}/talk",
    tags=[PLAY],
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        STALE,
        NO_ACTION,
        Failure(
            403, "`no_character` (sem personagem) ou `forbidden` (personagem de outro jogador)"
        ),
        Failure(
            422,
            "`command_refused`: o NPC não está aqui ou não conversa assim, ou `actor_required` (anfitrião com vários personagens)",
        ),
        Failure(
            409,
            "`llm_disabled` (sem LLM), `talk_busy` (já há uma conversa), `already_acted` (o tópico gasta a ação) ou `talk_stale` (o motor não aceita mais a conversa)",
        ),
        Failure(
            429,
            "`talk_rate_limited` (intervalo mínimo entre conversas) ou `llm_budget_exhausted` (teto diário do servidor)",
        ),
        Failure(502, "`llm_unavailable`: o servidor de LLM falhou"),
    ),
)
def talk(table_id: TableId, body: TalkRequest, service: Service, asked: Asked) -> TalkResult:
    """Conversa livre com um NPC: o LLM escolhe o tópico e dá a voz, o motor decide.

    Só em NPC que conversa livremente (`free` ou `both`). Duas chamadas ao LLM fora do lock da mesa; ao final o
    motor revalida a conversa no estado de então e só a recusa (`talk_stale`) se ela já não vale. Num tópico com
    teste a fala do autor é a que vale. Gasta a ação do turno só se o tópico escolhido tem `costs_action`.
    """
    return service.talk(table_id, asked.credential, body)


@players.get(
    "/tables/{table_id}/events",
    dependencies=[Depends(refuse_repeated_query)],
    tags=[PLAY],
    responses=fails(Failure(400, "`bad_request`: parâmetro inválido"), NO_TABLE),
)
async def get_events(
    table_id: TableId,
    *,
    service: Service,
    asked: Asked,
    waits: CurrentWaits,
    request: Request,
    since: Annotated[Index, Query(description="posição do primeiro evento que falta")] = 0,
    since_talk: Annotated[Sequence, Query(description="`seq` da última fala vista")] = 0,
    since_chat: Annotated[
        Sequence | None, Query(description="`seq` da última mensagem de chat vista")
    ] = None,
    since_speaking: Annotated[
        str | None,
        Query(
            max_length=64,
            description="quem o cliente sabe estar falando com o mestre (vazio se ninguém); a espera acorda quando muda",
        ),
    ] = None,
    since_draft: Annotated[
        Sequence | None,
        Query(
            description="`draft_seq` já visto; a espera acorda quando a narração em escrita muda"
        ),
    ] = None,
    wait: Annotated[
        Wait, Query(description="segundos de espera por novidade; sem novidade volta vazio")
    ] = 0,
) -> EventsView:
    """Eventos, falas e chat novos (long-poll).

    Com `wait` e nada novo, espera uma gravação da mesa.
    """

    def read(given_up: Callable[[], bool]) -> EventsView:
        return service.get_events(
            table_id,
            asked.credential,
            since,
            wait=wait,
            since_talk=since_talk,
            since_chat=since_chat,
            since_speaking=since_speaking,
            since_draft=since_draft,
            given_up=given_up,
        )

    return await waits.run(request, read, lambda: service.wake_waiters(table_id))


@players.post(
    "/tables/{table_id}/chat",
    tags=[PLAY],
    status_code=201,
    responses=fails(
        BAD_BODY,
        NO_TABLE,
        Failure(409, "`ended`: a mesa foi encerrada"),
        Failure(422, "`bad_recipient`: o destinatário não é outro jogador da mesa"),
        Failure(429, "`chat_rate_limited`: uma mensagem por segundo por jogador"),
    ),
)
def post_chat(
    table_id: TableId, body: ChatRequest, service: Service, asked: Asked
) -> ChatMessageView:
    """Manda uma mensagem de chat ou um sussurro.

    Sem `to`, vai para a mesa toda; com `to`, só para esse jogador.
    """
    return service.post_chat(table_id, asked.credential, body)


@players.get(
    "/tables/{table_id}/chat",
    dependencies=[Depends(refuse_repeated_query)],
    tags=[PLAY],
    responses=fails(Failure(400, "`bad_request`: parâmetro inválido"), NO_TABLE),
)
def get_chat(
    table_id: TableId,
    service: Service,
    asked: Asked,
    since: Annotated[Sequence, Query(description="`seq` da última mensagem vista")] = 0,
) -> ChatView:
    """Lê as mensagens de chat.

    Só as mensagens visíveis para quem lê: as públicas e os sussurros enviados ou recebidos.
    """
    return service.get_chat(table_id, asked.credential, since)

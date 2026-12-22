"""Execução de um comando da mesa: política (quem pode, com qual linha), motor e fim de turno.

Funções puras sobre ``Session`` e ``TableMeta``: nada aqui lê ou grava arquivo, nem toma lock.
Quem chama (``TableService``) carrega, chama ``apply`` e grava.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace

from devaneio.engine import (
    INCAPACITATED_SUFFIX,
    OUTCOME_LABELS,
    GameStatus,
    event_npc_ids,
    game_status,
    npc_ids_at,
    open_topics,
    starting_location,
)
from devaneio.game import (
    CommandError,
    GameOverError,
    Player,
    Role,
    Session,
    TableMeta,
    execute,
    parse_line,
    split_actor,
    talk_costs_action,
)
from devaneio.rules import CheckOutcome, all_actions, declared_resources
from devaneio.schema import Action, Campaign, Event, GameState, can_see

from . import policy
from .auth import Credential, find_player
from .errors import ApiFailure
from .models import MAX_NAME, CommandRequest, CommandResult, EventView, FallenView, Outcome

MAX_JOIN_ARGS = 30  # id, nome, atributos e itens do `entrar`


@dataclass(frozen=True)
class Plan:
    """O que a autorização decidiu sobre um comando.

    O tipo do comando, o personagem que age (só em ações) e a linha final que o motor vai
    executar.
    """

    kind: policy.Kind | None
    actor: str
    line: str


def prefixed(actor: str, rest: str) -> str:
    """A linha com o prefixo do personagem que age."""
    return f"{actor}: {rest}"


# Eventos que só o anfitrião vê: a disposição é número dele (o jogador vê só se o NPC está hostil),
# ``rule_limit`` é aviso técnico de que uma regra da campanha entrou em laço, ``rule_skipped`` avisa que um efeito de marco veio cedo demais e foi pulado, e ``director`` é o resumo
# interno do diretor (tensão e contagem); o grupo vê o que ele fez (ataques, marcos), em eventos próprios.
HOST_ONLY_KINDS = frozenset({"disposition_changed", "rule_limit", "rule_skipped", "director"})


def hidden_events(state: GameState) -> frozenset[int]:
    """Índices dos eventos sobre NPC que o grupo não via quando eles aconteceram.

    O local do grupo em cada momento vem de reproduzir os ``move`` do log, a partir de onde ele
    começou (``starting_location``), e o do NPC, do que o próprio evento gravou
    (``data["npc_locations"]``; evento antigo sem o campo usa o local atual do NPC). NPC que não
    está em lugar nenhum não está à vista. Assim um evento escondido continua escondido depois que
    o grupo chega ao NPC, mesmo que o NPC se mova ou o autor mude a campanha: a visão só cresce
    por eventos novos, e quem lê com ``since`` não perde nada.
    """
    here = starting_location(state)
    hidden: set[int] = set()
    for index, event in enumerate(state.events):
        if event.kind == "move":
            here = str(event.data["to_location_id"])
        recorded = event.data.get("npc_locations")
        for npc_id in event_npc_ids(event):
            if isinstance(recorded, dict):
                where = recorded.get(npc_id)  # ausente: não estava em lugar nenhum
            else:  # evento antigo: o local de agora
                where = state.npcs[npc_id].location_id if npc_id in state.npcs else None
            if where != here:
                hidden.add(index)
    return frozenset(hidden)


def hidden_for(role: Role, session: Session, *, own: frozenset[str]) -> frozenset[int]:
    """Quais eventos o papel não pode ver; ``own`` são os personagens de quem olha.

    Nada para o anfitrião (o mestre). Para o jogador comum, os eventos sobre NPC escondido (o
    texto deles cita nome e hp), as mudanças de recurso que ele não vê, o anúncio das ações do anfitrião e os de
    ``HOST_ONLY_KINDS``. O que vai a todos (a
    narração e o contexto do LLM) usa ``own`` vazio: só o que qualquer jogador veria.
    """
    if role == "host":
        return frozenset()
    host_only = frozenset(
        i
        for i, e in enumerate(session.state.events)
        if e.kind in HOST_ONLY_KINDS or _used_by_the_host(e)
    )
    return hidden_events(session.state) | _private_resource_events(session, own) | host_only


def _used_by_the_host(event: Event) -> bool:
    """O anúncio de uma ação própria do anfitrião: cita o nome dela e o do alvo, que o grupo pode não conhecer.

    Só a ação de personagem grava quem a usou. O que a ação fez sai nos eventos dos passos.
    """
    return event.kind == "action_used" and "actor_id" not in event.data


def _private_resource_events(session: Session, own: frozenset[str]) -> frozenset[int]:
    """Índices dos ``resource_changed`` de recurso que quem tem só ``own`` não pode ver.

    Recurso que saiu do conteúdo depois do evento fica escondido: na dúvida, não se mostra.
    """
    declared = {r.id: r for r in declared_resources(session.rules, session.campaign)}
    hidden: set[int] = set()
    for index, event in enumerate(session.state.events):
        if event.kind != "resource_changed":
            continue
        resource = declared.get(str(event.data.get("resource_id")))
        owner = event.data.get("target_kind") == "character" and event.data.get("target_id") in own
        if resource is None or not can_see(resource, host=False, owner=owner):
            hidden.add(index)
    return frozenset(hidden)


def hidden_from_everyone(session: Session) -> frozenset[int]:
    """Os eventos que não podem ir a todos os jogadores de uma vez (narração e LLM)."""
    return hidden_for("player", session, own=frozenset())


_CHECK_OUTCOMES: dict[str, Outcome] = {
    "critical_failure": "critical_failure",
    "failure": "failure",
    "success": "success",
    "critical_success": "critical_success",
}
_ATTACK_OUTCOMES: dict[str, Outcome] = {
    "critical_failure": "critical_miss",
    "failure": "miss",
    "success": "hit",
    "critical_success": "critical_hit",
}


def outcome_of(event: Event) -> Outcome | None:
    """O desfecho do evento para o selo do feed, ou ``None`` se não tem selo.

    É a única coisa de ``data`` que sai daqui: só o grau, nunca rolagem, total ou margem. Um grau
    ausente ou desconhecido vira ``None`` em vez de erro.
    """
    if event.kind == "check":
        table = _ATTACK_OUTCOMES if event.data.get("attack") is True else _CHECK_OUTCOMES
        grade = event.data.get("outcome")
        return table.get(grade) if isinstance(grade, str) else None
    if event.kind == "damage":
        return "incapacitated" if event.data.get("incapacitated") is True else "damage"
    if event.kind == "heal":
        return "heal"
    return None


def d20_of(event: Event) -> int | None:
    """A face do d20 de um teste, para a mesa encenar a rolagem; ``None`` em qualquer outro caso.

    Só vale um teste com um único dado de vinte lados e uma face válida. O número já aparece na linha
    mecânica (``text``) de quem vê o evento, então não revela nada a mais (nunca total nem margem).
    """
    if event.kind != "check":
        return None
    rolls = event.data.get("rolls")
    if not isinstance(rolls, list) or len(rolls) != 1 or not isinstance(rolls[0], dict):
        return None
    values = rolls[0].get("values")
    if rolls[0].get("dice") != "1d20" or not isinstance(values, list) or len(values) != 1:
        return None
    face = values[0]
    return (
        face if isinstance(face, int) and not isinstance(face, bool) and 1 <= face <= 20 else None
    )


def d6_of(event: Event) -> list[int] | None:
    """As faces dos dois d6 de um teste de ``2d6``, para a mesa encenar a rolagem; ``None`` em qualquer outro caso.

    Vale o mesmo que em ``d20_of``: um teste, uma única rolagem, faces válidas. Os números já aparecem
    na linha mecânica (``text``) de quem vê o evento, e o campo nunca leva total nem margem.
    """
    if event.kind != "check":
        return None
    rolls = event.data.get("rolls")
    if not isinstance(rolls, list) or len(rolls) != 1 or not isinstance(rolls[0], dict):
        return None
    values = rolls[0].get("values")
    if rolls[0].get("dice") != "2d6" or not isinstance(values, list) or len(values) != 2:
        return None
    if not all(isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= 6 for v in values):
        return None
    return list(values)


def fallen_of(event: Event, campaign: Campaign) -> FallenView | None:
    """Quem caiu num dano que derrubou o alvo, para a mesa encenar a queda; ``None`` em qualquer outro caso.

    O personagem nunca leva caveira (a morte de verdade dele é a derrota da mesa, que vem pelo status da partida).
    No NPC, ``skull`` é a marca de morte que o autor pôs na campanha. Dado fora do formato vira ``None``.
    """
    if event.kind != "damage" or event.data.get("incapacitated") is not True:
        return None
    kind, target = event.data.get("target_kind"), event.data.get("target_id")
    if not isinstance(target, str) or kind not in ("character", "npc"):
        return None
    if kind == "character":
        return FallenView(kind="character", id=target, skull=False)
    marked = any(npc.id == target and npc.death_mark for npc in campaign.npcs)
    return FallenView(kind="npc", id=target, skull=marked)


def text_of(event: Event) -> str:
    """A linha mecânica do evento sem o desfecho que o selo já diz.

    Um teste termina em ``, <grau>`` e um dano que derruba em ``, fora de combate``. Quando o evento
    tem selo (``outcome_of``), o servidor tira esse fim: o cliente mostra o selo e a nota sem
    repetir o desfecho (o leitor de tela o ouve uma vez). O log do motor e o comando ``log`` ficam
    com a linha inteira.
    """
    if outcome_of(event) is None:
        return event.text
    suffix = ""
    if event.kind == "check":
        suffix = f", {OUTCOME_LABELS[CheckOutcome(event.data['outcome'])]}"
    elif event.kind == "damage" and event.data.get("incapacitated") is True:
        suffix = INCAPACITATED_SUFFIX
    return event.text.removesuffix(suffix)


def events_view(
    session: Session,
    since: int,
    narrations: Mapping[int, str] | None = None,
    *,
    role: Role,
    own: frozenset[str],
) -> list[EventView]:
    """Os eventos de uma posição em diante que o papel pode ver.

    Eventos de ``since`` em diante que o papel pode ver, cada um com a prosa da gramática e o
    índice original (a lista de um jogador pode ter buracos). ``narrations`` traz o parágrafo do
    LLM por índice de evento, onde houver.
    """
    state = session.state
    cached = narrations or {}
    hidden = hidden_for(role, session, own=own)
    return [
        EventView(
            index=index,
            turn=event.turn,
            kind=event.kind,
            text=text_of(event),
            prose=session.narrator.narrate(event, index, state),
            narration=cached.get(index),
            outcome=outcome_of(event),
            d20=d20_of(event),
            d6=d6_of(event),
            fallen=fallen_of(event, session.campaign),
        )
        for index, event in enumerate(state.events)
        if index >= since and index not in hidden
    ]


def apply(
    session: Session,
    table: TableMeta,
    player_id: str,
    player: Player,
    request: CommandRequest,
) -> tuple[CommandResult, Session, TableMeta]:
    """Executa um comando de um jogador sobre a partida e devolve o resultado, a nova sessão e a mesa."""
    state = session.state
    plan = costly_talk_as_action(
        resolve(player, request.line, all_actions(session.rules, session.campaign)), session
    )
    refusal = policy.phase_refusal(table.phase, player.role, plan.kind)
    if refusal is not None:
        raise ApiFailure(409, *refusal)
    check_turn(table, state, plan, request.revision)
    # Depois do momento da mesa: a recusa dele não pode depender do alvo.
    check_words(session, player, plan)
    before = set(state.characters)
    new_session, text = execute(session, plan.line)
    new_table = table
    turn_ended = False
    if plan.kind == "action":
        new_table = table.model_copy(update={"acted": {**table.acted, plan.actor: state.turn}})
        new_session, text, turn_ended = close_turn_if_all_acted(new_session, new_table, text)
    elif plan.kind == "join":
        new_table = adopt(table, player_id, player, set(new_session.state.characters) - before)
    # Quem acabou de entrar já vê o próprio personagem na resposta.
    own = frozenset(new_table.players.get(player_id, player).character_ids)
    result = CommandResult(
        revision=len(new_session.state.events),
        events=events_view(
            new_session,
            len(state.events),
            role=player.role,
            own=own,
        ),
        text=visible_text(text, new_session, len(state.events), role=player.role, own=own),
        status=game_status(new_session.state),
        turn_ended=turn_ended,
    )
    return result, new_session, new_table


def visible_text(
    text: str, session: Session, since: int, *, role: Role, own: frozenset[str]
) -> str:
    """A resposta de um comando sem as linhas dos eventos que quem pediu não pode ver.

    As regras, os marcos e os fatos que um comando dispara entram no texto da resposta; para o
    jogador, sai o que é do anfitrião (disposição, trava das regras), o recurso que ele não vê e o
    que aconteceu com NPC fora de vista. As linhas que não são de evento (o ``olhar``, a ``ficha``)
    ficam como estão. O texto de um evento pode ter várias linhas (um nome com quebra): sai inteiro.
    """
    hidden = hidden_for(role, session, own=own)
    secrets = sorted(
        (session.state.events[i].text.split("\n") for i in hidden if i >= since),
        key=len,
        reverse=True,  # o maior primeiro: um texto curto não parte ao meio o que o contém
    )
    lines = text.split("\n")
    kept: list[str] = []
    at = 0
    while at < len(lines):
        secret = next((s for s in secrets if lines[at : at + len(s)] == s), None)
        if secret is None:
            kept.append(lines[at])
        at += 1 if secret is None else len(secret)
    return "\n".join(kept)


def authenticate(session: Session, token: Credential) -> tuple[TableMeta, str, Player]:
    """A mesa da partida e o jogador dono do token.

    404 se a partida não é uma mesa, 401 se o token não é de ninguém.
    """
    table = session.table
    if table is None:
        raise ApiFailure(404, "table_not_found", "mesa não encontrada")
    found = find_player(table, token)
    if found is None:
        raise ApiFailure(401, "unauthorized", "token inválido")
    return table, found[0], found[1]


def resolve(player: Player, line: str, actions: Sequence[Action] = ()) -> Plan:
    """Decide se o jogador pode dar o comando e com qual linha.

    Confere papel e personagem que age. Não olha revisão nem turno (isso é ``check_turn``), nem o alvo e os limites
    do ``entrar`` (isso é ``check_words``), e não muda nada. Comando que o jogo não conhece (``kind`` ``None``) segue direto para o
    ``execute``, que o recusa com a mensagem de sempre. A linha final é remontada com o prefixo
    do personagem, e ``parse_line`` a lê de volta como (ator, comando) esperados: classificação
    e motor usam o mesmo analisador.
    """
    actor, name, args = parse_line(line)
    kind = policy.classify(name, args, actions)
    rest = split_actor(line)[1]
    final, who = line, ""

    if kind == "host" and player.role != "host":
        raise ApiFailure(403, "forbidden", f"'{name}' é um comando do anfitrião")
    if kind in ("action", "talk"):
        who = acting_character(player, actor)
        final = prefixed(who, rest)
    elif kind == "join":
        final = rest
    elif kind == "read" and actor is None and player.character_ids:
        final = prefixed(player.character_ids[0], rest)  # `ficha` sem id mostra a sua
    return Plan(kind, who, final)


def costly_talk_as_action(plan: Plan, session: Session) -> Plan:
    """Um ``falar`` num tópico que o autor marcou como gasto de ação passa a valer como ação principal.

    Os outros ``falar`` (e a listagem, sem tópico) ficam de graça. O tópico fechado também: ele não vai ser
    conversado, e tratá-lo como ação diria a quem já agiu que ele existe.
    """
    if plan.kind != "talk":
        return plan
    _, _, args = parse_line(plan.line)
    if not talk_costs_action(session.campaign, args):
        return plan
    npc_id, topic_id = args
    topics = open_topics(session.state, session.campaign, session.rules, npc_id)
    return replace(plan, kind="action") if any(t.id == topic_id for t in topics) else plan


def check_turn(table: TableMeta, state: GameState, plan: Plan, seen: int) -> None:
    """Confere o momento da mesa: revisão e uma ação por turno.

    A revisão que o cliente viu (só para quem muda a partida) e uma ação principal por
    personagem por turno.
    """
    if plan.kind in ("action", "talk", "join", "host") and seen != len(state.events):
        raise _stale(state, seen)
    if plan.kind == "action" and table.acted.get(plan.actor) == state.turn:
        raise ApiFailure(409, "already_acted", f"'{plan.actor}' já agiu neste turno")


def check_say(table: TableMeta, state: GameState, who: str, seen: int) -> None:
    """Texto livre: revisão, partida em andamento e ação principal ainda não gasta."""
    if seen != len(state.events):
        raise _stale(state, seen)
    status = game_status(state)
    if status is not GameStatus.ACTIVE:
        raise ApiFailure(409, "game_over", str(GameOverError(status)))
    if table.acted.get(who) == state.turn:
        raise ApiFailure(409, "already_acted", f"'{who}' já agiu neste turno")


def _stale(state: GameState, seen: int) -> ApiFailure:
    current = len(state.events)
    return ApiFailure(
        409, "stale_revision", f"a mesa está na revisão {current}, não em {seen}: releia"
    )


def speaker(state: GameState, player: Player, text: str) -> tuple[str, str]:
    """Quem fala e o texto sem o prefixo de personagem.

    Jogador comum fala pelo seu personagem (prefixo alheio é 403); o anfitrião cita o personagem
    ou usa o seu, se for um só.
    """
    named, rest = split_actor(text)
    if named in state.characters and rest:
        return acting_character(player, named), rest
    return acting_character(player, None), text


def close_turn_if_all_acted(
    session: Session, table: TableMeta, text: str
) -> tuple[Session, str, bool]:
    """Encerra o turno automaticamente quando todos os personagens ligados a jogadores já agiram."""
    if not policy.everyone_acted(table, session.state):
        return session, text, False
    try:
        closed, end_text = execute(session, "fim")
    except GameOverError:
        return session, text, False  # a ação acabou de encerrar a partida: sem turno a fechar
    return closed, f"{text}\n{end_text}", True


def adopt(table: TableMeta, player_id: str, player: Player, created: set[str]) -> TableMeta:
    """Liga o personagem recém-criado ao jogador que deu o ``entrar``."""
    [character_id] = created
    owner = player.model_copy(update={"character_ids": [*player.character_ids, character_id]})
    return table.model_copy(update={"players": {**table.players, player_id: owner}})


def acting_character(player: Player, named: str | None) -> str:
    """O personagem que age.

    Jogador comum: o seu (o único), nunca o de outro. Anfitrião: o que citar, ou o seu se tiver
    exatamente um. Nunca deixa o motor escolher sozinho, porque ``resolve_actor`` sem prefixo
    pega o único personagem da partida, de quem for.
    """
    if player.role == "host":
        if named is not None:
            return named
        if len(player.character_ids) == 1:
            return player.character_ids[0]
        raise ApiFailure(422, "actor_required", "diga qual personagem age: `id: comando`")
    if not player.character_ids:
        raise ApiFailure(403, "no_character", "você ainda não tem personagem: use `entrar`")
    if named is None:
        return player.character_ids[0]
    if named not in player.character_ids:
        raise ApiFailure(403, "forbidden", f"'{named}' não é um personagem seu")
    return named


def check_words(session: Session, player: Player, plan: Plan) -> None:
    """Confere o que o comando cita: o alvo à vista de quem age e os limites do ``entrar``.

    Vem depois da fase, da revisão e do turno: antes deles, a ordem das recusas diria o que está escondido.
    """
    _, name, args = parse_line(plan.line)
    if plan.kind == "join":
        check_join(session.state, player, args)
    elif name == "falar" and args:
        check_talker(session.state, player, args[0])
    elif plan.kind == "action" and player.role != "host":
        _check_aim(session, name, args, plan.line)


def check_talker(state: GameState, player: Player, npc_id: str) -> None:
    """O jogador comum só fala com quem ele vê.

    A recusa é a mesma para o NPC de outro local e para quem não existe.
    """
    if player.role != "host" and npc_id not in npc_ids_at(state, state.current_location_id):
        raise ApiFailure(422, "command_refused", f"npc '{npc_id}' não está aqui")


def _check_aim(session: Session, name: str, args: list[str], line: str) -> None:
    """O jogador comum só ataca e só testa contra quem ele vê.

    Contra um NPC fora de vista, o comando roda numa cópia da partida sem ele: a recusa é, por
    construção, a de um alvo que não existe. O alvo escolhido no ``usar`` é o motor que confere.
    """
    # O alvo do ataque é a segunda palavra; o do teste, a última, se não for o modificador.
    aimed = args[1] if name == "atacar" and len(args) >= 2 else None
    if name == "testar" and len(args) >= 3:
        lone_modifier = len(args) == 3 and any(m.id == args[2] for m in session.rules.modifiers)
        aimed = None if lone_modifier else args[-1]
    state = session.state
    if aimed not in state.npcs or aimed in npc_ids_at(state, state.current_location_id):
        return
    others = {npc_id: npc for npc_id, npc in state.npcs.items() if npc_id != aimed}
    execute(replace(session, state=state.model_copy(update={"npcs": others})), line)
    raise ApiFailure(422, "command_refused", f"alvo '{aimed}' não está na partida")


def check_join(state: GameState, player: Player, args: list[str]) -> None:
    """Confere os limites do `entrar`: um personagem por jogador e tamanhos dos argumentos."""
    if player.role != "host" and player.character_ids:
        raise ApiFailure(409, "character_limit", "você já tem um personagem")
    if len(args) > MAX_JOIN_ARGS or any(len(a) > MAX_NAME for a in args):
        raise ApiFailure(
            422,
            "command_refused",
            f"entrar aceita até {MAX_JOIN_ARGS} argumentos de até {MAX_NAME} caracteres",
        )
    if args and (args[0] in state.npcs or args[0] in state.characters):
        # Sem dizer de quem é: o NPC pode estar escondido.
        raise ApiFailure(422, "command_refused", f"o id '{args[0]}' já está em uso; escolha outro")


def authorize_proposal(player: Player, working: Session, line: str) -> None:
    """Aplica a mesma política do jogador a uma ação proposta pelo LLM.

    Uma ação que o LLM propôs passa pela mesma política do jogador que falou: papel, dono do
    personagem, alvo visível. O que não é ação de jogo (leitura, ``entrar``) nem existe como
    proposta. Recusa como ``CommandError``, que vira feedback ao modelo. Revisão e turno já
    foram conferidos para o texto inteiro, não por ação.
    """
    _, name, args = parse_line(line)
    actions = all_actions(working.rules, working.campaign)
    if policy.classify(name, args, actions) not in ("action", "host"):
        raise CommandError(f"'{name}' não é uma ação que o mestre possa propor")
    try:
        check_words(working, player, resolve(player, line, actions))
    except ApiFailure as exc:
        raise CommandError(exc.message) from None

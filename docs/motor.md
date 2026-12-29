# Motor e diretor de narrativa

As ações do motor, o diretor de narrativa e os detalhes dos comandos do CLI.

No CLI, o arquivo da partida é salvo (de forma atômica) após cada ação e é a fonte da verdade; no servidor, a mesa mora no banco (ver [`desenho-banco.md`](desenho-banco.md)). `atacar` compõe em `game/commands/`
um `resolve_check` (habilidade da arma contra a dificuldade de ataque do sistema) e, em acerto, um `deal_damage`. A arma precisa estar no inventário; a arma padrão do sistema (`combat.default_weapon`) está sempre disponível.

A partida termina em **vitória** (todos os marcos concluídos) ou **derrota** (todo o grupo com hp 0). O desfecho é derivado do estado por `game_status`; o motor não se recusa a agir, e `game/commands/` trava as ações exceto consulta. `descansar` recupera hp pela fórmula `rest.heal`, só sem hostis vivos no local, e gasta o turno.

## Motor

Toda ação do motor (`backend/src/devaneio/engine/`) é uma função pura: recebe `GameState`
(e, quando precisa, `Campaign` e `RuleSystem`), devolve um novo estado com `rng_draws`
avançado e um `Event` no log. O estado de entrada nunca é alterado. O acerto de um ataque
é um `resolve_check`; o dano é um `deal_damage` separado, para quem orquestra decidir.

| Ação                                            | Precisa de          | Evento                                                                                       |
| ----------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------- |
| `initial_state`                                 | campanha, regras    | —                                                                                            |
| `add_character`                                 | campanha, regras    | `character_joined`                                                                           |
| `move`                                          | campanha            | `move` (e o grupo passa a conhecer o local)                                                  |
| `resolve_check`                                 | regras              | `check`                                                                                      |
| `deal_damage` / `apply_damage`                  | campanha (+ regras) | `damage`                                                                                     |
| `heal` / `rest`                                 | campanha (+ regras) | `heal` / `rest`                                                                              |
| `change_resource` / `set_resource`              | campanha, regras    | `resource_changed` (nenhum se nada muda)                                                     |
| `give_item` / `take_item`                       | —                   | `item_gained` / `item_lost` (nenhum se nada muda)                                            |
| `change_disposition`                            | campanha            | `disposition_changed` (só o anfitrião vê)                                                    |
| `talk` / `open_topics`                          | campanha, regras    | `talk` (com o `check` antes, se o tópico tem teste)                                          |
| `apply_rules`                                   | campanha, regras    | os eventos dos efeitos; `rule_limit` na trava; `rule_skipped` no efeito de marco cedo demais |
| `activate_beat` / `complete_beat` / `fail_beat` | campanha            | `beat_activated` / `beat_done` / `beat_failed`                                               |
| `direct` / `pass_turn`                          | campanha, regras    | `director` (+ os eventos das ações que dispara)                                              |
| `reveal_facts` / `reveal_fact`                  | campanha            | `reveal`                                                                                     |
| `end_turn`                                      | —                   | `turn_end`                                                                                   |

## Conversa com NPC

`talk` (`engine/talk.py`) é a conversa por um tópico escrito pelo autor (`Npc.talk`); o desenho está em
[`desenho-dialogo.md`](desenho-dialogo.md). Recusa NPC que não está aqui, morto ou que não conversa, tópico inexistente, fechado
(`once` já conversado, `when` falso, hostil sem `parley`) ou sem fala escrita. Com `check`, rola o teste antes (o `check` entra no
log antes do `talk`), e a resposta é a fala do tópico se passou ou a de falha se não. O evento guarda `npc_id`, `topic_id`, `said`,
`reply` e, havendo teste, `outcome`; as regras do autor o escutam pelo gatilho `talk`. `talk_free` registra a conversa sem tópico (só texto e histórico; nenhuma regra a escuta). `open_topics` diz o que o NPC aceita agora, e `conversation` lê o histórico (as trocas com o NPC, por personagem ou do grupo todo) dos eventos `talk`, sem estado próprio.
No jogo, `falar <npc> [<tópico>]` (sem tópico, lista); na mesa, é um comando do jogador que não gasta a ação do turno.

## Ações próprias do autor

`use_action` (`engine/custom_action.py`) roda os passos de uma `Action` (o desenho está em [`desenho-acoes.md`](desenho-acoes.md)):
registra `action_used` (`action_id`, `actor_*`, `target_*`), depois cada passo em ordem, com os efeitos de `effects.py`, o teste
de `resolve_check` (ramos `on_pass`/`on_fail`) e o movimento de `move`. Um passo recusado recusa a ação inteira; um efeito que não
se aplica é pulado. Com `param: location`, a ação de um personagem só aceita local que o grupo conhece
(`reachable_location_ids`: o atual, os ligados a ele e os já visitados). No jogo, `usar [<ação> [<alvo>]]` (sem argumentos, lista); os eventos da ação contam no orçamento das regras.

As regras do autor também pedem testes (`rule_steps.py`): para cada um que testa, o `check` entra no log e logo depois os eventos do
ramo dele. Um NPC afetado pelo evento testa com `npc_check`.

## O que o grupo conheceu

`note_known` (`engine/known.py`) guarda no estado os locais e os NPCs que o grupo já viu (`known_locations` e `known_npcs`, id para o
turno da primeira vez). Não é uma ação com evento: roda ao criar o estado e dentro de `move`, e o evento do movimento é o que faz a mesa
reler o estado. Toda ação que mude a cena (o local do grupo ou o local de um NPC) precisa chamá-la. Alimenta o Livro; ver
[`desenho-livro.md`](desenho-livro.md).

## Diretor de narrativa

Determinístico, sem LLM, em `backend/src/devaneio/engine/director.py`. Ao fim de cada turno
(`pass_turn`) ele: (1) avança marcos cujas condições declaradas na campanha valem;
(2) faz cada NPC hostil (disposição abaixo de `dispositions.hostile_below`) presente no local
atacar um personagem de pé, com a habilidade da arma contra `combat.attack_difficulty`;
(3) avança marcos de novo (um NPC caído pode concluir algo) e revela fatos, até a história estabilizar (um pode esperar o outro); (4) mede a **tensão** (0 a 1,
a partir de hp perdido, hostis presentes, caídos e marcos falhos) e registra um evento
`director`. A tensão é derivada e, por enquanto, só observada: usá-la para ritmo é trabalho
futuro. O diretor nunca inventa texto; só dispara ações do motor.

Condições disponíveis nos marcos, nos fatos, nos assuntos e nas regras: `at_location`, `npc_down`, `npc_hostile` (o NPC
está de pé e com a disposição abaixo de `dispositions.hostile_below`; o número não se pergunta, porque os jogadores não o
veem), `beat_active` / `beat_done` / `beat_failed` (o ponto do marco; um marco não olha a si mesmo), `fact_revealed` (um
fato não espera a própria revelação), `turn_at_least`, `carries_item` (alguém, ou todos, com o item no inventário: o texto
exato ou, de uma arma, o id; o jogador edita o próprio inventário, então ele pode pôr ali um item que não ganhou no jogo), `attribute_at_least` / `attribute_at_most` (só de personagens: os atributos de um NPC os
jogadores não veem),
`check_passed` (algum personagem passou num teste da habilidade; teste de NPC não conta; com `location_id`,
só vale o teste feito com o grupo nesse local, que o motor reconstrói pelos eventos `move` do log) e
`resource_at_least` / `resource_at_most` (o recurso está no valor ou acima / abaixo; `who` escolhe algum personagem,
todos eles, que só vale com ao menos um, ou um NPC por `npc_id`; só recurso que todos veem, porque o marco ou o fato
revelaria o valor). Todas as de uma lista precisam valer; `any` (alguma de `of`), `all` (todas de `of`) e `not` (a de
`condition` não vale) combinam outras, aninhadas até 16 níveis. As conferências e os avisos de autoria descem nos
combinadores; dentro de um `not` o aviso de autoria se cala (melhor não avisar que avisar errado).
Nas regras, o item, o atributo e o recurso podem ser também de quem o evento afeta (`who: actor`); se for um NPC, a condição de
item ou de atributo não vale.
Um marco sem `complete_when` só conclui por ação explícita (`marco concluir <id>` no CLI).

A **fase da mesa** (sala de espera, em andamento, pausada, encerrada) não é do motor: vive em `TableMeta` (`game/`), e quem a muda é `game/lifecycle.py`, que só compõe o motor (a abertura da história roda ao iniciar). O desfecho derivado (`game_status`) segue sendo outro eixo.

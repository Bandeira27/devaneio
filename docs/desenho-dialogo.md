# Desenho: Diálogo com NPC

Hoje "falar com um NPC" é só um teste de `persuadir` (o prompt do mestre diz isso). Não existe fala escrita pelo autor, o que
a conversa muda não é declarado em lugar nenhum e o NPC não lembra de nada. Este documento fixa como o diálogo entra:
**falas do autor, conversa livre com o LLM, ou os dois, por NPC**; efeitos **declarados pelo autor** nas regras que já existem;
**validação do motor**; e uma **memória** do que foi dito. A construção é em fatias (ver "Construção").

**Autorização:** o dono pediu esta frente em 2026-12-06 (regra 9 do `AGENTS.md`).

## O que o dono decidiu

- O autor pode dar as duas opções, por NPC: falas escritas, conversa livre, ou as duas.
- O que a conversa muda depende do autor. Sem nada declarado, é só texto.
- O motor valida, como em tudo: o LLM só propõe.
- O NPC lembra do que foi dito. Um histórico de conversa com aquele NPC ajuda o jogador e o modelo.

O que não veio do dono e foi escolhido aqui está na tabela abaixo, cada um com o que o sustenta e o que o reverteria.
**São decisões, não verdades**: onde a prática mostrar o contrário, muda-se com o dono.

## Decisões

| Decisão                                                                                                                           | O que a sustenta                                                                                                                  | O que a reverteria                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Os efeitos são as regras "quando... então..." que já existem**, com um gatilho novo `talk`.                                     | Reaproveita efeitos, validação, editor e frases; "regras do jogo são dados, nunca código".                                        | Um efeito de conversa que as regras não expressam: aí entra um efeito novo, não um mecanismo paralelo. |
| **A memória é derivada dos eventos `talk`**, sem campo novo no estado.                                                            | Sem migração; o log já é a verdade da partida.                                                                                    | Log grande demais ou necessidade de resumir: aí vira estado próprio.                                   |
| **A conversa é de graça, e o autor decide se um tópico gasta a ação (`costs_action`).**                                           | Falar é barato na mesa; `once` impede girar o efeito; o custo é escolha de autoria.                                               | Querer que toda conversa gaste a ação: troca-se o padrão.                                              |
| **A conversa é pública ao grupo.**                                                                                                | O grupo anda junto (`move`) e o feed é um só: uma conversa invisível aos outros seria estranha.                                   | Pedido de sussurro: um campo por tópico, depois.                                                       |
| **NPC hostil só conversa nos tópicos marcados `parley`.**                                                                         | Permite negociar antes da luta sem liberar tudo, e a disposição deixa de ser mão única.                                           | Autor que queira hostil mudo: basta não marcar `parley`.                                               |
| **O teste de um tópico (`check`) é rolado pelo próprio `falar`.**                                                                 | `check_passed` é global ("algum personagem já passou"): um sucesso em qualquer lugar liberaria todos os tópicos de todos os NPCs. | Preferir o teste solto, ao custo de perder a ligação do teste com aquele NPC.                          |
| **Duas chamadas ao LLM** nos modos livre e misto: escolhe o tópico só pelos rótulos; responde só com o texto do tópico escolhido. | O texto dos outros tópicos nunca vai ao modelo; senão ele poderia dizê-lo sem o tópico ter sido usado e sem o efeito disparar.    | Custo e latência pesarem: aí uma chamada só, com rótulos.                                              |
| **Uma entrada só para o LLM falar: `POST /tables/{id}/talk`.** A ação `talk` não entra nas que o `/say` propõe.                   | Evita dois caminhos com respostas diferentes (um geraria resposta, o outro não).                                                  | Querer conversa por texto livre solto no `/say`: decisão futura, com a resposta gerada nos dois.       |
| **Memória por personagem, não por jogador.**                                                                                      | Um jogador pode ter vários personagens (`character_ids`).                                                                         | Mesa com um personagem por jogador, em que dá no mesmo.                                                |

## Dados

No `Npc` da campanha, `talk` (opcional; campanha e partida antigas abrem sem migração):

- `mode`: `lines` (só as falas do autor), `free` (conversa livre com o LLM) ou `both` (o autor escreve a base e o LLM adapta à voz).
- `voice`: como o NPC fala. Vai ao LLM só em `free` e `both`. É texto de autoria, com o mesmo cuidado do `description`.
- `topics`: cada tópico tem `id`, `label` (o que o jogador vê, até 60 caracteres), `text` (a fala do autor; só pode faltar em
  `free`), `when` (condições, as mesmas dos marcos), `once` (padrão `true`), `parley` (padrão `false`: vale com NPC hostil),
  `costs_action` (padrão `false`, de graça; `true` gasta a ação do turno), `check` (habilidade e dificuldade, opcional) e `text_fail` (o que acontece se o teste falha, opcional: é **narração** do autor, não fala do NPC; o evento a guarda em `data.scene` e deixa `data.reply` vazia).

Um tópico é também o que o LLM escolhe: em `free` e `both` o modelo não inventa efeito, só aponta um tópico que existe.

## O que a conversa muda

Gatilho novo `talk` nas regras do autor, com filtros opcionais `npc_id`, `topic_id` e `passed` (se o tópico tinha teste), e com
`actor` (quem falou). Os efeitos são os de sempre: mudar disposição, revelar fato, dar item, ativar ou concluir marco. Sem regra
para um tópico, a conversa só vira texto e histórico.

Duas regras do desenho:

- **`once` vale para o efeito.** Usado o tópico, ele aparece como "já conversado" e relê-se do histórico, sem novo evento nem nova
  disparada. Isso impede ganhar disposição repetindo a mesma fala.
- **Um teste que falha não gasta o tópico, mas o fecha pelo resto do turno.** O grupo todo só tenta de novo no turno seguinte: sem
  isso, repetir o comando até passar não custaria nada. A regra do autor que quiser agir só no sucesso (ou só
  na falha) filtra por `passed`. Sem o filtro, ela dispara a cada tentativa.
- **O teste fica ligado ao NPC.** Se o tópico tem `check`, o `falar` rola o teste (compondo o `resolve_check`, como `atacar` compõe
  acerto e dano), registra o grau no evento e a regra pode filtrar por `passed`.

## Motor e comando

Ação pura `talk` em `engine/` (estado e regras entram, estado novo e `Event` saem, sem I/O). Recusas: NPC fora do local, morto,
hostil sem tópico `parley`, tópico inexistente, condição `when` falsa, `once` já usado, teste do tópico já falhado neste turno, texto livre em modo `lines`.

Comando `falar <npc> [<tópico>] ["texto"]`. Sem texto livre, vale a fala do autor. Na política da mesa ganha um tipo próprio,
`talk`: só na fase de jogo, por personagem de pé, sem gastar a ação principal e sem segurar o fim do turno.

O evento `talk` traz `npc_id`, `character_id`, `topic_id`, o que foi dito, a resposta e o grau do teste. Aparece no feed de todos.

## Memória

`conversation(state, npc_id, ...)` lê os eventos `talk` daquele NPC, por personagem. O prompt usa as **últimas 12 trocas**; o Livro
mostra até **50**. O que o jogador diz tem teto de 300 caracteres e a resposta do NPC, 600, ambos limpos como o texto livre de hoje.
O anfitrião vê a conversa de todos; o jogador, a da mesa pública (que é a de todos, pela decisão acima). O copiloto do anfitrião
recebe as conversas no contexto.

## O LLM

Só em `free` e `both`; em `lines` não há chamada. As duas chamadas:

1. **Escolher o tópico**: o modelo recebe a voz, o histórico e a lista de rótulos dos tópicos disponíveis, e responde com um id (ou
   nenhum). O motor valida id, `when`, `once` e `parley` como valida qualquer proposta.
2. **Responder**: o modelo recebe a voz, o histórico e **o texto só do tópico escolhido** (em `both`, a base que ele adapta; em
   `free` sem tópico, só voz e histórico). A resposta é exibição: vai limpa e com teto para o evento e nunca é lida como ação.

As notas privadas do NPC só vão com `--secrets`, como no `/say`. A chamada roda **fora do lock da mesa**, em três fases como a do
`/say`, com vaga e intervalo próprios (`TALK`). Como conversar é mais frequente que o texto livre, a terceira fase **revalida o
`falar` no estado de então** e reaproveita só o texto gerado: só recusa (`409`) se a revalidação falha, em vez de perder a
conversa por qualquer evento alheio. Sem LLM configurado, `409 llm_disabled` e a interface oferece só os tópicos do autor.

## Interface (resumo)

- **Mesa:** uma folha "Conversar" com os NPCs presentes, os tópicos disponíveis e os já conversados, e o campo livre só se o modo
  permite. É decisão única, então folha e não rota (regra 13).
- **Livro do jogador:** o histórico na página do NPC.
- **Editor:** seção "Conversa" no NPC e o gatilho "falar com" no editor de regras.

O desenho fino das telas vem nas fatias respectivas, pelas regras 11, 12 e 13.

## Riscos

- **Texto do jogador no prompt.** Teto, limpeza, e nunca vira ação: o efeito só vem de um tópico que o motor validou.
- **Segunda ordem.** A resposta do NPC volta ao prompt nas próximas conversas. Mesmo teto e mesma limpeza, e nunca é lida como comando.
- **Segredo na fala.** Notas privadas só com `--secrets`; o texto dos tópicos não liberados nem dos não escolhidos vai ao modelo.
- **Concorrência.** `/say`, copiloto e conversa podem rodar juntos; a revalidação da fase 3 evita perder a conversa.

## Escolhas da fatia 2

- **`falar` serve a fala escrita em qualquer modo.** O modo diz o que o mestre de IA pode fazer além disso, não proíbe a fala do autor.
- **O mestre de IA não propõe `falar`** (a política só aceita `action` e `host` nas propostas). A conversa com o LLM vem por rota própria.
- **Um tópico fechado e um que não existe dão a mesma recusa** ("não conversa sobre ... agora" ou, com o NPC hostil, "está hostil e não conversa sobre ..."), para o jogador não descobrir os que
  o autor ainda guarda. Só o `falar` sem tópico lista o que está aberto.
- **O evento `talk` guarda o NPC como alvo** (`target_kind`/`target_id`), então o filtro do log esconde a conversa de quem não o vê.
- **`falar <npc>` sem tópico só lista, mas pede a revisão atual** como os outros comandos que mudam a partida.
- **Quanto a conversa custa é do autor.** Por padrão é de graça; um tópico com `costs_action` gasta a ação principal do turno na mesa (inclusive
  nas tentativas que falham), e `falar` sem tópico, que só lista, é sempre livre. Sem essa marca, repetir um teste que falhou custa o resto do turno: o tópico só reabre no seguinte.

## Escolhas da fatia 3

- **A prosa tem duas variantes**: `talk.fala` (o NPC respondeu) e `talk.silencio` (o teste falhou sem fala do autor).
- **O histórico é uma rota própria**, `GET /tables/{id}/npcs/{npc}/conversation`, e não parte do Livro: o Livro é leve e a conversa
  cresce. Pública ao grupo; o jogador só a lê de um NPC que o Livro mostra (inexistente e desconhecido dão o mesmo `404`). A rota
  também devolve os tópicos abertos, sem o texto, para a folha "Conversar" não montar a lista por conta própria.
- **A campanha de exemplo é a `sombra-do-vale`**: Bram conversa por falas (com um tópico de teste que, ao passar, melhora o humor
  dele por uma regra) e o Irmão Vael tem um tópico de `parley`. Os testes que mutam a campanha usam a base sem conversas nem regras.

## Escolhas da fatia 4

- **Um tópico com teste usa sempre a fala do autor.** O dado só é rolado quando a conversa é aplicada (sob o lock), depois de o LLM
  ter falado; gerar a fala antes do resultado a contradiria. Nele só a primeira chamada (a escolha) acontece.
- **A conversa sem tópico é só texto e histórico**: o evento tem `topic_id` vazio e `free`, não fecha tópico e **nenhuma regra do
  autor a escuta**, nem a que não filtra por tópico (senão cada fala livre giraria o efeito). NPC hostil não conversa assim, só
  pelos tópicos `parley`.
- **O intervalo é o mesmo do texto livre** (`--intervalo-say`), mas a vaga é própria (`talk_busy`): conversar e agir por texto
  livre podem andar juntos.
- **O `said` guardado é o que o jogador escreveu** (limpo, até 300 caracteres); o rótulo do tópico continua no texto do evento.
- **O custo de um tópico só se sabe depois da escolha**: quem já agiu e cai num tópico com `costs_action` paga as duas chamadas e
  leva `409 already_acted` ao final. O NPC hostil sem tópico `parley` é recusado antes de qualquer chamada.
- **Tópico com teste e sem fala escrita** (válido em `free`) vira conversa sem tópico: a fala do teste é a do autor, e ela não existe.
- **O histórico do prompt diz quem falou** (`jogador`, `disse`, `resposta`), porque a conversa é do grupo todo.
- **O copiloto lê `conversas` (as últimas 20 trocas) e, em cada NPC, `conversa` (modo, voz e rótulos dos tópicos)**; ao reduzir o
  contexto por tamanho, as conversas encolhem junto com os eventos.

## Escolhas da fatia 5

- **Folha, não rota nem barra** (rule 13): conversar é decisão única e curta, no meio da mesa; o que está atrás não precisa ficar à
  vista. O botão "Conversar" fica nas ações da mesa sempre que há NPC na cena, e **não é bloqueado por já ter agido** (conversar é de
  graça; um tópico que gasta a ação leva o aviso "já agiu" do servidor). Sem NPC na cena o botão não aparece.
- **A folha lê a conversa do servidor** ao abrir e a cada troca de NPC (carregando, erro com "Tentar de novo"). Cada assunto é um
  botão que manda `falar <npc> <assunto>`; os selos "Teste" e "Gasta a ação" avisam antes. O campo de texto só existe se o NPC
  conversa livremente **e** o mestre de IA está ligado; sem LLM, só os assuntos escritos.
- **O histórico mora no Livro**, na página de cada NPC, num `dv-disclosure` "Conversas com X": a leitura só acontece ao abrir e se
  repete a cada revisão enquanto estiver aberto. Alternativa descartada: um histórico dentro da folha, que a deixaria longa e repetiria
  o que o feed já mostra. NPC que não conversa mostra "Ninguém conversou com X ainda."
- **O histórico tem teto**: as últimas 50 trocas (o servidor corta) numa lista de altura limitada que rola; se a releitura falha, o
  que já foi lido continua à vista, com o erro ao lado.
- **Escolher não age; o botão "Conversar" do rodapé confirma** (2026-12-06). Os assuntos são uma escolha única (`dv-choice`, com
  espaço entre os cartões e a linha de apoio "Pede um teste de <perícia>" e "Gasta a sua ação" / "Não gasta a ação"); o botão fica bloqueado, com o motivo dito, até
  haver assunto ou texto. Assunto e texto são um ou outro. O contador de caracteres fica logo abaixo do campo, não no rodapé (vale
  também para a folha de Falar).
- **Ao chegar a conversa, o foco vai ao primeiro assunto (ou ao campo)**; trocar de NPC apaga o texto que ia para o outro.
- **Conversar tem ícone próprio (`talk`, dois balões)**, distinto do `say` de Falar; o rótulo continua dizendo com quem (Conversar é
  com um NPC da cena, Falar é com o mestre de IA).
- **A resposta do NPC chega pelo feed da mesa** (o evento `talk` e a prosa), como qualquer outro evento: não há tela de resposta.

## Escolhas da fatia 6 (editor)

- **A seção "Conversa" mora dentro do NPC** (`dv-npc-talk`, um disclosure como as notas privadas), não numa seção nova do menu:
  a conversa é parte do NPC, e o autor a procura onde o NPC está. Escolhe-se o modo (não conversa, só as falas, só o mestre de
  IA, as falas adaptadas); a voz só aparece nos modos com o mestre de IA.
- **Os modos com falas escritas já nascem com um assunto**, porque o servidor recusa o modo sem ele; o modo livre aceita zero.
  Trocar de modo guarda a voz e os assuntos; "não conversa" apaga tudo.
- **O id do assunto nasce do nome e não muda**: as regras o citam, e o rótulo pode ser reescrito à vontade. Por isso não há
  campo de id na tela, ao contrário dos itens da campanha.
- **As marcas** (uma vez só, vale com NPC hostil, gasta a ação do turno) são caixas de marcar, no `dv-check-list` que já existe.
  O teste liga ao escolher a habilidade; a dificuldade e a fala de falha só aparecem com ele ligado.
- **O gatilho "alguém falar com um NPC"** entrou no menu do "quando": NPC, assunto (só depois de escolher o NPC, e só os dele) e
  resultado do teste. Trocar o NPC esquece o assunto, que era de outro. Remover um assunto que uma regra cita deixa o erro do
  servidor na regra, como acontece com os outros itens. O resultado do teste só é oferecido para um assunto com teste (ou
  sem assunto escolhido); trocar para um assunto sem teste esquece o resultado.

## Construção (fatias)

Uma por vez, teste primeiro, `scripts/check` verde.

0. **Este desenho e a autorização.**
1. **Dados.** `talk` no NPC, tópicos, gatilho `talk` e sua frase, validação de integridade, contrato e tipos TS.
2. **Motor e comando `falar`**, só com as falas do autor: teste do tópico, evento, regras, CLI.
3. **Mesa e narração.** Tipo `talk` na política, evento no feed, prosa, rota do histórico e uma campanha de exemplo com um NPC.
4. **LLM.** `POST /tables/{id}/talk`, as duas chamadas, vaga própria, revalidação, fallback sem LLM e o copiloto.
5. **Interface do jogador.** A folha "Conversar" e o histórico no Livro.
6. **Editor.** A seção "Conversa" e o gatilho no editor de regras.
7. **Fecho.** Testes ponta a ponta e a documentação de referência (`motor.md`, `llm.md`, `api-http.md`, `narracao.md`).

## Fora desta etapa

Sussurro (conversa só entre um jogador e o NPC), resumo automático de conversas longas, NPC que puxa conversa sozinho, conversa
entre NPCs, custo de turno por tópico e o diálogo por texto livre solto no `/say`. Cada um é decisão própria, com aval do dono.

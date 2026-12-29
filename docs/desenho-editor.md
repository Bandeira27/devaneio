# Desenho: editor de campanhas

Quinto passo do [rumo de extensibilidade](rumo-extensibilidade.md), liberado pelo dono em 2026-11-17 (regra 9 do
`AGENTS.md`) e implementado em quatro partes (API, base, marcos e fatos, prévia). O autor típico não é técnico e, antes dele, só criava campanha editando JSON, que só é validado quando uma mesa a
carrega. O editor deixa criar e ajustar a campanha por formulários, com a validação em português ao vivo, os avisos de
autoria e uma prévia do que o jogador e o LLM veem. Um formato só: o editor lê e escreve os mesmos `campaigns/*.json`.

## Decisões

- **Sempre ligado, só da própria máquina.** Sem login: a defesa é o lugar, conferida em cada pedido (rule 05, item 25):
  conexão de loopback, sem cabeçalho de proxy, `Host` local e `Origin` próprio. Vale mesmo com o servidor aberto à rede
  (`--host 0.0.0.0`): os jogadores entram pelo convite, o anfitrião edita por `localhost`, no mesmo servidor. De fora,
  `/editor/*` é `404`. `--sem-editor` desliga (era `--editor` que ligava; a flag deixou de existir em 2026-11-19, quando o
  editor, centro do produto, deixou de ficar escondido). **Proxy ou túnel na frente do servidor** fazem todo pedido parecer local e a guarda não os cobre
  de todo (um `nginx` local não manda cabeçalho de encaminhamento): quem expõe o servidor assim usa `--sem-editor`.
  Abrir pelo endereço da rede (`192.168.x.x`) não vale como "a
  própria máquina": para editar, abra por `localhost`.
- **Os amigos não criam campanhas (decisão do dono, 2026-12-14, #86).** O editor segue só do dono do servidor, mesmo com
  contas: uma campanha de outra pessoa é texto que chega ao LLM do anfitrião (injeção de prompt, segredos com
  `--segredos-no-llm`) e o catálogo, uma pasta de arquivos, não tem dono nem `id` por conta. A tela inicial diz isso ao
  convidado em vez de esconder o editor sem explicação. Abrir o editor a outras contas fica para uma história própria,
  com desenho antes (autor autorizado pelo dono, campanhas privadas à conta, limites de número e de tamanho) e revisão
  de segurança; só vale quando houver uso real na web.
- **Abrir sem argumentos.** `./devaneio` (ou `devaneio` / `python -m devaneio.server`), dentro do projeto, usa `campaigns/`, `mesas/` e o build do app
  (se existir) e abre o navegador em `localhost`; `--sem-navegador` não abre.
- **Nova campanha ou cópia.** As mesas guardam o caminho da campanha e a relêem ao carregar, então o editor nunca
  sobrescreve uma campanha que já tem mesa (`409`, "finalize uma cópia"). Campanha sem mesa pode ser finalizada de novo.
- **Campanha travada: faixa de estado, não aviso** (2026-12-01, rule 13). Com mesa ativa, o Roteiro mostra, junto ao
  título, o selo "Só leitura", uma frase com a contagem ("4 mesas usam esta campanha, por isso ela não pode mais
  mudar.") e duas ações em ordem fixa: **"Editar uma cópia"** (destaque, o caminho principal) e **"Ver as 4 mesas"**
  (leva à página Mesas). É estado permanente, então é texto junto do que explica (pergunta 5), de tamanho fixo: não lista
  mesas. Descartado: `dv-notice` warn de uma linha (continua sendo aviso para um estado que aparece em toda visita, e é
  ignorado); a lista de mesas dentro do aviso (cresce com os dados, e as ações ora ao lado ora abaixo do texto). Arquivar,
  abrir e assumir como anfitrião vivem só na página Mesas; o Roteiro relê se a campanha está travada ao abrir. "Editar
  uma cópia" não grava nada: a campanha aberta vira nova na mesma tela (id `-copia`, título "(cópia)") e só "Finalizar
  campanha" a grava. Com a campanha travada, o motivo do "Finalizar" bloqueado diz só a saída ("Edite uma cópia para poder
  finalizar."), e nenhum selo de situação aparece.
- **Escopo completo** da campanha: título e premissa, locais, NPCs, facções, marcos e fatos, com as condições (`at_location`,
  `npc_down`, `npc_hostile`, `beat_active`, `beat_done`, `beat_failed`, `fact_revealed`, `turn_at_least`, `check_passed`,
  `carries_item`, recurso e atributo) escolhidas em listas guiadas. O marco escolhe o ponto e o "não" numa lacuna só; recurso e
  atributo são a mesma linha, e o atributo de um NPC aparece com o motivo de não valer; os itens são os do sistema e os do kit
  inicial, com a origem (#188).
- **O servidor valida; o app só mostra.** `POST /editor/validate` devolve os erros em português (estrutura traduzida,
  integridade, cruzamento com o sistema e a narração) e os avisos de autoria (`game/authoring.check_content`). Só se grava
  sem erro.
- **Prévia.** A campanha como o jogador a vê (`CampaignView`) e o que o LLM recebe, sem e com segredos, mais o tamanho do
  contexto do copiloto frente ao teto. Não grava nada.
- Nenhuma dependência nova e nenhum código do autor é executado: o editor só escreve JSON.

O servidor só faz I/O: a conferência da campanha (`game.check_campaign_data`) e a prévia (`game.preview_contexts`) vivem em
`game`, e `server/editor.py` as traduz para os modelos da API.

## API (`server/editor.py`)

| Rota                                                                          | Faz                                                                                                                                      |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /editor/campaigns`                                                       | `[{id, title, writable, version}]`; `writable` = nenhuma mesa usa o arquivo; `version` muda a cada vez que ela é finalizada              |
| `GET /editor/campaigns/{id}`                                                  | a `Campaign` inteira                                                                                                                     |
| `POST /editor/validate` `{campaign}`                                          | `{ok, errors: [{path, message}], findings: [{level, text}]}`                                                                             |
| `POST /editor/campaigns` `{campaign, draft}`                                  | cria (`409` se o id existe) e apaga o rascunho `draft`; `201 {id, title, writable, version}`                                             |
| `PUT /editor/campaigns/{id}` `{campaign, base_version, draft, replace_newer}` | regrava e apaga o rascunho `draft` (`409` com mesa, `campaign_overtaken` se ela mudou depois de `base_version`; o id não muda)           |
| `GET /editor/systems` e `/editor/systems/{id}`                                | os sistemas de regras disponíveis e o `RulesView` (habilidades e dificuldades)                                                           |
| `POST /editor/preview` `{campaign}`                                           | `{player, llm, llm_secrets, copilot_chars, copilot_limit}`                                                                               |
| `POST /editor/npc-life` `{campaign, attributes, resources}`                   | `{max_hp}`: a vida que a fórmula do sistema dá a um NPC com esses atributos e recursos (`null` se a fórmula sorteia); não grava          |
| `POST /editor/rule-trial` `{campaign, rule_id, adjust, seed}`                 | `{trigger, knobs, event, problem, outcome}`: testa uma regra numa situação de exemplo (ver "Testar uma regra"); não grava                |
| `GET /editor/drafts`                                                          | os rascunhos, o mais recente primeiro: `[{id, campaign_id, base_version, title, errors, state, revision, updated_at}]` (ver "Rascunhos") |
| `POST /editor/drafts` `{campaign, campaign_id, base_version}`                 | começa um rascunho; aceita campanha com erros. `409 draft_exists` ou `draft_limit`                                                       |
| `GET /editor/drafts/{id}`                                                     | `{draft, campaign}`: o rascunho inteiro, como foi salvo                                                                                  |
| `PUT /editor/drafts/{id}` `{campaign, revision}`                              | salva por cima; `409 draft_changed` se outra aba salvou no meio                                                                          |
| `DELETE /editor/drafts/{id}?revision=`                                        | apaga de vez                                                                                                                             |
| `POST /editor/generate` `{idea}`                                              | `{campaign, report, repaired}`: rascunho feito pelo LLM (ver "Gerar campanha por texto"); não grava                                      |
| `GET /editor/campaigns/{id}/tables`                                           | `[{table_id, phase, host_name, players, updated_at}]`: as mesas que usam a campanha, sem segredo                                         |
| `DELETE /editor/tables/{id}`                                                  | **arquiva** a mesa: sai do jogo, da lista e da trava da campanha, e acorda quem espera (`{table_id}`)                                    |
| `GET /editor/campaigns/{id}/archived-tables`                                  | `[{table_id, phase, host_name, players, updated_at, archived_at}]`: as arquivadas, a mais recente primeiro                               |
| `POST /editor/archived-tables/{id}/restore`                                   | traz a mesa de volta (mesmos tokens e convite); `409` se a campanha mudou ou o servidor está cheio                                       |
| `GET /editor/archived-tables/{id}/log`                                        | o histórico: `{table_id, turn, events: [{index, turn, kind, text}]}`, sem `data`                                                         |
| `DELETE /editor/archived-tables/{id}`                                         | apaga de vez uma mesa **arquivada** (`404` se está ativa); não tem volta                                                                 |
| `POST /editor/tables/{id}/host-access`                                        | reemite o acesso do anfitrião: `{table_id, player_id, token, invite_code}`                                                               |

O `path` de um erro é o do campo (`locations.2.name`) ou, para os erros de integridade de uma regra da campanha, o da regra
(`rules.N`) ou o de um efeito dela (`rules.N.do.M` ou `rules.N.otherwise.M`; no ramo de um teste, `rules.N.do.M.on_fail.K`), posições de 0; nos outros erros de integridade ele vem vazio ("a
campanha toda"). `kind` diz o tipo (`general`, `rule_cycle` com as regras da roda em `rules`, `rule_ack_stale` com a regra
que guarda a confirmação velha) e `detail` é a frase sem o começo que diz onde. `about` (em erros e avisos) lista os itens de que a frase
fala (`beat`, `fact`, `npc`, `resource`, `rule`, com o id), para o editor mostrá-la junto de cada um. O app acha regra,
efeito, ciclo e item por esses campos, sem ler a frase. A ligação frase→item vive num lugar só, `game/subjects.py`, com
os testes de `test_subjects.py`; frase nova que fale de um item entra ali.

Com `--sem-editor`, ou de fora da máquina do servidor, tudo isso é `404`. O corpo vai até 512 KiB. O catálogo passa a ver a campanha salva sem reiniciar.

## A tela: Mundo e Lógica (#169, 2026-12-24)

O editor é uma tela só, com duas abas: **Mundo** (escrever e ligar: campanha, locais, NPCs, facções, marcos, fatos e
crônica) e **Lógica** (regras, ações, recursos e ficha). Antes eram 12 seções na barra lateral, quase uma por lista do
JSON, e criar uma cena obrigava a trocar de seção várias vezes, porque os seletores só listavam o que já existia.

- **Índice, ficha e ligações.** O índice (`dv-editor-index`) mostra a campanha em grupos que recolhem, com busca na
  campanha inteira; a página do item (`dv-item-page`) traz a ficha e, ao lado, o que se liga a ele (`dv-item-links`),
  com criar já ligado e ligar o que existe. Em tela estreita, uma coluna por vez.
- **O item aberto mora no endereço, pela posição** (`roteiro/npcs/2`), como as regras já faziam. O id não serve: ele
  acompanha o nome enquanto se digita. `roteiro/npcs` é a página do grupo e `roteiro`, a própria campanha.
- **`EditorDesk`** lê o que está aberto e é por onde se cria, move, remove e desfaz, para endereço e foco andarem com a
  campanha; o `EditorStore` não conhece rotas. Os tipos de item, com caminho e textos, estão em `editor-sections.ts`.
- **Ligar é um "+" por grupo**: o campo (`dv-suggest`) acha um item que existe ou cria um com o nome escrito, já ligado. O grupo mostra a
  contagem e os cinco primeiros; inteiro, rola dentro de um teto, para o painel não crescer com a campanha.
- **Desligar** é o × de cada linha das ligações, com desfazer: tira a ligação e deixa os dois itens. Um caminho sai na ida e
  na volta, como foi ligado. "Citado em" não se desliga dali: é uma condição ou uma regra.
- **Criar não tira da ficha.** `dv-item-pick` é o seletor com "+ Criar"; o item nasce com o nome dado e já escolhido.
- **"Avançado"** guarda o menos usado (disposição, arma, vida, recursos do NPC; caminhos de um sentido só) e abre sozinho
  se há erro dentro.
- **Só leitura** desabilita os campos e esconde criar; as ligações continuam navegáveis.
- **As ligações** (`shared/game/links.ts`) acham quem cita um item pelo mesmo percurso do renomear, então as duas coisas
  não discordam.

Descartado (rule 13): manter as seções na barra lateral com um "criar" em cada seletor (não dá visão do que se liga a
quê); documento contínuo (ruim de achar coisa em campanha grande); o mapa como tela principal (o pior no celular; entra
como vista do Mundo na #171).

## O mapa (#171, 2026-12-24)

Lista e Mapa são duas vistas do mesmo item do Mundo. O mapa toma o lugar do índice e a ficha fica ao lado; em tela estreita, embaixo.
A vista não vai ao endereço: recarregar volta à lista.

- **A posição é calculada, não gravada** (`shared/game/world-map.ts`, funções puras). A coluna de um local é a distância até o
  começo da campanha; a de um marco, a ordem na trama. Cada coluna se reordena pela média dos vizinhos, e a mesma campanha dá sempre
  o mesmo desenho. Uma linha que pula colunas reserva lugar entre os cartões do meio. O que não se alcança vai para a faixa "Sem caminho até aqui".
- **Duas camadas:** os locais, com quem está neles e a seta nos caminhos só de ida, e a trama, com os fatos que os marcos revelam
  tracejados. A camada segue o item aberto.
- **O mapa se arruma sozinho** a cada ligação: os cartões deslizam até o lugar novo, e o item aberto segue à vista.
- **Liga-se com "Ligar" e um clique em cada cartão:** dois locais, ida e volta, ou um marco depois do outro. O item aberto já conta
  como o primeiro. Fora disso, clicar abre. Só os destinos que `canLink` aceita ficam acesos, e um marco nunca fecha uma roda. Esc ou
  "Cancelar" desiste, e toda ligação feita ali oferece desfazer. O "+" das ligações faz o mesmo.
- **O quadro rola para os lados** em campanha grande (com 60 locais, umas cinco telas). O dono viu com 30 e 60 e aceitou.

Descartado: ligar arrastando e manter os cartões no lugar com um botão "Organizar" (foram feitos e saíram a pedido do dono, para descomplicar); gravar a posição dos cartões na campanha (mais um dado para manter), aproximar e afastar (os nomes somem) e ligar marco a
fato no mapa (é uma condição, e se escreve no roteiro do fato).

## Texto de apoio (2026-12-24)

O editor chegou a ter 21 textos de apoio numa ficha só. Vale uma regra para todos eles:

- **Fica à vista** o que muda uma decisão, curto: quem lê aquele campo, o que acontece se ficar vazio, um exemplo.
- **Vai para o "?"** (`dv-help`) o que ensina a usar: as teclas do roteiro, o que é uma quantia, o que cada atributo move.
- **Sai** o que repete o rótulo ou diz que não há nada a dizer ("Opcional.", "o sistema não tem regras").

O identificador e o que quase ninguém muda moram em "Mais opções", no fim da ficha; fechada, ela diz o que tem dentro. A frase
do servidor aparece nas listas de Regras e Ações e na Prévia, não na ficha: ali o próprio roteiro já se lê como frase.

## O roteiro: regras, ações e condições (#170, 2026-12-24)

A regra, a ação e as condições de marcos, fatos e assuntos se montam no mesmo componente, `dv-script`: linhas numeradas com
recuo, que se leem como código ("quando", "se", "então"; numa ação, "se passar" e "se falhar"). Vale para as partes 3, 7 e 8
abaixo, que contam a versão por lacunas soltas que ele substituiu.

- **As partes marcadas** de cada linha continuam sendo as lacunas (`dv-blank`), que só oferecem o que vale ali. **Uma linha
  nova se escreve**: "bram caido" ou "dano 1d4" já trazem a linha pronta, e o que existe mas não cabe ali aparece com o motivo.
- **O número é o cabo da linha.** Nele, Enter escreve embaixo, Backspace apaga, Alt com as setas move e as setas andam;
  tocar mostra os mesmos comandos em botões. Ctrl+Z desfaz, só as linhas e só o que se fez naquele roteiro.
- **O × apaga a linha** e "+ condição" e "+ efeito" são botões, sempre à vista: quem não conhece as teclas não precisa delas.
- **Uma regra também testa e tem "senão"** (#189). O teste usa as mesmas linhas do das ações, mais quem testa; nos ramos, o alvo se
  chama "quem testou". O "+ senão" é um convite no fim, só em regra com condição, e some com o último efeito dele: regra simples
  continua curta. Nos ramos não cabe outro teste, e a busca diz por quê.
- **Uma quantia rola dados.** Entrar no campo mostra `1d4`, `1d6`... e os nomes que entram em contas; outro (`3d8`, `1d6 + Força`) se escreve. O campo mostra e aceita o nome do atributo e guarda a sigla (`shared/game/formula-names.ts`), e ao lado diz quanto aquilo dá ("de 1 a 5, conforme a ficha").
- **Conferir espera a pessoa parar.** Cada conferência leva a campanha inteira ao servidor, então ela sai 1,5 s depois da última
  letra, ou na hora ao sair do campo ou clicar; uma edição nova cancela a que estava em curso.
- **Conferir não move a página.** Enquanto o servidor confere, o que está à vista fica como estava.
- **`shared/game/script.ts`** transforma a regra, a ação ou a lista em linhas e as muda, em funções puras. A chave de uma linha é a
  lista em que ela mora e a posição (`when.1.0`): uma linha que tem outras dentro só precisa dizer quais são as listas dela, e é
  assim que laços caberiam (#174). Cada linha sabe o caminho com que o servidor a chama, e o erro dele aparece nela.
  `script-suggest.ts` são as sugestões.
- **Regra, ação, recurso e campo da ficha têm página de item**, como no Mundo (`regras/2`, `recursos/0`). As páginas de Regras e
  de Ações listam cada uma com a frase do servidor; nas Regras, também na ordem em que valem. Ao lado do recurso está o que
  ele faz (`dv-resource-use`); ao lado do campo, como o jogador o vê.

Descartado pelo dono, depois de prototipar (#176): blocos de encaixar e a frase com lacunas de antes. Ainda não dá para criar de
dentro do roteiro o NPC ou local que falta: a sugestão diz que não há.

## Testar uma regra (`POST /editor/rule-trial`, #172, 2026-12-29)

O mestre testa uma regra sem abrir uma mesa. O código está em `game/rule_trial/`; o servidor só valida a campanha e
devolve o resultado, sem gravar.

- **O motor de verdade.** O teste chama o mesmo `settle_state` da mesa: todas as regras rodam, com os marcos e fatos. O
  motor só ganhou um rastro opcional (`trace`), que diz o que cada regra que ouviu o evento fez; a mesa não o pede.
- **A situação parte do começo da campanha**, com um personagem de exemplo sozinho, de atributos padrão. O evento do
  gatilho acontece por uma ação do motor. Teste e conversa entram prontos no log, sem rolar, porque o gatilho já diz se
  passou.
- **O servidor diz o que ajustar (`knobs`).** Cada condição da regra vira um ajuste com nome, limites e valor; a tela não
  conhece as regras do jogo. O valor é o que a regra vê, **depois** do evento: em "quando o Estresse subir", é o Estresse
  já subido. O pedido leva só o que a pessoa mudou, e um ajuste que já não serve é ignorado, não recusado.
- **O evento traz o que ele pressupõe.** Um marco que exige outro o encontra concluído; numa conversa, o NPC não está hostil
  e as condições do assunto também viram ajustes.
- **Evento impossível não é erro.** Se nenhum caminho leva ao local, ou se o NPC da conversa caiu, `problem` explica. Costuma
  ser um engano na campanha que a pessoa quer descobrir.
- **O resultado separa a autoria:** o que a regra mudou, o que as outras mudaram (`others`, que traz também a própria regra
  quando ela roda de novo com outra pessoa) e o que a história fez depois (`story`).
- **Na tela** (`components/rule-trial/`): uma parte que abre embaixo do roteiro. Uma folha cobriria a regra que se está
  acertando, e a Prévia tiraria a pessoa dela. O resultado se refaz a cada ajuste, sem botão "Testar", e só depois de a
  campanha ser conferida. Funciona também em "Só leitura": a trava de cada página de item é a da própria ficha.
- **Fica de fora:** vários personagens, os ataques dos NPCs hostis ao fim do turno e uma sequência de eventos.
- **Custo:** centenas de regras e NPCs levam uma fração de segundo. Só marcos em cadeia que se concluem sozinhos pesam (300
  levam perto de 2 s), porque cada avanço copia o estado, como na mesa.

## Rascunhos (`/editor/drafts`, #199, 2026-12-29)

O mestre salva o que está escrevendo, mesmo com erros, e finaliza quando estiver pronto. O código está em `server/drafts.py`.

- **No banco, não na pasta de campanhas.** Um rascunho nunca chega ao catálogo nem às mesas. O servidor guarda o JSON como a
  tela o mandou e só o confere ao finalizar.
- **Um rascunho por campanha; de campanhas novas, vários**, até 50 no total. Continuar abre direto, sem pergunta.
- **Finalizar apaga o rascunho.** `POST` e `PUT /editor/campaigns` recebem `draft` (`id` e `revision`). A campanha é gravada
  primeiro: se o banco falhar na hora de apagar, sobra um rascunho na lista, nunca uma campanha perdida. Um salvamento mais
  novo, de outra aba, também não é apagado.
- **Substituir uma versão mais nova pede confirmação.** A tela manda a `base_version` de que partiu, a impressão digital do
  arquivo; se a campanha foi finalizada de novo depois, `409 campaign_overtaken` até vir `replace_newer`. A conferência não depende
  de o rascunho ainda existir: a segunda aba a finalizar também é avisada. Na lista, o estado é `overtaken`. Não há junção de
  versões.
- **Campanha que ganhou mesa** (`locked`): o rascunho continua, mas só vira uma cópia. Salvo com outro identificador, ele deixa de
  ser dela e passa a ser o de uma campanha nova.
- **Duas abas:** cada salvamento leva a `revision` que a aba conhece. A aba atrasada recebe `409` em vez de apagar o que a outra
  salvou. Repetir um salvamento cuja resposta se perdeu não conta como outra aba: a tela
  escolhe o id do rascunho novo e, num `409`, confere antes se o que está guardado é o que ela mesma mandou. Apagar um rascunho
  que ficou sem uso também leva a revisão.
- **Na tela.** O editor tem "Salvar rascunho" e "Finalizar campanha"; em tela estreita, um botão "Salvar" que abre uma folha com
  os dois (`components/save-actions/`). O rascunho também se salva sozinho 2 segundos depois da última mudança, e ao sair da
  página (`editor-autosave.ts`): só se pergunta algo se não deu para salvar. Os salvamentos nunca se cruzam. Se outra aba salvou
  no meio, a pessoa escolhe qual versão fica.
- **Uma tela só deles** (`/rascunhos`, `features/drafts/`), com Continuar e Apagar; só apagar pede confirmação. O item "Rascunhos",
  na barra lateral, leva a ela de qualquer lugar e diz quantos há (`core/catalog/draft-catalog.ts` é o que a tela, a barra e o editor
  compartilham). Descartado: uma lista dentro da tela inicial, que empurrava as campanhas e fazia o item do menu abrir a mesma tela.
- **"Finalizar", não "gravar".** A tela usa uma palavra para cada coisa: salvar é o rascunho, finalizar é a campanha que as
  mesas jogam. A API manteve os nomes dela.
- **Recarregar volta ao mesmo rascunho.** Uma campanha nova não tem endereço próprio, então o dela passa a dizer o rascunho aberto
  (`/c/nova/roteiro?rascunho=<id>`, em `draft-address.ts`). "Nova campanha" continua abrindo em branco.
- **Descartado:** guardar no navegador (some ao limpar os dados ou trocar de navegador) e gravar arquivos `.rascunho` na pasta
  de campanhas (o catálogo e as cópias da pasta teriam de aprender a ignorá-los).

## Partes

As partes abaixo contam como o editor foi construído; onde falam de seção na barra lateral, vale a tela acima.

1. **API** (este desenho e o `server/editor.py`).
2. **App, base** (feito): lista, nova e copiar; visão geral, locais, NPCs e facções; validação ao vivo e gravar; ids que
   acompanham o nome e atualizam as referências quando renomeados; remover pede confirmação e solta o que apontava para o
   item. O app vive em `features/editor/`; os componentes novos são `dv-select` e `dv-list-editor`, e a folha de confirmar
   subiu para `shared/ui` (`dv-confirm-sheet`). O servidor é quem valida; o app só mostra.
3. **App, marcos e fatos** (feito; a seção **Crônica**, páginas públicas da história do mundo, veio depois, com o Livro: [`desenho-livro.md`](desenho-livro.md)): marcos com requisitos e condições de começar e de terminar; fatos com o assunto
   (local, NPC, facção ou marco) e as condições de revelar. As condições se montam no mesmo roteiro das regras, sem "essa pessoa" e sem o próprio marco entre os
   marcos; todas as condições da lista de fora precisam valer, e lista vazia quer dizer "só o anfitrião conclui" (e, para começar, "junto com a partida" ou "depois" dos marcos exigidos). Os
   erros de integridade e os avisos de autoria que o servidor devolve em frases (`marco 'x', ...`) aparecem dentro do
   item.
4. **Prévia** (feito): a aba mostra o que o jogador vê no começo da partida (`CampaignView`), o contexto que o mestre de IA
   recebe só com o público e o que recebe com `--segredos-no-llm`, e o tamanho do contexto do copiloto frente ao teto
   ("cabe com folga", "perto do limite" a partir de 80%, "passa do limite"). Vem sozinha quando a campanha não tem erros,
   ao abrir e a cada mudança: só esta tela muda a campanha, então ela sabe quando pedir, sem websocket nem consulta periódica. Tudo é texto.
5. **Recursos** (feito, fatia 6a do [épico](epico-editor.md)): a seção lista os recursos da campanha (os do sistema
   aparecem numa frase, só para ler) com nome, para que serve, mínimo, máximo, "começa em" e quem vê, uma frase de como
   fica e onde é usado. O nome nas fórmulas (`ESTRESSE`) acompanha o nome até o autor o escrever em "Avançado"; trocá-lo
   leva junto condições, regras, fórmulas e valores iniciais dos NPCs (`shared/game/references.ts`, que também faz o
   renomear de locais, NPCs, marcos e fatos chegar às regras), e nas mesas em andamento o recurso volta ao valor
   inicial. Remover tira os valores iniciais dos NPCs e deixa condições e regras com o erro do servidor. A ficha do NPC
   ganhou o valor inicial de cada recurso (vazio é o padrão).
6. **Ficha do personagem** (feito, fatia 3 do [desenho do personagem](desenho-personagem.md)): a seção **Ficha**, no menu
   Mecânica, tem dois blocos. **Campos**: cada um com nome (e id em "Avançado", que acompanha o nome), dica para o jogador,
   tipo (texto curto, texto longo ou escolha), tamanho máximo (só em texto; vazio vale o teto do tipo), opções (só em
   escolha, uma por linha) e quem lê o valor. Trocar o tipo larga o que o tipo novo não usa e corta o tamanho no teto dele
   (`withSheetKind`). **Kit inicial**: os itens com que todo personagem nasce, um por linha, com um botão por arma do
   sistema escolhido, porque a arma só vale pelo id. O servidor avisa quando um item tem o nome de uma arma e não o id.
7. **Regras** (feito, fatia 6b do [épico](epico-editor.md)): a seção lista as regras da campanha na ordem do motor, com a
   frase que o servidor diz na conferência (`ValidationReport.rules`, as do sistema só contadas numa frase), ↑ ↓ e
   "Editar". A regra se edita direto na campanha, em `roteiro/regras/<posição>`, como uma frase com lacunas
   (`dv-blank`, `dv-blank-field`): "quando" com os filtros do gatilho, "se" (todas precisam valer; um "não" simples fica
   na linha) e "então". As lacunas só oferecem o que vale ali
   (`shared/game/rule-edit.ts`: "essa pessoa" só em gatilho que afeta alguém, recurso escondido desabilitado, humor só de
   NPC, item só de personagem) e marcam o que ficou para trás quando o gatilho muda. O erro do servidor sobre o
   quanto de um efeito fica no próprio campo. Um ciclo (`ValidationReport.cycles`) pede a confirmação e o motivo, que
   vão para `cycle_ack`. Toda regra tem pelo menos um efeito; remover tem desfazer. O "Usado em" dos recursos leva à
   regra.
8. **Grupos de condições** (feito, fatia 6c): o "se" das regras e as condições de marcos e fatos são a mesma árvore
   (`shared/game/condition-tree.ts`). Um grupo é uma cabeça
   "[ao menos uma destas ▾] valer:" com as condições recuadas dentro; os modos "ao menos uma", "todas", "nenhuma" e
   "nem todas" são `any`, `all`, `not(any)` e `not(all)`. A tela monta até dois níveis; um grupo mais fundo, vindo do
   arquivo, só se lê, dizendo quantas condições tem. O grupo nasce com uma condição e a última dele não sai (o servidor
   recusa grupo vazio): apaga-se o grupo, com desfazer, como uma combinação que a tela não monta.
   O número de cada linha diz ao leitor de tela em qual ela está dentro.

## Alternativa futura: dois listeners

A guarda atual confere a origem de cada pedido, e um proxy ou túnel local a engana (ver Decisões). Se o Devaneio um dia
for exposto na internet de verdade, a separação mais forte é o servidor, no mesmo processo Python, escutar em **duas
portas**: a pública, onde as rotas `/editor/*` não existem, e uma só em `127.0.0.1`, onde o editor vive. Quem garante a
separação passa a ser o sistema operacional, não a conferência de endereço e cabeçalho. Foi descartada por ora porque:

- o anfitrião passaria a usar duas portas, e o link de convite, montado a partir do endereço que o navegador mostra,
  sairia errado quando gerado pela porta local (o servidor precisaria informar o endereço público);
- a guarda por pedido já cobre o uso real (rede de casa, acesso por `localhost`) e `--sem-editor` cobre o resto;
- sem programa externo (Node, `nginx`) e sem dependência nova, a instalação continua a mais simples possível.

## Gerar campanha por texto (`POST /editor/generate`, #50)

O mestre cola uma ideia (até 4000 caracteres) e o LLM da máquina monta um **rascunho**; o editor o abre e o mestre o grava,
se quiser. O texto vai para o servidor do LLM configurado: a tela avisa antes.

- **Uma chamada e um reparo** (`game/campaign_draft.py`). O modelo recebe o formato compacto (`llm/campaign_draft.py`) e
  responde um JSON; o servidor o completa e o passa pela mesma conferência do editor (`check_campaign_data`). Se há erro,
  a resposta e os problemas, em português, voltam ao modelo **uma vez**. Falhou de novo: `422 draft_invalid`, com o que
  faltou na mensagem. Falha do servidor de LLM não se repete (`502 llm_unavailable`); sem LLM, `409 llm_disabled`.
- **O modelo só propõe história.** Locais, facções, NPCs, marcos e fatos, com uma lista de chaves por item e quatro tipos
  de condição (`at_location`, `beat_done`, `npc_down`, `turn_at_least`). Versão, sistema de regras (`default`) e `id`
  (do título) são do servidor; `rules` fica vazio e conversas, armas e kit ficam para o autor no editor. Chave fora da
  lista é descartada, não confiada.
- **Segredo por construção, não por prompt.** O pedido manda pôr segredo em `private_notes` ou em fatos (que começam
  privados); o editor mostra os avisos de autoria de sempre sobre o que o jogador lê.
- **Uma geração por vez** (`409 draft_busy`): cada uma é uma chamada longa. O tempo limite é o do LLM configurado
  (`timeout`); modelos lentos pedem 90 a 120 s.
- Fora da própria máquina é `404`, como o resto de `/editor/*`.

### Na tela (app)

Só numa campanha **nova em branco** (nem cópia, nem campanha gravada), o roteiro abre com o cartão "Começar de um texto" (o
app pergunta `GET /editor/settings/llm`; se não souber, o cartão não aparece). Sem mestre de IA o cartão explica o motivo
e leva à Configuração, em vez de sumir. O estado vive em `features/editor/editor-draft.ts`, vizinho do `EditorStore`.

1. **Gerar com a IA** (`dv-draft-text`): o aviso diz para onde o texto vai (o endereço do LLM configurado) e que segredos
   escritos ali também vão; contador de 4.000 caracteres (o limite do servidor). Gerar trava o texto, mantém-no à vista e
   oferece **Cancelar**, que desinscreve o pedido: o servidor termina a geração sozinho, e outra tentativa antes disso
   recebe `draft_busy`.
2. **Falha**: o erro vem em português e o texto continua. `draft_invalid` lista os problemas que o servidor devolveu.
   O erro lista no máximo cinco problemas (o resto vira "E mais N problemas"). Sair da tela no meio da geração solta o
   pedido.
3. **Rascunho aberto no roteiro**: é uma campanha nova, que se salva como rascunho como qualquer outra; o
   aviso diz o que veio (locais, conexões, NPCs...) e que os segredos foram para as notas privadas e para fatos ocultos.
   **Voltar ao texto** pede confirmação, descarta o rascunho e devolve o texto escrito.

**Padrão escolhido (rule 13):** tela própria no lugar do roteiro, não folha (sheet): a espera pode passar de um minuto, o
texto é longo e precisa ficar à vista, e a folha esconderia o roteiro que o rascunho vai preencher. **Foco:** ao entrar,
no campo do texto; ao gerar, em "Cancelar"; ao cancelar ou falhar, de volta no campo; ao voltar ao roteiro, no botão
"Gerar com a IA"; ao abrir o rascunho, no título do roteiro. A contagem de caracteres vai na dica do campo, e o aviso de
resumo diz que a contagem é a de quando o rascunho chegou (o autor edita depois).

## As mesas, vistas pelo servidor (`server/editor_tables.py`)

O servidor é a fonte da verdade de quais mesas existem; o navegador só guarda o token de quem entrou
(`localStorage`, por origem). Antes, a Visão Geral confiava no navegador e o editor no servidor, e as duas telas se
contradiziam (testar em dois navegadores deixava mesas que nenhum dos dois via, travando a campanha). Agora:

- **Listar** é uma consulta ao banco (`Storage.summaries`) que traz só a mesa em grupo (`meta`) das mesas da campanha, sem o estado
  nem carregar campanha ou regras. Expõe id, fase, nome do anfitrião, número de jogadores e a data da última gravação; nunca hash, convite nem notas.
- **Arquivar** marca a mesa (`archived_at`) sob o lock dela e acorda quem espera (`announce_change`); a volta do long-poll é `404`.
  A entrada em memória da mesa fica: quem espera compara a versão dela, e esquecê-la a faria voltar a zero. A mesa arquivada não
  conta no limite de mesas nem trava a campanha, mas o estado e o log ficam guardados.
- **Restaurar** limpa a marca, se há vaga entre as ativas (conferida na mesma transação) e a partida ainda abre contra a campanha de
  hoje; senão a mesa segue arquivada e a resposta é `409`. **Apagar de vez** só vale para a arquivada: arquivar é o jeito de
  encerrar, e o que some para sempre exige um segundo passo.
- **Histórico** devolve o log inteiro de uma arquivada (o anfitrião, dono da máquina, vê tudo), só texto: nem `data`, nem hash.
- **Assumir como anfitrião** troca o token e o convite do anfitrião (o servidor guarda só hash, então reemite).
  O token antigo deixa de valer, e os links de convite já enviados também. A resposta mostra os novos uma única vez.
- As três rotas ficam sob `/editor/*`: herdam o `404` fora da máquina, `Host` e `Origin`.
- No app, a faixa "Só leitura" do Roteiro (só a contagem), a Visão Geral e a página Mesas usam a lista do servidor; fora da máquina
  do servidor (`404`) caem de volta na lista do navegador.

**Limite conhecido:** o token de **jogador** continua só no navegador dele. Perdê-lo exige entrar de novo com o convite e
deixa o personagem antigo órfão. Um link de retorno por jogador, gerado pelo anfitrião, é a ideia para o futuro.

## Fora do editor

Editar pacotes de narração, importar anexos, versionar e migrar conteúdo, edição colaborativa e
desfazer além de descartar as alterações. Editar sistemas de regras entrou pelo [épico do editor](epico-editor.md).

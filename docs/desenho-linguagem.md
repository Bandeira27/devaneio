# Desenho: a linguagem de regras do autor (rascunho)

**Estado: rascunho para discussão.** Nada aqui está implementado nem autorizado além da conversa. Segue a decisão 1 do
[rumo de extensibilidade](rumo-extensibilidade.md): regras são dados, a extensão é uma linguagem **declarativa** nossa,
sem script livre e sem sandbox de código. Este texto detalha essa linguagem para o autor poder criar, por exemplo, um
atributo novo e dizer como ele se relaciona com o mundo.

## O que o autor ganha

Hoje o autor define atributos, habilidades e armas, mas o motor só conhece hp como recurso, quatro tipos de condição e
nenhum efeito além dos que o próprio motor dispara. Com a linguagem, ele passa a poder:

1. **Criar recursos**: estresse, mana, fé, moedas, o que a mesa quiser, cada um com mínimo, máximo e valor inicial.
2. **Escrever regras "quando... então..."**: ao entrar numa caverna, cada personagem ganha 1 de estresse; ao chegar a 10,
   o personagem perde a ação.
3. **Ligar o recurso ao resto**: usá-lo em fórmulas (`2d6 + FOR - ESTRESSE / 3`), em condições de marcos e de fatos, e
   mostrá-lo ou escondê-lo de quem não deve ver.

## Princípios

- **É dado.** Tudo é JSON, validado por JSON Schema em `contract/`. O arquivo é a única fonte da verdade, e o editor lê e
  escreve o mesmo arquivo.
- **Escrita por blocos, leitura em frases.** O editor monta a regra por escolhas guiadas (nada de digitar sintaxe), e uma
  função só transforma a mesma estrutura numa frase em português: "Quando o grupo entrar em Caverna, cada personagem
  ganha 1 de Estresse." A frase serve ao editor, à prévia e ao copiloto.
- **Termina sempre.** Não há laço, recursão nem função do usuário. O custo de uma regra é limitado por construção.
- **Determinístico e puro.** Efeito recebe estado e devolve estado novo mais `Event`. Aleatoriedade só pelo `Rng`.
- **Erros em português, na carga.** Referência a recurso que não existe, tipo errado e ciclo de regras aparecem ao
  validar, não no meio da partida.
- **O LLM não escreve regra.** Ele continua só propondo ações da lista permitida. Regras são do autor.

## As cinco peças

### 1. Recursos

```json
{
  "id": "STRESS",
  "name": "Estresse",
  "min": 0,
  "max": 10,
  "default": 0,
  "visible_to": "owner"
}
```

Um recurso é um número com limites que cada personagem (e cada NPC, se o autor quiser) carrega. O id é em maiúsculas,
como os atributos, e **divide o mesmo espaço de nomes** com eles: assim uma fórmula cita `FOR` ou `STRESS` do mesmo jeito.
`visible_to` diz quem vê o valor: `all`, `owner` (só o próprio jogador e o anfitrião) ou `host`.

Hoje nada confere colisão **entre** as listas (`validate_rules` só vê duplicata dentro de cada uma), então a carga passa a
recusar recurso com o mesmo id de um atributo. O padrão do id (`AttrId`) sobe para `schema/common.py`, porque o
`schema` precisa dele para citar recursos e não pode importá-lo de `rules`.

O estado ganha `resources: dict[id, int]` no personagem e no NPC. O hp continua campo próprio por ora (ver Decisões).

### 2. Expressões, um pouco maiores

A gramática atual (`+ - *`, dados, atributos, parênteses) cresce só no necessário, sempre devolvendo inteiro:

```
expr  := ... (o que já existe) ...
       | expr "/" expr                  divisão inteira, para baixo; divisor zero é erro de carga se constante
       | FUNC "(" expr ("," expr)* ")"  min, max, clamp
       | "if" cond "then" expr "else" expr
cond  := expr ("<" | "<=" | ">" | ">=" | "==") expr
```

Sem texto, sem lista, sem variável do usuário, sem laço. As funções são um conjunto fechado, escrito pelo projeto.

**Dado não vale em fórmula de condição:** condição só observa, nunca rola. A carga recusa `d6` ali. A profundidade
de aninhamento de uma expressão também tem teto.

### 3. Condições, abertas e combináveis

As cinco atuais continuam. Entram os comparadores sobre recursos e atributos, e três combinadores:

```json
{ "kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": 10 }
{ "kind": "any", "of": [ { "kind": "at_location", "location_id": "caverna" }, { "kind": "turn_at_least", "turn": 20 } ] }
```

`all` (o padrão de uma lista), `any` e `not`. As listas de hoje (`activate_when`, `complete_when`, `reveal_when`)
passam a aceitar as novas, sem mudar o que já está escrito.

**Duas uniões, não uma.** `who: "actor"` ("quem causou o evento") só faz sentido numa regra, que tem evento de origem;
um marco ou um fato não tem. Por isso há `Condition` (marcos e fatos, sem `who: actor`, lê só o estado) e
`RuleCondition` (regras, com o evento de origem). A conferência recusa `actor` fora de regra, e o editor oferece só o
que vale em cada lugar.

**`holds` continua lendo só o estado.** O estado materializa todos os recursos na criação do personagem e do NPC, como
já faz com os atributos, então `resource_at_least` lê `state.resources` e a `RuleSystem` não entra em `holds`.

**Recursão é novidade.** `any`/`all`/`not` aninham, e três coisas dependem disso: as varreduras que hoje assumem lista
plana (`_condition_errors` em `schema/campaign_validation.py` e `conditions_of` em `game/authoring.py`) passam a
descer, senão uma referência errada dentro de um `any` escapa da conferência; o aninhamento tem profundidade máxima,
como as expressões; e o gerador de tipos TypeScript precisava aguentar `$ref` recursivo. Aguenta: o teste da fatia 0
(`backend/tests/test_contract_typescript.py`) leva modelos no formato acima por `render`, json2ts e tsc, e prova que a
recursão compila e que `who: "actor"` fora de regra é erro de tipo também no TS. Duas consequências para a fatia 3: os
combinadores de cada união são classes próprias, com nomes distintos (o `of` aceita uniões diferentes, e nome repetido
faria o Pydantic desambiguar os `$defs` com nomes ruins no TS); e o TS não ganha um alias nomeado para a união, que
aparece por extenso em cada campo.
Em `not`, avisos como o de `npc_down` perdem o sentido: ver a decisão 8.

### 4. Efeitos

Um efeito é uma **primitiva do motor** com argumentos, nunca código. Conjunto inicial, o mesmo que o motor já sabe fazer
mais os recursos:

| Efeito                                        | Faz                                                        |
| --------------------------------------------- | ---------------------------------------------------------- |
| `change_resource`                             | soma ou subtrai (por expressão) e respeita mínimo e máximo |
| `set_resource`                                | define o valor                                             |
| `damage`, `heal`                              | as primitivas de hp que já existem                         |
| `reveal_fact`                                 | revela um fato (o motor continua sendo quem decide)        |
| `activate_beat`, `complete_beat`, `fail_beat` | ativa, conclui ou faz falhar um marco                      |
| `change_disposition`                          | muda a disposição de um NPC                                |
| `give_item`, `take_item`                      | dá ou tira um item do inventário (ações novas na fatia 4)  |

O alvo é escolhido de uma lista fechada: `actor` (quem causou o evento), `each_character`, `npc` (com id) ou
`npcs_here`. Efeito novo exige código do projeto, revisado, como o rumo já prevê.

### 5. Regras: gatilho, condição e efeitos

```json
{
  "id": "medo-do-escuro",
  "name": "Medo do escuro",
  "on": { "event": "move", "to_location_id": "caverna" },
  "when": [],
  "do": [
    {
      "effect": "change_resource",
      "target": "each_character",
      "resource": "STRESS",
      "by": "1"
    }
  ]
}
```

`on` é um tipo de evento do log que o motor já gera (`move`, `check`, `damage`, `heal`, `beat_done`, `fact_revealed`,
`end_turn`...), com filtros simples por campo. `when` são condições (peça 3). `do` é a lista de efeitos, executada em
ordem. Uma regra também pode escutar `resource_changed`, e é assim que "ao chegar a 10" se escreve:

```json
{
  "id": "estafa",
  "on": { "event": "resource_changed", "resource": "STRESS" },
  "when": [
    {
      "kind": "resource_at_least",
      "who": "actor",
      "resource": "STRESS",
      "value": 10
    }
  ],
  "do": [
    {
      "effect": "change_resource",
      "target": "actor",
      "resource": "STRESS",
      "by": "-5"
    },
    { "effect": "damage", "target": "actor", "amount": "1d4" }
  ]
}
```

Desde a #189 (2026-12-24), `do` também aceita um **teste** com dois ramos, e a regra pode ter um **"senão"** (`otherwise`), para quando
as condições não valem. O formato e a semântica estão em [`sistema-de-regras.md`](sistema-de-regras.md). Continua sem laço: os ramos
não aceitam outro teste, o "senão" gasta a mesma vez da regra, e o teste entra no grafo de ciclos como causa do evento `check`.

## Garantias de segurança e de término

- **Sem laço.** Uma regra roda quando um evento acontece; os efeitos dela geram eventos, que podem disparar outras
  regras. Cada regra dispara **no máximo uma vez por evento de origem**. Não há limite de desenho para o número de
  regras, de efeitos ou de saltos: quem trata o risco é o editor (ver "Ciclos vistos na autoria"). Resta uma **trava de
  segurança do motor**, alta (100 disparos de regra ou 200 eventos gerados por ação, ver "Os números da trava"), que só existe para um servidor compartilhado nunca travar
  se algo escapar da análise. Ao estourar, o motor para, registra um evento `rule_limit` e o anfitrião vê o aviso.
  `rule_limit` é um `kind` do contrato, com chave no pacote de narração.
- **Ordem determinística.** As regras que casam com um evento são avaliadas na ordem da lista (sistema primeiro, depois
  campanha), e a cascata anda em largura. A mesma partida dá sempre o mesmo resultado.
- **Ciclos vistos na autoria, com tratativa obrigatória.** O validador monta o grafo "esta regra produz eventos que
  disparam aquela" e acusa o ciclo (`estafa` mexe em `STRESS`, que dispara `estafa`), com o caminho em português. O
  editor não deixa gravar até o autor tratar: ou muda a regra, ou **confirma que termina** e diz por quê (no exemplo,
  porque `estafa` baixa `STRESS` e a condição deixa de valer). A confirmação fica na própria regra (`cycle_ack`, um
  texto), o motor a ignora, e ela vale só para aquele ciclo: se a regra mudar e o ciclo for outro, volta a ser exigida.
- **Limites de tamanho** só onde o risco é de máquina, não de jogo: o tamanho do arquivo (como já se faz com os
  arquivos de sistema) e a profundidade de aninhamento de uma expressão ou condição, que protege o parser da recursão.
- **Pureza.** Cada efeito segue a regra 2: recebe estado, devolve estado novo e `Event`, sem mutar a entrada e sem I/O.
- **Nada do autor executa.** O interpretador é do projeto; o arquivo só descreve. Segue valendo a regra 05.

## Onde vive e quem executa

Revisado na revisão de arquitetura: cabe **sem mudar o contrato de camadas**.

- **Modelos** (`Resource`, `Rule`, gatilho, união de efeitos, condições novas) e o padrão de id `AttrId`: em `schema`,
  a camada mais baixa, porque a campanha também os usa. As fórmulas são `str` ali, e quem cita recurso guarda só o id.
- **Conferência de sintaxe e referências:** em `rules/validation.py` (o sistema) e na conferência cruzada
  `validate_campaign_against_rules` (a campanha contra o sistema, onde hoje já se confere `weapon_id` e atributos de
  NPC). Os ids da própria campanha (locais, NPCs, marcos) seguem em `schema/campaign_validation.py`. Os avisos de
  autoria ficam em `game/authoring.py`.
- **Um só percurso de fórmulas.** Os campos antigos validam a sintaxe no Pydantic e os novos, na carga: dois caminhos de
  erro para a mesma coisa. Para não virar isso, um único `iter_formulas(sistema, campanha)` percorre toda fórmula
  (regra, efeito, condição), e testes provam que a carga recusa fórmula inválida de cada tipo. Na fatia 1 ele existe
  como `iter_formulas(sistema)` em `rules/validation.py`, chamado por `validate_rules`: a campanha ainda não tem
  fórmula. O parâmetro `campanha` entra quando ela ganhar fórmulas (expressões em condições e regras, fatias 2 a 4).
- **Toda carga confere.** Um `load_campaign` sozinho não parseia fórmula; todo caminho de carga em `game/` roda a
  conferência cruzada, e o motor converte `ExpressionError` em `EngineError`, para o erro nunca aparecer no meio da
  partida. Num efeito de regra, a fórmula que não se avalia (partida salva com o conteúdo trocado) pula o efeito em vez
  de recusar a ação.
- **`extends`:** `rules/extends.py` lista à mão as listas do sistema (`LIST_KEYS`) e os campos de `RuleSystemExtension`.
  `resources` e `rules` entram nos dois, e `contract/rules_extension.schema.json` muda.
- **Interpretador de regras:** módulo próprio no `engine` (`rule_runner.py`), não dentro do diretor, que não ganha uma
  segunda responsabilidade (rule 09). Assinatura: `apply_rules(state, campaign, rules, *, since, budget)` devolve estado
  novo, os textos e o orçamento que sobrou (`RuleBudget`, imutável, que atravessa as voltas da ação); o `Rng` sai do
  estado e `rng_draws` fica coerente. Cada efeito delega a uma ação pura que já existe
  (`deal_damage`, `reveal_facts`, `activate_beat`...), sem reimplementar; `change_resource` e `set_resource` são ações
  novas (skill `add-engine-action`).
- **Quem dispara e quando:** `execute`, em `game/commands/execute.py`, por onde passa todo comando (inclusive o texto
  livre e o servidor). Depois do comando, ele roda `apply_rules` sobre os eventos novos e só então `advance_beats` e
  `reveal_facts`, como já faz hoje. O `engine` só oferece o interpretador; o diretor (`direct`, `pass_turn`) não muda.
  - **"fim" é igual aos outros:** as regras veem os eventos de `pass_turn` (o `damage` das reações hostis e o
    `end_turn`). Hoje "fim" não reavalia marcos depois do diretor; isso só passa a acontecer quando as regras mudaram o
    estado, para que uma campanha sem regras jogue exatamente como antes.
  - **Ciclo de vida não dispara regras:** iniciar, pausar, retomar e encerrar a mesa, e a abertura da partida
    (`game/lifecycle.py`, `game/session.py`), ficam de fora. O valor inicial de um recurso vem do `default`. Dá para
    abrir depois sem quebrar nada.
- **Frases:** `rules/phrases.py` (`Phrases`), usada pela prévia do editor, pelo copiloto e pelo mestre de IA com
  segredos. O desenho a punha em `game`, mas o `llm`, que monta esses contextos, não pode importar `game`; ela só usa
  `schema` e `rules`, então mora em `rules` (decisão 13).
- **Contrato:** modelos novos regeneram `contract/` e os tipos TS (skill `change-contract`).
- **Onde o autor escreve a regra:** em `RuleSystem` quando vale para o sistema todo ("estresse sobe ao fim do turno") e
  em `Campaign` quando cita o mundo ("ao entrar na caverna"). O modelo é o mesmo.

## O que fica de fora (de propósito)

Laços, funções definidas pelo autor, variáveis livres, texto e listas como valor, qualquer I/O, e o LLM escrevendo regras.
Se um dia faltar poder, a saída é uma primitiva nova escrita pelo projeto, não um passo na direção de uma linguagem geral.

## Efeitos nas outras partes

- **Visibilidade.** Recurso com `visible_to` entra no filtro por papel de `server/policy.py` e nas chaves de evento. Um
  efeito que revela fato segue a regra 4 de [visibilidade](desenho-visibilidade-revelacoes.md): só o motor revela.
- **LLM e copiloto.** O contexto público passa a incluir os recursos visíveis; as regras em frases entram só quando o
  anfitrião liga os segredos (não há regra pública: todas adiantam perigos), com o fato como "um fato oculto" e um teto
  de tamanho. O copiloto recebe todas, com o texto dos fatos. A lista de ações que o LLM pode propor não muda.
- **Narração.** Cada efeito gera um `Event` com `kind` próprio, e o pacote de narração ganha chaves novas (o validador
  de autoria já avisa quando falta).
- **Partidas salvas.** O hash do sistema e da campanha já avisa quando o conteúdo muda. Recurso novo com `default` vale
  para quem já está jogando; regra nova passa a valer dali em diante.

## Fatias possíveis (cada uma útil sozinha)

1. **Recursos** (peça 1) com `change_resource`/`set_resource` por comando do anfitrião e uso em fórmulas: já dá
   estresse. Inclui o `extends` (`LIST_KEYS`, `RuleSystemExtension`), a colisão de nomes com atributos, `AttrId` em
   `schema/common.py` e o `iter_formulas`.
2. **Expressões maiores** (peça 2), com a recusa de dado em condição.
3. **Condições novas e combinadores** (peça 3), valendo também nos marcos e nos fatos. Inclui a recursão nas
   varreduras (um só percurso, `schema/conditions.py`). O teste de geração TS com `$ref` recursivo foi feito antes, na
   fatia 0, e passou. `RuleCondition` ficou para a fatia 4, com a regra que a usa.
4. **Regras** `on`/`when`/`do` com o grafo de ciclos (peças 4 e 5): o grosso do trabalho. Inclui `rule_runner.py`, a
   ordem de avaliação e o evento `rule_limit` com a chave na narração.
5. **Frases e editor por blocos** (a tela nova, que só faz sentido depois das peças anteriores).

## Decisões

Tomadas com o dono em 2026-11-20, ainda sem implementação.

1. **O hp continua campo próprio.** Unificá-lo com os recursos mexe em `Character`, `NpcState`, no contrato e em todo o
   servidor, e só compensa se o hp atrapalhar de verdade (por exemplo, `damage` virando caso especial em toda regra).
   No editor, "perder hp" e "perder estresse" podem parecer iguais para o autor. Se a dor aparecer, a unificação vira
   uma fatia própria, com os testes das primeiras já em pé.
2. **Regras em dois lugares, apresentadas como uma lista só.** No arquivo, a regra de sistema vale para toda campanha
   daquele sistema e a de campanha cita locais e NPCs que só existem nela (o modelo é o mesmo). No editor, o autor vê uma
   lista de regras e o escopo é um campo ("vale para: este sistema / esta campanha"), escolhido sozinho pelo que a regra
   cita: citou um local, é da campanha. Alternativa mais simples, se preferir: começar só com regras de campanha e
   acrescentar as de sistema numa fatia seguinte, sem quebrar nada.
3. **Condição temporária é recurso com duração, até prova em contrário.** "Envenenado por 3 turnos" é um recurso
   `POISON` com valor 3, e uma regra em `end_turn` o reduz em 1 e aplica o dano. Uma peça própria só se justifica se
   surgirem casos que o recurso não expressa (empilhar durações diferentes, por exemplo). Fica fora das primeiras fatias.
4. **NPC também tem recurso**, com o mesmo modelo: o valor inicial vem do `default` ou do que o NPC declarar.
5. **Camadas: a fórmula é texto em `schema`, conferida pela camada de cima** (revisão de arquitetura).
   Mover `expression` para baixo (`schema > expression > rng`, porque ela importa `rng` e este é irmão de `schema`)
   exigiria editar o contrato de camadas, decisão do dono, para ganhar só a mensagem de erro com o caminho do campo.
   Pôr os modelos de regra em `rules` impediria `Campaign.rules` e contradiria a decisão 2. O custo aceito: um erro de
   fórmula em regra aparece na carga e no editor, não no Pydantic. O hp como campo próprio (decisão 1) mantém dois
   mecanismos paralelos (`damage`/`heal` e `change_resource`), custo já aceito.

6. **Sem limites de desenho para a cascata; o editor trata o risco.** Não há teto para número de regras, de efeitos
   por regra nem de saltos. O que protege é a análise de ciclos na autoria, que bloqueia a gravação até o autor tratar
   (muda a regra ou confirma que termina e explica). Um ciclo nem sempre é um laço (`estafa` termina), por isso a
   decisão é do autor, não do sistema. Fica uma **trava de segurança do motor**, alta e só para o servidor nunca travar:
   a análise estática não enxerga tudo, porque as condições dependem de valores. Ela não é um limite de desenho e o
   autor só a encontra se algo escapar.
7. **Nome na tela:** `resources` e `rules` fixados no contrato, que é caro de mudar. O texto da tela segue livre. Se
   "regras" colidir com "sistema de regras", cede o termo do sistema.
8. **Avisos dentro de `not`:** o aviso de autoria só vale em condições sem `not`. Perde um aviso em casos raros, mas nunca
   avisa errado, e dá para refinar depois.

9. **Quem dispara as regras** (2026-11-20, depois da releitura da fatia 0, que achou o texto anterior em desacordo com
   o código): `execute`, igual para todo comando, "fim" incluído; o ciclo de vida da mesa não dispara. Detalhes em
   "Onde vive e quem executa".

10. **Condições de recurso em marcos e fatos** (2026-11-23, fatia 3): `resource_at_least` e `resource_at_most`, com
    `who` sendo algum personagem, todos (só com ao menos um) ou um NPC por `npc_id`. Só recurso que todos veem: o marco
    ativado ou o fato revelado contariam o valor. `RuleCondition` (com `who: actor`) entra na fatia 4, com a regra.
    Para a fatia 4 não refazer nada: o mesmo `walk_conditions` (`schema/conditions.py`) passa a descer também nos
    combinadores de regra, e a avaliação de `RuleCondition` resolve só `actor` e delega as folhas comuns e o limite
    (`holds`, `_passes`). Comparadores sobre **atributos**, citados na peça 3, não entraram: o dono escolheu só os de
    recurso, e os de atributo ficam em aberto até alguém precisar. O aviso de `npc_down` ficou ainda mais conservador
    que a decisão 8: só sai para a queda obrigatória, fora de `not` e de `any` (num ramo de `any` o local que prende pode
    estar no mesmo ramo).
    **Tipos que entraram depois** (2026-12-29, #188): fato revelado, item carregado, NPC hostil, marco em andamento, marco que
    falhou e atributo. O sigilo decidiu a forma de dois deles: do humor de um NPC só se pergunta se ele está hostil, que os
    jogadores veem, e atributo só de personagem. Descartado: um limite para o número do humor, que o efeito da regra revelaria.

11. **Regras, como entraram na fatia 4** (2026-11-23). Efeitos de item e de disposição ganharam ações próprias no motor
    (`give_item`, `take_item`, `change_disposition`; a disposição é só do anfitrião). As regras veem também os eventos
    dos marcos e fatos, em laço (`game/commands/settle.py`), numa só trava por ação. O `actor` é quem o evento afeta
    (no dano, quem recebeu). A fórmula de um efeito usa os números do alvo. Recurso que o grupo não vê fica fora do
    gatilho, do `when` e das fórmulas, e a mudança dele não dispara regra. `rule_limit` é só do anfitrião. O gatilho
    usa os `kind` reais do log (`turn_end`, `reveal`), e o filtro de teste é `passed`, não o grau. `cycle_ack` é
    `{cycle, reason}`; confirmação de um ciclo que não existe mais também é erro. A análise de ciclos olha o efeito
    direto de cada regra: o marco que um recurso faz ativar depende de valores, e a trava segura o que escapar.

12. **Revisão da fatia 4** (2026-11-25). Cada regra dispara uma vez por evento de origem **e por actor** (um dano em
    todo o grupo vale para cada um). Regra disparada por evento fora de vista com efeito visível é risco aceito, da
    classe do marco por `npc_down` (rule 05). A trava conta também eventos gerados (200 por ação), há teto de 16 efeitos
    por regra e 200 regras por arquivo, e os efeitos rodam sem copiar o log antigo (o pior caso medido, 8 personagens e
    2.000 eventos no log, caiu de 3,3 s para 0,1 s por comando). A resposta de um comando ao jogador tira as linhas dos
    eventos que ele não vê.

13. **Frases, na fatia 5** (2026-11-26). Uma só função por peça (fórmula, condição, gatilho, efeito, regra), em
    `rules/phrases.py`, com os nomes da campanha e do sistema no lugar dos ids (o que não se acha fica com o id). As
    condições usam o futuro do subjuntivo ("se o grupo estiver em Vila"), com o "não" no verbo, ou no quantificador
    quando há um ("nenhum personagem", "nem todos os personagens"); um grupo (`any`, `all`) ao lado de outra condição
    vai entre parênteses. Quem o evento afeta é "essa pessoa"; fórmulas têm nomes e símbolos, com `se`/`então`/`senão`,
    "o menor entre", "no mínimo... e no máximo". O mestre de IA dos jogadores só recebe as regras com os segredos
    ligados (elas adiantam perigos), com os fatos como "um fato oculto" e um teto de tamanho; o copiloto recebe sempre,
    com o texto dos fatos, e as condições de marcos e fatos também em frases. A prévia do Roteiro lista as regras em frases, só leitura, até
    o editor por blocos (fatia 6). Um teste falha se um tipo de gatilho, condição ou efeito entrar sem frase. Na 6b
    (2026-11-30) a conferência do editor passou a devolver as frases e os ciclos das regras sempre que a estrutura vale,
    mesmo com erros: o app não tem cópia da função de frases.

## Os números da trava e do aninhamento

Medidos com quatro campanhas de 5 a 15 regras (estresse e corrupção, combate com moral, cadeia de revelações e marcos,
leque de recursos) e grupos de 2 a 8 jogadores (`MAX_PLAYERS`), jogando pelo `execute` real. As regras e os roteiros
foram escritos por quem mediu, não por autores de fora.

| Pior ação, grupo de 8                                                    | Disparos (limite 100) | Eventos de regra (limite 200) |
| ------------------------------------------------------------------------ | --------------------- | ----------------------------- |
| estresse e corrupção (14 regras)                                         | 2                     | 16                            |
| combate com moral (13 regras)                                            | 2                     | 8                             |
| cadeia de revelações e marcos (15 regras)                                | 5                     | 27                            |
| leque: cada dano abala o grupo, cada abalo move outras regras (5 regras) | 33                    | 96                            |

- **`MAX_STEPS = 100` e `MAX_EVENTS = 200` ficam.** O jogo realista usa uma fração; o leque, o caso apertado, chega a um
  terço dos disparos e a metade dos eventos.
- **O limite que aperta é o de eventos.** Um efeito `each_character` multiplica pelo tamanho do grupo: os eventos de regra
  da mesma campanha foram de 10 (grupo de 2) a 96 (grupo de 8), enquanto os disparos pouco mudam.
- **A trava segura no teto do arquivo.** Com 8 jogadores, 3 regras de 16 efeitos no mesmo gatilho já a acionam, em cerca
  de 50 ms por ação; 200 regras de 16 efeitos também, em 27 a 52 ms, sem passar de 210 eventos.
- **`MAX_CONDITION_DEPTH = 16` fica.** Avaliar 80 regras com 8 jogadores custa 0,7 ms sem aninhamento e 2,1 ms com 15
  níveis. As condições medidas usam até 3 combinadores. O teto de 16 níveis das fórmulas (`MAX_DEPTH`) também fica:
  16 parênteses avaliam em cerca de 70 µs, e o 17º é recusado.
- **Campanha em leque precisa de `cycle_ack`.** Duas das quatro foram barradas na carga por ciclos entre recursos que
  sobem e descem; com a confirmação (todo recurso tem piso e teto, então o efeito é pulado e a cascata acaba) rodaram
  sem acionar a trava.

## Perguntas em aberto

Nenhuma por ora.

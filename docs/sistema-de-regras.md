# Sistema de regras

Como um sistema de regras é descrito (em dados, nunca em código), como o autor cria o seu e como verificar.

Um sistema é um arquivo JSON (`contract/rules.schema.json`) com atributos, recursos, dificuldades,
habilidades, armas, modificadores e graus de resultado. Fórmulas são expressões de dados
interpretadas pelo motor, nunca código:

```
expr   := term (("+" | "-") term)*
term   := factor (("*" | "/") factor)*
factor := INT | DICE | IDENT | "(" expr ")" | "-" factor
        | FUNC "(" expr ("," expr)* ")"
        | "if" cond "then" expr "else" expr
cond   := expr ("<" | "<=" | ">" | ">=" | "==") expr
DICE   := INT? "d" INT          (2d6, d20)
IDENT  := [A-Z][A-Z0-9_]*       (id de atributo ou de recurso)
FUNC   := min | max | clamp
```

- `/` é divisão inteira, para baixo (`7 / 2` dá 3, `-7 / 2` dá -4). Divisor zero escrito na fórmula (`6 / 0`,
  `6 / (2 - 2)`) é erro de carga; um divisor que vira zero na partida (`10 / STRESS` com STRESS em 0) dá 0, para a
  mesa nunca travar.
- `min` e `max` recebem dois valores ou mais; `clamp(valor, mínimo, máximo)` prende o valor entre os dois (se o
  mínimo passar do máximo, vale o máximo).
- `if FOR >= 4 then 1d8 else 1d6`: a comparação só existe dentro do `if`, sem encadear (`1 < FOR < 3` não vale), e
  **não rola dado**: a condição só observa. Só o ramo escolhido rola. O `else` vai até onde a expressão em volta termina (o fim, um `)` ou uma `,`): `2 * if FOR > 3 then 1 else 2 + 3` multiplica 2 por `(2 + 3)`; use parênteses para cortar antes.
- Sem laço, variável ou texto: toda fórmula termina e dá um inteiro. O aninhamento (parênteses, funções, `if` e sinal de menos) vai até 16 níveis (cada `else if` encadeado conta um), e uma fórmula até 256 pedaços (números, nomes, dados e operadores).

O sistema padrão, **Devaneio Básico** (`backend/src/devaneio/rules/data/default.json`):
atributos FOR, AGI, MEN e PRE de 1 a 5; teste `2d6 + atributo` contra uma dificuldade
(Fácil 7, Normal 9, Difícil 11, Heroica 13); margem ≤ -5 é falha crítica, ≥ 5 sucesso
crítico; vantagem/desvantagem ±2; `max_hp = 6 + FOR * 2`; `attribute_budget: 8`.
Personagem com hp 0 está fora de combate e **não age** (`testar`, `atacar` e `ir` com `id:`) até ser curado; o sistema
pode mudar isso com `combat.fallen_can_act: true`.

## Orçamento de pontos dos atributos

`attribute_budget` (opcional, #92) é o total que um **personagem de jogador** distribui entre os atributos na criação: a
soma tem de ser **exatamente** esse número, nem mais, nem menos, para todo mundo começar com a mesma força. O limite de
cada atributo (`min` e `max`) continua valendo. Atributos omitidos entram com o padrão antes de somar, então no
Devaneio Básico (4 atributos de padrão 2, total 8) quem não informa nada já gasta tudo e o jogador só redistribui.

- **Sem o campo, nada muda:** só `min` e `max` limitam. Um sistema que estende outro herda o total do pai e pode
  trocá-lo (`"attribute_budget": 10`); o filho não consegue apagá-lo com `null`.
- **A carga recusa total inalcançável:** abaixo da soma dos `min` ou acima da soma dos `max` dos atributos.
- **Quem valida é o motor** (`add_character`), então o servidor e o terminal valem igual: `entrar aria "Aria" FOR=3
AGI=1` soma 3 + 1 + 2 + 2 = 8; `FOR=3` sozinho soma 9 e é recusado com quantos pontos passam ou faltam. A previsão
  de vida (`preview_max_hp`) não valida o total, porque a tela prevê enquanto a pessoa ainda gasta pontos.
- **NPCs ficam de fora:** o autor escreve os atributos deles à mão, e o total não os limita. Um orçamento próprio de
  NPC, por molde de criatura ou nível, é assunto de um desenho futuro (ver o molde em [`desenho-livro.md`](desenho-livro.md)).
- **O editor de campanhas não edita o campo:** o editor só lê os sistemas; o autor escreve o total no arquivo do
  sistema, como o limiar de hostilidade.

## Recursos

Um recurso é um número com limites que cada personagem e cada NPC carrega: estresse, mana, fé, moedas.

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

- **Onde se declara:** no sistema (`resources`, vale para toda campanha dele) ou na campanha (`resources`, acrescenta
  aos do sistema). Um NPC da campanha pode dar valor inicial aos seus (`"resources": {"FE": 4}`); o resto começa no
  `default`.
- **Nomes:** em maiúsculas, como os atributos, e no mesmo espaço de nomes: uma fórmula usa `STRESS` como usa `FOR`.
  A carga recusa recurso com o id de um atributo, ou de campanha com o id de um recurso do sistema, e também
  nome repetido entre quaisquer dois atributos ou recursos, sem olhar maiúsculas e espaços (a ficha e o mestre de IA mostram o nome, não o id).
- **Limites:** o valor fica sempre em [`min`, `max`]. `min` padrão 0, `default` padrão 0; `max` é obrigatório.
- **Quem vê:** `visible_to` é `all` (padrão), `owner` (o jogador do personagem e o anfitrião) ou `host`. Recurso de
  NPC não tem dono: `owner` ali vale como `host`. Recurso que não é `all` não pode entrar em fórmula: o total do teste, o
  dano e o hp chegam a todos, e a conta o revelaria.
- **Partida em andamento:** ao abrir uma partida salva, recurso novo entra no valor em que entraria numa partida nova
  (o inicial do NPC na campanha, senão o `default`), recurso removido sai da ficha e valor fora dos limites atuais vai
  para o limite mais perto.

## Regras "quando... então..."

Uma regra escuta um evento, confere condições e aplica efeitos, em ordem. Fica no sistema (`rules`, vale para toda
campanha dele; não cita locais, NPCs, marcos nem fatos) ou na campanha (`rules`, roda depois das do sistema).

```json
{
  "id": "estafa",
  "name": "Estafa",
  "on": {
    "event": "resource_changed",
    "resource": "STRESS",
    "direction": "up"
  },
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
  ],
  "cycle_ack": {
    "cycle": ["estafa"],
    "reason": "baixa o Estresse e a condição deixa de valer"
  }
}
```

- **Gatilho (`on`):** `move` (`to_location_id`, `from_location_id`), `check` (`skill_id`, `passed`), `damage`, `heal`,
  `resource_changed` (`resource`, `direction`: `up`/`down`), `turn_end`, `beat_activated`/`beat_done`/`beat_failed`
  (`beat_id`), `reveal` (`fact_id`), `item_gained`/`item_lost` (`item`), `talk` (`npc_id`, `topic_id`, `passed`: conversa com um NPC,
  ver [`desenho-dialogo.md`](desenho-dialogo.md); `topic_id` pede `npc_id`, e `passed` pede um tópico com teste). Filtro ausente aceita qualquer valor.
- **Actor:** quem o evento afeta (quem testou, recebeu dano ou cura, carrega o recurso ou o item, falou com o NPC). `move`, `turn_end`,
  marcos e fatos não têm actor, e regra sobre eles não usa `who: actor` nem `target: actor`.
- **Condições (`when`):** as de marcos e fatos, mais `who: actor` nas de recurso, item e atributo (se quem o evento afeta é um NPC,
  as de item e atributo não valem); `any`, `all` e `not`.
- **Efeitos (`do`):** `change_resource` (`by`), `set_resource` (`to`), `damage` e `heal` (`amount`),
  `change_disposition` (`by`), `give_item`/`take_item` (`item`), `reveal_fact` (`fact_id`) e
  `activate_beat`/`complete_beat`/`fail_beat` (`beat_id`). O alvo é `actor`, `each_character`, `npc` (com `npc_id`) ou
  `npcs_here`. As fórmulas usam os números de cada alvo e podem rolar dado. Efeito que não se aplica (curar quem está
  cheio, dar item a NPC, revelar o já revelado) é pulado sem parar a regra. Um efeito de marco que vem cedo demais (concluir ou
  fazer falhar um marco ainda pendente, ativar sem os exigidos concluídos) também é pulado, mas deixa o rastro
  `rule_skipped`, só do anfitrião: a regra não dispara de novo para o mesmo evento, e a campanha pode ficar sem saída. O
  editor avisa antes, na conferência, quando a regra não espera o que o marco exige.
- **Teste (`check`, em `do`):** a regra pede um teste de `skill` contra `difficulty` a `actor` ou a `each_character`, um de cada vez,
  cada um com o próprio resultado, e roda logo `on_pass` ou `on_fail`. Nos ramos, `actor` é **quem testou** (mesmo num gatilho sem
  actor), e não cabe outro teste. Quem está fora de combate não testa, salvo com `combat.fallen_can_act`, e NPC caído também não: são
  pulados com os dois ramos. É um teste como os outros: a mesa vê a rolagem, regras de `check` o escutam e ele conta para
  `check_passed`. Não depende de `test_skills`, que só limita o que o jogador pode pedir. Um efeito em `each_character` dentro de um
  ramo se repete para cada um que testou.
- **Senão (`otherwise`):** roda no lugar de `do` quando `on` acontece e `when` não vale. Gasta a mesma vez da regra: na mesma cascata,
  quem rodou o "senão" não roda o "então" depois. Sem `when` ele nunca valeria, e a carga o recusa.
- **Sigilo:** recurso que o grupo não vê não entra no gatilho, no `when` nem em fórmula (o efeito o revelaria); pode ser
  alvo de `change_resource`/`set_resource`, e essa mudança não dispara regra nenhuma.
- **Quando rodam:** depois de cada comando, sobre os eventos novos; o que um efeito gera entra no fim da fila. Marcos e
  fatos se acomodam em seguida, e as regras veem também os eventos deles, até nada mais mudar. Cada regra dispara no máximo uma vez por evento de origem e por pessoa afetada (um efeito que fere todo o grupo faz "quando alguém sofre dano" valer para cada um). No `fim`, marcos só se repassam se uma regra mudou algo. Iniciar, pausar ou
  encerrar a mesa não dispara regra.
- **Ciclos:** a carga acusa regras que se disparam em roda (`estafa` sobe e baixa o Estresse; uma que escuta testes e pede um) e só aceita com
  `cycle_ack` numa delas: os ids do ciclo e o motivo de ele terminar. Se o ciclo mudar, a confirmação volta a ser
  pedida. Se algo escapar, a trava do motor para a cascata em 100 disparos ou 200 efeitos numa ação e avisa só o
  anfitrião (`rule_limit`).
- **Evento fora de vista:** uma regra pode disparar com algo que o grupo não viu (o anfitrião fere um NPC em outro
  local). O evento continua escondido, mas um efeito que todos veem conta que algo aconteceu longe; use de propósito.
- **Frases:** a prévia do editor mostra cada regra numa frase em português ("Quando o grupo for para Ruínas, cada
  personagem sofre 1d4 de dano."), e o copiloto as lê assim. É o jeito de conferir se a regra diz o que você quis.
- **Tetos:** até 16 efeitos por regra (contando os testes, os ramos deles e o "senão") e 200 regras por arquivo (sistema ou campanha), para um arquivo grande não pesar a
  cada comando. Dano que dá zero ou menos não fere nem dispara regra de dano.

## Sistema e narração do autor

A campanha pede `rules_id` e `narration_id` (padrões `default` e `pt-br`). O id é procurado em `sistemas/` e
`narracoes/` ao lado do arquivo da campanha e, se não houver, entre os embutidos. Um arquivo pode declarar só o que
muda com `"extends"` (um nível): listas mesclam por `id`, blocos campo a campo, e o resultado é validado como um
sistema completo (`contract/rules_extension.schema.json`, `contract/narration_extension.schema.json`). Formato,
regras da mescla e limites em [`desenho-sistemas-do-usuario.md`](desenho-sistemas-do-usuario.md).

### Habilidades de teste da campanha

O sistema pode ter muitas habilidades, e a campanha usa poucas. O campo opcional `test_skills` da campanha lista os ids
das que o jogador pode **testar** (o botão "Testar habilidade", o comando `testar` e as propostas do mestre de IA);
vazio ou ausente vale todas, e campanha antiga segue válida. O servidor entrega só essas na `RulesView`, o catálogo do
mestre de IA lista só elas e o motor recusa `testar` fora da lista, com a lista na mensagem. Id que o sistema não tem é
erro de carga. Atacar usa a habilidade da arma e não depende do campo, e o teste de um tópico de conversa é rolado pelo
`falar`, então os dois seguem valendo. O autor marca as habilidades na Visão geral do editor.

```bash
cd backend
.venv/bin/python -m devaneio.cli verificar ../campaigns/minha-campanha.json
```

`verificar` confere campanha, sistema e narração e imprime `erro:` (sai com 1) ou `aviso:` em português: habilidade
de `check_passed` que o sistema não tem, gatilho por queda de NPC sem prender o local, regra de narração que nunca
dispara. Uma partida salva guarda o hash do sistema e da narração; se eles mudarem, ela avisa ao abrir (e segue).

A aleatoriedade é reprodutível: o estado guarda só `rng_seed` e `rng_draws`, e o gerador
(SplitMix64 próprio) é recriado a partir deles a cada ação.

No editor, a escolha vem antes da lista: "Todas as do sistema" ou "Só as que eu escolher", agrupadas pelo atributo da
fórmula (sem um atributo único, em "Outras"), com busca a partir de 13.

# Ações próprias do autor

O autor cria verbos além dos fixos ("lançar feitiço", "intimidar"), montados com as primitivas que o motor já tem. É o
passo 5 de [`rumo-extensibilidade.md`](rumo-extensibilidade.md): regras continuam sendo dados, sem script livre e sem
primitiva nova. Decisões tomadas com o dono em 2026-12-15. Os números da trava vêm de
[`desenho-linguagem.md`](desenho-linguagem.md).

## Declaração

`actions` no sistema de regras e na campanha, como `resources` e `rules` (sistema primeiro, depois campanha; a carga
garante que os ids não se repetem). Cada ação tem:

- `id`, `name` e `description`;
- `role`: `action` (gasta a ação principal do turno) ou `host`. Não há papel `read` (ação que só consulta, sem gastar a
  ação): faria falta um passo novo, "mostrar", e o dono decidiu em 2026-12-18 não criá-lo até haver um caso real. O
  jogador consulta valores pela ficha e pelo Livro;
- `llm`: se o LLM pode propô-la (`host` com `llm: true` é erro de autoria);
- `param`: opcional, o alvo que quem usa escolhe (um NPC, um personagem ou um local);
- `steps`: até 16 passos, o mesmo teto dos efeitos de uma regra.

Os passos reaproveitam os efeitos das regras (`damage`, `heal`, `change_resource`, `set_resource`, itens, `reveal_fact` e
efeitos de marco), com o alvo novo `param`, e ganham dois passos:

- `check`: teste de habilidade, com as listas `on_pass` e `on_fail` conforme passou ou falhou (os ramos não têm `check` dentro, e o teto de 16 conta
  os passos deles);
- `move`: vai a um local **ligado ao atual**, como o comando `ir` (`to_location_id` vazio vai ao local escolhido, com
  `param: location`). Teleporte seria primitiva nova.

Não há laço, nem ação que chama ação. A ação só nasce de um comando, nunca de um evento, então fica fora do grafo de
ciclos das regras.

## Execução

- **Motor:** uma função pura, como as outras (estado e `Rng` entram; estado novo e eventos saem). Reaproveita a aplicação
  de efeitos que o interpretador de regras já usa (`apply_effect_lean`), extraída para `engine/effects.py`, e emite o evento
  `action_used` (`kind` novo: regenera `contract/` e ganha chave no pacote de narração).
- **Alvo local:** a ação de um personagem só aceita o local atual, os ligados a ele e os já visitados: o anúncio diz o nome
  a todos. Outro local responde como um que não existe. A ação do anfitrião aceita qualquer um, e na mesa o anúncio dela
  é só do anfitrião; os jogadores veem o que os passos fizeram.
- **Regras depois:** o `settle` roda as regras sobre os eventos da ação, como em qualquer comando.
- **Orçamento:** os eventos da própria ação entram como já gastos no `RuleBudget`, em vez de dar mais 200 às regras. Uma
  ação com `each_character` e 16 passos num grupo de 8 gera até 128 eventos antes de qualquer regra.

## Comando e classificação

Um verbo só no terminal: `usar <ação> [alvo]`. `COMMANDS` continua fixo, as ações do usuário são argumento, e o teste que
confere a partição dos comandos em `server/policy.py` segue valendo. O `ajuda` lista o verbo; o app mostra as ações na folha "Usar uma ação", que
lê `actions` da `TableView` (só as do papel de quem pergunta: o jogador vê as `action`, o anfitrião todas).

A classificação vem do metadado da ação, não de conjuntos fixos:

- `policy.classify` recebe também os argumentos e a campanha; para `usar`, o papel vem de `role`;
- `spent_action` (`game/solo.py`) olha o `role` do mesmo jeito para gastar a ação principal;
- `PARTICIPANT_KEYS` **não muda**: `action_used` usa as chaves `actor_*` e `target_*` que já existem, e as primitivas
  emitem as suas;
- LLM: ação `use` na allow-list de `llm/actions.py`, aceita só com `llm: true` (conferência em `game/freeform.py`, junto do
  `allow` que já existe), e o prompt lista só essas. O id é um slug validado, então a proposta não injeta comando e passa
  pelas mesmas validações do motor.

## Erros de autoria

Em português, antes de gravar, no estilo de `rules/rule_check.py`:

- todo id citado existe (habilidade, dificuldade, recurso, NPC, local, fato, marco);
- `param` declarado quando um passo usa o alvo;
- `host` não combina com `llm: true`;
- `param` coerente com os efeitos: item não vai a NPC, humor não vai a personagem, local não é alvo de efeito;
- `host` não tem personagem: sem alvo `actor` e sem `check`;
- um passo `move` sem local exige `param: location`.
- `move` só entre locais ligados.

A frase em português de cada ação (`rules/phrases.py`) é a que o editor mostra, por exemplo: "Lançar feitiço: testa Saber
(normal); se passar, causa 2d6 de dano ao alvo; se falhar, perde 1 de Mana".

## Fatias

Cada uma começa pelo teste (rule 04):

1. Esquema, motor, `usar` e validação, só no backend e no terminal.
2. Política, servidor e LLM (`use` na allow-list, prompt filtrado).
3. Frases, editor por blocos e botões no app. Pede antes o protótipo no Storybook.

## No editor e na mesa

- **Frase:** `Phrases.action` (`rules/phrases.py`) diz a ação como o editor a mostra ("Lançar feitiço (alvo: um NPC daqui): testa
  Saber (Normal); se passar, o alvo escolhido sofre 2d6 de dano; se falhar, quem usa perde 1 de Mana."). A conferência do
  editor devolve `actions` (frases) junto de `rules`, e os erros de autoria chegam com o caminho `actions.N.steps.M`.
- **Editor:** seções "Ações" (lista) e a tela da ação (`roteiro/acoes/N`), no padrão das regras: nome, quem usa, mestre de IA,
  alvo e passos em roteiro (ver [`desenho-editor.md`](desenho-editor.md)). As linhas de efeito são as mesmas das regras, com "quem usa" e "o alvo escolhido" no lugar de
  "essa pessoa"; o teste tem os ramos "se passar" e "se falhar". Renomear um local, NPC, recurso, marco ou fato atualiza as
  ações que o citam.
- **Mesa:** o menu de ações ganha "Usar uma ação" quando o papel de quem pergunta tem ações; a folha lista as ações (com a
  descrição que o autor escreveu) e, se a ação pede alvo, a escolha dele; devolve a linha `usar <ação> [alvo]`.

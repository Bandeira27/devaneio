# Desenho: Seu personagem

Hoje a tela `/mesa/:id/personagem` só cria o personagem (nome e atributos) e manda para a mesa quem já tem um. A ficha
completa só existe dentro da mesa, e o jogo não deixa mudar nada depois de criado. Este documento fixa o que a ficha passa a
ser: **parametrizável pelo autor** (inspirada na ficha de D&D, sem depender dela), com **kit inicial** do autor e **edição
parcial** pelo jogador. A construção é em fatias (ver "Construção"). O que vale hoje está em
[`desenho-ui.md`](desenho-ui.md) e [`padroes-de-interacao.md`](padroes-de-interacao.md).

**Autorização:** o dono pediu esta frente em 2026-12-05 (regra 9 do `AGENTS.md`).

## O que o dono decidiu

- Campos da ficha de três tipos: **texto curto**, **texto longo** e **escolha** entre opções. Números continuam sendo
  atributos e recursos, que as regras já usam.
- Os itens são **texto livre**, e o **kit inicial é do autor**.
- O jogador edita o **inventário e os campos de texto**, na sala de espera e com a partida rodando; nunca com a mesa
  pausada ou encerrada. **Atributos só na criação.** Cada edição gera um evento.
- A **vida** entra no resumo da criação.

## Decisões

- **Campos e kit moram na campanha, não no sistema de regras.** O editor só edita a campanha (o sistema fica no arquivo),
  e `Campaign.resources` já é o precedente. Também evita mexer em `rules/extends.py`. Tudo com padrão vazio: campanha e
  partida antigas abrem sem migração.
- **Campo da ficha** (`SheetField`): `id`, `name`, `description`, `kind` (`text`, `note` ou `choice`), `options` (só em
  `choice`), `max_length` (com teto por tipo) e `visible_to` (`all`, `owner` ou `host`, com o mesmo `can_see` dos
  recursos). Tetos: até 12 campos, `text` até 80 caracteres, `note` até 1000, 12 opções por escolha e 20 itens no kit.
- **O jogador lê a definição na `RulesView`** (`sheet` e `starting_kit`), não na `CampaignView`: a `RulesView` já carrega
  os recursos da campanha e é o que a tela de criação lê.
- **Edição por rota tipada, não por comando.** Um comando é uma linha de até 500 caracteres, com argumentos de até 40, lida
  por `shlex`: um texto longo não passa. Então `PUT /tables/{id}/characters/{cid}/sheet` (valores dos campos) e
  `PUT /tables/{id}/characters/{cid}/inventory` (a lista), com corpo JSON e o token do dono do personagem. O LLM nunca as
  vê (só propõe `action` e `host`). A fase da mesa decide: a sala de espera e a partida rodando aceitam; pausada e
  encerrada não.
- **A edição tem evento próprio, `character_edited`, e não reusa `item_gained`/`item_lost`.** As regras do autor disparam
  nesses dois; um jogador guardando e largando um item em laço acionaria qualquer efeito de "quando ganhar item". O texto do
  evento é genérico ("Bia atualizou a ficha"), sem valor e sem o campo: um campo privado não vaza pelo feed. O evento é
  necessário porque a revisão da mesa é a contagem de eventos: sem ele, os outros clientes não relêem.
- **Texto do jogador é limpo na fronteira do servidor** (NFKC, sem controle nem invisíveis; o texto longo guarda as quebras
  de linha), no molde de `clean_name`. O motor só valida a regra de negócio (opção da escolha, tamanho, teto de itens). Isso
  também limpa o inventário, que hoje vai ao prompt sem filtro.
- **O jogador não se dá arma.** Guardar um item que case com o id ou o nome de uma arma do sistema é recusado: `atacar`
  só confere se o id está no inventário, e `espada` burlaria o kit do autor. Largar a própria arma pode.
- **Os campos da ficha não vão ao prompt do LLM** nesta etapa, nem ao copiloto (que tem teto de contexto). Se um dia
  forem, só os de `visible_to: all`, com o aviso e `docs/llm.md` atualizados.
- **Validação do estado tolerante.** O autor pode mudar a campanha depois de a mesa existir (campo removido, opção
  trocada). Valor de campo que não existe mais é ignorado ao ler, campo novo ausente vale vazio, e a escolha fora das
  opções só é recusada **ao gravar**.
- **A ficha mora em `/mesa/:id/ficha`; `/personagem` continua sendo só a criação.** Criar a mesa, entrar por convite, a
  sala de espera e a mesa navegam para `/personagem` esperando "formulário ou, se já tem personagem, mesa". Misturar a ficha
  ali quebraria esse caminho. O item "Seu personagem" da barra aponta para `/ficha`, e `/ficha` sem personagem leva a
  `/personagem`, espelho do redirecionamento que já existe.
- **A criação tem dois passos.** `entrar` (como hoje, atômico, com o kit aplicado no servidor) e, havendo texto, o `PUT` da
  ficha. Se o segundo falhar, o personagem já existe: a tela guarda o rascunho e oferece "Salvar de novo". Descartada: uma
  rota única de criação, que duplicaria `check_join` e `adopt`.
- **"O que cada atributo faz" vem do servidor** (`used_by` em cada atributo da `RulesView`), calculado com o mesmo
  extrator de identificadores que a validação de fórmulas usa. O front não varre fórmulas: seria uma segunda cópia da
  gramática.
- **A vida prevista vem de uma rota** (`POST /tables/{id}/character-preview`, que devolve só `max_hp`; vazio quando a
  fórmula tem dados, e a tela diz "sorteada"). Pelo mesmo motivo: o front não avalia fórmula.

### Escolha de padrão ([rule 13](../.agents/rules/13-escolha-de-padrao.md))

| Pergunta                                   | Resposta                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------- |
| Tira a pessoa do que está fazendo?         | Sim, e tudo bem: criar é um passo próprio e a ficha é leitura calma. Por isso é rota. |
| Precisa ver o que está atrás enquanto usa? | Não. Para consulta rápida, a mesa já tem a folha "Ficha".                             |
| Decisão única ou consulta repetida?        | Criar é decisão única; a ficha é consulta, com edição pontual.                        |
| Já existe algo que resolva?                | `CharacterCard`, `dv-list-editor`, `dv-stepper`, `dv-disclosure`, `dv-key-value`.     |

## Construção (fatias)

Uma por vez, teste primeiro, `scripts/check` verde.

0. **Este desenho e a autorização.**
1. **Ficha de leitura em `/ficha`.** Só frontend; reusa `CharacterCard`. Resolve o item da barra que não tinha tela.
2. **Dados.** `sheet`, `starting_kit`, `Character.sheet`, validação tolerante, kit aplicado na criação, `RulesView`,
   visão do jogador e contrato.
3. **Editor.** Seção "Ficha" (campos e kit), com o aviso do kit que usa o nome de uma arma em vez do id.
4. **Criação rica.** "O que cada atributo faz" (`used_by`), kit à vista e no resumo. Os campos da ficha entram na
   fatia 5: preenchê-los usa a rota de edição, que só nasce lá.
5. **Edição.** Rotas `PUT`, evento `character_edited`, fase, limpeza do texto, a edição na `/ficha` e os campos da
   ficha na criação (em dois passos: `entrar`, depois a ficha; se a ficha falha, "Salvar de novo" não cria outro).
6. **Vida prevista.** A rota de pré-visualização e o resumo. Pode ser cortada sem afetar o resto.
7. **Comando `ficha` do CLI** mostra os campos preenchidos; numa mesa, só os que todos veem (o texto não filtra por papel).

## Evolução possível: inventário com catálogo

Hoje o inventário é uma lista de textos livres (até 30 itens de 40 caracteres) e o dono decidiu deixá-lo assim por ora.
Fica registrado o que um inventário mais robusto pediria, para quem retomar:

- **Catálogo de itens na campanha** (`Campaign.items`): cada item com `id`, `name`, `description` e, se o sistema um dia
  pedir, peso, empilhável e tipo. O editor ganha uma seção "Itens", no molde da "Ficha".
- **Escolha em vez de texto:** o jogador guarda itens do catálogo num `dv-select`; o campo livre vira opcional (uma opção
  da campanha) ou some. O inventário passa a guardar o `id` do item, e a tela mostra o nome, como já faz com as armas.
- **O que isso resolve:** o texto do jogador deixa de ir ao prompt do mestre de IA (hoje o risco residual descrito em
  [`llm.md`](llm.md)); a regra "o jogador não se dá arma" vira o catálogo simplesmente não listar armas; as regras do
  autor poderiam citar um item por `id`, em vez de comparar texto.
- **O que isso custa:** campanha e partida antigas guardam texto livre, então o catálogo precisa conviver com item sem
  `id` (mostrado como está) ou ter migração; a validação do estado fica mais rígida (item que o autor removeu do
  catálogo); e o kit inicial passa a apontar para o catálogo, com aviso no editor se o item não existe.
- **Decisão de regras, não de tela:** quantidade, peso e equipar entram só se o sistema de regras os usar. Sem isso, o
  catálogo é só nome e descrição.

Nada disso está autorizado ainda (regra 9 do `AGENTS.md`): pede aval do dono e uma fatia própria, com teste primeiro.

## Fora desta etapa

Catálogo de itens com descrição e peso, campos numéricos novos e edição de atributos depois da criação. Cada um é
decisão de regras, não de tela. O orçamento de pontos entrou depois, como regra do sistema (`attribute_budget`; ver
[`sistema-de-regras.md`](sistema-de-regras.md)).

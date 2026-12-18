# Desenho: o Livro

Um lugar para consultar o mundo da campanha: quem são os NPCs, que locais existem, a história do mundo. Hoje o anfitrião só
tem uma lista de leitura no painel e o jogador não tem nada: o estado não guarda o que o grupo já conheceu, e a campanha não
tem onde contar a história. Este documento fixa as decisões antes do código. A construção é em fatias (ver "Construção");
o que já vale hoje está em [`desenho-ui.md`](desenho-ui.md) e [`desenho-painel-anfitriao.md`](desenho-painel-anfitriao.md).

## Quem vê o quê

- **Anfitrião.** Vê tudo: locais, NPCs, facções, notas privadas. Quando houver crônica, vê todas as páginas.
- **Jogador.** Vê o que o grupo **já conheceu** e **lembra**: os locais por onde passou, os NPCs que já viu, os marcos
  iniciados, os fatos revelados e a história pública do mundo. O jogador pode olhar o Livro à vontade; o que ele não vê
  continua não existindo para ele (nunca uma lacuna de coisa oculta).
- **Nunca vai ao jogador:** `private_notes`, fatos ocultos, facções, disposição e atributos dos NPCs, saídas de um local
  que o grupo não visitou.

## Decisões

- **Painel flutuante para consultar, página para ler.** O Livro é consultado várias vezes durante a partida e uma rota
  tiraria a pessoa da cena (rule 13), então o painel flutuante continua: no anfitrião é a seção **Livro** do painel, no
  lugar da antiga seção "Mundo"; no jogador, um painel próprio aberto por um botão na mesa. Como o botão no cabeçalho
  passava despercebido e ler a crônica pede espaço, o Livro ganhou também a **página `/mesa/:id/livro`**, em tela cheia,
  igual para os dois papéis (o anfitrião vê a campanha inteira, o jogador o que o grupo conheceu). Ela é filha do quadro da
  mesa (`TableFrame`) e divide o mesmo `TableStore`, então voltar à mesa não recarrega nada. Entra pelo item **Livro** do
  grupo "Mesa atual" da barra lateral e pelo atalho "Tela cheia" (jogador) ou "Abrir em tela cheia" (anfitrião) no painel,
  que fecha o painel ao sair. O conteúdo é o mesmo componente (`BookContent`) nos dois lugares. Uma página por
  campanha, fora de uma mesa (`/c/:id/livro`), continua descartada: o que o grupo conheceu é do estado da mesa. No anfitrião a página mostra as notas privadas em tela cheia, então ela avisa no texto de abertura ("cuidado se a tela estiver à vista do grupo"); um interruptor "mostrar notas" ficou de fora por ora, e o painel já tinha o mesmo risco.
- **O motor lembra, sem evento novo.** O estado guarda `known_npcs` e `known_locations` (id para o turno em que foram vistos),
  no molde de `revealed_facts`. Nenhuma ação do motor muda um NPC de lugar depois da criação, então o conhecido só muda ao criar
  o estado e ao mover o grupo, e o `move` já emite evento (a revisão da mesa é a contagem de eventos, então o cliente relê
  sozinho). Um evento próprio custaria narração, apareceria no feed e no contexto do LLM e poderia disparar regras.
- **Partida antiga se cura sozinha.** A visão do jogador sempre soma o que está guardado com a cena atual (local e NPCs
  presentes). Uma partida salva sem os campos novos abre normal, sem migração e sem subir `state_version`.
- **A descrição de um NPC passa a ser pública quando o NPC é conhecido.** Hoje o jogador nunca a lê. Segredo tem lugar próprio
  (`private_notes` e fatos). O editor avisa quem escreve ("o jogador lê isto no Livro").
- **Facção só do anfitrião.** Mostrar a facção de um NPC conhecido pode entregar um segredo (o sacerdote do exemplo é do culto,
  e as metas do culto são secretas). O que o grupo descobre sobre uma facção chega como fato ou página da crônica.
- **Crônica em duas etapas.** Primeiro, páginas públicas (`Campaign.lore`: título e texto, com tetos de tamanho por causa do
  contexto do copiloto e do peso da resposta). Depois, se fizer falta, a página oculta com `reveal_when`, no molde dos fatos, com
  mapa próprio no estado (`revealed_lore`) para não misturar com `revealed_facts`.
- **O Livro do jogador divide o espaço do painel do anfitrião.** Os dois são a mesma barra flutuante, e o botão "Livro" mora no
  cabeçalho da mesa (o anfitrião tem o dele: "Anfitrião"). O Livro do grupo (`GET /tables/{id}/book`) só é lido com o painel
  aberto e relido a cada revisão da mesa enquanto estiver aberto. Partes do jogador: NPCs, Locais, Fatos e Marcos.
- **Um só modelo de leitura no app.** O Livro lê um modelo normalizado (`shared/game/book.ts`) montado por dois adaptadores: o do
  anfitrião (campanha inteira e estado) e o do jogador (resposta da rota do Livro). Uma tela, sem divergência entre papéis.
- **Crônica pública, já feita.** `Campaign.lore` é uma lista de páginas (`id`, `title` de até 80 caracteres, `text` de até 2000, no máximo 20 páginas: o teto cabe no contexto do copiloto, que tem 60 mil caracteres). Vai inteira na resposta do Livro, igual para todos, e aparece como a parte **Crônica** (jogador e anfitrião, com busca). O texto guarda as quebras de linha do autor e é sempre exibido como texto. Campanha antiga, sem `lore`, segue válida. O autor a escreve na seção **Crônica** do editor (menu História, com contador de caracteres e o botão de acrescentar bloqueado nas 20 páginas), e as descrições de NPC e de local no editor avisam que o jogador as lê no Livro. A página aparece inteira, sem recolher: é leitura, e o teto de 2000 caracteres a mantém curta (alternativa descartada: "Ler mais", que esconde o texto atrás de um clique a cada página).
- **O LLM da mesa não recebe a crônica por enquanto.** O copiloto do anfitrião sim, dentro do limite do contexto. Mandar a história do
  mundo a cada turno custa tokens e fica para uma decisão à parte.

- **Lista sem teto, com busca.** O painel rola inteiro; para campanhas grandes a saída é a busca (por nome e descrição, sem ligar
  para acento) e a contagem do resultado, anunciada. Paginar fica para quando uma campanha real pedir.

### Escolha de padrão ([rule 13](../.agents/rules/13-escolha-de-padrao.md))

| Pergunta                                   | Resposta                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Tira a pessoa do que está fazendo?         | Não deve: por isso não é rota.                                                                 |
| Precisa ver o que está atrás enquanto usa? | Sim: a cena segue à vista, então não é modal.                                                  |
| Decisão única ou consulta repetida?        | Consulta repetida: barra que flutua, como o painel do anfitrião.                               |
| Já existe algo que resolva?                | O painel do anfitrião (`HostAside`), `dv-badge`, `dv-disclosure`, `dv-pips`. Nada novo no CDK. |

Alternativas descartadas: **rota `/mesa/:id/livro`** (tira a pessoa da mesa); **folha** (é para decisão única, e esconde a cena);
**manter "Mundo" e acrescentar uma tela de Livro** (duas listas do mesmo dado para manter iguais).

## Inimigos

Inimigo não é conceito do motor: é um NPC com disposição abaixo de `hostile_below`. O Livro não muda isso. Entram o selo
"Hostil" nos NPCs presentes para o jogador e, para o anfitrião, o selo e o filtro "Hostis" em qualquer NPC, estejam ou não no
local do grupo (a regra é a do motor: vivo, de pé e abaixo do limiar). O limiar chega ao anfitrião em `RulesView.hostile_below`
(o jogador recebe `null`: a visão dele já diz quem é hostil); sem ele, o Livro não oferece o filtro. O Livro entrega ainda o filtro
"Só os caídos". Molde de criatura (um desenho de
inimigo reaproveitado por vários NPCs), encontros, recompensas e bestiário do jogador ficam para um desenho próprio, depois de
usar o Livro.

## Construção

Fatias pequenas, uma por commit, cada uma com os portões verdes:

1. Autorização e este desenho (só documentação).
2. Livro no painel do anfitrião (só app): locais, NPCs (busca e filtro de caídos) e facções, no lugar da seção "Mundo".
3. A partida lembra o que o grupo viu (`known_npcs` e `known_locations`, `note_known`).
4. Livro do jogador: rota `GET /tables/{id}/book` e o painel.
5. Crônica pública: `Campaign.lore`, parte **Crônica** no Livro e contexto do copiloto.
6. Seção Crônica no editor: o autor escreve as páginas sem mexer no JSON.
7. Depois, se fizer falta: crônica oculta com `reveal_when`.
8. Depois: inimigos como molde, em desenho próprio.

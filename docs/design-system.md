# Design system

O visual do app é a identidade **Bronze**: pixel art 2D em pergaminho escuro, couro e bronze, com Pixelify Sans nos títulos e rótulos
curtos. Ela substituiu a identidade antiga (o Desbotado, de fumaça, sépia e bordas pontilhadas): paleta, fonte, ícones,
molduras, botões, campos e a barra lateral já são pixel; sem cantos arredondados, sem manchas, linhas sólidas. A mecânica de desbotar o que já passou continua. Este documento é a referência dos
valores e das decisões; as regras de como escrever estilo estão na [rule 11](../.agents/rules/11-design-system.md) e as
de movimento na [rule 12](../.agents/rules/12-movimento.md) (detalhes em [`movimento.md`](movimento.md)). O porquê da
estética e da arquitetura do app está em [`desenho-ui.md`](desenho-ui.md).

## Onde está cada coisa

| O quê                                 | Arquivo                                             |
| ------------------------------------- | --------------------------------------------------- |
| Tokens (a única fonte de valor)       | `frontend/app/src/styles/tokens.css`                |
| Reset, foco, seleção, texto escondido | `styles/base.css`                                   |
| Botão, campo, cartão                  | `styles/primitives.css`                             |
| Título, abertura, nota                | `styles/typography.css`                             |
| Pilha e coluna de página              | `styles/layout.css`                                 |
| Folha                                 | `styles/sheet.css`                                  |
| Componentes `dv-*`                    | `src/app/shared/ui/*`                               |
| Testes de contraste e de regra        | `tools/tokens.spec.ts`, `tools/design-lint.spec.ts` |

## Tokens

**Superfícies frias, metais quentes.** O fundo e as superfícies são um verde-acinzentado bem escuro (matiz 165, croma baixo), e o texto, a tinta e o bronze são quentes (matiz 80 a 90): o contraste de temperatura separa o que repousa do que é metal e escrita, e o acento tijolo (matiz 43) é a única cor saturada de ação. Os tons de estado variam de brilho e matiz (verdigris, âmbar claro, tijolo-vermelho e poente), e o desfecho continua com ícone e texto, nunca só cor.

Todos começam por `--dv-`. Mudar um valor é mudar o tema inteiro; por isso nenhum estilo escreve valor próprio.

| Grupo                 | Tokens                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Paleta**            | `parchment`, `ink`, `clay`, `verdigris`, `brick`, `amber`, `dusk`, `bronze` e `bronze-low` (aro das molduras)                                                                                                                                             |
| **Superfícies**       | quatro degraus que sobem de verdade (≥ 1,1:1 entre vizinhos, medido pelo teste de tokens): `surface-0` (fundo do app), `-1` (painel: o que contém controles), `-2` (página: cena, ficha, o que se lê), `-3` (destaque que se sobrepõe: o aviso "N novas") |
| **Papéis**            | `text`, `text-muted`, `text-disabled`, `speaker` (quem fala: tinta), `accent` (tijolo queimado, o `clay`: **só ação**; + `hover`, `pressed`, `disabled`), `on-accent`, `ok`, `warn`, `info`, `danger`, `selection`                                        |
| **Tom de status**     | `ok`, `warn`, `info`, `danger`: cor de ícone e texto (passam em todas as superfícies, sem fundo próprio)                                                                                                                                                  |
| **Contorno**          | `line` (decoração), `border-control` (≥ 3:1, carrega significado), `border-disabled`, `focus-ring`                                                                                                                                                        |
| **Memória por idade** | `fade-floor-text` (0,65, texto de leitura), `fade-floor-quiet` (0,85, cores de tom)                                                                                                                                                                       |
| **Tipografia**        | famílias (`font-narration`, `font-note`, `font-ui`), tamanhos (`text-display`, `-title`, `-section`, `-narration`, `-ui`, `-note`), `tracking-label`, `leading-*`, `weight-regular`                                                                       |
| **Espaço e forma**    | `space-1`, `2`, `3`, `4`, `6` e `8`, `touch` (44 px), `border-width`, `focus-*`, `size-pip`, `size-dot`                                                                                                                                                   |
| **Medida**            | `gutter` (a margem lateral da página), `measure-table` (medida de leitura dos campos e textos do roteiro), `-sheet`, `-dialog`, `-ornament`, `rail-width-*`, `sheet-max-height`                                                                           |
| **Camada**            | `z-raised`, `z-sticky`, `z-overlay`                                                                                                                                                                                                                       |
| **Elevação**          | `shadow-float` (folha, diálogo); o pressionado troca a moldura do botão                                                                                                                                                                                   |
| **Movimento**         | `duration-*`, `ease-*`, `stagger`, `motion-distance`                                                                                                                                                                                                      |

### Contraste

O contraste é medido por `tools/tokens.spec.ts` (WCAG): texto ≥ 4,5:1 sobre as superfícies, texto de cada tom sobre o
fundo do tom, texto do botão de acento em repouso, `hover` e pressionado, texto selecionado; contorno de controle, anel
de foco e texto desabilitado ≥ 3:1. O que desbota é medido **por papel** sobre a superfície 0, que é onde o feed mora.
`--dv-line` e as camadas `--dv-frame-*` são decoração e ficam abaixo disso de propósito: nada essencial depende delas.

### A exceção do favicon

O favicon (`frontend/app/public/favicon.svg`) roda fora da página e não enxerga `var(--dv-...)`, então é o único lugar com
cor fixa (hexadecimal). O lint de estilo não varre `public/`; quem guarda a exceção é `tools/favicon.spec.ts`: o desenho
tem de ser o de `dv-midir` e cada cor, o valor atual do token que ela tinha. Mudou um token ou o desenho da Midir: o teste
falha até o `favicon.svg` ser gerado de novo. O `favicon.ico` de reserva (16, 32 e 48 px) foi gerado uma vez a partir do SVG, com ferramenta de conversão fora do projeto; se o desenho mudar, gere-o de novo.

## Elevação

O app é plano. Quem **repousa** se separa por superfície (0 a 3) e pela **moldura em pixel**, desenhada **só em CSS, sem imagem**:
as cores são os tokens `--dv-frame-*` (aro de bronze, costura, tira de couro) e o tamanho é múltiplo de `--dv-pixel` (2 px).
O **cartão** (`.dv-card`) usa o `::before` para o aro, a costura e o couro, por camadas de sombra interna (`--dv-frame-panel-shadow`;
`--dv-frame-read-shadow` na página de leitura, com o bisel invertido), e o `::after` para um rebite em cada quina. **Botões, campos e a folha**
usam as mesmas camadas direto no `box-shadow` (`--dv-frame-button-shadow`; pressionado, bloqueado e campo usam `--dv-frame-button-pressed-shadow`,
o bisel invertido). A espessura é reservada por `--dv-frame-panel` (8 pixels) e `--dv-frame-button` (4 pixels); a cor da superfície e do botão vem sempre dos tokens.
Mudou a cor do bronze ou do couro: troque o token. Mudou o desenho: edite as camadas em `tokens.css`.
O botão de perigo não usa a moldura: fica com contorno liso na cor de erro, que não se perderia no bronze.
O selo é informação: sem caixa nem fundo, só ícone, texto em caixa-alta e um filete, para nunca parecer um botão.
**Sombra** só em quem flutua (folha, diálogo), sempre pelos tokens `shadow-*`. Nada de gradiente de cor.

## Tipografia

**A interface toda é Pixelify Sans** (títulos, rótulos, notas, botões, campos); só a **prosa da história** (a narração do
feed, a premissa) fica em IM Fell English, em 15 px ou mais (a fonte é irregular em tamanho pequeno), para a leitura longa não cansar. Informação operacional ("já agiu", "fora de combate") não
vai em nota fraca: vira selo com texto. O **selo de desfecho** abre a nota mecânica de cada teste, ataque, dano e cura no feed ("Sucesso", "Errou", "Ferido", "Curado"...): ícone, texto e tom, não clicável, e a cor do desfecho fica só nele.

**Fonte pixel (Pixelify Sans, OFL).** É a fonte da interface; a prosa da história segue em IM Fell English, porque leitura longa em pixel cansa. Vem do pacote `@fontsource/pixelify-sans` (peso 400, subconjunto
`latin`), copiada pelo build como as outras, sem CDN. Medido no navegador: cobre todas as letras acentuadas do
português, os dígitos e a pontuação comum (`& ( ) % # @ « » “ ” …`); **não** cobre `≤ ≥ №` nem letras fora do
latim básico e do Latin-1 (`Ł ő ğ`), que caem na fonte de reserva da pilha. Texto que o autor digita (nome de campanha,
de personagem) usa a pilha completa, nunca só a fonte pixel. Justificativa da dependência (regra 5): a fonte desenhada à mão
no protótipo só tinha letras, dígitos e nove símbolos, e quebrava com texto livre do autor.

## Sprites

Sprite é ilustração ou cena animada em várias cores (a mão, o dado, a chave, o baú vazio); ícone é a grade de 8 por 8 de uma cor só
(`icon-pixels.ts`). Se for pequeno, parado e de uma cor, é ícone. Para um sprite novo não destoar do resto:

1. **Escala:** cada pixel do sprite vale um `--dv-pixel` (2 px): o dado de 48 quadros ocupa 6 rem, a mão de 128 ocupa 16 rem. Só a
   chave da abertura de tela dobra isso em tela larga (64 quadros: 8 rem, e 16 rem a partir de 40 rem). Nunca escala fracionada nem
   suavizada (`image-rendering: pixelated`).
2. **Paleta fechada:** as cores estão só em `frontend/app/tools/sprites-paleta.json`, por material (contorno, osso, bronze, pele,
   manga, madeira), com no máximo 3 tons cada. Os scripts leem esse arquivo; ninguém escreve cor em Python. O bronze imita os metais da
   moldura (`--dv-frame-hi`, `-mid`, `-lo`) e o contorno é o escuro da moldura (`--dv-frame-seam`), dentro de uma tolerância medida.
3. **Pixel chapado:** transparência só 0 ou 255, sem meio-tom nem suavização; contorno de 1 pixel só na silhueta (as dobras de
   dentro se leem pelos tons, não por linha); luz vinda de cima à esquerda; três tons por material. O dado e a mão saem do mesmo
   renderizador (`tools/malha.py`: z-buffer, malha por seções e elipsoides) e seguem o desenho da chave.
4. **Quadros:** quadrados, de lado múltiplo de 8, lado a lado numa folha só; no máximo 48 KiB por folha.
5. **Por script:** o PNG sai de um script em `tools/` (sem Blender nem editor de imagem), e se versiona o PNG junto.

`tools/sprites.spec.ts` confere os itens 2, 3 e 4 em todo PNG de `public/sprites`, inclusive os que ainda não existem: sprite fora da
paleta, com meio-tom ou pesado demais reprova o `scripts/check`. Cor nova é decisão de design: entra no JSON, com o motivo no commit.

## Layout e responsividade

Móvel primeiro. **Toda página ocupa 100% da largura que o shell lhe dá, sem teto e sem coluna centrada**, com a mesma
margem lateral em todas as telas (`--dv-gutter`: `space-4` no celular, `space-6` a partir de 56rem); o que se ajusta é o
espaçamento (`gap`). **A leitura segue vertical**: os blocos de uma tela se empilham, um por linha, na ordem em que se
leem, mesmo com a página larga. Colunas só na mesa (duas ou três, por consulta de contêiner: **62rem** e **88rem** de
quadro, a coluna da história é a que cresce), na grade de cartões e no roteiro. Os pontos de quebra da janela são
**fixos e documentados** (CSS não aceita variável em `@media`): **56rem** (a barra lateral fica fixa) e **90rem** (a lateral
da mesa estreita). `measure-table` é só a medida de leitura de campos e textos do roteiro; `-sheet`, `-dialog` e
`-ornament` são de folhas e do filete. Componentes que mudam com o espaço que recebem usam `@container`.
Áreas seguras (`env(safe-area-inset-*)`) e `dvh` onde há barra fixa.

## Componentes

Todos em `frontend/app/src/app/shared/ui/`, com spec e story. O contrato (entradas, estados, teclado, ARIA, movimento)
está no JSDoc de cada um.

| Componente                               | Para quê                                                                                                                                                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dvButton` (diretiva)                    | botão: `dvBlocked` (bloqueado com motivo, continua focável), `dvLoading` (em envio: bloqueia na hora; o ponto só aparece após 300 ms e fica ao menos 600 ms), `:active`, tons e `danger` (remover, descartar), hover só com ponteiro    |
| `dv-emblem`                              | emblema de uma campanha (ícone e tom do id), decorativo; card e barra lateral                                                                                                                                                           |
| `dv-field` + `dvInput`                   | rótulo, dica e erro de `input`, `select` e `textarea`                                                                                                                                                                                   |
| `dv-stepper`, `dv-copy-field`, `dv-pips` | valor com − e +, texto para copiar, pontos de vida (mudança animada)                                                                                                                                                                    |
| `dv-notice`                              | aviso com ícone: informação, confirmação, atenção, erro; dispensável                                                                                                                                                                    |
| `dv-badge`                               | selo de estado: anotação sem caixa (ícone, texto em caixa-alta e filete), tom na cor; `pending` pulsa                                                                                                                                   |
| `dv-state`                               | carregando (só aparece após 300 ms, guardando o lugar e já anunciado ao leitor de tela; `immediate` pula a espera), vazio (com `chest`, o baú aberto e centrado, para a tela ou seção inteira), erro ou indisponível, com ação opcional |
| `dv-key-value`                           | pares rótulo e valor (`dl`)                                                                                                                                                                                                             |
| `dv-disclosure`                          | parte que abre e fecha (accordion, sobre `details`): caixa com a barra do título, seta junto dele e, em `detail`, o que há dentro enquanto fechada; `autoOpen` só abre                                                                  |
| `dv-help`                                | ajuda sob demanda: um "?" que abre um balão com a explicação; para o que ensina, nunca para o que decide                                                                                                                                |
| `dv-suggest`                             | escrever e escolher entre sugestões no mesmo campo, para o que nasce ou se liga ali (a linha nova do roteiro, um item nas ligações)                                                                                                     |
| `dv-choice`                              | escolha única em cartões grandes (rádios nativos)                                                                                                                                                                                       |
| `dv-tabs`                                | divide uma lista em poucas visões por status (Em jogo, Encerradas, Arquivadas), uma por vez, com contagem; texto neutro, a cor fica nos selos das linhas; a tab vai na URL (`?aba=`)                                                    |
| `dv-select`                              | escolha de um item numa lista, com rótulo, dica e erro (`select` nativo); "(nenhum)" é a opção de valor vazio                                                                                                                           |
| `dv-blank`, `dv-blank-field`             | parte de uma linha do roteiro (regra, ação, condição) que se troca: texto sublinhado, menu ao lado na tela larga, folha no celular; e o campo curto dentro da linha                                                                     |
| `dv-list-editor`                         | lista editável (assuntos de um NPC): itens recolhidos, formulário projetado, subir, descer, remover e acrescentar                                                                                                                       |
| `dv-character-card`                      | a ficha (pontos de vida, atributos, inventário): na folha "Ficha" e no painel da mesa larga                                                                                                                                             |
| `dv-steps`                               | os passos de um caminho curto (Mesa, Personagem, Sala), com o atual marcado                                                                                                                                                             |
| `dv-brand`                               | a marca: o ícone da Midir e o nome (cabeçalho `md`, abertura `lg`; `compact` deixa só o ícone à vista, para a barra lateral recolhida)                                                                                                  |
| `dv-midir`                               | a Midir, o mascote: cobra de bronze enrolada num cajado com um d20; `illustration` (medalhão com estrelas) ou `icon` (disco escuro com aro de bronze, igual sobre qualquer fundo); decoração, ou imagem com `label`; só tokens          |
| `dv-sidebar` (`layout/sidebar`)          | a barra de navegação: marca, início (com os rascunhos, se há algum), campanhas (a ativa abre as partes), mesa atual e configuração; aberta (15rem) ou só ícones; hospedada pelo shell                                                   |
| `dv-ornament`                            | filete com losango: abre tela e separa capítulos (decoração)                                                                                                                                                                            |
| `dv-icon`                                | conjunto fechado de ícones decorativos                                                                                                                                                                                                  |
| `Sheet`, `dv-sheet-head`                 | folha modal que sobe do pé, com saída animada; no celular tem alça e se arrasta para baixo para fechar (`sheet-drag.ts`)                                                                                                                |
| `dv-confirm-sheet`                       | folha de confirmar o que não tem volta (revelar, fim do turno, remover, descartar alterações)                                                                                                                                           |

**Folhas:** todas têm a mesma forma: cabeçalho (título igual ao rótulo do botão que a abriu e fechar por ícone), corpo e
rodapé `.dv-sheet__foot` com a ação primária à direita. No celular sobem do pé, com a alça (duas barras no topo do cabeçalho) e se arrastam para baixo, pela alça ou pelo cabeçalho, para fechar: passou de um terço da altura, ou soltou rápido, fecha; senão volta ao lugar. Fechar por ×, Esc e fundo continua valendo, e o arrasto é só um atalho a mais; na tela larga (≥ 64rem) viram um
diálogo centrado na horizontal e preso perto do topo, de até `--dv-measure-dialog`. Ações que gastam a vez (`Ir`, `Atacar`) pedem a confirmação dentro
da própria folha. Escolhas curtas (habilidade, dificuldade, alvo, arma, modificador) usam `dv-choice`; botões em envio
usam `dvLoading` e mantêm o rótulo.

**As telas de entrada** (entrar, personagem, sala de espera) usam o **palco** `.dv-stage`: no celular uma coluna; a partir de
64rem, o contexto à esquerda (passos, título em `.dv-display`, texto, ornamento, resumo da ficha) e a tarefa à direita.
A **home** é capa + painel: à esquerda a apresentação, a premissa da campanha e as mesas guardadas ("Continuar" na mais
recente), à direita "Tenho um convite" (recolhido); criar mesa fica em `/c/:id/nova-mesa`. O cabeçalho e todas essas telas compartilham a mesma margem lateral (`--dv-gutter`). **Os passos têm um lugar só**: o topo da tela, acima do título e fora de cartões. Criar mesa também é uma tela de palco (`/c/:id/nova-mesa`), em tela cheia como entrar e personagem, fora do quadro da campanha: a lista de mesas só aponta para ela com um botão, porque uma página de lista com formulário não é um passo do caminho.

**Hierarquia sem peso de fonte** (as duas fontes só têm peso 400): escala (`.dv-title`, `.dv-section`, marca em `text-display`),
rótulos em caixa-alta com espaçamento (`tracking-label`), superfície, ornamento e cor com papel único (tijolo = ação e
seleção (o cartão escolhido de `dv-choice` também usa o tijolo); tinta = quem fala). Três tipos de bloco: **painel** (`.dv-card`, controles), **página** (`.dv-card.dv-card--page`, o que se
lê: mais clara, com filete de tinta no topo) e **sem caixa** (narração, grupo).

O **cartão** e a **lista** não são componentes: são as classes `.dv-card` e `.dv-stack` (não havia comportamento a
encapsular). O **tooltip** é a diretiva `dvTooltip` (`shared/ui/tooltip`): um rótulo curto num balão, **só apoio**. `dvTooltip="texto"`, ou `dvTooltip` sem valor para usar o `aria-label` (botão só com ícone: subir, descer, tirar, fechar); `dvTooltipIfClipped` só abre quando o texto está cortado (nome de mesa, premissa do card, o que a pessoa disse ao mestre). Abre ao pousar o ponteiro (após 500 ms) ou no foco por teclado; **não abre no toque**, onde o rótulo do próprio elemento basta. Fecha com `Esc` (só o balão, não a folha por baixo), ao sair do foco e ao sair do elemento e do balão (WCAG 1.4.13: dispensável, persistente, sob o ponteiro). O `aria-label` segue sendo o nome acessível; o balão só vira `aria-describedby` quando diz outra coisa. Substitui o `title` nativo. **Limite:** o texto cortado só aparece por mouse (teclado e toque não alcançam o balão, e os elementos cortados nem são focáveis); por isso só vale onde o corte é raro e o inteiro existe em outro lugar (o nome da mesa tem no máximo 40 caracteres e vai nos rótulos das ações; a premissa inteira está na visão geral da campanha). Decisão (rule 13): tooltip, não popover nem aviso, porque é rótulo de apoio que ninguém precisa para decidir; o **popover** (`dv-popover`, explicação opcional que se abre por toque ou clique) ficou adiado até haver dois usos reais (rule 11): hoje os 10 avisos `info` são estado ou resposta, não ajuda opcional.

A **lista de registros com ação por linha** (mesas guardadas, só no servidor e arquivadas) é `<ul class="dv-records" role="list">` com `dv-record` por linha (`shared/ui/record`): nome (texto livre, até duas linhas), anotações (`dvRecordMeta`) e ações (`dvRecordActions`, a principal primeiro, no máximo 3). O arranjo vale em qualquer largura e não depende do texto: abaixo de 40rem de largura do quadro as ações ficam numa linha própria **abaixo**; acima, à direita. Nomes iguais na mesma lista mostram o dia e a hora exatos em vez de "ontem". A contagem fica nas tabs (o título da lista é só para leitor de tela) e a lista mostra todas as linhas, sem corte silencioso (o servidor limita as mesas ativas). Decisão (rule 13): uma lista, não cartões soltos nem tabela, porque são poucos campos e ações por linha; o menu de ações (3 ou mais secundárias) fica para quando houver caso real.

**Tabs** (`dv-tabs`, `shared/ui/tabs`) só dividem uma lista em poucas visões por status, uma por vez (mesas em jogo, encerradas, arquivadas): a navegação do app é a barra lateral. Padrão ARIA `tablist`/`tab`/`tabpanel`; ← e → movem a escolha e o foco, Home e End vão às pontas; o texto é neutro (a cor de status mora nos selos das linhas, e uma tab junta vários status); a tab escolhida vai na URL (`?aba=`) para o voltar do navegador e os links funcionarem. Em tela estreita as tabs dividem a largura. Escolhido no lugar de filtros em fichas: cada mesa está em um só status, e a contagem na tab mostra o que há em cada um sem abrir.

O **toast** é o serviço `Toasts` e a `dv-toast-region` (`shared/ui/toast`), uma só, no fim da página do shell: **confirmação passageira de uma ação, com no máximo uma ação (desfazer)**. Erro e o que exige ação **nunca** viram toast: ficam no aviso, na página, e não somem sozinhos. **Há um toast por vez**: o novo toma o lugar do anterior (que fecha como `replaced`; um Desfazer que ainda estava à vista deixa de valer). Fica 5 s (8 s quando tem Desfazer; mais para frase longa), **pausa** com o ponteiro ou o foco sobre ele, e `Esc` ou o × o dispensa. Fica no canto inferior direito a partir de 56rem; no celular ocupa a largura da tela, acima da área segura. Na mesa ele sobe acima do cartão do chat e fica à esquerda do painel do anfitrião. Fica presa ao canto da janela (não ao fim do conteúdo) e não cobre o título nem as ações do alto. O foco que levamos ao Desfazer não pausa o tempo, mas qualquer tecla apertada dentro do toast sim; o botão Desfazer é ligado ao texto por `aria-describedby`. A região viva (`role="status"`) inclui os botões, então o leitor de tela pode ler "Desfazer" junto da frase: limite aceito. Quando o foco estava no toast que fechou e ficou solto, vai ao `h1`. Decisão (rule 13): sucesso e confirmação passageira vão para toast. **Migraram:** o "Desfazer" de esquecer uma mesa, as confirmações da página Mesas (arquivada, restaurada, apagada), as das configurações (guardada, removida, conexão testada) e, no editor, "Agora é uma cópia", "Rascunho salvo" (só a pedido; o salvamento automático só muda a linha do título) e "Campanha finalizada". **Não migrou:** o "Desfazer" do editor (remover item, tirar grupo), que vale "até a próxima edição" e fica junto da barra de salvar, e o selo "Finalizada", que é estado; um toast com tempo fixo os tiraria do contexto. Ações que levam a outra tela (criar mesa, entrar, criar personagem) não mostram toast: a tela nova é a confirmação.

## Catálogo (Storybook)

```bash
cd frontend/app
npm run storybook          # abre o catálogo em http://localhost:6006
npm run build-storybook    # gera storybook-static/ (roda no scripts/check completo)
```

O catálogo é o protótipo de design (publicado no GitHub Pages a cada push na `main`). A barra lateral segue esta ordem, fixada em
`frontend/app/.storybook/preview.ts` (`storySort`):

1. **Introdução**: o que é o catálogo, como ver (viewports desktop 1440 e celular 390, aba de acessibilidade) e as regras do protótipo.
2. **Fundamentos**: Identidade e elevação, Tokens, Tipografia, Layout e responsividade, Movimento, Sprites e Ícones.
3. **Componentes**, em quatro grupos: Ação e entrada, Feedback e estado, Dados do jogo e Estrutura.
4. **Cenas e animações**: a cena do dado e a queda e morte.
5. **Layout**: a moldura em volta das telas (barra lateral).
6. **Telas**: as telas de cada parte do app, com os estados em desktop e celular (em construção, uma parte por vez).

O título de cada story é `Seção/Subseção/Nome` e define o id dela (`componentes-acao-e-entrada-botao--...`): renomear um título quebra
os links que apontam para ele.

Cada componente de `shared/ui` (e os da mesa que valem catalogar) tem um `*.stories.ts` ao lado, com os estados. As
stories se escrevem com o helper `story(imports, template)` de `src/app/testing/story.ts`: ele guarda a receita, e
`src/app/testing/stories.spec.ts` renderiza **todas** no Vitest, então uma story quebrada falha o teste (e
`tools/stories-list.spec.ts` falha se um arquivo de stories novo não estiver na lista de `src/app/testing/stories-registry.ts`). A introdução e as páginas de
fundamentos são `*.mdx` em `src/app/design/`, junto das stories de **Fundamentos/Tokens** e **Fundamentos/Movimento**; um texto novo
do catálogo entra ali, não em `docs/`, quando o leitor precisa dele ao lado do exemplo. A aba de acessibilidade (axe) mostra as
violações de cada story, e o mesmo axe é um **portão**: `npm run test:a11y` (a fatia `a11y` do `scripts/check`) roda o axe sobre
toda story, em quatro specs paralelos (`stories-N.a11y.spec.ts`), e falha com a regra, o elemento e o motivo. O axe roda no jsdom,
então **não julga contraste nem layout** (contraste tem a conferência dos tokens, em `tools/tokens.spec.ts`) e não substitui leitor
de tela nem aparelho real. A única saída para uma violação é corrigi-la; `AXE_EXCEPTIONS` (`src/app/testing/axe.ts`), por story e
regra, só existe para um caso justificado, só pode encolher (uma exceção sem uso falha) e hoje está vazia.

Nos specs, o elemento se acha **pelo papel e pelo nome** que o leitor de tela enxerga (`byRole`, `allByRole` e `accessibleName`
de `src/app/testing/query.ts`), não pela classe CSS: a classe é detalhe de implementação, e o teste que a usa quebra quando ela
muda de lugar sem que nada tenha mudado para quem usa. Um `byRole` que não acha o elemento também avisa de um botão que perdeu o
nome. Classe só onde papel e nome não alcançam (estrutura, rolagem, camada). `tools/spec-selectors.spec.ts` guarda a contagem de
seletores de classe com um teto que só pode baixar; ao migrar uma tela, baixe o `CEILING` de lá. `data-testid` só entra onde o
elemento não tem nome acessível natural e não deveria ter (decoração), nunca para esconder um nome que falta.

### Auditoria de HTML semântico por tela

`semanticProblems` (`src/app/testing/semantics.ts`) confere uma tela montada e diz onde está cada problema: um único `main` e
um único `h1`; títulos sem pular nível; nome acessível em todo botão, link, campo, caixa de marcar, opção e controle
deslizante; texto alternativo nas imagens; listas só com itens (um componente com `role="listitem"` conta); `aria-labelledby`
e `aria-describedby` que apontam para um id que existe; e nenhum id repetido. O que está `hidden` ou `aria-hidden` fica de fora,
como para o leitor de tela. Cada tela tem um teste no próprio spec que exige `[]`, então uma tela nova ou mudada que perca o
`h1`, pule um título ou deixe um botão sem nome falha no `scripts/check`. Telas cobertas: início, campanha (visão geral e mesas),
roteiro do editor, mesa, ficha, personagem, Livro, convite, entrada por convite, conta (logada e a entrada) e configuração.
O que fica de fora: leitor de tela de verdade e aparelho real (ordem de leitura, anúncios das regiões vivas), contraste e
layout (o jsdom não os mede) e as telas que só existem com a mesa em andamento em estados raros (fim de partida, queda). Stories não entram no build do app (`tsconfig.app.json`) nem exigem JSDoc.

**Telas** não são montadas à mão: a story roda o app de verdade (rotas, moldura, componentes e o `TableStore` reais) contra uma
mesa de mentira. `screen(servidor, { url, seats }, pronto, globais, play?)` de `src/app/testing/screen.ts` monta o app com
`provideRouter`, uma sessão em memória e o interceptador `fakeBackend` de `src/app/testing/fake-backend.ts`, que responde as
rotas da API a partir de dados escritos no arquivo da story (os da mesa ficam em `src/app/testing/demo.ts`). O que chega
depois da abertura (a revelação do texto novo, a queda da rede) entra como `moments` com um tempo, e `mode: 'loading' | 'down'`
faz a mesa nunca responder ou falhar. Estados que pedem um toque (a conversa, a folha de falar) usam `tapping('Ações',
'Conversar')` no `play`. Cada estado tem a versão desktop (1440) e a `Celular` (390). O teste de fumaça espera o seletor
`pronto` da tela em vez da estabilidade, porque a conexão ao vivo nunca termina.

O lobby (`Telas/Mesa/Lobby`) usa os mesmos dados de `testing/demo.ts` com `lobbyTable(quem, crew, sentados)`, e a mesa guardada da
anfitriã (`seatHost()`, com ou sem o código do convite). Quem entra sem personagem é levado pelo app à criação, e a story mostra isso.
O desfecho (`Telas/Mesa/Desfecho`) usa `endedTable(final, quem, marcos)`; a cena de queda (#97) está ligada à mesa real e também aparece em `Cenas e animações`.
A ficha (`Telas/Mesa/Ficha`) usa `richRules()` (recurso e campos do autor) com `MIRA_COMPLETA` ou `MIRA_VAZIA` via `tableWith`, e as
quatro folhas de ação abrem com `tapping`. O Livro (`Telas/Mesa/Livro`) mostra o do grupo (`BOOK_GROUP`, `BOOK_EMPTY`) e o da
anfitriã, que o app monta da campanha inteira e do estado inteiro (`HOST_CAMPAIGN`, `HOST_STATE`).
O início (`Telas/Início/Campanhas`) usa `catalogServer(campanhas, editor)`, sem nenhuma mesa; o convite (`Telas/Mesa/Convite`) e a entrada
(`Telas/Mesa/Entrar`) leem a prévia do convite e a recusa de entrada que a mesa de mentira devolve (`preview`, `joinError`), e
`filling` e `inOrder` preenchem um campo e tocam num botão antes da story abrir. Sem o código do convite o app leva o anfitrião
de volta à mesa, então "Convite sem código" não existe como tela.
A campanha (`Telas/Campanha/Visão geral`, `Mesas` e `Criar mesa`) usa `authorServer()`, o servidor de quem hospeda a máquina: com o editor ligado
ele também devolve as mesas da campanha (`editorTables`), as arquivadas (`archivedTables`) e o histórico de cada uma (`histories`);
`createError` faz a criação de mesa ser recusada, com `'sign_in'` para a falta de conta. `SEATS_TWO` guarda duas mesas no navegador.
A conta (`Telas/Conta/Conta`) usa `accountServer(contas)` com `ACCOUNT_FULL` e `ACCOUNT_NEW` (em `testing/demo-account.ts`): `state` diz como o
servidor responde a "quem sou eu?" (sem sessão, logado, sem HTTPS, sem contas, fora do ar ou sem resposta), `refuse` recusa entrar e
criar conta, e `recoveryCode` é o código que a criação devolve. `pressing(seletor)` toca no envio do formulário, que `tapping` não
distingue do seletor de modo. O teste de fumaça não roda o `play`: a `ready` das stories que dependem dele é o que existe antes.
O personagem (`Telas/Personagem/Criar`) abre a criação de uma mesa sem personagem: `maxHp` é a vida da prévia, `commandError` recusa gravar,
`SEAT_PLAYER_BY_ACCOUNT` entra pela conta (sem token) e `ACCOUNT_LIBRARY` traz a biblioteca com o que cada personagem vira (`fits`). A configuração
(`Telas/Configuração/Mestre de IA`) usa `llm` no servidor de mentira (`FakeLlm`, em `testing/fake-llm.ts`): `view` é o que o servidor guardou e a tela
grava de volta, `test` é o resultado do teste da conexão (ou `slow`, que nunca termina) e `state` faz a tela não abrir. O `<summary>` de um
`dv-disclosure` não é botão: `pressing('dv-disclosure summary')` o abre.
O Editor (`Telas/Editor/Página` e `Telas/Editor novo/Mundo` e `Mapa`) usa `editorServer()`, em `testing/demo-editor.ts`: com `editor: true` o servidor de mentira responde o que o roteiro lê
(`editorCampaigns`, com `writable`, `fullCampaigns`, `systems`, `report`) e aceita gravar; `editor: 'loading'` nunca responde e `editor: 'gone'` responde 404, que é o
editor de fora da máquina do servidor. `AUTHOR_CAMPAIGN` é a campanha por inteiro, com marcos e fatos, e `REPORT_PROBLEMS` a conferência com erro e avisos. Cada item
abre pelo endereço (`roteiro/npcs/0`). As seções de regras (`Telas/Editor/Regras e prévia`) usam `RULES_CAMPAIGN`
(recursos, ficha, kit e duas regras), `REPORT_RULES` e `REPORT_CYCLE` (a conferência com as regras em frase, e com um ciclo) e `PREVIEW`; `preview: 'error'` é o servidor que
não monta a prévia. Gerar com a IA usa `generate`: o rascunho (`DRAFT`), `'slow'` (nunca termina) ou `{message, code}` (com `draft_invalid`, a IA devolveu uma campanha com problemas).
O NPC (`Telas/Editor/NPC`) abre o primeiro NPC e, quando o estado pede, o grupo de atributos e os toques nos contadores (`pressing`); `npcLife` diz o que o servidor responde da vida (a fórmula do sistema padrão, `{ max_hp: null }` para a sorteada, ou `'error'`).
`filling` espera a tela redesenhar antes do passo seguinte, porque um botão bloqueado até o texto chegar engole o clique que vem junto.

## A mesa

Pensada pela tarefa: quem joga lê a história o tempo todo e age uma vez por turno.

- **Celular:** uma coluna. Situação do turno ("Sua vez de agir", "Você já agiu · falta Zed"), cena (com a descrição sempre à vista, sem accordion)
  e grupo, depois a história; a **barra de ações vem no fim da página**, depois da história (não fica presa): a barra é uma linha só (com o mestre de IA, no celular, são quatro botões e a linha quebra: o último ocupa a de baixo): o botão **Ações**, o botão **Ir** (que abre a folha com os destinos; mover o grupo é o gesto mais comum, então não
  fica escondido no menu) e, com LLM, **Falar**, em destaque. Ações abre, **no próprio lugar**, um menu em grade de duas colunas com Testar habilidade, Atacar, Conversar
  e Ficha, todos do mesmo tamanho; escolher um fecha o menu antes de a folha abrir (nunca uma folha sobre outra) e Esc o fecha. Decisão (rule 13): menu
  em linha, não popover nem folha, porque a barra cresce com as ações do projeto e uma folha sobre a folha da ação seria modal sob modal. Custo aceito: Testar habilidade e Atacar passam de um toque a dois (Ações, depois o item; Ir fica a um toque); em troca, a barra tem sempre a mesma forma. O menu tem teto de altura (40% da janela) e rola por dentro. Quem leu mais acima vê "N novas" quando chega algo; tocar leva ao fim e o foco vai para a história.
- **Altura baixa (celular em paisagem, ou zoom alto; `max-height: 30rem`):** os avisos da barra ficam limitados (4rem), para ela não
  tomar a tela; com o menu fechado a barra é uma linha, e ao abrir o menu ele rola para dentro da janela.
- **Tela larga (≥ 64rem):** situação, cena e grupo à esquerda e rolam com a página; só a barra de ações fica presa no
  topo dessa coluna, com a história, que ocupa o resto da largura, ao lado. A página rola: **não há rolagem aninhada**.
- **Tela muito larga (≥ 90rem): três painéis.** Cena e grupo à esquerda, a história no meio, e à direita a **ficha de quem
  joga** (visível e recolhível) (`dv-character-card`, o mesmo conteúdo da folha "Ficha") com as ações presas logo abaixo; o botão
  "Ficha" some. A lateral estreita (`rail-width-three`) para dar lugar ao terceiro painel.
- **A história:** o turno é um cabeçalho de capítulo (ornamento e o número em itálico); a narração é o protagonista, e a
  linha de como foi resolvido fica logo abaixo dela, sempre à vista, em tinta e fonte de nota (sem accordion).
  Com o mestre escrevendo, a narração aparece no fim da história, **frase a frase** (nunca letra a letra), com "O mestre
  está escrevendo…" embaixo; se não for valer, o texto parcial sai e uma nota diz que vale o resumo. Fica no feed, e
  não em aviso ou folha, porque é onde o texto final vai morar. Sem streaming no servidor, nada muda. O aviso de escrita, como a linha
  "Enviando…" das ações, só aparece depois de 300 ms e, à vista, fica ao menos 600 ms.
  O cartão da cena **não tem saídas**: ir é o botão **Ir** da barra, que abre a folha com os destinos (decisão de 2026-12-06: um caminho só e a tela mais folgada).
- **Ordem do HTML = ordem de leitura e de foco** (situação e cena, história, minha ficha, ações), sem `order` para reordenar. O
  "Pular para as ações" (`.dv-skip`, visível só com foco) leva ao primeiro botão que ainda age. O `.shell` usa
  `overflow: clip` (não `hidden`) para não quebrar o `sticky`.
- Sem conexão, sessão vencida ou mesa sumida, as ações ficam **bloqueadas com o motivo** (em vez de falhar com erro cru).
- O leitor de tela só anuncia o que chega depois do carregamento; dano e cura levam ícone e texto, não só cor; o turno
  atual diz "agora".

## Como mudar ou criar

1. **Valor novo?** Entra em `tokens.css` com o papel comentado e, se for cor, com o par de contraste em `tokens.spec.ts`.
2. **Estilo novo?** Só `var(--dv-...)`; `scripts/check` roda o design-lint.
3. **Componente novo?** Primeiro procure um existente que sirva ([rule 11](../.agents/rules/11-design-system.md)); componente de `shared/ui` entra com a story dos estados.
4. **Movimento novo?** Responda a pergunta da [rule 12](../.agents/rules/12-movimento.md) no PR.

## Aceitação (por componente e por tela)

Teclado completo; foco visível ≥ 3:1; nome acessível; alvo ≥ 44 px nos controles principais (≥ 24 px nos densos); **botões de ação de modal ou folha separados nas pontas**
(`space-between`: Cancelar à esquerda, a ação principal à direita, nunca lado a lado; encostados fazem errar o toque quem tem
mobilidade reduzida, tremor ou mais idade; o rodapé `dv-sheet-foot` já faz isso, e `tools/tokens.spec.ts` falha se mudar);
informação nunca só por cor; `prefers-reduced-motion` respeitado; só tokens; sem rolagem horizontal em 320 px e texto a
200 % sem perda; `h1` por tela; leitor de tela anuncia o que mudou e não repete.

**Camadas** (`--dv-z-*`): `sticky` (10) para o que fica preso (cabeçalho, dock), `float` (50) para a pílula e o cartão da conversa (acima do dock),
`panel` (100) para o painel lateral do anfitrião e `overlay` (1000) para folhas e avisos. A mesa mora numa camada abaixo do cabeçalho do app,
então o painel do anfitrião começa **abaixo** dele (`top: var(--dv-bar-height)`): com `0`, o título e o × ficavam escondidos atrás do cabeçalho.

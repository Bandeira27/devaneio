# Movimento

Movimento é informação: ajuda a entender o que mudou, não enfeita. A regra está em [`12-movimento.md`](../.agents/rules/12-movimento.md);
aqui estão o catálogo, os tokens e os limites. Os valores vivem em `frontend/app/src/styles/tokens.css`.

## A pergunta

Toda animação responde sim a pelo menos uma: (1) ajuda a entender uma mudança de estado, (2) comunica uma ação ou
resposta do sistema, (3) mantém a continuidade entre elementos, (4) estabelece hierarquia ou profundidade, (5) torna a
interação mais intuitiva. Sem resposta, não existe. Nunca atrasa a operação: o estado final vale na hora.

## Tokens

| Token                     | Valor                 | Uso                                                                       |
| ------------------------- | --------------------- | ------------------------------------------------------------------------- |
| `--dv-duration-instant`   | 80 ms                 | pressionar                                                                |
| `--dv-duration-fast`      | 140 ms                | estado de controle, saída                                                 |
| `--dv-duration-base`      | 220 ms                | entrada, expandir/recolher                                                |
| `--dv-duration-slow`      | 360 ms                | folha, mudança de contexto                                                |
| `--dv-duration-narrative` | 600 ms                | só a tinta nova da narração                                               |
| `--dv-ease-standard`      | `(0.2, 0, 0, 1)`      | estados                                                                   |
| `--dv-ease-decelerate`    | `(0, 0, 0, 1)`        | o que entra                                                               |
| `--dv-ease-accelerate`    | `(0.3, 0, 1, 1)`      | o que sai                                                                 |
| `--dv-ease-emphasized`    | `(0.05, 0.7, 0.1, 1)` | folha e diálogo                                                           |
| `--dv-stagger`            | 60 ms                 | escalonamento (no máximo 3 itens)                                         |
| `--dv-reveal-step`        | 1000 ms               | tempo de ler ~80 caracteres: um passo da fila (nunca zera)                |
| `--dv-duration-pending`   | 480 ms                | pulso de "pendente" (botão, selo, estado)                                 |
| `--dv-duration-key`       | 900 ms                | só a chave da abertura de tela (uma volta, 8 quadros)                     |
| `--dv-duration-fall`      | 1200 ms               | só a vela que se apaga e a queda da caveira (cena de quem caiu ou morreu) |
| `--dv-motion-distance`    | 0,25 rem              | deslocamento de entrada                                                   |

Com `prefers-reduced-motion: reduce` os tokens de duração caem para 1 ms, o escalonamento para 0 e a distância para 0. `--dv-reveal-step` **não** cai, mas quem prefere movimento reduzido nem espera a fila: o texto novo entra inteiro, na hora (`RevealClock.skipsWait`). Para os demais a pausa é tempo de leitura, e o botão "Mostrar tudo" do dock a dispensa (`RevealQueue.skip`). A rolagem que acompanha o texto novo é suave (`behavior: smooth`) e, com movimento reduzido, direta.

## Catálogo

| Movimento                            | Onde                                                                           | Pergunta | Duração e curva                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pressionar                           | botões                                                                         | 2, 5     | `instant`, `standard`                                                                                                                                                                                                                                                                                                                                                                                 |
| Estado de campo e controle           | foco, erro, `hover`                                                            | 1        | `fast`, `standard`                                                                                                                                                                                                                                                                                                                                                                                    |
| Entrada e saída de aviso e pendência | avisos, "enviando…"                                                            | 1, 2, 3  | `base` ao entrar, `fast` ao sair                                                                                                                                                                                                                                                                                                                                                                      |
| Folha e diálogo                      | ações                                                                          | 3, 5     | `slow`, `emphasized` (sai mais rápido); no celular, soltar a folha arrastada e curta a devolve com `base`, `standard`, e a que fecha desce de onde foi solta, sem apagar                                                                                                                                                                                                                              |
| Barra do anfitrião                   | barra lateral da mesa (tela larga)                                             | 1, 3, 4  | `slow`, `emphasized` ao deslizar da borda direita; `fast`, `accelerate` ao sair (o bottom sheet usa a folha)                                                                                                                                                                                                                                                                                          |
| Expandir e recolher                  | avisos e opções (convite, ficha, aviso do mestre)                              | 1, 3     | `base` (sem animar `height`)                                                                                                                                                                                                                                                                                                                                                                          |
| **Tinta nova**                       | evento ou fala que chegou **depois** do carregamento                           | 1, 3, 4  | `narrative`, `decelerate`                                                                                                                                                                                                                                                                                                                                                                             |
| Narração em escrita                  | cada frase que chega do mestre e o ponto de "está escrevendo" (`dv-feed-list`) | 1, 2     | frase: `narrative`, `decelerate`, só opacidade; ponto: `dv-pulse` enquanto escreve                                                                                                                                                                                                                                                                                                                    |
| Envelhecimento                       | opacidade por idade                                                            | 4        | `slow` ao mudar o turno                                                                                                                                                                                                                                                                                                                                                                               |
| Mudança de hp                        | pontos de vida                                                                 | 1, 2     | `base`                                                                                                                                                                                                                                                                                                                                                                                                |
| Cópia feita                          | campo de cópia                                                                 | 2        | `fast`                                                                                                                                                                                                                                                                                                                                                                                                |
| Aviso "N novas"                      | feed da mesa                                                                   | 2, 5     | `base` ao entrar, `fast` ao sair                                                                                                                                                                                                                                                                                                                                                                      |
| Troca de rota                        | páginas                                                                        | 1, 3     | `fast` sai, `base` entra (`withViewTransitions`): só a página "vira", o cabeçalho fica parado                                                                                                                                                                                                                                                                                                         |
| Pendência                            | botão em envio, "mestre pensando"                                              | 1, 2     | pontos de fumaça (`pending`), só enquanto pendente e só após 300 ms de espera (no botão ficam ao menos 600 ms)                                                                                                                                                                                                                                                                                        |
| Itens do feed em fila                | o que chega depois de uma ação                                                 | 1, 3     | o mesmo `narrative`; a espera é da fila da mesa, não do CSS: o item só existe na tela quando chega a vez dele (1 `--dv-reveal-step` antes do primeiro, 1 a 3 por item conforme o texto). Só o jogador dispensa a espera: "Mostrar tudo" mostra o que falta de uma vez, e o movimento reduzido já recebe o texto inteiro; fora isso, lote grande e toque esperam, e a tela acompanha com rolagem suave |
| Cards de campanha                    | tela inicial                                                                   | 3, 4     | `base`, `decelerate`, escalonado em até 3 (`--dv-stagger`); apontar muda só contorno e cor                                                                                                                                                                                                                                                                                                            |
| Tooltip                              | balão de rótulo (`dvTooltip`)                                                  | 2        | `fast`, só opacidade; sai na hora                                                                                                                                                                                                                                                                                                                                                                     |
| Toast                                | confirmação passageira (`dv-toast-region`)                                     | 1, 2     | entra com `dv-enter` e sai com `dv-leave`                                                                                                                                                                                                                                                                                                                                                             |
| Mapa que se arruma                   | cartões do mapa do editor, ao ligar ou desfazer (`dv-world-map`)               | 1, 3     | cartões: `slow`, `standard`, só `transform`; linhas que mudaram de caminho: `slow`, `accelerate`, só opacidade; o quadro rola suave até o item aberto (direto com movimento reduzido); ao abrir o mapa nada anima                                                                                                                                                                                     |
| Item atual da barra lateral          | barra lateral do app (`layout/sidebar`)                                        | 1, 3     | a marca na borda aparece com `base`, `standard`                                                                                                                                                                                                                                                                                                                                                       |
| Cena do dado                         | rolagem (d20 ou 2d6) que acabou de chegar (`dv-dice-overlay`)                  | 1, 2     | `dice` (900 ms), só `transform` em sprite e `opacity`; sobreposição centrada que escurece a mesa por ~2 s e sai com `dv-leave`; sem movimento reduzido não há cena                                                                                                                                                                                                                                    |
| Chave de abertura de tela            | toda troca de tela (`dv-state` com `cover`, no shell)                          | 1, 2     | entra seca (opaca desde o primeiro quadro) e sai com `dv-leave` (`fast`); a chave usa `key` (900 ms), uma volta em 8 quadros por `steps()` e `transform`; aparece na hora e fica ao menos 600 ms                                                                                                                                                                                                      |

Estado atual do app: pressionar e estados de botão, entrada e saída de avisos e pendências (`dv-enter`/`dv-leave`), folha (`dv-sheet-in`/`-out`, com fundo no mesmo ritmo), mudança de hp, cópia, pendência (`dv-pulse`), troca de rota com a página virando e a chave de abertura de tela e a tinta nova (`reveal` do feed, só no que chegou depois do carregamento) existem. Os tokens ainda sem uso estão numa lista de espera no `design-lint.spec.ts`, que só pode encolher.

**A cena do dado (exceção aprovada pelo dono em 2026-12-07; virou sobreposição em 2026-12-09).** `dv-dice-scene` encena a
rolagem de um teste, um d20 ou dois d6 (2d6): uma mão 3D low-poly lança o dado (ou os dois cubos) numa bandeja e ele pousa
mostrando a face. Responde às perguntas 1 e 2 (a resposta do sistema a uma ação: o teste foi feito e deu isto). Sem mola,
quique nem confete: o dado rola por sprites e pousa.

- **É um momento de suspense, no centro da janela.** A cena não mora no texto da campanha: `dv-dice-overlay` a põe no
  centro da janela, sobre a mesa escurecida (`--dv-scrim`), como a chave de troca de tela, para todos os jogadores ao mesmo
  tempo. Usa `popover="manual"` (camada de cima, sem tirar o foco de quem está digitando). Fica ~2 s (`DICE_SHOW_MS`: a rolagem
  de 900 ms e uma pausa para ver o resultado) e sai com `dv-leave`. Enquanto está à vista, o toque no fundo não chega à página
  (exceção, como a chave, à regra de nada bloquear clique), mas nunca prende: um toque em qualquer ponto ou Esc a dispensa
  na hora. Com movimento reduzido não há cena; o resultado fica só por escrito.
- **O resultado fica por escrito, e só aparece quando o dado pousa.** A face vem do motor (`EventView.d20`, de um teste de um
  único d20, ou `EventView.d6`, o par de faces de um teste de 2d6; o `text` do evento já as mostra a quem vê). Para não
  estragar o suspense, a fila da história (`RevealQueue`) trata a rolagem em dois tempos: na vez dela a cena começa, e o
  texto do resultado só entra 900 ms depois (`RevealClock.diceMs`, o `--dv-duration-dice`); o texto seguinte também espera
  esse tempo. O feed não leva cena nenhuma, e a cena é `aria-hidden`, só decora.
- **Só a rolagem que acabou de chegar.** A carga inicial e o histórico não encenam e entram de uma vez; só o que chega
  depois do carregamento ganha a cena, uma por rolagem, na ordem da fila. Sem animação (escolha do autor) ou com movimento
  reduzido (`diceMs` zero), não há cena nem espera extra: o texto entra na vez de sempre.
- **Escolha do autor.** O campo `dice_animation` da campanha (ligado por padrão, na Visão geral do editor; o jogador o lê na
  `RulesView`) diz se a mesa encena; desligado, o resultado aparece só em texto.
- **Só o que é barato.** Os quadros andam por `transform: translateX` com `steps()` sobre um sprite; o arco e a sombra que cresce
  são `transform` também, e o resto é `opacity`. A duração é o token
  `--dv-duration-dice` (900 ms), exclusivo da cena; com `prefers-reduced-motion` ela cai a 1 ms e o estado final aparece direto.
- **O gesto.** Palma para baixo, a mão segura o dado como uma bola por cima: os dedos descem pela frente e o envolvem, o
  polegar fecha por trás (cinemática inversa por dedo em `tools/mao_pegada.py`). Chacoalha duas vezes, recua, avança e solta
  com um estalo do pulso; os dedos se abrem e relaxam, sem parar em nenhuma pose. Na soltura (o quadro 13 dos 24, contados do 0: 56,52 % do
  tempo) o dado sai do sprite da mão e o CSS assume: voo até a bandeja num arco curto, girando, e uma sombra que cresce sob ele.
- **O número está no sprite.** A folha do dado pousado tem um quadro por face, de 1 a 20, com o número em algarismos de pixel
  dentro da face da frente; a cena escolhe o quadro pela face. Texto por cima vazava do triângulo, e o script recusa um
  algarismo que encoste na aresta. O dado em voo cresce de 16 a 48 pixels de sprite, cada quadro desenhado no próprio tamanho.
- **Sprites por script.** `tools/gerar_dado.py`, `tools/gerar_d6.py` (o cubo do 2d6, seis quadros com os pontos) e `tools/gerar_mao.py` (renderizador próprio, Pillow, sem Blender) geram
  `public/sprites/*`; mudou o desenho, rode os scripts e versione os PNGs. Como um sprite deve ser (escala, paleta, quadros) está em
  [`design-system.md`](design-system.md#sprites), e `tools/sprites.spec.ts` confere.

**A chave de abertura de tela (exceção aprovada pelo dono em 2026-12-07).** Carregando com `cover` é só uma chave 3D
low-poly girando, sem texto à vista. Responde à pergunta 2 (o sistema está trabalhando na tela que a pessoa pediu) e é um
indicador de pendência, não brilho nem decoração solta. Sem mola nem salto: uma volta inteira em 8 quadros por `steps()`, e
`transform` apenas.

- **Ela é a transição de telas.** Não há outra folha de transição. Toda navegação (`RoutePending`) cobre a página com a chave
  **na hora** e a mantém **ao menos 600 ms** (`MIN_VISIBLE_MS`), mesmo com a tela pronta: é a única animação que atrasa o
  estado final, por decisão do dono. Passando de 600 ms, ela some no instante em que a navegação acaba. A navegação
  ignorada (mesma URL) não cobre nada, e um redirecionamento mantém a cobertura sem piscar. Entra seca, opaca desde o
  primeiro quadro, para a chave aparecer inteira pelos 600 ms; só a saída tem fade (`dv-leave`). Enquanto está à vista, trava a rolagem do documento (`dv-scroll-locked`) e engole o toque: a página de baixo não rola nem recebe clique; a barra e o cabeçalho, fora dela, continuam livres.
- **Dentro do editor não há troca de tela** (pedido do dono, 2026-12-24). Outro item, outra aba ou a primeira gravação
  da campanha nova não cobrem com a chave nem viram a página: a pessoa continua no mesmo lugar (`staysInEditor`, em
  `layout/shell/same-editor.ts`). Entrar no editor e sair dele seguem com a chave.
- **Todas as chaves giram juntas.** Ao aparecer, a chave fixa o `startTime` da animação em 0 (`getAnimations()`), e passa a
  seguir o relógio do documento: em qualquer tela e a qualquer hora, duas chaves estão no mesmo quadro. Por isso a chave do
  shell que sai e a da tela que entra, uma sobre a outra durante o fade de saída, são o mesmo desenho.
- **As telas que carregam dados têm a sua chave.** O `cover` do `dv-state` aparece na hora, sem a espera de 300 ms dos pontos,
  para não abrir uma lacuna em branco entre a cobertura do shell e a tela.

- **A mensagem não some, só deixa de ser vista.** O `role="status"` e o texto ("Abrindo a mesa…") continuam no `dv-state`,
  fora da vista (`dv-visually-hidden`), para o leitor de tela. A chave é `aria-hidden`.
- **Só a abertura de tela.** O carregamento dentro de um componente (botão, feed, ficha) segue com os pontos de `pending`.
- **Tamanho.** 64 quadros por lado: 8 rem no celular e 16 rem a partir de 40 rem de largura (2 e 4 px por pixel do sprite,
  sempre inteiro, para não borrar).
- **Duração.** O token `--dv-duration-key` (900 ms), exclusivo da chave; com `prefers-reduced-motion` cai a 1 ms, roda uma vez e
  sobra o quadro 0, a chave de frente, ainda pelos 600 ms mínimos (o mínimo é temporizador, não movimento).
- **Sprite por script.** `tools/gerar_chave.py` gera `public/sprites/chave.png` (o bronze da paleta única, três tons).

**A cena de queda e morte (protótipo; exceção a aprovar pelo dono, story #97).** `dv-fall-scene` mostra quem caiu: uma vela
que se apaga (fora de combate, "{nome} caiu, ainda dá para salvar") ou uma caveira que cai reta, quica, rola de lado e fica caída e torta (morte de
verdade, com a placa "caiu de vez"). Responde às perguntas 1 e 2 (o sistema avisa quem precisa de ajuda e o que não tem volta).
Por enquanto só existe como stories (`Cenas e animações/Queda e morte`, no Storybook do Pages); nada dela está ligado à mesa nem ao contrato.

- **Por que uma vela.** Fora de combate não é morte: a luz se apaga, mas a brasa fica no pavio e dá para acender de novo (a cura). A
  caveira é o contrário, o fim que não volta. A chama usa o vermelho de `manga` e a fumaça o tom escuro do osso, as cores da paleta atual.
- **Camada, não véu.** Fica por cima da coluna da história, sem `--dv-scrim` e com `pointer-events: none`; `aria-hidden`,
  porque o feed e a faixa do grupo já dizem o que aconteceu. Diferente da cena do dado, **não bloqueia nada**.
- **Só o que é barato.** Quadros do sprite por `transform: translateX` com `steps()`, a queda da caveira por `translateY`
  e a entrada e a saída por `opacity`. A duração é `--dv-duration-fall` (1200 ms), exclusivo da cena;
  com `prefers-reduced-motion` cai a 1 ms e sobra o estado final (vela apagada com a brasa, caveira caída).
- **A queda da caveira (decisão do dono, 2026-12-14).** Ela cai reta, sem girar; ao tocar o chão o sprite vira o quadro
  achatado, ela quica já tombando de lado (1,25 rem), bate de novo, dá um saltinho (0,375 rem) e rola até 2 rem
  e fica caída, em quadros da folha (a rolada passa do ponto e volta um pouco). Cada caveira da mesma rodada termina
  numa pose diferente: torta, de costas olhando para cima ou deitada de lado (com quatro ou mais, a pose se repete,
  mas num ponto diferente). Sozinha, rola para a direita. Com várias, o rolo se espalha em passos iguais da esquerda para a
  direita (com três: esquerda, no lugar e direita) e nenhum par vizinho rola um para o outro; o lado esquerdo é o sprite
  espelhado por `scaleX(-1)`, que é `transform`. É a única
  exceção à regra de "sem mola nem salto" e vale só para a caveira: a vela só se apaga, sem cair. Cai de pouco acima do lugar
  dela (no celular, 4 rem), nunca do topo da camada, para não atravessar o texto nem sair da tela.
- **No celular.** Em coluna estreita (até 30 rem) várias figuras ficam lado a lado, em colunas que dividem a largura, o
  sprite sobre a placa (empilhar uma por linha estoura a altura de um celular baixo), e o rolo lateral é de 0,5 rem. Em
  camada também baixa (até 20 rem, como um celular de 640 de altura) o sprite fica no tamanho original, 3 rem (1x da
  folha, nunca escala fracionada), e uma figura só vai ao lado da placa, sem rolar. Verificado em 360 × 640, 375 × 667,
  390 × 844 e 412 × 915.
- **Tempo.** Cada figura espera a sua vez na fila da história (`--fall-delay`), apaga ou cai, e a placa entra depois
  (`base`, `decelerate`). Várias entram lado a lado, escalonadas em até 3 (`--dv-stagger`). A camada sai sozinha depois de 3 × `--dv-reveal-step` (`dv-leave`).
- **Na mesa (#97, a vela).** `dv-fall-layer` (`features/table/components/fall-layer`) mostra a `dv-fall-scene` por cima da
  coluna da história: uma faixa sem altura presa abaixo do cabeçalho (`.table__fall`) que a cena cobre, sem ocupar lugar
  no texto. A vela entra na vez do texto do evento (`RevealQueue`, junto com ele) ou logo que o jogador pula a espera, só
  para o que chegou depois do carregamento, e só para personagem (`EventView.fallen`); vários que caem juntos dividem a camada.
  Um toque em qualquer ponto ou Esc a tira (o toque segue adiante: a camada não pega evento) e, sem toque, ela sai depois
  de 3 passos de leitura mais a queda. Com movimento reduzido aparece já apagada. A caveira usa a mesma camada: cai o NPC com a marca do
  autor (`Npc.death_mark`, que chega em `EventView.fallen.skull`) e, na derrota da mesa, uma caveira por personagem, quando a
  tela alcança a partida perdida (todo o texto já apareceu). O cartão de desfecho espera a caveira sair (`defeatHeld`); uma mesa
  que já abre perdida não encena nada. A caveira não cede à vela que chega depois, e a vela cede à caveira.
- **A linha do grupo.** Depois da cena, quem está a 0 fica em `--dv-text-muted` (transição de `color`) e com o `dv-pulse`
  enquanto durar; com movimento reduzido o pulso roda uma vez. Já está na faixa do grupo (`party-strip`), sem a cena: a linha fica
  cinza e pulsa assim que o hp chega a 0 (sem esperar a vela) e volta ao normal quando a pessoa é curada.
- **Sprites por script.** `tools/gerar_vela.py` (48, 8 quadros: a chama treme e encolhe, a fumaça sobe e sobra a brasa no pavio) e `tools/gerar_caveira.py` (48, 11 quadros:
  caindo, impacto, rolada e três pousadas: torta, de costas e deitada de lado) geram `public/sprites/vela.png` e `caveira.png` no renderizador da mão e do dado (`tools/malha.py`).

## Rejeitado

Máquina de escrever na narração (atrasa a leitura), parallax e manchas animadas (decoração), "levantar" cartão no
`hover` (cartão não é clicável), mola e salto, confete, brilho infinito em carregamento, animar o feed inteiro ao abrir.

## Limites técnicos

- Só `opacity`, `transform`, cor e contorno. O design-lint barra animar propriedade que força layout.
- Entrada e saída de elementos do template usam `animate.enter`/`animate.leave` do Angular; a saída espera o fim da
  animação (limite de 4 s) e **só alcança elementos do template**: a folha (CDK) tem tratamento próprio.
- jsdom não anima: testes conferem classe e atributo.

# Desenho: barra lateral global

Hoje só o quadro de uma campanha tem barra lateral. A tela inicial, a configuração e as telas de entrada só têm o cabeçalho
com a marca, e ir de uma campanha a outra obriga a voltar à tela inicial. Este documento fixa o desenho de uma barra de
navegação que está **em todas as telas**, no estilo da barra do shadcn: fixa no computador, com botão de minimizar, e
como folha que sai do lado no celular. A construção é em fatias (ver "Construção"); o texto descreve o destino, e o que
já vale hoje está em [`desenho-ui.md`](desenho-ui.md).

## Decisões

- **Uma barra só, em todas as telas.** Ou a navegação existe, ou não existe: uma barra que aparece em umas telas e some em
  outras obriga a pessoa a reaprender onde está a cada passo. Vale também para convite, entrar na mesa e criar mesa.
- **O conteúdo muda com quem olha, a estrutura não.** O que é da máquina do servidor (roteiro, nova campanha, configuração)
  só aparece para quem abre por `localhost` com o editor ligado (`CampaignCatalog.editorAvailable()`). Quem só joga vê uma barra
  curta. A barra de um jogador convidado não é uma barra diferente: é a mesma, com menos itens.
- **O botão de minimizar e abrir fica no cabeçalho da página**, na ponta esquerda, antes do título (o `SidebarTrigger` do
  shadcn), e não dentro da barra. Assim ele continua no mesmo lugar com a barra aberta, recolhida ou fechada. Atalho `Ctrl+B`.
- **Recolher é uma coluna só de ícones, não sumir.** No computador a barra alterna entre aberta e só ícones (cada ícone com
  tooltip), e a escolha fica guardada no navegador. Recolhida, as partes da campanha ativa somem (a entrada dela leva à visão geral);
  para navegar entre elas, a barra se abre. No celular a barra é uma gaveta que sai do lado, aberta pelo mesmo botão e fechada por ela, pelo × no canto, por `Esc`, por um toque no fundo ou ao escolher um destino; `Ctrl+B` e crescer a janela até a barra ficar fixa também a fecham.
- **O painel do anfitrião vira overlay.** Continua sendo uma barra lateral à direita da mesa, mas **sobrepõe** a tela em vez
  de empurrar o layout, em qualquer largura. Com duas barras fixas (esta e a do anfitrião) a mesa não teria espaço, e o
  ajuste de layout já foi rejeitado uma vez ([`movimento.md`](movimento.md)); a sobreposição evita o problema em vez de
  animá-lo. Substitui o encaixe de 80rem de [`desenho-painel-anfitriao.md`](desenho-painel-anfitriao.md).

### Escolha de padrão ([rule 13](../.agents/rules/13-escolha-de-padrao.md))

| Pergunta                                   | Resposta                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Tira a pessoa do que está fazendo?         | Não: é navegação persistente, não rota nem folha modal (no computador).                                       |
| Precisa ver o que está atrás enquanto usa? | Sim no computador (barra fixa que divide a tela); no celular, não (folha sobre o conteúdo).                   |
| Decisão única ou consulta repetida?        | Consulta repetida: persistente.                                                                               |
| Já existe algo que resolva?                | `Sheet` (folha), `dv-emblem`, `dvTooltip`, `PLAY` e `SCRIPT` (hoje em `campaign-parts.ts`). Nada novo no CDK. |

Alternativas descartadas: **barra só dentro da campanha** (é o que existe, e deixa a home e a configuração órfãs);
**barra que some em telas imersivas** (quebra "ou tem, ou não tem"); **menu no cabeçalho** (esconde a estrutura e não mostra
onde se está dentro de uma campanha); **painel do anfitrião como diálogo modal** (cobre a cena e a deixa inerte, e ele existe
justamente para consultar sem tirar os olhos da história).

## O que a barra mostra

De cima para baixo. O botão de minimizar fica no cabeçalho da página (acima); a barra tem a marca no topo.

### 1. Início

| Item                      | Ícone  | Destino          | Quando aparece                                                                                                                                       |
| ------------------------- | ------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Campanhas                 | `book` | `/`              | sempre                                                                                                                                               |
| Continuar: título da mesa | `go`   | `/mesa/:tableId` | só se há mesa salva neste navegador (a mais recente, a mesma da tela inicial) e se não é a mesa que já está aberta (o grupo "Mesa atual" leva a ela) |

### 2. Campanhas

Uma entrada por campanha do catálogo, com o emblema pequeno e o título, levando a `/c/:id`. **Só a campanha ativa
expande**; as outras ficam recolhidas. A ativa mostra os grupos de hoje (`PLAY` e `SCRIPT`), com os mesmos ícones e destinos:

| Grupo    | Itens                                                                           | Só no computador do servidor? |
| -------- | ------------------------------------------------------------------------------- | ----------------------------- |
| Campanha | Visão geral (`/c/:id`, exato), Mesas (`/c/:id/mesas`)                           | não                           |
| Roteiro  | Geral (`roteiro`, exato), Prévia (`roteiro/previa`)                             | sim                           |
| Mundo    | Locais, NPCs, Facções (`roteiro/locais`, `roteiro/npcs`, `roteiro/faccoes`)     | sim                           |
| História | Marcos, Fatos (`roteiro/marcos`, `roteiro/fatos`)                               | sim                           |
| Mecânica | Recursos, Ficha, Regras (`roteiro/recursos`, `roteiro/ficha`, `roteiro/regras`) | sim                           |

No fim da lista, e também só no computador do servidor, **Nova campanha** (`/c/nova/roteiro`). Com a campanha `nova` ativa a
barra mostra só os grupos do roteiro, como o quadro faz hoje.

### 3. Mesa atual

Grupo contextual, só nas rotas `/mesa/:tableId/...`. Não expande a campanha da mesa: a mesa não é filha de campanha na rota.

| Item           | Ícone    | Destino                  | Quem vê        |
| -------------- | -------- | ------------------------ | -------------- |
| Mesa           | `table`  | `/mesa/:tableId`         | todos          |
| Livro          | `book`   | `/mesa/:tableId/livro`   | todos          |
| Seu personagem | `person` | `/mesa/:tableId/ficha`   | todos          |
| Convidar       | `add`    | `/mesa/:tableId/convite` | só o anfitrião |

O painel do anfitrião (copiloto, marcos, fatos, Livro) **não é item de menu**: abre pelo botão que já existe na mesa. O **Livro** é a exceção, porque ler a história pede uma página: o item leva à página do Livro ([`desenho-livro.md`](desenho-livro.md)), e o painel continua para a consulta rápida.

### 4. Rodapé

| Item         | Ícone | Destino         | Quando aparece               |
| ------------ | ----- | --------------- | ---------------------------- |
| Configuração | `say` | `/configuracao` | só no computador do servidor |

### Quem só joga

Campanhas e Continuar, a lista de campanhas com Visão geral e Mesas da ativa e, dentro da mesa, Mesa e Seu personagem. Sem Roteiro,
Nova campanha, Convidar nem Configuração.

### Telas sem item próprio

Convite, entrar na mesa e criar mesa têm a barra como as outras. Nada fica ativo em convite e entrar (a campanha ainda não é
conhecida pela rota); em criar mesa a campanha dona fica expandida.

## Comportamento

- **Teclado e leitor de tela:** a barra é um `<nav>` com nome; o item atual leva `aria-current="page"`; a campanha ativa tem
  `aria-expanded`. O botão do cabeçalho tem `aria-label` ("Recolher a barra lateral", "Abrir a barra lateral"), `aria-expanded` e
  `aria-controls`. O link "Pular para o conteúdo" continua sendo o primeiro foco. O foco vai ao `h1` depois de cada navegação,
  como hoje.
- **Pontos de quebra:** a barra fixa vale a partir de 56rem (o ponto que o quadro da campanha já usa); abaixo disso, folha.
- **Movimento:** no computador a barra muda de largura ao recolher e o conteúdo se ajusta, tudo sem animação (animar largura
  força layout, e o ajuste do conteúdo já foi rejeitado: [`movimento.md`](movimento.md)). No celular a folha entra e sai
  deslizando, e `prefers-reduced-motion` desliga isso.
- **Painel do anfitrião em overlay:** começa fechado (o conteúdo é privado); `Esc` e o botão fecham; o foco entra ao abrir
  e volta ao botão ao fechar; a resposta do copiloto continua no quadro da mesa. Sem fundo escurecido: a cena segue à vista
  (decisão do dono, 2026-12-03). Detalhes em [`desenho-painel-anfitriao.md`](desenho-painel-anfitriao.md).

## A mesa e a largura que sobra

A barra tira largura da página, então a mesa decide a disposição pelo **quadro dela** (uma consulta de contêiner em
`.table-box`), não pela janela: duas colunas a partir de 62rem de quadro, três a partir de 88rem (os mesmos pontos de antes,
64rem e 90rem de janela, menos os 2rem de respiro). Com a barra aberta a mesa passa a três colunas só em janelas bem largas
(a partir de uns 105rem); com a barra recolhida, a partir de uns 94rem. Sem a barra (celular) nada muda. O que o CSS decide é
lido, não repetido, por quem precisa: `--table-wide` e `--table-three` (em `dock-height.ts`). O cartão da conversa, preso à
janela, usa `data-table-three` na raiz e `--dv-side-width` (a largura da barra, publicada pelo shell) para achar a coluna da
história. Não foi preciso abrir a mesa com a barra recolhida: o layout se adapta à escolha de quem joga.

## Construção

Feita em fatias, cada uma com `scripts/check` verde e conferida no navegador:

0. Este desenho.
1. Modelo (função pura que monta os menus por perfil) e estado (recolhida, aberta no celular, `Ctrl+B`).
2. O componente da barra (aberta e recolhida), com story.
3. A barra no shell, com o botão no cabeçalho; o quadro da campanha perdeu a coluna própria. No celular a barra é uma gaveta
   (`Sheet` com `side: 'start'`).
4. O grupo "Mesa atual" e o encaixe da mesa na largura que sobra (consulta de contêiner).
5. O painel do anfitrião em overlay, sem fundo escurecido.
6. Fechamento: a lista rola até o item atual; as telas de dois painéis (entrada, convite, ficha, sala de espera) também
   deixaram de dividir o conteúdo em colunas (a página ocupa 100% da largura, com leitura vertical; ver `design-system.md`); e2e da barra
   (`e2e/barra-lateral.e2e.ts`).

Fora do escopo: busca na barra, favoritar ou reordenar campanhas, atalhos além de `Ctrl+B` e qualquer item novo de menu.

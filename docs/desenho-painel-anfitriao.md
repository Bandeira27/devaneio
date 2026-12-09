# Desenho: painel do anfitrião

O anfitrião joga na mesma tela dos jogadores, mas só ele vê a campanha inteira (notas privadas, fatos ocultos, marcos
pendentes) e só ele dá `fim`, `ferir`, `curar`, `descansar`, `marco` e `revelar`. Hoje isso é digitar no "Comando". O painel
mostra esse lado e transforma os comandos em botões. Ele é uma **barra lateral da própria mesa**: o anfitrião age sem
tirar os olhos da história. Não muda backend nem contrato: usa `GET .../campaign` (a `Campaign` inteira), o `GameState`
inteiro de `TableView.state`, os comandos do anfitrião e `POST .../copilot` ([`desenho-copiloto.md`](desenho-copiloto.md)).

## Decisões

- **Barra lateral, não rota.** O painel abre à direita da mesa (`/#/mesa/:id`), por um botão "Anfitrião" no cabeçalho,
  só para o anfitrião. A rota antiga `/#/mesa/:id/anfitriao` continua existindo só para não quebrar links: redireciona
  para a mesa com a barra aberta. Quem não é anfitrião nunca vê o botão (o servidor já responde `403`; esconder é
  conforto, não segurança).
- **Um painel só, que flutua.** Em qualquer largura é a mesma barra à direita (`HostAside`, região `complementary`), que
  **sobrepõe** a mesa em vez de empurrá-la: a mesa não muda de layout ao abrir ou fechar (a barra lateral de navegação
  do app já divide a tela, e o ajuste de layout foi rejeitado antes). Não escurece o resto: a cena segue à vista e ativa
  (decisão do dono, 2026-12-03). Não é modal: o foco não fica preso, `Esc` com o foco dentro fecha, o foco entra pelo título
  ao abrir e volta ao botão da mesa ao fechar. Em tela estreita ocupa a largura toda. Alternativa descartada: **diálogo
  modal com fundo escurecido** (cobre a história e a deixa inerte, e a barra existe para consultar sem sair dela). Antes
  eram duas formas (barra fixa a partir de 80rem, bottom sheet abaixo); `HostSheet` e `canDock()` deixaram de existir.
  `Esc` o fecha de onde estiver o foco, menos quando uma folha está aberta (o `Esc` é dela). A pergunta que o anfitrião
  está escrevendo ao copiloto fica na sessão do painel (`CopilotActions.draft`), então fechar sem querer não a apaga. Em
  janela estreita (menos de 48rem), onde o painel cobre quase tudo, o que fica atrás dele é `inert`: não recebe foco nem
  é lido pelo leitor de tela.
- **O painel mostra o resultado das ações.** Como o painel pode cobrir a barra de ações da mesa, ele mostra o resultado das ações (erro ou resposta), e a barra de
  ações não o repete enquanto ele está aberto.
- **Fechada por padrão.** O conteúdo é privado e a tela pode estar à vista do grupo (compartilhamento, projetor). A
  barra só abre quando o anfitrião pede, e o estado aberto ou fechado vale só para a página, sem `localStorage` nem URL.
  Fechar não apaga nada: o painel é uma visão do mesmo estado.
- **Usa o `TableStore` da mesa.** A barra mora em `features/table/host/` (uma feature não importa outra) e lê o store que
  a `TablePage` já tem: nenhum segundo fluxo ao vivo, nenhuma segunda leitura da campanha além da própria. A resposta do
  copiloto e a pergunta em andamento ficam num estado da página, e não no componente do painel, porque o painel é
  destruído ao fechar e a resposta não pode se perder.
- **Cinco blocos, em seções.** Copiloto, ferramentas do turno, marcos, fatos e Livro (NPCs, locais e facções), em seções recolhíveis (a
  barra é estreita). O bloco **Partida** fica fixo no topo, sempre visível.
- **Botões montam linhas de comando** (as mesmas de `shared/game/commands.ts`); quem decide é o motor. Nada novo no
  servidor.
- **Tudo é texto.** Notas privadas, descrições e a resposta do LLM aparecem como texto (nunca `innerHTML`); a resposta do
  copiloto fica só na memória da página, sem `localStorage`, sem URL e sem eco no mural.
- **A mesa continua sendo a tela.** Com a barra aberta, o dock de ações e o feed seguem funcionando; as confirmações de
  Concluir, Falhar, Revelar, Descansar e Encerrar abrem como folha por cima de tudo, também em tela larga.
- **Avisos vivos não dependem da barra aberta.** "A resposta do copiloto chegou" é anunciado mesmo com a barra fechada;
  o botão "Anfitrião" mostra um indicador textual de que há resposta nova.

## A partida (sala de espera, pausa e fim)

A mesa nasce numa **sala de espera**, e a história só começa quando o anfitrião clica em **Iniciar campanha** (precisa de
ao menos um personagem; o botão diz o motivo enquanto estiver bloqueado). Na sala, convidados entram e criam
personagem. No painel, o bloco **Partida** mostra o tempo de jogo e tem **Pausar** (trava os jogadores; o anfitrião
continua) e **Retomar**, e **Encerrar** (definitivo: pede confirmação e diz que ninguém mais age). O tempo só corre
enquanto a partida roda. As regras de cada fase estão em [`api-http.md`](api-http.md#fases-da-mesa).

## Blocos

- **Copiloto.** Pergunta de até 500 caracteres numa linha só (o servidor recusa quebra de linha: o que for colado em várias linhas vira espaço), resposta síncrona. O foco vai à resposta quando ela chega e o aviso vivo diz só que chegou. Estados: LLM desligado (explica), pensando, e as
  recusas `409 copilot_busy`, `429 copilot_rate_limited`, `422 context_too_large`, `502` (mensagens já em
  `core/api/api-failure.ts`). Aviso fixo de que ele vê a campanha inteira, segredos inclusive, e que a resposta só o
  anfitrião lê. Sem memória entre perguntas.
- **Ferramentas do turno.** Fim do turno e Descansar (com confirmação: mexem com o grupo todo; Descansar fica bloqueado, com o motivo escrito, quando
  o motor recusaria: sem personagens, inimigo hostil por perto ou todos com a vida cheia, frase que o servidor manda em
  `TableView.rest_block` só para o anfitrião), Ferir e Curar (alvo,
  quantidade e fonte opcional, em folha) e Ajustar recurso (alvo, recurso, somar, tirar ou definir e quanto; monta `mudar` ou
  `definir`, e o motor confere os limites). Ajustar recurso fica bloqueado, com o motivo escrito, quando o sistema de regras não
  declara recursos. O anfitrião pode ferir NPC escondido: isso não aparece para os jogadores.
- **Marcos.** Título, status em selo (texto e ícone), requisitos, notas privadas; Ativar, Concluir e Falhar bloqueados com
  o motivo conforme o status; Concluir e Falhar pedem confirmação, e cada botão leva o nome do marco.
- **Fatos.** Texto, de quem fala, "Oculto" ou "Revelado no turno N" e o botão Revelar (com confirmação: não tem volta). O oculto aparece como tinta
  borrada, que clareia em hover, foco e toque; o selo "Oculto" sempre está lá, e o leitor de tela lê o texto normalmente.
  Ao revelar, o fato "se revela" (mudança de estado que o anfitrião precisa notar: [`movimento.md`](movimento.md)).
- **Livro.** NPCs, locais e facções, só leitura, uma parte de cada vez, com busca por nome e descrição e o filtro de NPCs caídos. NPC: local, hp, vivo ou caído, disposição (número; o limiar de hostilidade não vem em `RulesView`), facção e notas privadas. Facção: metas, membros e notas privadas. Crônica: as páginas públicas do mundo, as mesmas que o jogador lê. Substituiu a seção "Mundo": ver [`desenho-livro.md`](desenho-livro.md).

## Fora do painel

Editor de campanhas, facções, edição de qualquer dado, histórico do copiloto e resposta em streaming.

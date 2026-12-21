---
name: add-ui-component
description: Use ao criar, mudar ou revisar um componente de UI (frontend/app/src/app/shared/ui) ou uma tela (features/*) do app Angular, da escolha do padrão, do contrato e dos tokens à story, ao spec e à documentação, e no checklist de aceitação de fluxo, estados, acessibilidade, movimento e responsivo.
---

# Criar ou revisar um componente de UI

Aplica as rules [11](../../rules/11-design-system.md) e [12](../../rules/12-movimento.md). Componente novo é exceção, não
reflexo: o contrato do que já existe cobre quase tudo.

## Passos

1. **Escolha o padrão pela [rule 13](../../rules/13-escolha-de-padrao.md) e depois procure um componente existente.**
   Registre a alternativa descartada. Existe um componente, uma diretiva ou uma classe `.dv-*` que sirva (ou que sirva estendida)? O
   componente novo só se justifica com **dois ou mais usos reais** ou um problema de UX comprovado. Divisor e lista, por
   exemplo, são classes, não componentes.
2. **Três arquivos, sempre:** `nome.ts`, `nome.html` e `nome.css`, com `templateUrl` e `styleUrl`; nada de `template:` ou
   `styles:` inline, nem num componente de uma linha.
   **Escreva o contrato** no JSDoc do componente ([rule 10](../../rules/10-documentacao.md)): o que é; entradas; saídas;
   estados (repouso, `focus-visible`, `active`, `disabled` ou bloqueado com motivo, `loading`, erro, vazio, no que fizerem
   sentido); teclado; papel ARIA; movimento; comportamento em tela estreita.
3. **Use só tokens** (`var(--dv-...)`). Valor novo entra em `src/styles/tokens.css` com o papel comentado; cor nova, com o
   par de contraste em `tools/tokens.spec.ts`. `scripts/check` roda o design-lint.
4. **Semântica antes de ARIA:** elemento nativo (`button`, `details`, `input type=radio`, `dl`) e só o ARIA que falta.
   Informação nunca só por cor: texto ou ícone junto. Alvo de toque ≥ 44 px nos controles principais.
5. **Movimento só com pergunta respondida** (rule 12), com os tokens `--dv-duration-*` e `--dv-ease-*`; só `opacity`,
   `transform` e cor. Entrada e saída do template: `animate.enter`/`animate.leave` com `dv-enter`/`dv-leave`.
6. **Spec** ao lado (`*.spec.ts`): o contrato inteiro (entradas, saídas, estados, ARIA, teclado). jsdom não anima: confira
   classe e atributo.
7. **Story** ao lado (`*.stories.ts`) com `story(imports, template)` de `src/app/testing/story.ts`, uma por estado que o
   componente controla. Inclua o arquivo em `src/app/testing/stories-registry.ts` (`tools/stories-list.spec.ts` falha se faltar); ele entra no teste de fumaça e no axe.
8. **Conferência:** `scripts/check` completo; no navegador (ou no catálogo) em 375, 768 e 1280 px, com teclado e com
   movimento reduzido; a aba de acessibilidade do catálogo sem violação (o axe também roda como portão: `npm run test:a11y`). Catálogo local:
   `cd frontend/app && npx ng run devaneio:storybook --port=6006 --ci` (em segundo plano; a opção é `--port=6006`, com
   `=`). Uma story direta abre em `http://localhost:6006/iframe.html?id=<id>&viewMode=story`, e o servidor que você
   subiu é parado pelo seu processo (`pkill -f "devaneio:storybook"`). Teste do app: `npm test -- --include='**/x.spec.ts'`.
9. **Documente** o que mudou em `docs/design-system.md` (e em `docs/movimento.md` se criou movimento).

## Armadilhas

- `aria-disabled` não impede clique: use `dvBlocked`/`dvLoading` do botão (engolem o clique na fase de captura) em vez de
  `disabled` quando o foco não pode se perder.
- `animate.leave` só alcança elementos do template; o painel do CDK tem tratamento próprio (`Sheet`).
- Input com alias é barrado pelo ESLint: nomeie a propriedade (`dvBlocked`), não use `alias`.
- Template e estilo em arquivo próprio (`nome.html` e `nome.css`, com `templateUrl` e `styleUrl`), sempre: o ESLint barra
  `template:` e `styles:` inline. O design-lint lê os `.css` do componente como qualquer outro.
- Token declarado e sem uso fica na lista de espera do design-lint, que só pode encolher.

## Revisar uma mudança de UI (checklist de aceitação)

Aplica os padrões de [`docs/padroes-de-interacao.md`](../../../docs/padroes-de-interacao.md). Quem escreve a mudança
passa por esta lista antes de pedir revisão, e o `code-reviewer` a usa nas mudanças de tela.

### Antes de olhar

`scripts/check` completo verde. Ele já barra valor fora de token, contraste, token sem uso, story faltando e build.

### Checklist

**Fluxo**

- [ ] O caso comum cabe em poucos toques (ação frequente: no máximo 3).
- [ ] Ação que gasta a vez ou não se desfaz pede confirmação **dentro** do fluxo, ou oferece desfazer.
- [ ] Rótulos iguais em todo lugar (botão = título da folha); verbo no imperativo.
- [ ] A decisão de padrão está registrada, com a alternativa descartada? ([rule 13](../../rules/13-escolha-de-padrao.md))
- [ ] Conteúdo que cresce tem teto e comportamento para 0, 1 e muitos itens; nenhum aviso hospeda lista de tamanho aberto.
- [ ] Todo erro diz o que aconteceu e o que fazer; texto humano, sem id nem código.
- [ ] Nenhum beco sem saída: erro e vazio têm ação (tentar de novo, voltar, criar).
- [ ] **Caminho com passos** (entrada na mesa): todo passo prometido tem uma tela que o mostra como atual, e toda tela do caminho mostra os passos; o nome do passo diz onde a pessoa está.
- [ ] **Os passos moram num lugar só**: no topo da coluna de contexto do palco `.dv-stage`, à esquerda, acima do título e fora de cartões, em todas as telas e larguras. Tela nova do caminho usa o palco; não há tela que os centralize ou os ponha dentro de um card. Página de lista ou de gerenciamento nunca hospeda um passo: ela aponta para a tela do passo, que fica fora do quadro de gerenciamento (sem barra lateral nem item de menu marcado).
- [ ] **Toda tela do caminho tem saída, no mesmo lugar**: um botão discreto abaixo da ação principal (anfitrião: "Voltar às mesas"; convidado: "Voltar ao início"), também no celular e depois do botão principal. Os passos não são clicáveis: o passo anterior pode já ter criado algo que não se refaz.
- [ ] **Pré-requisito obrigatório é conduzido, não oferecido**: o sistema leva ao passo que falta; botão só serve para voltar a ele. Exceção, só se declarada (o anfitrião sem personagem).
- [ ] O caminho foi percorrido **de ponta a ponta nos dois papéis** (anfitrião e convidado), incluindo reentrada com e sem o pré-requisito e o botão Voltar; mudou o destino de uma ação, conferiu quem mais aponta para a tela antiga (rotas, textos, docs).

**Estados** (os que fizerem sentido)

- [ ] Vazio de lista **explica** o que a coisa é e leva à ação (a lista de mesas sem mesa não é só um título e um botão). Carregando, vazio, erro, em envio (rótulo mantido, botão não clicável), bloqueado **com motivo ligado** (`aria-describedby`), sem conexão.

**Acessibilidade**

- [ ] Um `h1` por tela; landmarks; ordem do HTML = ordem visual e de foco.
- [ ] Foco devolvido quando o elemento focado some (fechar folha, trocar de etapa, dispensar aviso, desfazer).
- [ ] Nome acessível em todo controle; ícone sozinho tem `aria-label`.
- [ ] Informação nunca só por cor; alvo de toque ≥ 44 px nos controles principais.
- [ ] Região viva não anuncia a carga inicial nem repete o mesmo texto.
- [ ] Teclado: tudo alcançável, Esc fecha o que é modal, setas nos grupos de escolha.

**Tokens e movimento**

- [ ] Nenhum valor literal de cor, duração, curva, sombra, `z-index`.
- [ ] Cada movimento responde a uma das 5 perguntas da rule 12 (diga qual na descrição do PR); só `opacity`, `transform`, cor.
- [ ] Com `prefers-reduced-motion` o estado final vale na hora e nada desliza.

**Composição e hierarquia**

- [ ] Tela larga: a página ocupa 100% da largura, com a mesma margem lateral das outras telas (`--dv-gutter`), e a leitura segue vertical (blocos empilhados; colunas só na mesa e na grade de cartões); o cabeçalho e o conteúdo se alinham à mesma margem.
- [ ] O que é primário tem peso (ação do turno, "Continuar", o link do convite); o apoio e o técnico ficam recolhidos ou discretos.
- [ ] Rosa só em ação e seleção; quem fala em tinta; hierarquia por escala, caixa e superfície (as fontes só têm peso 400).

**Transição**

- [ ] Trocar de tela não mostra tela errada nem salto de layout; toda troca mostra a chave por ao menos 600 ms e, enquanto ela está à vista, a página de baixo não rola nem recebe toque.

**Matriz visual** (navegador embutido ou `npm run storybook`, com o painel visível)

- [ ] 375×812, 768×1024, 1300×800 e 1440+ (três painéis da mesa); sem rolagem horizontal em 320 px; texto a 200 % sem perda.
- [ ] Telas: mesa (feed longo, ação pendente, bloqueada, sem personagem, desconectada, partida encerrada), home (com e sem mesas), criar mesa, sala de espera (como anfitrião e como convidado), convite, entrar, personagem, as folhas.

### Armadilhas de verificação

- O painel do navegador escondido trava view transitions e navegação: mostre-o antes.
- O servidor guarda a lista de arquivos do build: depois de `ng build`, reinicie `python -m devaneio.server`.
- jsdom não anima, não rola e não tem `matchMedia`: prove classe, atributo e foco; o resto, no navegador.

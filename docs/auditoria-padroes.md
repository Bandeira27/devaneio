# Auditoria dos padrões de interface

Estado dos padrões de interface do app em **2026-12-01**: o que existe, o que falta e o que está em dúvida. Serve de
base para a [rule 13](../.agents/rules/13-escolha-de-padrao.md) (escolher o padrão antes de construir) e para o
backlog no fim.

## Método

As contagens vêm de uma varredura dos templates (`frontend/app/src/app/**/*.html`). Tags de várias linhas contam, por
isso a busca é por expressão regular sobre o arquivo inteiro, não linha a linha. Para reproduzir:

```bash
cd frontend/app && python3 - <<'E'
import re, glob, collections
btn, notice = collections.Counter(), collections.Counter()
note = disclosure = 0
for f in glob.glob('src/app/**/*.html', recursive=True):
    s = open(f).read()
    for t in re.findall(r'<(?:button|a)\b[^>]*?\bdvButton\b[^>]*>', s, re.S):
        v = re.search(r'\bdvButton="([^"]*)"', t)
        btn['dinâmico' if '[dvButton]' in t else (v.group(1) or 'ghost') if v else 'ghost'] += 1
    for t in re.findall(r'<dv-notice\b[^>]*>', s, re.S):
        k = re.search(r'\bkind="(\w+)"', t)
        notice['dinâmico' if '[kind]' in t else k.group(1) if k else 'info (padrão)'] += 1
    note += len(re.findall(r'class="[^"]*\bdv-note\b', s))
    disclosure += len(re.findall(r'<dv-disclosure\b', s))
print(dict(btn), dict(notice), note, disclosure)
E
```

Resultado em 2026-12-01: botões `{ghost: 84, primary: 25, danger: 5, dinâmico: 3}` (117, dos quais 34 com
`dvSize="sm"`); avisos `{error: 19, warn: 12, info: 3 + 8 pelo padrão, ok: 5, dinâmico: 2}` (49); `dv-note` 94;
`dv-disclosure` 20. Os 49 avisos se concentram em Configurações (10), editor (8) e mesa (6).

## Situação

Legenda: **existe**, **parcial**, **falta**, **excluído** (decidido não ter), **pendente de decisão do dono**.

| Categoria              | Padrão                                        | Situação                 | Observação                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | --------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ação                   | botão                                         | existe                   | 3 variantes (`primary`, `ghost`, `danger`) e 2 tamanhos (`md`, `sm`). 84 dos 117 usos não dão valor e caem em `ghost`; 25 são `primary` e 5 `danger`.                                                                                                                                                                                                                                                                                                  |
| Ação                   | menu de ações (`dv-action-menu`)              | falta, **adiado**        | Sem dois usos reais (rule 11): nenhuma linha tem 3 ou mais ações secundárias (mesas guardadas: Abrir, Esquecer, Arquivar; arquivadas: Ver histórico, Restaurar, Apagar de vez). `dv-blank` tem um menu (CDK Menu a partir de 48rem, folha abaixo disso), mas preso às lacunas de frase e é o único uso. Reabrir quando uma linha passar de 3 ações secundárias. Na documentação é "menu de ações", para não confundir com a barra lateral da campanha. |
| Ação                   | desfazer                                      | existe                   | Toast com "Desfazer" ao esquecer uma mesa (`Toasts`); no editor continua no aviso junto da barra de gravar, até a próxima edição (decisão em [`design-system.md`](design-system.md)).                                                                                                                                                                                                                                                                  |
| Formulário             | campo, textarea                               | existe                   | `dv-field` com `DvInput` (rótulo, dica e erro ligados).                                                                                                                                                                                                                                                                                                                                                                                                |
| Formulário             | select, escolha, stepper                      | existe                   | `select`, `choice` e `stepper` em `shared/ui`.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Formulário             | checkbox                                      | parcial                  | `<input type="checkbox">` nativo em 2 arquivos (`rule-section.html`, `check-list.html`), sem componente.                                                                                                                                                                                                                                                                                                                                               |
| Formulário             | switch, combobox, busca                       | falta, sem demanda       | Nenhum no código, sem necessidade visível hoje.                                                                                                                                                                                                                                                                                                                                                                                                        |
| Formulário             | arquivo                                       | excluído de propósito    | Importação de anexos está fora de escopo (regra 9 do `AGENTS.md`).                                                                                                                                                                                                                                                                                                                                                                                     |
| Formulário             | data                                          | excluído de propósito    | Sem dado que peça: o app não coleta datas.                                                                                                                                                                                                                                                                                                                                                                                                             |
| Feedback               | `dv-notice`                                   | existe, usado em excesso | 47 usos (49 na medição do método; 2 migraram para toast em 2026-12-01). 10 são `info` (3 explícitos, 8 pelo padrão); pela rule 13, `info` não é aviso. Ver pendência (b). Lista permitida que só encolhe (`tools/notice-info.spec.ts`); a proibição vem quando o popover existir e os 10 migrarem.                                                                                                                                                     |
| Feedback               | `dv-state`                                    | existe                   | Carregando, vazio e erro de uma região.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Feedback               | toast                                         | **existe (2026-12-01)**  | `Toasts` + `dv-toast-region` (`shared/ui/toast`): confirmação passageira com no máximo uma ação. Erro e o que exige ação ficam inline e nunca somem sozinhos. Pausa com ponteiro e foco, mínimo de 8 s.                                                                                                                                                                                                                                                |
| Feedback               | skeleton                                      | excluído                 | Com motivo: "sem esqueleto piscando" ([`padroes-de-interacao.md`](padroes-de-interacao.md), estado Carregando).                                                                                                                                                                                                                                                                                                                                        |
| Feedback               | barra de progresso                            | excluído de propósito    | Espera de duração desconhecida: usa `dvLoading` (ponto pulsante) e `dv-state loading`.                                                                                                                                                                                                                                                                                                                                                                 |
| Ajuda                  | tooltip (diretiva `dvTooltip`)                | **existe (2026-12-01)**  | `shared/ui/tooltip`, sobre o `overlay` do CDK. Usos: texto cortado (nome do registro, premissa do card, fala no dock) e 8 botões só com ícone. Substitui o `title` nativo.                                                                                                                                                                                                                                                                             |
| Ajuda                  | popover (`dv-popover`)                        | falta, **adiado**        | Sem dois usos reais (rule 11): os 10 avisos `info` são estado ou resposta, não ajuda opcional. Reabrir quando houver. Hoje a explicação opcional vira `dv-note` (94) ou `dv-disclosure` (20).                                                                                                                                                                                                                                                          |
| Ajuda                  | hovercard                                     | falta, sem demanda       | Só com caso real.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Sobreposição/navegação | folha, confirmação                            | existe                   | `sheet` e `confirm` em `shared/ui`.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Sobreposição/navegação | barra do anfitrião, barra da campanha, passos | existe                   | Painel do anfitrião (`HostAside`, flutua sobre a mesa), barra lateral de navegação (`layout/sidebar`, e a gaveta do celular pelo `Sheet` com `side: 'start'`), `steps` em `shared/ui`.                                                                                                                                                                                                                                                                 |
| Sobreposição/navegação | tabs                                          | excluído de propósito    | A navegação é a barra lateral da campanha e não há uso real.                                                                                                                                                                                                                                                                                                                                                                                           |
| Sobreposição/navegação | breadcrumb                                    | excluído de propósito    | Hierarquia rasa; reavaliar se crescer.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Dados                  | badge                                         | existe                   | `dv-badge`; o selo de conexão é um uso dele na mesa.                                                                                                                                                                                                                                                                                                                                                                                                   |
| Dados                  | lista de registros com ação por linha         | existe (2026-12-01)      | `dv-record` com `.dv-records` (`shared/ui/record`), usado nas três listas de `tables-page`; o Roteiro não hospeda mais lista. `dv-list-editor` segue só para a edição de itens da campanha.                                                                                                                                                                                                                                                            |
| Dados                  | paginação ou "ver mais"                       | falta                    | Não há. As listas têm teto fixo e cortam em silêncio (`slice`): mesas guardadas no navegador 20, eventos 200, falas 50, chat 200. O comportamento para quem passa do teto não está definido.                                                                                                                                                                                                                                                           |
| Dados                  | reordenar                                     | parcial                  | Subir e descer por botão (`list-editor`, `rules-section`). Se é decisão ou lacuna, o dono não definiu.                                                                                                                                                                                                                                                                                                                                                 |

Existem também, fora da lista pedida: `disclosure`, `copy-field`, `key-value`, `icon`, `ornament`, `pips`, `emblem` e
`play-clock` em `shared/ui`.

## Prioridade sugerida

1. Lista de registros com ação por linha.
2. `dvTooltip` (feito) e `dv-popover` (adiado).
3. Toast com desfazer (feito).
4. `dv-action-menu` (adiado).

## Decisões do dono (2026-12-01)

- **(a) Toast:** a exclusão foi revertida, com escopo estreito: confirmação passageira e desfazer. Erro e o que exige ação ficam inline e nunca somem sozinhos. O item 3 do backlog decide, pela rule 13, se o "Desfazer" migra ou continua inline; o toast precisa de tempo suficiente e pausa em foco e hover. **Tabs** continua excluído: a navegação é a barra lateral da campanha e não há uso real.
- **(b) `info` em `dv-notice`:** lista permitida que só encolhe, imposta por `tools/notice-info.spec.ts` (parte dos 11 usos de então, hoje 10; um uso novo falha, e migrar obriga a baixar o número). A proibição de vez vem quando o popover existir e os 10 migrarem.
- **(c) Nomes:** `dv-popover`, diretiva `dvTooltip` e `dv-action-menu` ("menu de ações" na documentação, para não confundir com a barra lateral).
- **(d) Excluídos de propósito:** arquivo (regra 9), data (sem dado), barra de progresso (espera de duração desconhecida; usa `dvLoading`) e breadcrumb (hierarquia rasa; reavaliar se crescer). Continuam "falta, sem demanda": switch, combobox, busca e hovercard.

Sem decisões pendentes do dono nesta auditoria.

Decidido em 2026-12-01: no aviso das mesas do Roteiro, o caminho principal é "Editar uma cópia" (botão `primary`; chamava-se "Salvar como cópia").
Arquivar e abrir mesas ficam na página Mesas; o Roteiro só aponta para lá.

## Backlog da fase 2

Uma sessão por item. Cada uma registra a decisão de padrão (rule 13), confere no navegador ou no Storybook em 375, 768
e 1280 px, e entrega spec e story por componente (rule 11).

1. **Lista de registros com ação por linha, e o aviso das mesas no Roteiro.** **Feito (aviso do Roteiro e lista de registros); falta conferir o teclado e o movimento reduzido no navegador.**
   - **Feito em 2026-12-01 (aviso do Roteiro):** o aviso virou a faixa de estado "Só leitura", de tamanho fixo, com
     "Editar uma cópia" (`primary`) e "Ver as N mesas"; a lista de mesas saiu do Roteiro; o motivo do "Gravar" não repete
     o fato; o selo "Sem erros" some quando a campanha está travada. Decisão em
     [`desenho-editor.md`](desenho-editor.md). "Salvar como cópia" passou a "Editar uma cópia", porque o botão não grava.
   - **Feito em 2026-12-01 (lista de registros):** `dv-record` + `.dv-records` (`shared/ui/record`) nas três listas de
     `tables-page`, com ações sempre abaixo no estreito e à direita no largo, contagem no título, todas as linhas à
     mostra e dia e hora exatos para nomes repetidos. Descrição em [`design-system.md`](design-system.md).
   - **Verificado:** "Editar uma cópia" não cria nada na hora. A campanha vira nova na mesma tela e só "Criar campanha"
     a grava; depois da gravação a URL troca para o id novo e a pessoa continua na mesma seção. O teto de 20 é do
     navegador; a contagem do Roteiro vem do servidor, sem esse teto (o servidor limita 100 mesas ativas no total).
2. **`dv-popover` e diretiva `dvTooltip`.** **Parcial.** Feito em 2026-12-01: `dvTooltip` (balão de apoio no hover e no foco por teclado, sem toque, `Esc`, `dvTooltipIfClipped`), usado em nomes e textos cortados e nos 8 botões só com ícone. Decisão: só o tooltip agora; o `dv-popover` espera dois usos reais (rule 11), e os 10 avisos `info` seguem na lista que só encolhe. Não conferido no navegador: toque, leitor de tela e movimento reduzido.
3. **Toast com desfazer.** **Feito em 2026-12-01** (escopo estreito: confirmação passageira e desfazer). Decisão pela rule 13: migraram o "Desfazer" de esquecer mesa e as confirmações da página Mesas; o "Desfazer" do editor continua inline, porque vale até a próxima edição e fica junto da barra de gravar. Não conferido: leitor de tela, toque e movimento reduzido. Limites: a região fica no pé da tela, então uma tela com barra fixa no pé (dock da mesa, barra de gravar) pede um afastamento antes de usar toast; o anúncio da região viva inclui os botões.
4. **`dv-action-menu`** (menu de ações). **Adiado em 2026-12-01**, por decisão do dono: sem dois usos reais (rule 11) e nenhuma linha com 3 ou mais ações secundárias. Reabrir quando houver; então extrair o menu que já existe em `dv-blank` (CDK Menu em tela larga, folha em tela estreita) se fizer sentido, com a decisão de padrão registrada (rule 13).

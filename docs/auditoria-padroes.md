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

| Categoria              | Padrão                                        | Situação                                  | Observação                                                                                                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ação                   | botão                                         | existe                                    | 3 variantes (`primary`, `ghost`, `danger`) e 2 tamanhos (`md`, `sm`). 84 dos 117 usos não dão valor e caem em `ghost`; 25 são `primary` e 5 `danger`.                                                                                                                                     |
| Ação                   | menu de ações                                 | falta                                     | `dv-blank` tem um menu (CDK Menu a partir de 48rem) que vira folha abaixo disso, mas é preso às lacunas de frase do editor. Se dá para extrair é questão aberta: a extração só entra com dois usos reais (rule 11).                                                                       |
| Ação                   | desfazer                                      | parcial                                   | Existe como aviso na página com botão "Desfazer", em esquecer mesa (`tables-page`) e em remover item do editor (`editor.store`); [`padroes-de-interacao.md`](padroes-de-interacao.md) já o prevê. Não há padrão transversal (e o rascunho dizia que dependia de toast: não depende hoje). |
| Formulário             | campo, textarea                               | existe                                    | `dv-field` com `DvInput` (rótulo, dica e erro ligados).                                                                                                                                                                                                                                   |
| Formulário             | select, escolha, stepper                      | existe                                    | `select`, `choice` e `stepper` em `shared/ui`.                                                                                                                                                                                                                                            |
| Formulário             | checkbox                                      | parcial                                   | `<input type="checkbox">` nativo em 2 arquivos (`rule-section.html`, `check-list.html`), sem componente.                                                                                                                                                                                  |
| Formulário             | switch, combobox, busca, data, arquivo        | falta                                     | Nenhum no código, sem necessidade visível hoje.                                                                                                                                                                                                                                           |
| Feedback               | `dv-notice`                                   | existe, usado em excesso                  | 49 usos (distribuição no método). 11 são `info` (3 explícitos, 8 pelo padrão); pela rule 13, `info` não é aviso. Ver pendência (b).                                                                                                                                                       |
| Feedback               | `dv-state`                                    | existe                                    | Carregando, vazio e erro de uma região.                                                                                                                                                                                                                                                   |
| Feedback               | toast                                         | excluído, **pendente de decisão do dono** | A única menção é uma frase em [`design-system.md`](design-system.md) ("o feedback é contextual"); não há motivo registrado.                                                                                                                                                               |
| Feedback               | skeleton                                      | excluído                                  | Com motivo: "sem esqueleto piscando" ([`padroes-de-interacao.md`](padroes-de-interacao.md), estado Carregando).                                                                                                                                                                           |
| Feedback               | barra de progresso                            | falta                                     | Baixa prioridade.                                                                                                                                                                                                                                                                         |
| Ajuda                  | tooltip                                       | falta                                     | Só `title` nativo em 3 nomes truncados (`tables-page.html`).                                                                                                                                                                                                                              |
| Ajuda                  | popover                                       | falta                                     | Hoje a explicação opcional vira `dv-note` (94 usos) ou `dv-disclosure` (20). Sobre o `overlay` do CDK, que já é dependência.                                                                                                                                                              |
| Ajuda                  | hovercard                                     | falta                                     | Só com caso real.                                                                                                                                                                                                                                                                         |
| Sobreposição/navegação | folha, confirmação                            | existe                                    | `sheet` e `confirm` em `shared/ui`.                                                                                                                                                                                                                                                       |
| Sobreposição/navegação | barra do anfitrião, barra da campanha, passos | existe                                    | Barra do anfitrião (`HostAside`/`HostSheet`), barra e menu da campanha (`layout/campaign-shell`), `steps` em `shared/ui`.                                                                                                                                                                 |
| Sobreposição/navegação | tabs                                          | excluído, **pendente de decisão do dono** | Mesma frase de `design-system.md`; sem motivo registrado.                                                                                                                                                                                                                                 |
| Sobreposição/navegação | breadcrumb                                    | falta                                     |                                                                                                                                                                                                                                                                                           |
| Dados                  | badge                                         | existe                                    | `dv-badge`; o selo de conexão é um uso dele na mesa.                                                                                                                                                                                                                                      |
| Dados                  | lista de registros com ação por linha         | existe (2026-12-01)                       | `dv-record` com `.dv-records` (`shared/ui/record`), usado nas três listas de `tables-page`; o Roteiro não hospeda mais lista. `dv-list-editor` segue só para a edição de itens da campanha.                                                                                               |
| Dados                  | paginação ou "ver mais"                       | falta                                     | Não há. As listas têm teto fixo e cortam em silêncio (`slice`): mesas guardadas no navegador 20, eventos 200, falas 50, chat 200. O comportamento para quem passa do teto não está definido.                                                                                              |
| Dados                  | reordenar                                     | parcial                                   | Subir e descer por botão (`list-editor`, `rules-section`). Se é decisão ou lacuna, o dono não definiu.                                                                                                                                                                                    |

Existem também, fora da lista pedida: `disclosure`, `copy-field`, `key-value`, `icon`, `ornament`, `pips`, `emblem` e
`play-clock` em `shared/ui`.

## Prioridade sugerida

1. Lista de registros com ação por linha.
2. Popover e tooltip.
3. Toast com desfazer (só se o dono aprovar).
4. Menu de ações.

## Decisões pendentes (do dono)

- **(a) Toast:** manter a exclusão ou reverter.
- **(b) `info` em `dv-notice`:** proibir de vez, ou lista permitida que só encolhe.
- **(c) Nomes:** popover, tooltip e menu.
- **(d) Quais "falta" viram "excluído de propósito"**, cada um com o motivo registrado.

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
2. **Popover e tooltip**, sobre o `overlay` do CDK.
3. **Toast com desfazer**, se o dono aprovar: erros e ações nunca somem sozinhos; não cobrir o dock de ações da mesa.
4. **Menu de ações**, extraindo o que já existe em `dv-blank` se fizer sentido.

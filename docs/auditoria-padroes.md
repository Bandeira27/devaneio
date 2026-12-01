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
| Dados                  | lista de registros com ação por linha         | **falta, prioridade alta**                | Não há componente: cada tela monta o seu arranjo (3 em `tables-page`, uma lista dentro do aviso do Roteiro em `edit-page`). É a causa do aviso gigante. `dv-list-editor` serve só à edição de itens da campanha.                                                                          |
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

Decidido em 2026-12-01: no aviso das mesas do Roteiro, o caminho principal é "Salvar como cópia" (botão `primary`).
Arquivar e abrir mesas ficam na página Mesas; o Roteiro só aponta para lá.

## Backlog da fase 2

Uma sessão por item. Cada uma registra a decisão de padrão (rule 13), confere no navegador ou no Storybook em 375, 768
e 1280 px, e entrega spec e story por componente (rule 11).

1. **Lista de registros com ação por linha, e o aviso das mesas no Roteiro.** Os campos já não são editáveis quando a
   campanha tem mesa. O aviso vira uma mensagem compacta de uma linha com "Salvar como cópia" em destaque (`primary`);
   a lista de mesas sai do aviso e o Roteiro aponta para a página Mesas (que já tem Arquivar e Assumir como anfitrião;
   conferir "Abrir"). Sem repetir o texto na linha de status; sem o selo "Sem erros" ao lado de um bloqueio. Verificar
   antes:
   - **O que "Salvar como cópia" faz hoje.** Não cria nada na hora: a campanha aberta vira nova na mesma tela (id
     `<id>-copia`, título "(cópia)", nota "Agora é uma cópia: escolha o título e grave."), e a outra só nasce ao
     gravar. Para onde a pessoa vai depois de gravar **não foi verificado**.
   - **Teto de 20 mesas.** O `MAX_TABLES = 20` é da lista de mesas guardadas neste navegador (`SessionStore`); a lista
     do aviso vem do servidor (`serverTables.list`), sem esse teto no cliente. O bloqueio de gravação, portanto, não
     usa a mesma lista de 20; se o servidor limita, **não foi verificado**. Conferir também como a página Mesas
     combina as duas fontes.
2. **Popover e tooltip**, sobre o `overlay` do CDK.
3. **Toast com desfazer**, se o dono aprovar: erros e ações nunca somem sozinhos; não cobrir o dock de ações da mesa.
4. **Menu de ações**, extraindo o que já existe em `dv-blank` se fizer sentido.

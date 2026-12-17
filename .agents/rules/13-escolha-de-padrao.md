# 13. Escolha de padrão

Interface não é montada com o que está à mão: cada contêiner, tela ou mecanismo de informação secundária é uma
**escolha**, feita antes de construir. Vale para tela nova, folha, barra, aviso, ajuda e menu. O estado atual de cada
padrão está em [`docs/auditoria-padroes.md`](../../docs/auditoria-padroes.md).

## As seis perguntas

1. **Tira a pessoa do que ela está fazendo?** Se sim, não é rota: use sobreposição ou barra. (Foi assim que o painel
   do anfitrião virou barra lateral.)
2. **Ela precisa ver o que está atrás enquanto usa?** Sim: não modal (barra, popover). Não: modal (folha, diálogo).
3. **É decisão única ou consulta repetida?** Única: folha. Repetida durante a partida: barra persistente.
4. **A informação é essencial para decidir?** Sim: fica visível. Não: sob demanda (tooltip, popover, disclosure).
5. **É evento ou estado?** Evento (algo falhou, algo exige ação agora): aviso. Estado permanente: texto junto do que
   explica, nunca aviso.
6. **Já existe algo no app que resolve?** Reutilize antes de criar ([rule 11](11-design-system.md)).

## Escolha por situação

| Situação                                               | Padrão                                                       | Componente                            |
| ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------- |
| Confirmar o que gasta a vez ou não se desfaz           | folha de confirmação                                         | `confirm` (existe)                    |
| Decisão única, curta, no meio da mesa                  | folha                                                        | `sheet` (existe)                      |
| Ferramenta consultada várias vezes na partida          | barra lateral que flutua, sem fundo                          | `HostAside` (existe)                  |
| Ir a outra parte do app, sem ligação com a mesa        | rota                                                         | roteador                              |
| Escolher um valor num formulário                       | seleção nativa                                               | `select`, `choice` (existem)          |
| Dividir uma lista em poucas visões por status          | tabs, uma visão por vez, texto neutro (a cor fica nos selos) | `dv-tabs` (existe)                    |
| Resultado de uma ação                                  | muda o próprio elemento                                      | rótulo, `badge` (existe)              |
| Confirmação passageira de uma ação (salvou, removeu)   | toast: um só, pausa com ponteiro e foco, nunca para erro     | `Toasts` e `dv-toast-region` (existe) |
| Andamento de uma ação ou de uma leitura                | no próprio elemento, só depois de 300 ms                     | `dvLoading`, `dv-state` (existem)     |
| Troca de tela (abertura)                               | a chave cobre a página, na hora e por ao menos 600 ms        | `dv-state` com `cover` (existe)       |
| Falha que bloqueia                                     | aviso de erro, com saída                                     | `notice` error, `state` (existem)     |
| Condição que muda a decisão agora (perda, privacidade) | aviso de atenção                                             | `notice` warn (existe)                |
| Explicação fixa de um estado                           | texto junto do que explica                                   | `.dv-note` (existe)                   |
| Explicação opcional de termo ou campo                  | popover por toque ou clique                                  | `dv-popover` (a criar)                |
| Rótulo de ícone ou de texto truncado                   | tooltip: hover e foco, só apoio                              | `dvTooltip` (existe)                  |
| Três ou mais ações secundárias de um item              | menu                                                         | `dv-action-menu` (a criar)            |
| Prévia de NPC ou fato ao apontar                       | hovercard; no toque vira popover                             | só com caso real                      |

**Feedback, em três partes.** Sucesso e confirmação passageira vão para toast, um só por vez (o novo toma o lugar do
anterior). Andamento fica no próprio elemento e só aparece depois de 300 ms (o botão, uma vez à vista, fica ao menos
600 ms), para não piscar. A **troca de tela** é a exceção: o carregamento é a transição, então a chave aparece na hora e fica
ao menos 600 ms, sem texto à vista (a mensagem vai só para o leitor de tela). Erro que bloqueia continua no aviso da página, porque o toast some sozinho. Quando a ação leva
a pessoa a outra tela, a tela nova é a confirmação e não há toast.

`info` não é aviso: é nota ou popover. Os usos antigos ficam numa lista que só encolhe (`tools/notice-info.spec.ts`).

## Conteúdo que cresce

Conteúdo que cresce com os dados do usuário (lista de mesas, feed) tem teto e comportamento definidos para 0, 1 e
muitos itens. Aviso e outros componentes de tamanho fixo nunca hospedam lista de tamanho aberto.

## Toque e teclado

Nada essencial mora só em hover. Todo gatilho tem equivalente de toque e de teclado, e o conteúdo aberto por hover ou
foco pode ser dispensado, continua visível sob o ponteiro e persiste até ser fechado (WCAG 1.4.13).

## Como se registra

Mudança que introduz contêiner, tela ou mecanismo novo diz, na seção "Decisões" do doc da feature (ou no PR), qual
alternativa foi considerada e por que não serve: "barra lateral, não rota: o anfitrião não pode sair da história".
Componente da coluna "a criar" só entra com dois ou mais usos reais ([rule 11](11-design-system.md)).

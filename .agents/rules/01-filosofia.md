# 01. Filosofia de programação

Dois blocos com natureza diferente. **Princípios gerais** orientam o raciocínio: servem para pensar e
justificar, não são checklist mecânico, e cada um tem um custo quando aplicado fora de hora.
**Decisões do Devaneio** são escolhas de produto já tomadas: não se reabrem sem o dono do repositório.

## Parte A. Princípios gerais

Ao propor ou criticar uma mudança, nomeie o princípio que a motiva **e** o custo de aplicá-lo.
"Violou DRY" sem mostrar conhecimento duplicado não é um achado válido. Se dois princípios conflitam,
vence a opção que um leitor novo entende mais rápido. Os princípios são os de sempre (KISS, YAGNI, DRY, SOLID,
composição sobre herança); o que muda **neste projeto**:

- **KISS desempata, mas não omite invariante**: validar `rng_draws` parece burocracia até o replay divergir.
- **YAGNI com dono**: a lista de fora de escopo ([`docs/escopo.md`](../../docs/escopo.md)). Onde reverter custa caro
  (contrato público, formato de partida salva, ids), pense um passo à frente no _desenho_, sem implementar o seguinte.
- **DRY é sobre conhecimento**, não texto parecido: abstraia na terceira repetição, e só se as três mudarem pelo mesmo
  motivo. Narração e motor se parecem hoje e mudam por razões diferentes: não os funda.
- **SOLID onde cabe**: responsabilidade única e inversão de dependência pesam (`ChatClient` é um `Protocol`, `llm/` não
  conhece `engine/`). Liskov e segregação quase não aparecem em funções puras e dataclasses: não invente hierarquias.
- **Composição sobre herança**: funções, dataclasses e `Protocol`; herança só para exceção ou modelo Pydantic (`StrictModel`).
- **Coesão é sobre motivo de mudança, não sobre tamanho**; interno leva `_` e fica fora do `__init__.py`. Comentário
  explica o _porquê_.

## Parte B. Decisões arquiteturais do Devaneio (mudam só com o dono)

| Decisão                                               | Onde vive                                                      | O que a quebraria                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Motor de regras só no backend e puro                  | `backend/src/devaneio/engine/`                                 | lógica de jogo no frontend; ação do motor que muta a entrada ou faz I/O     |
| Estado é JSON puro, em turnos, fonte única da verdade | `schema/game_state.py`, arquivo de partida (`game/session.py`) | estado derivado gravado, estado em memória que diverge do arquivo           |
| Regras são dados declarativos, nunca código           | `rules/` (expressões como `2d6 + FOR`)                         | `eval`, plugin executável, fórmula Python                                   |
| LLM é opcional e só propõe                            | `llm/`, `game/freeform.py`                                     | LLM aplicando mudança direta de estado; jogo que deixa de funcionar sem LLM |
| Contrato único gerado do Pydantic                     | `contract/`, `frontend/src/contract/`                          | tipo TS escrito à mão; JSON Schema editado à mão                            |
| Aleatoriedade reprodutível (SplitMix64 próprio)       | `rng.py`                                                       | `random`, `time`, `uuid` dentro do motor                                    |
| Narração é camada de exibição                         | `narration/`, `llm/narration.py`                               | prosa gravada no estado; narração consumindo `rng_draws`                    |
| Tensão é derivada e só observada                      | `engine/director.py`                                           | usá-la para decidir ritmo sem o dono pedir                                  |

Leia também o [README](../../README.md) (ideias que guiam o projeto) e o [histórico](https://github.com/Bandeira27/devaneio/issues/41) (etapas, numa issue fixada) antes de propor mudança que cruze essas linhas.

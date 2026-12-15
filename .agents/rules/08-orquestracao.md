# 08. Orquestração de subagentes

Texto normativo. Os papéis estão em [`.agents/agents/`](../agents): `code-reviewer`, `test-engineer` e
`security-reviewer`. O resumo está no `AGENTS.md`.

## Coordenador

É o **agente principal da sessão** (qualquer ferramenta ou modelo): o que conversa com o usuário. Só ele
decide quem acionar, consolida e responde. **Subagentes não acionam outros subagentes nem conversam entre si**;
devolvem achados ao coordenador. Em ferramenta sem subagentes, o coordenador aplica cada papel como checklist,
lendo `.agents/agents/<papel>.md`, com o mesmo protocolo.

## 1. Acionamento proporcional

O coordenador classifica a mudança **antes** de acionar e registra a classificação no relatório.
Rode `scripts/check` primeiro: o que ele pega não precisa de revisor.

| Nível | Critério objetivo                                                                                                     | Quem entra                        |
| ----- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| N0    | só docs/comentários, renomeação sem efeito, formatação                                                                | ninguém; `scripts/check` basta    |
| N1    | mudança localizada num pacote, sem alterar comportamento público, contrato nem dependências                           | `code-reviewer`                   |
| N2    | muda comportamento observável ou corrige bug                                                                          | `code-reviewer` + `test-engineer` |
| N3    | toca uma fronteira de risco: `llm/`, carga ou escrita de arquivos, `subprocess`/`urlopen`, segredos, dependência nova | N2 + `security-reviewer`          |

Arquitetura (camadas, pureza do motor, contrato, decisões fixas, dependência nova) é do `code-reviewer`. Mudança de
tela, componente ou movimento em `frontend/app` passa também pelo checklist da skill `add-ui-component`.
Máximo recomendado: **3 agentes por mudança**. Não acione todos por reflexo: custo e ruído crescem mais rápido que o valor.

## 2. Comunicação

Via coordenador, sempre. Cada agente recebe um **briefing**: diff ou arquivos, nível atribuído, rules relevantes e,
do segundo agente em diante, os achados **já consolidados**. O `test-engineer` roda depois que o código de produção
está estável. Cada tema tem **um dono**: se dois agentes sinalizam o mesmo ponto, vale o do dono.

## 3. Formato único de achado

Todo agente devolve achados assim (um por item):

```
id: <papel>-<n>
severidade: bloqueia | recomenda | nota
onde: arquivo:linha
evidência: o que foi observado ou medido (comando, saída, trecho)
regra: rule ou princípio violado (ex.: 03-arquitetura; DRY)
ação: o que fazer
```

Fora do escopo do agente: ele **não julga**; emite `encaminhar: <agente> — <o quê>`. O coordenador roteia
(aciona o agente indicado ou, se for decisão de produto, pergunta ao usuário).

## 4. Bloquear ou recomendar

- **bloqueia**: viola regra dura (rules 03, 05, 07), quebra `scripts/check`, falha de segurança explorável,
  contradiz decisão fixa sem aprovação do dono, correção de bug sem teste de regressão.
- **recomenda**: melhoria justificável (inclui refatoração motivada por indicador de tamanho).
- **nota**: observação sem ação exigida.

Só `bloqueia` impede concluir. O resto vai para o relatório e o usuário decide.

## 5. Consolidação e conflito

O coordenador remove duplicatas, agrupa por arquivo, ordena por severidade e entrega **um relatório**: nível
atribuído; agentes acionados (e os pulados, com motivo); achados; conflitos resolvidos e pendentes. Nunca repassa a
saída bruta de vários agentes.

Precedência em conflito: **segurança > decisões fixas de arquitetura > corretude > testes > legibilidade >
desempenho.** Mesmo nível, ou decisão de produto ou escopo: **pergunta ao usuário**, com as opções e o custo de cada;
nunca decide em silêncio. Pedido explícito do usuário prevalece sobre recomendação, exceto sobre `bloqueia` de
segurança, que o coordenador reitera uma vez e registra.

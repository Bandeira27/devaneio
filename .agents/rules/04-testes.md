# 04. Qualidade e testes

Ferramenta: `pytest` (`backend/tests/`), cobertura de linhas **e ramos** via `pytest-cov`. Rodar:
`cd backend && .venv/bin/pytest -q -n auto` (rápido) ou `scripts/check` (com piso de cobertura).

## Critérios mínimos

- **Piso de cobertura 92%** (`fail_under` em `backend/pyproject.toml`; medido 94% na adoção). É uma **catraca**:
  só sobe. Baixá-lo ou adicionar `omit` para passar é proibido ([rule 07](07-qualidade-e-supressoes.md)). Lacunas
  conhecidas e honestas: `cli/__main__.py` (laço interativo), `server/__main__.py` (`serve_forever`) e
  `export_schema.py`.
- Cobertura é consequência, não meta: um teste que executa linha sem verificar comportamento não conta.
- Toda mudança de comportamento traz teste no mesmo commit. **Todo bug ganha um teste de regressão que falha
  antes da correção.**

## TDD: teste primeiro, onde o comportamento é conhecido

Procedimento passo a passo na skill `tdd`.

- **Estrito** (o teste vem antes e é visto falhar pelo motivo certo): `engine/`, `rules/`, `game/` e a validação
  das propostas do LLM em `llm/`. Ciclo: um teste vermelho, o mínimo para ficar verde, refatorar com o teste verde;
  repita por comportamento, não por função.
- **Bug**: o teste de regressão vem primeiro e falha antes da correção (já vale acima).
- **Livre** (teste junto ou depois): UI Angular e CSS, onde a forma ainda está sendo descoberta (a lógica de estado
  dos componentes entra no regime estrito), e código exploratório. Se for protótipo descartável, jogue-o fora e
  reescreva com teste.
- O teste nasce da **regra do jogo, do contrato ou do pedido**, nunca da forma da implementação. Escrever o teste
  depois de ver o código e ajustá-lo ao que o código faz não é TDD: é cobertura.
- Vermelho e verde entram **no mesmo commit** (o `scripts/check` barra commit com teste falhando). O ciclo acontece
  na árvore de trabalho; o commit atômico leva o teste e a implementação juntos ([06](06-fluxo-de-trabalho.md)).
- Teste vermelho nunca se resolve com `skip`, `xfail` ou apagando o teste ([07](07-qualidade-e-supressoes.md)).

## Como testar

- `tests/` espelha `src/` (`test_damage.py` para `engine/damage.py`). Testes pela **API pública** do pacote;
  não importe `_privado`.
- **Determinismo**: sementes fixas (`SEED = 99`), nunca relógio nem `random`. Sem rede: o servidor LLM é falso
  (`tests/fakes.py`: `FakeLlmServer`, `ScriptedClient`). O servidor da mesa é testado em processo, na porta 0,
  com tokens injetados (`token_source`), nunca com `secrets` de verdade.
- **Sem ler dado vivo do repositório**: teste não lista nem lê a pasta `campaigns/` real (outra campanha ali muda o
  resultado). `conftest.py` aponta `CAMPAIGN_PATH` para uma cópia temporária; o e2e copia só a campanha que usa.
- Fixtures compartilhadas em `tests/conftest.py` (`campaign`, `rules`, `campaign_data`); a campanha de
  `campaigns/sombra-do-vale.json` é a fixture. Não crie campanha de teste paralela sem motivo.
- **Toda ação do motor** testa: pureza (o estado de entrada fica intacto), o `Event` gerado, e `rng_draws`
  (avança só quando há dado). Veja `tests/test_damage.py` como modelo.
- Erros: `pytest.raises(Tipo, match=r"trecho da mensagem")` com `match` explícito.
- Asserções simples e uma por linha (uma falha deve apontar o que quebrou); sem `assert a and b`.
- Não faça mock do motor para testar o CLI: o CLI é testado contra o motor real.

## Ponta a ponta

`frontend/app/e2e/` (Playwright) roda o app construído contra o servidor de verdade, sem LLM, num Chrome. Fluxo novo
do jogador ou do anfitrião que atravessa tela e servidor ganha um teste lá; detalhes e como escrever em
[`docs/testes-e2e.md`](../../docs/testes-e2e.md). Lógica de uma tela sozinha continua nos testes de unidade do app.

## Prevenção de regressões

- `scripts/check` roda tudo em hook de push e no CI (Python 3.12).
- Contrato desatualizado, camada violada, tipo errado e supressão sem justificativa **quebram a construção**:
  não dependem de revisão humana.
- Mudou comportamento observável de um comando do CLI? Ajuste `docs/motor.md` (comandos do CLI) e, se mudou os mais usados, o `README.md` no mesmo commit.

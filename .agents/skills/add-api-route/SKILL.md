---
name: add-api-route
description: Use ao criar ou mudar uma rota da API HTTP do servidor (server/http/routes/), do teste à função da rota, aos erros, ao OpenAPI e à documentação, sem deixar a referência da API desatualizada.
---

# Adicionar uma rota à API

As rotas são funções FastAPI em [`server/http/routes/`](../../../backend/src/devaneio/server/http/routes), um módulo por
assunto (`tables`, `play`, `host`, `editor`, `accounts`). A função é a **única** declaração da rota: dela saem o que o
servidor atende e o documento `contract/openapi.json` (a página `/docs`). Leia antes a
[rule 03](../../rules/03-arquitetura.md) e, se a rota toca arquivo, rede, LLM ou `/editor/*`, a
[rule 05](../../rules/05-seguranca-llm.md).

## Passos

1. **Decida se é rota.** O servidor só faz I/O: a regra do jogo fica em `game/` (e o motor em `engine/`). A função lê o
   pedido, chama o serviço e devolve o modelo.
2. **Teste primeiro** (skill `tdd`), em `backend/tests/test_server_*.py`, no servidor em processo (porta 0):
   o caso feliz, cada erro com o **status e o código** (`error.code`) e quem não pode chamar.
3. **Modelos** do corpo e da resposta em `server/models/`. Modelo novo ou alterado entra em `ApiRequests` ou
   `ApiResponses` (`models/contract.py`), senão o frontend não ganha o tipo: depois, skill `change-contract`.
4. **A função**, no módulo do assunto, sob o grupo com o acesso certo (`players`, `hosts`, `members`, `editors`...):

   ```python
   @players.get("/tables/{table_id}/book", tags=[TABLE], responses=fails(NO_TABLE))
   def get_book(table_id: TableId, service: Service, asked: Asked) -> BookView:
       """O Livro da mesa.

       O que o grupo já conheceu...
       """
       return service.get_book(table_id, asked.credential)
   ```

   A primeira linha da docstring é o título na referência e o resto, as notas. O nome da função é o `operationId`. O corpo é
   o parâmetro `body: Modelo`. Serviços, quem chama e parâmetros comuns vêm de `routes/common.py`; parâmetro de caminho
   novo entra lá, com a descrição. Tag nova entra em `_TAGS` (`http/openapi.py`).

5. **`def`, não `async def`**: os serviços bloqueiam (banco, LLM) e o FastAPI os roda numa thread. Só `/events` é `async`,
   por causa da espera.
6. **Erros (`fails(...)`) são escritos à mão**: liste cada `ApiFailure(status, "código", ...)` que o serviço e a função
   podem levantar (`grep -rn "ApiFailure(" backend/src/devaneio/server`), com o código entre crases. Entram sozinhos o
   `500`, o `503`, o `401` das rotas com token e os erros de leitura do corpo (408, 411, 413, 415).
7. **Quem pode chamar.** O `access` do grupo só documenta. Quem barra é o serviço (`server/policy.py`, papéis e fases), o
   `before` do grupo (contas; roda antes de o corpo ser lido) e, em `/editor/*` e `/docs/*`, o `http/perimeter.py`.
8. **Regenere** e revise o diff (só deve mudar o que você mexeu):
   ```bash
   cd backend && .venv/bin/python -m devaneio.export_schema
   cd ../frontend && npm run types
   ```
9. **Documente** em `docs/api-http.md`: a linha da tabela de lá e, se há regra que não cabe nela (fases, limites, erros
   por situação), a seção. O `/docs` mostra o `openapi.json`, mas a prosa é daqui.
10. `scripts/check` completo verde ("contrato em dia" falha se o `openapi.json` não for o que as rotas geram).
    Commit atômico `feat: ...` (rota, teste, contrato e docs juntos).

## Armadilhas

- Recusa que precisa valer **antes de ler o corpo** vai no `before` do grupo, nunca numa dependência: o FastAPI lê o corpo
  antes de resolvê-las.
- `fails(...)` é escrito à mão. O `test_server_openapi.py` falha se o servidor levantar um `ApiFailure(status, "código")`
  literal que **nenhuma** rota cita, mas não vê código que chega por variável (como o da política de fases), não confere
  a rota certa e não percebe um status que mudou. Releia os `ApiFailure` ao mudar o serviço.
- Rota que devolve modelo com dado privado (hash de token, `rng_seed`, segredos) é falha de segurança: os modelos
  de resposta nunca carregam isso (`test_export_schema.py` guarda os casos conhecidos).
- Rota do editor com corpo grande usa o grupo `editors` (até 512 KiB); os outros grupos param em 64 KiB.

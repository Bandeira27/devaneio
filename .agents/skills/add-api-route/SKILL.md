---
name: add-api-route
description: Use ao criar ou mudar uma rota da API HTTP do servidor (server/http.py), do teste ao método do Handler, à tabela de rotas, ao OpenAPI e à documentação, sem deixar a referência da API desatualizada.
---

# Adicionar uma rota à API

A tabela [`server/routes.py`](../../../backend/src/devaneio/server/routes.py) (`ENDPOINTS`) é a **única lista das
rotas**: o roteador monta a sua lista dela e o documento `contract/openapi.json` (a página `/docs`) sai dela e dos
modelos. Rota nova entra ali, e só ali. Leia antes a [rule 03](../../rules/03-arquitetura.md) e, se a rota toca
arquivo, rede, LLM ou `/editor/*`, a [rule 05](../../rules/05-seguranca-llm.md).

## Passos

1. **Decida se é rota.** O servidor só faz I/O: a regra do jogo fica em `game/` (e o motor em `engine/`). O método
   do `Handler` lê o pedido, chama o serviço e devolve `(status, corpo)`.
2. **Teste primeiro** (skill `tdd`), em `backend/tests/test_server_*.py`, no servidor em processo (porta 0):
   o caso feliz, cada erro com o **status e o código** (`error.code`) e quem não pode chamar. O
   `test_server_openapi.py` já cobre a tabela contra o roteador e o documento.
3. **Modelos** do corpo e da resposta em `server/models/`. Modelo novo ou alterado entra em `ApiRequests` ou
   `ApiResponses` (`models/contract.py`), senão o frontend não ganha o tipo: depois, skill `change-contract`.
4. **Método no `Handler`** (`http.py`): `def _nome(self, match: re.Match[str]) -> tuple[int, Payload]`. Corpo por
   `_read_json(Modelo)`, token por `_token()`, parâmetro de caminho por `match.group(1)`. Rota sem corpo chama
   `_refuse_body()`. Nada de regra de jogo aqui.
5. **Entrada em `ENDPOINTS`** (`routes.py`; rotas de conta, amigos e convites vão em `account_routes.py`, com o handler em `account_handlers.py`): método, caminho com `{nome}`, `handler` (o nome do método acima), `tag`,
   resumo, `access`, resposta (`Modelo`, `ListOf(...)` ou `OneOf(...)`), `status` se não for 200, `request`, `query`,
   `failures` e `notes`. Parâmetro de caminho novo entra em `_PATH_PARAMS` e tag nova em `_TAGS`
   (`server/openapi.py`).
6. **Erros (`failures`) são escritos à mão**: liste cada `ApiFailure(status, "código", ...)` que o serviço e o
   método podem levantar (`grep -rn "ApiFailure(" backend/src/devaneio/server`), com o código entre crases, e junte os
   motivos do mesmo status. Entram sozinhos o `500`, o `503`, o `401` das rotas com token e os erros de corpo (400,
   408, 411, 413, 415) das rotas que têm `request`.
7. **Quem pode chamar (`access`) só documenta.** A regra de acesso de verdade fica no serviço (`server/policy.py`,
   papéis e fases) e, em `/editor/*` e `/docs/*`, na guarda `_guard_local`. Implemente lá e confira por teste: a
   tabela não impede nada.
8. **Regenere** e revise o diff (só deve mudar o que você mexeu):
   ```bash
   cd backend && .venv/bin/python -m devaneio.export_schema
   cd ../frontend && npm run types
   ```
9. **Documente** em `docs/api-http.md`: a linha da tabela e, se há regra que não cabe nela (fases, limites, erros
   por situação), a seção. O `/docs` mostra o `openapi.json`, mas a prosa é daqui.
10. `scripts/check` completo verde ("contrato em dia" falha se o `openapi.json` não for o que a tabela gera).
    Commit atômico `feat: ...` (rota, teste, contrato e docs juntos).

## Armadilhas

- Método de rota no `Handler` que ninguém listou em `ENDPOINTS` não é servido nem documentado: o
  `test_server_openapi.py` falha. Rota listada sem método (nome errado) quebra ao importar `http.py`.
- `failures` é escrito à mão. O `test_server_openapi.py` falha se o servidor levantar um `ApiFailure(status, "código")`
  literal que **nenhuma** rota cita, mas não vê código que chega por variável (como o da política de fases), não confere
  a rota certa e não percebe um status que mudou. Releia os `ApiFailure` ao mudar o serviço.
- Rota que devolve modelo com dado privado (hash de token, `rng_seed`, segredos) é falha de segurança: os modelos
  de resposta nunca carregam isso (`test_export_schema.py` guarda os casos conhecidos).
- Mudar o `access` na tabela sem mudar o serviço só muda o texto da documentação.

---
name: change-contract
description: Use quando um modelo Pydantic (schema/, rules/schema.py, narration/pack.py, server/models/) muda e é preciso regenerar contract/*.schema.json, contract/openapi.json e os tipos TypeScript, e provar que o contrato versionado está em dia.
---

# Mudar o contrato

O contrato é **gerado**: modelos Pydantic → `contract/*.schema.json` e `contract/openapi.json` →
`frontend/src/contract/*.ts` (os tipos vêm dos JSON Schemas; o OpenAPI é a referência da API em `/docs`).
Nunca edite os gerados à mão. Rota nova ou mudada tem a skill própria: `add-api-route`.

## Passos

1. Edite o modelo no backend (ids são slugs `Id`; modelos herdam de `StrictModel`, que proíbe campo
   desconhecido). Campo novo com default mutável (`= []`) é aceito nos modelos Pydantic (ver config do ruff).
2. Regenere os JSON Schemas e o `openapi.json` (o mesmo comando grava os dois):
   ```bash
   cd backend && .venv/bin/python -m devaneio.export_schema
   ```
3. Regenere os tipos:
   ```bash
   cd frontend && npm run types
   ```
4. Revise `git diff contract frontend/src/contract`: só deve mudar o que você alterou (um modelo da API muda também o
   `openapi.json`). Mudança inesperada
   indica modelo tocado sem querer ou versão diferente de ferramenta.
5. Se mudou o formato de arquivo persistido (partida, campanha, regras), pense na **compatibilidade**:
   `schema_version` existe nos modelos para isso. Mudança incompatível é decisão do dono: pergunte.
6. Ajuste testes (`tests/test_export_schema.py`, testes do modelo) e `frontend/src/index.ts` se um tipo usado
   mudou (`npm run typecheck`).
7. `scripts/check`: o passo "contrato em dia" regenera e falha se algo mudou. Verde = commit
   (modelos, contrato e tipos juntos, em um commit `feat:`/`fix:`).

## Armadilhas

- Docstring de modelo e `description` de campo entram no contrato: editar só a docstring já muda `contract/` e
  os tipos TS. Regenere e revise o diff como em qualquer mudança de modelo.

- `Campaign` é exportada em modo _validation_ e `GameState` em modo _serialization_ (campos com default
  viram obrigatórios para o cliente): não mude isso sem entender o porquê (`export_schema.py`).
- Títulos por campo são desligados de propósito (evitam `Id1`, `Turn2` nos tipos TS).
- O `json2ts` roda com `--maxItems 1` (em `frontend/package.json`): sem isso, uma lista com teto (`max_length`, como os
  16 efeitos de uma regra) vira uma união de tuplas de cada tamanho, com milhares de linhas. O mínimo (`[X, ...X[]]`)
  continua; o teto fica só no JSDoc (`@maxItems`) e na validação do backend.

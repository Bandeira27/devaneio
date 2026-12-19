# Métricas do servidor

Quem hospeda o servidor pode ligar uma rota de telemetria no formato texto do Prometheus (versão 0.0.4). Ela vem
**desligada** e serve só a quem hospeda: não faz parte da API do jogo e não aparece no `openapi.json`.

## Ligar

```bash
devaneio --porta-metricas 9464 ...
```

- O listener é outro servidor HTTP, **só em `127.0.0.1`**, e atende apenas `GET /metrics`. Qualquer outro caminho é
  `404` e qualquer outro método, `405`.
- Fica fora do proxy que publica o app (`tailscale serve`, Caddy, túnel): quem lê as métricas está na própria máquina.
- A porta precisa ser diferente de `--porta`. `0` escolhe uma porta livre e o servidor a mostra ao subir.
- Os contadores vivem na memória e zeram quando o servidor reinicia; o consumidor trata isso com `rate()`.
- A variável de ambiente `DEVANEIO_COMMIT`, se existir, aparece no rótulo `commit` de `devaneio_build_info`.

## O que existe

Prefixo `devaneio_`.

| Métrica                           | Tipo       | Rótulos                           |
| --------------------------------- | ---------- | --------------------------------- |
| `http_requests_total`             | counter    | `route`, `method`, `status_class` |
| `http_request_duration_seconds`   | histograma | `route`                           |
| `http_connections_open`           | gauge      |                                   |
| `http_connections_rejected_total` | counter    |                                   |
| `build_info`                      | gauge (1)  | `version`, `commit`               |

Ainda por fazer, na issue #148: pedidos e duração do LLM, o que resta do teto diário, mesas, contas, tamanho do banco e
estado do backup.

## Regras dos rótulos

- `route` é o **padrão** da rota (`/tables/{table_id}`), nunca o caminho real. Arquivos do app e da referência da API
  são `static`; caminho sem rota é `unknown`.
- `method` é um dos métodos HTTP conhecidos; qualquer outro vira `OTHER`. `status_class` é `2xx`, `3xx`, `4xx` ou `5xx`.
- Todo rótulo vem de um conjunto fechado e pequeno. **Nunca** entram id de mesa, jogador ou conta, token, convite, nome
  ou texto livre.
- Os buckets do histograma são fixos: `0.005`, `0.01`, `0.025`, `0.05`, `0.1`, `0.25`, `0.5`, `1`, `2.5`, `5` e `10`
  segundos.

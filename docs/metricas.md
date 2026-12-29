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

## Ler com o Prometheus e o Grafana

O Grafana não fala com o Devaneio: quem lê a porta é o Prometheus, e o Grafana consulta o Prometheus. No
`prometheus.yml`, com o Prometheus na mesma máquina:

```yaml
scrape_configs:
  - job_name: devaneio
    static_configs:
      - targets: ["127.0.0.1:9464"]
```

No Grafana, basta ter esse Prometheus como fonte de dados. Duas consultas para começar:

```promql
# pedidos por segundo, por rota
sum by (route) (rate(devaneio_http_requests_total[5m]))

# tempo de resposta que 95% dos pedidos não passam, por rota
histogram_quantile(0.95, sum by (le, route) (rate(devaneio_http_request_duration_seconds_bucket[5m])))
```

## O que existe

Prefixo `devaneio_`.

| Métrica                                 | Tipo       | Rótulos                           |
| --------------------------------------- | ---------- | --------------------------------- |
| `http_requests_total`                   | counter    | `route`, `method`, `status_class` |
| `http_request_duration_seconds`         | histograma | `route`                           |
| `http_connections_open`                 | gauge      |                                   |
| `http_connections_rejected_total`       | counter    |                                   |
| `llm_requests_total`                    | counter    | `kind`, `result`                  |
| `llm_request_duration_seconds`          | histograma | `kind`                            |
| `llm_daily_limit_remaining`             | gauge      |                                   |
| `tables`                                | gauge      | `state`                           |
| `accounts`                              | gauge      |                                   |
| `database_size_bytes`                   | gauge      |                                   |
| `backup_last_success_timestamp_seconds` | gauge      |                                   |
| `backup_failures_total`                 | counter    |                                   |
| `build_info`                            | gauge (1)  | `version`, `commit`               |

Sobre o LLM:

- `kind` é `say` (texto livre), `talk` (conversa com NPC) ou `copilot`. `result` é `ok` (o LLM respondeu, mesmo que
  a proposta depois seja recusada), `error` (o LLM não respondeu direito, ou algo inesperado quebrou) ou `limited` (o
  portão recusou antes: intervalo mínimo, vaga ocupada ou teto do dia).
- A duração só conta as chamadas que chegaram ao LLM, não as `limited`. Os buckets são `0.5`, `1`, `2`, `5`, `10`,
  `20`, `30` e `60` segundos.
- `llm_daily_limit_remaining` mostra quantos pedidos ainda cabem hoje e some quando não há teto (`--teto-llm-dia 0`).

Sobre o resto:

- `tables` tem uma amostra por `state`, sempre as cinco: `lobby`, `running`, `paused`, `ended` (as mesas ativas, pela
  fase) e `archived`.
- `database_size_bytes` soma o arquivo do banco e o `-wal`.
- As métricas do backup só existem com `--backup-dir`. `backup_last_success_timestamp_seconds` vem da cópia mais nova
  da pasta (então sobrevive a um reinício e não aparece antes da primeira cópia); `backup_failures_total` conta as
  rodadas que falharam desde que o servidor subiu.
- Cada gauge é lido na hora da consulta. Se uma fonte falhar (o banco, por exemplo), só a amostra dela some.

## O texto que sai

O texto é escrito pela biblioteca oficial, a `prometheus-client`. Com o Prometheus 3 e o
Grafana, nada disto exige ação; importa para quem usa o Prometheus 2 ou processa o texto por conta própria:

- números saem sempre com casa decimal (`2.0`), e os grandes, em notação científica (`1.8e+09`);
- os rótulos de cada série vêm em ordem alfabética;
- as faixas inteiras dos histogramas saem como `le="1.0"`, a forma que o Prometheus 3 já grava. No Prometheus 2, que guarda
  o rótulo como veio, uma consulta que cite `le="1"` precisa virar `le="1.0"`;
- as séries `_created` da biblioteca ficam desligadas, e as métricas padrão do processo Python não aparecem.

Não defina a variável de ambiente `PROMETHEUS_MULTIPROC_DIR` no servidor: com ela, a biblioteca grava os valores em disco, e
eles deixam de zerar quando o servidor reinicia.

## Regras dos rótulos

- `route` é o **padrão** da rota (`/tables/{table_id}`), nunca o caminho real. Arquivos do app e da referência da API
  são `static`; caminho sem rota é `unknown`.
- `method` é um dos métodos HTTP conhecidos; qualquer outro vira `OTHER`. `status_class` é `2xx`, `3xx`, `4xx` ou `5xx`.
- Todo rótulo vem de um conjunto fechado e pequeno. **Nunca** entram id de mesa, jogador ou conta, token, convite, nome
  ou texto livre.
- Os buckets do histograma são fixos: `0.005`, `0.01`, `0.025`, `0.05`, `0.1`, `0.25`, `0.5`, `1`, `2.5`, `5` e `10`
  segundos.

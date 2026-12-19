"""Liga as fontes vivas do servidor (mesas, contas, banco, backup e teto do LLM) ao registro de métricas.

O registro só sabe escrever o texto; aqui se diz de onde vem cada número. Cada fonte é lida na hora em que alguém consulta
``/metrics`` e, se falhar, só a sua métrica some.
"""

from __future__ import annotations

from .accounts import AccountService
from .auto_backup import BackupRoutine
from .metrics import Metrics
from .storage import Storage


def watch_server(
    metrics: Metrics,
    *,
    storage: Storage,
    accounts: AccountService,
    backup: BackupRoutine | None = None,
) -> None:
    """Registra no ``metrics`` os gauges e contadores que dependem do estado do servidor.

    As métricas do backup só existem quando a rotina de backup está ligada.
    """
    metrics.add_gauge(
        "llm_daily_limit_remaining",
        "Pedidos ao mestre que ainda cabem hoje (sem amostra se não há teto).",
        storage.llm_budget.remaining,
    )
    metrics.add_labelled_gauge("tables", "Mesas por estado.", "state", storage.count_by_state)
    metrics.add_gauge("accounts", "Contas de usuário.", accounts.count)
    metrics.add_gauge(
        "database_size_bytes", "Tamanho do banco em disco, com o -wal.", storage.database.size_bytes
    )
    if backup is not None:
        metrics.add_gauge(
            "backup_last_success_timestamp_seconds",
            "Quando saiu a cópia mais nova do backup (segundos desde 1970).",
            backup.last_success,
        )
        metrics.add_counter(
            "backup_failures_total",
            "Rodadas do backup que falharam desde que o servidor subiu.",
            lambda: backup.failures,
        )

"""O que o servidor mostra por estar vivo: mesas por estado, contas, tamanho do banco e saúde do backup."""

import hashlib
import sqlite3

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import Catalog, TableService
from devaneio.server.accounts import AccountService
from devaneio.server.auto_backup import BackupRoutine
from devaneio.server.metrics import Metrics
from devaneio.server.metrics_sources import watch_server
from devaneio.server.models import CreateTableRequest
from devaneio.server.passwords import Passwords

START = 1_800_000_000.0
DAY = 86400.0


class Clock:
    def __init__(self):
        self.now = START

    def __call__(self):
        return self.now


@pytest.fixture
def metrics():
    return Metrics(version="1", commit="x")


@pytest.fixture
def storage(tmp_path):
    return make_storage(tmp_path / "mesas", max_tables=10, llm_daily_limit=5)


@pytest.fixture
def accounts(storage):
    return AccountService(
        storage.database,
        passwords=Passwords(n=2**4, scrypt=hashlib.scrypt),
        clock=Clock(),
        max_accounts=5,
    )


@pytest.fixture
def service(storage):
    return TableService(Catalog(CAMPAIGN_PATH.parent), storage)


def text(metrics):
    return metrics.render().splitlines()


def new_table(service, name="Ana"):
    request = CreateTableRequest(campaign_id="sombra-do-vale", host_name=name, seed=3)
    return service.create_table(request).table_id


def test_tables_are_counted_by_state_with_every_state_present(metrics, storage, accounts, service):
    watch_server(metrics, storage=storage, accounts=accounts)
    found = text(metrics)
    for state in ("lobby", "running", "paused", "ended", "archived"):
        assert f'devaneio_tables{{state="{state}"}} 0' in found


def test_a_new_table_is_in_the_lobby_and_an_opened_one_is_running(
    metrics, storage, accounts, service
):
    watch_server(metrics, storage=storage, accounts=accounts)
    new_table(service, "Ana")
    opened = new_table(service, "Bia")
    open_for_play(service, opened)
    found = text(metrics)
    assert 'devaneio_tables{state="lobby"} 1' in found
    assert 'devaneio_tables{state="running"} 1' in found


def test_an_archived_table_counts_as_archived_and_not_by_its_phase(
    metrics, storage, accounts, service
):
    watch_server(metrics, storage=storage, accounts=accounts)
    storage.archive(new_table(service))
    found = text(metrics)
    assert 'devaneio_tables{state="archived"} 1' in found
    assert 'devaneio_tables{state="lobby"} 0' in found


def test_accounts_are_counted(metrics, storage, accounts):
    watch_server(metrics, storage=storage, accounts=accounts)
    assert "devaneio_accounts 0" in text(metrics)
    accounts.signup("ana", "Ana", "uma frase longa e boa 1", origin="10.0.0.1", local=True)
    assert "devaneio_accounts 1" in text(metrics)


def test_the_database_size_is_the_size_of_the_file(metrics, storage, accounts):
    watch_server(metrics, storage=storage, accounts=accounts)
    sample = next(
        line for line in text(metrics) if line.startswith("devaneio_database_size_bytes ")
    )
    assert int(sample.split()[1]) >= storage.database.path.stat().st_size > 0


def test_without_a_backup_routine_there_are_no_backup_metrics(metrics, storage, accounts):
    watch_server(metrics, storage=storage, accounts=accounts)
    assert "backup" not in metrics.render()


def test_the_last_backup_is_a_timestamp_and_none_before_the_first(
    metrics, storage, accounts, tmp_path
):
    clock = Clock()
    routine = BackupRoutine(storage.database, tmp_path / "copias", clock=clock)
    watch_server(metrics, storage=storage, accounts=accounts, backup=routine)
    name = "devaneio_backup_last_success_timestamp_seconds"
    assert not any(line.startswith(name) for line in text(metrics))
    routine.backup_if_due()
    assert f"{name} {int(START)}" in text(metrics)


def test_failed_backups_are_counted_and_a_good_one_does_not_reset_the_count(
    metrics, storage, accounts, tmp_path, monkeypatch
):
    routine = BackupRoutine(storage.database, tmp_path / "copias", clock=Clock())
    watch_server(metrics, storage=storage, accounts=accounts, backup=routine)

    def broken(*_args, **_kwargs):
        raise sqlite3.OperationalError("disco cheio")

    monkeypatch.setattr(type(storage.database), "backup_to", broken)
    routine.start()
    routine.stop()
    assert "devaneio_backup_failures_total 1" in text(metrics)
    monkeypatch.undo()
    routine.backup_if_due()
    assert "devaneio_backup_failures_total 1" in text(metrics)


def test_the_remaining_llm_budget_is_a_gauge(metrics, storage, accounts):
    watch_server(metrics, storage=storage, accounts=accounts)
    assert "devaneio_llm_daily_limit_remaining 5" in text(metrics)
    storage.llm_budget.try_spend()
    assert "devaneio_llm_daily_limit_remaining 4" in text(metrics)


def test_without_a_ceiling_there_is_no_remaining_sample(metrics, tmp_path):
    free = make_storage(tmp_path / "livre", max_tables=2)
    accounts = AccountService(free.database, clock=Clock(), max_accounts=2)
    watch_server(metrics, storage=free, accounts=accounts)
    assert not any(line.startswith("devaneio_llm_daily_limit_remaining ") for line in text(metrics))

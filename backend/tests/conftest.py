import atexit
import copy
import json
import shutil
import tempfile
from dataclasses import replace
from pathlib import Path

import pytest
from sqlalchemy import update

from devaneio.engine import advance_beats, reveal_facts
from devaneio.rules import RuleSystem, builtin_rules_json
from devaneio.schema import Campaign
from devaneio.server import Storage
from devaneio.server.database import DB_NAME, Database
from devaneio.server.files import prepare_data_dir
from devaneio.server.migrations import migrate
from devaneio.server.orm import GameTable

REPO_CAMPAIGN_PATH = Path(__file__).resolve().parents[2] / "campaigns" / "sombra-do-vale.json"
# O catálogo dos testes é uma cópia da campanha de exemplo numa pasta própria: quem grava campanhas na pasta do
# repositório (o editor, a geração com a IA) não pode quebrar o portão. Cada processo de teste tem a sua.
_CATALOG_DIR = Path(tempfile.mkdtemp(prefix="devaneio-campanhas-"))
atexit.register(shutil.rmtree, _CATALOG_DIR, ignore_errors=True)
CAMPAIGN_PATH = _CATALOG_DIR / REPO_CAMPAIGN_PATH.name
shutil.copyfile(REPO_CAMPAIGN_PATH, CAMPAIGN_PATH)
# 3 locais, 1 facção, 2 NPCs (sacerdote com FOR 3 e PRE 4), 3 marcos encadeados.
_CAMPAIGN_DATA = json.loads(REPO_CAMPAIGN_PATH.read_text(encoding="utf-8"))


@pytest.fixture
def campaign_data() -> dict:
    """Cópia fresca do dict da campanha, para o teste poder mutar à vontade.

    Sem as conversas, as regras e o kit de exemplo do arquivo: cada teste declara os seus.
    """
    data = copy.deepcopy(_CAMPAIGN_DATA)
    data["rules"] = []
    data["test_skills"] = []  # os testes de motor usam qualquer habilidade do sistema
    data["starting_kit"] = []  # o kit do exemplo é do jogo, não dos testes de motor
    for npc in data["npcs"]:
        npc.pop("talk", None)
    return data


@pytest.fixture
def campaign(campaign_data: dict) -> Campaign:
    return Campaign.model_validate(campaign_data)


@pytest.fixture
def rules_data() -> dict:
    """Cópia fresca do sistema padrão como dict."""
    return json.loads(builtin_rules_json("default"))


@pytest.fixture
def rules(rules_data: dict):
    return RuleSystem.model_validate(rules_data)


@pytest.fixture(autouse=True)
def _no_llm_from_the_environment(monkeypatch):
    """Nenhum teste fala com um LLM real por causa das variáveis do usuário."""
    for name in ("BASE_URL", "MODEL", "API_KEY", "TIMEOUT"):
        monkeypatch.delenv(f"DEVANEIO_LLM_{name}", raising=False)


@pytest.fixture(autouse=True)
def opened_urls(monkeypatch):
    """Nenhum teste abre o navegador de verdade: os endereços que o servidor pediu para abrir ficam nesta lista."""
    urls: list[str] = []
    monkeypatch.setattr("webbrowser.open", lambda url, *_args, **_kwargs: urls.append(url) or True)
    return urls


def open_for_play(service, table_id):
    """Põe a mesa em andamento como ela nascia antes da sala de espera: com a abertura e sem o evento de início."""
    with service.storage.lock(table_id):
        session = service.load_session(table_id)
        state, _ = advance_beats(session.state, session.campaign, session.rules)
        state, _ = reveal_facts(state, session.campaign, session.rules)
        table = session.table.model_copy(update={"phase": "running"})
        service._records.save(table_id, replace(session, state=state, table=table))


_OPENED: list[Database] = []


def track_database(database):
    """Marca um banco aberto pelo teste para ser fechado ao fim dele; devolve o mesmo banco.

    Sem isso a conexão fica solta até o coletor de lixo recolhê-la, e o Python avisa (``ResourceWarning``) num teste
    qualquer, longe de quem a abriu.
    """
    _OPENED.append(database)
    return database


@pytest.fixture(autouse=True)
def _close_databases():
    yield
    while _OPENED:
        _OPENED.pop().close()


def make_storage(folder, **kwargs):
    """Um ``Storage`` sobre um banco novo (com as migrações) na pasta dada, como o servidor monta."""
    database = track_database(Database(prepare_data_dir(folder) / DB_NAME))
    migrate(database)
    return Storage(database, **kwargs)


def table_text(service, table_id) -> str:
    """Tudo o que está guardado da mesa, em texto (estado, mesa e conteúdo): para procurar o que não pode estar lá."""
    record = service.storage.read(table_id)
    return "\n".join(part for part in (record.state, record.meta, record.content) if part)


def save_session(service, table_id, session) -> None:
    """Grava a partida na mesa, como o servidor faz depois de uma ação."""
    with service.storage.lock(table_id):
        service._records.save(table_id, session)


def corrupt(service, table_id, **columns) -> None:
    """Estraga colunas da mesa guardada (``state``, ``meta``, ``campaign_path``), para provar o que o servidor faz com dado ruim."""

    def write(session):
        session.execute(update(GameTable).where(GameTable.id == table_id).values(**columns))

    service.storage._db.write(write)

"""POST /editor/generate: o rascunho de campanha pelo LLM, sob a guarda do editor, sem gravar nada."""

import json
import threading

import pytest

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.llm import LlmConfig, LlmError
from devaneio.server import Catalog, TableService
from devaneio.server.editor import EditorService
from devaneio.server.http import make_server
from test_campaign_draft import GOOD, Model
from test_server_editor import Api

IDEA = "Um farol que apagou sozinho numa vila de pescadores."
CONFIG = LlmConfig(base_url="http://127.0.0.1:1/v1", model="falso")


class Settings:
    """O que o editor pede à configuração do LLM: só o que está em uso agora."""

    def __init__(self, config):
        self.config = config

    def effective(self):
        return self.config


@pytest.fixture
def folder(tmp_path):
    root = tmp_path / "campanhas"
    root.mkdir()
    (root / "sombra-do-vale.json").write_text(CAMPAIGN_PATH.read_text(encoding="utf-8"))
    return root


def serve(folder, tmp_path, model, *, config=CONFIG):
    catalog = Catalog(folder)
    storage = make_storage(tmp_path / "mesas", max_tables=10)
    editor = EditorService(catalog, storage, Settings(config), connect=lambda _config: model)
    server = make_server("127.0.0.1", 0, TableService(catalog, storage), None, editor)
    threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True).start()
    return server


@pytest.fixture
def run(folder, tmp_path):
    servers = []

    def start(model, **kw):
        server = serve(folder, tmp_path, model, **kw)
        servers.append(server)
        return Api(server.server_address[1])

    yield start
    for server in servers:
        server.shutdown()
        server.server_close()


def generate(api, idea=IDEA, **kw):
    return api.call("POST", "/editor/generate", {"idea": idea}, **kw)


def test_a_valid_draft_comes_back_with_its_report_and_nothing_is_written(run, folder):
    before = sorted(p.name for p in folder.iterdir())
    status, body = generate(run(Model(GOOD)))
    assert status == 200
    assert body["campaign"]["id"] == "o-farol-apagado"
    assert body["report"]["ok"] is True
    assert body["repaired"] is False
    assert sorted(p.name for p in folder.iterdir()) == before  # o rascunho só se grava no editor


def test_the_secrets_stay_out_of_the_public_fields_the_model_wrote(run):
    _, body = generate(run(Model(GOOD)))
    farol = next(x for x in body["campaign"]["locations"] if x["id"] == "farol")
    assert farol["private_notes"] == ["A lente foi trocada por um espelho."]
    assert "lente" not in json.dumps(farol["description"])
    assert "rules" not in body["campaign"] or body["campaign"]["rules"] == []


def test_a_broken_draft_is_repaired_once_and_says_so(run):
    broken = {**GOOD, "locations": []}
    status, body = generate(run(Model(broken, GOOD)))
    assert (status, body["repaired"]) == (200, True)


def test_a_model_that_never_gets_it_right_gives_422_with_the_reason_in_portuguese(run):
    broken = {**GOOD, "locations": []}
    status, body = generate(run(Model(broken, broken)))
    assert (status, body["error"]["code"]) == (422, "draft_invalid")
    assert "campanha" in body["error"]["message"]


def test_a_failing_llm_server_is_502(run):
    status, body = generate(run(Model(LlmError("fora do ar"))))
    assert (status, body["error"]["code"]) == (502, "llm_unavailable")


def test_without_an_llm_it_is_409(run):
    status, body = generate(run(Model(GOOD), config=None))
    assert (status, body["error"]["code"]) == (409, "llm_disabled")


@pytest.mark.parametrize("idea", ["", "   ", "x" * 4001])
def test_an_empty_or_huge_idea_is_a_bad_request(run, idea):
    status, body = generate(run(Model(GOOD)), idea=idea)
    assert (status, body["error"]["code"]) == (400, "bad_request")


def test_a_second_request_while_one_runs_is_refused(run):
    started, release = threading.Event(), threading.Event()

    class Slow(Model):
        def complete(self, messages, **kw):
            started.set()
            release.wait(5)
            return super().complete(messages, **kw)

    api = run(Slow(GOOD))
    first = threading.Thread(target=lambda: generate(api))
    first.start()
    assert started.wait(5)
    status, body = generate(api)
    release.set()
    first.join(5)
    assert (status, body["error"]["code"]) == (409, "draft_busy")


def test_the_route_is_guarded_like_the_rest_of_the_editor(run):
    api = run(Model(GOOD))
    status, body = generate(api, headers={"Host": "example.com"})
    assert (status, body["error"]["code"]) == (403, "host_not_allowed")
    status, body = generate(api, headers={"Origin": "http://example.com"})
    assert (status, body["error"]["code"]) == (403, "origin_not_allowed")

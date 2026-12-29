"""Os rascunhos de campanha do editor: guardar o que ainda tem erros, continuar, apagar e finalizar."""

import json
import threading
import traceback

import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError

from conftest import CAMPAIGN_PATH, make_storage
from devaneio.server import ApiFailure, Catalog, TableService
from devaneio.server.database import StorageBusy
from devaneio.server.drafts import MAX_CONTENT, MAX_DRAFTS, MAX_TITLE
from devaneio.server.editor import EditorService
from devaneio.server.models import CreateTableRequest, DraftRef

ID = "sombra-do-vale"


class Clock:
    """Um relógio na mão do teste."""

    def __init__(self):
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def folder(tmp_path):
    root = tmp_path / "campanhas"
    root.mkdir()
    (root / f"{ID}.json").write_text(CAMPAIGN_PATH.read_text(encoding="utf-8"), encoding="utf-8")
    return root


@pytest.fixture
def editor(folder, tmp_path, clock):
    storage = make_storage(tmp_path / "mesas", max_tables=10, wall_clock=clock)
    return EditorService(Catalog(folder), storage)


def campaign(folder, **over) -> dict:
    return {**json.loads((folder / f"{ID}.json").read_text(encoding="utf-8")), **over}


def version(editor) -> str:
    return editor.list_campaigns()[0].version


def draft_of(editor, folder, **over):
    """Um rascunho da campanha de exemplo, começado da versão finalizada de agora."""
    data = campaign(folder, **over)
    return editor.drafts.create(data, campaign_id=ID, base_version=version(editor))


def refused(status, code, call):
    with pytest.raises(ApiFailure) as failure:
        call()
    assert failure.value.status == status
    assert failure.value.code == code


def finish(editor, draft, data, **over):
    """Finaliza a campanha de exemplo a partir de um rascunho, como a tela faz."""
    asked = {
        "base_version": draft.base_version,
        "draft": DraftRef(id=draft.id, revision=draft.revision),
    }
    return editor.update(ID, data, **{**asked, **over})


def play(editor):
    """Uma mesa passa a usar a campanha."""
    service = TableService(editor.catalog, editor.storage)
    service.create_table(CreateTableRequest(campaign_id=ID, host_name="Ana"))


def test_a_draft_keeps_a_campaign_with_errors_exactly_as_it_came(editor, folder):
    broken = campaign(folder, npcs="ainda não sei", rascunho_de_ideia=["a", 1, None])
    saved = editor.drafts.create(broken, campaign_id=ID, base_version=version(editor))
    assert saved.errors > 0
    assert editor.drafts.read(saved.id).campaign == broken


def test_a_draft_never_reaches_the_catalog_nor_the_folder(editor, folder):
    before = {p.name: p.read_bytes() for p in folder.iterdir()}
    draft_of(editor, folder, title="Outro título")
    assert {p.name: p.read_bytes() for p in folder.iterdir()} == before
    assert [c.title for c in editor.list_campaigns()] == ["A Sombra do Vale"]


def test_the_list_brings_the_latest_first_with_what_the_screen_needs(editor, folder, clock):
    first = draft_of(editor, folder)
    clock.now = 2000.0
    second = editor.drafts.create({"title": "Nova ideia"}, campaign_id=None, base_version=None)
    assert [d.id for d in editor.drafts.list()] == [second.id, first.id]
    new, old = editor.drafts.list()
    assert (new.title, new.campaign_id, new.state, new.updated_at) == (
        "Nova ideia",
        None,
        "ready",
        2000.0,
    )
    assert new.errors > 0
    assert (old.title, old.campaign_id, old.state, old.errors) == (
        "A Sombra do Vale",
        ID,
        "ready",
        0,
    )


def test_saving_again_replaces_the_content_and_moves_the_revision(editor, folder, clock):
    draft = draft_of(editor, folder)
    clock.now = 3000.0
    again = editor.drafts.save(draft.id, campaign(folder, title="Mudou"), revision=draft.revision)
    assert again.revision == draft.revision + 1
    assert again.updated_at == 3000.0
    assert editor.drafts.read(draft.id).campaign["title"] == "Mudou"
    assert len(editor.drafts.list()) == 1


def test_another_tab_does_not_overwrite_silently(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.save(draft.id, campaign(folder, title="Aba 1"), revision=draft.revision)
    refused(
        409,
        "draft_changed",
        lambda: editor.drafts.save(
            draft.id, campaign(folder, title="Aba 2"), revision=draft.revision
        ),
    )
    assert editor.drafts.read(draft.id).campaign["title"] == "Aba 1"


def test_a_campaign_has_one_draft_and_new_campaigns_as_many_as_wanted(editor, folder):
    draft_of(editor, folder)
    refused(409, "draft_exists", lambda: draft_of(editor, folder))
    editor.drafts.create({}, campaign_id=None, base_version=None)
    editor.drafts.create({}, campaign_id=None, base_version=None)
    assert len(editor.drafts.list()) == 3


def test_the_number_of_drafts_has_a_ceiling(editor):
    for _ in range(MAX_DRAFTS):
        editor.drafts.create({}, campaign_id=None, base_version=None)
    refused(
        409,
        "draft_limit",
        lambda: editor.drafts.create({}, campaign_id=None, base_version=None),
    )


def test_a_draft_of_an_unknown_campaign_is_refused(editor):
    refused(
        404,
        "not_found",
        lambda: editor.drafts.create({}, campaign_id="fantasma", base_version="x"),
    )


def test_deleting_is_final_and_leaves_the_campaign(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.delete(draft.id)
    assert editor.drafts.list() == []
    refused(404, "draft_not_found", lambda: editor.drafts.read(draft.id))
    refused(404, "draft_not_found", lambda: editor.drafts.delete(draft.id))
    refused(404, "draft_not_found", lambda: editor.drafts.save(draft.id, {}, revision=1))
    assert editor.get_campaign(ID).title == "A Sombra do Vale"


@pytest.mark.parametrize(
    ("title", "shown"),
    [
        (None, ""),
        (["lista"], ""),
        ("  Vale \n Sombrio ", "Vale Sombrio"),
        ("Va\u202ele\x07", "Va le"),
        ("a" * 500, "a" * MAX_TITLE),
    ],
)
def test_the_title_in_the_list_is_short_text_whatever_the_draft_has(editor, title, shown):
    editor.drafts.create({"title": title}, campaign_id=None, base_version=None)
    assert editor.drafts.list()[0].title == shown


def test_text_that_cannot_be_stored_is_refused_without_a_crash(editor):
    refused(
        422,
        "campaign_invalid",
        lambda: editor.drafts.create({"title": "\ud800"}, campaign_id=None, base_version=None),
    )
    assert editor.drafts.list() == []


def test_finishing_deletes_the_draft(editor, folder):
    draft = draft_of(editor, folder)
    finish(editor, draft, campaign(folder, title="Pronta"))
    assert editor.drafts.list() == []
    assert editor.get_campaign(ID).title == "Pronta"


def test_finishing_a_new_campaign_deletes_its_draft(editor, folder):
    data = campaign(folder, id="outra", title="Outra")
    draft = editor.drafts.create(data, campaign_id=None, base_version=None)
    editor.create(data, draft=DraftRef(id=draft.id, revision=draft.revision))
    assert editor.drafts.list() == []


def test_a_campaign_with_errors_is_not_finished_and_the_draft_stays(editor, folder):
    draft = draft_of(editor, folder)
    refused(
        422,
        "campaign_invalid",
        lambda: finish(editor, draft, campaign(folder, npcs=1)),
    )
    assert [d.id for d in editor.drafts.list()] == [draft.id]


def test_a_campaign_finished_after_the_draft_is_only_replaced_on_purpose(editor, folder):
    draft = draft_of(editor, folder, title="Rascunho")
    editor.update(ID, campaign(folder, title="Outra aba"))
    assert editor.drafts.list()[0].state == "overtaken"
    refused(
        409,
        "campaign_overtaken",
        lambda: finish(editor, draft, campaign(folder, title="Rascunho")),
    )
    assert editor.get_campaign(ID).title == "Outra aba"
    finish(editor, draft, campaign(folder, title="Rascunho"), replace_newer=True)
    assert editor.get_campaign(ID).title == "Rascunho"
    assert editor.drafts.list() == []


def test_a_draft_started_from_an_old_version_is_already_overtaken(editor, folder):
    old = version(editor)
    editor.update(ID, campaign(folder, title="Outra aba"))
    draft = editor.drafts.create(campaign(folder), campaign_id=ID, base_version=old)
    assert draft.state == "overtaken"


def test_the_draft_of_a_campaign_that_got_a_table_is_locked_and_finishes_as_a_copy(editor, folder):
    draft = draft_of(editor, folder)
    play(editor)
    assert editor.drafts.list()[0].state == "locked"
    refused(409, "campaign_in_use", lambda: finish(editor, draft, campaign(folder)))
    copy = campaign(folder, id="copia", title="Cópia")
    editor.create(copy, draft=DraftRef(id=draft.id, revision=draft.revision))
    assert editor.drafts.list() == []


def test_the_draft_survives_the_campaign_that_left_the_folder(editor, folder, tmp_path):
    draft_of(editor, folder)
    (folder / f"{ID}.json").unlink()
    reopened = EditorService(Catalog(folder), editor.storage)
    assert reopened.drafts.list()[0].state == "missing"


def test_a_second_tab_does_not_replace_what_the_first_finished(editor, folder):
    draft = draft_of(editor, folder)
    finish(editor, draft, campaign(folder, title="Aba 1"))
    refused(
        409, "campaign_overtaken", lambda: finish(editor, draft, campaign(folder, title="Aba 2"))
    )
    assert editor.get_campaign(ID).title == "Aba 1"


def test_finishing_does_not_throw_away_what_another_tab_saved(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.save(draft.id, campaign(folder, title="Aba 2"), revision=draft.revision)
    refused(409, "draft_changed", lambda: finish(editor, draft, campaign(folder, title="Aba 1")))
    assert editor.get_campaign(ID).title == "A Sombra do Vale"
    assert editor.drafts.read(draft.id).campaign["title"] == "Aba 2"


def test_finishing_a_campaign_never_deletes_the_draft_of_another(editor, folder):
    other = editor.drafts.create({"title": "Outra"}, campaign_id=None, base_version=None)
    refused(
        404,
        "draft_not_found",
        lambda: finish(editor, other, campaign(folder), base_version=version(editor)),
    )
    assert [d.id for d in editor.drafts.list()] == [other.id]


def test_a_repeated_save_is_not_a_change_from_another_tab(editor, folder):
    draft = draft_of(editor, folder)
    data = campaign(folder, title="Mudou")
    first = editor.drafts.save(draft.id, data, revision=draft.revision)
    again = editor.drafts.save(draft.id, data, revision=draft.revision)
    assert again == first


def test_a_busy_database_refuses_before_storing_anything(editor, folder, monkeypatch):
    draft = draft_of(editor, folder)

    def busy():
        raise StorageBusy()

    monkeypatch.setattr(editor.storage, "campaigns_in_use", busy)
    refused(503, "busy", lambda: editor.drafts.save(draft.id, {}, revision=draft.revision))
    refused(503, "busy", lambda: editor.create(campaign(folder, id="nova")))
    monkeypatch.undo()
    assert editor.drafts.list()[0].revision == draft.revision
    assert not (folder / "nova.json").exists()


@pytest.mark.parametrize("failure", [StorageBusy(), OperationalError("x", {}, OSError("disco"))])
def test_a_finished_campaign_is_a_success_even_if_the_draft_stays(
    editor, folder, monkeypatch, capsys, failure
):
    draft = draft_of(editor, folder)

    def fail(_ref):
        raise failure

    monkeypatch.setattr(editor.drafts, "finish", fail)
    assert finish(editor, draft, campaign(folder, title="Pronta")).title == "Pronta"
    assert draft.id in capsys.readouterr().err


def test_a_failure_of_the_database_does_not_write_the_draft_to_the_log(editor, folder):
    editor.storage.database.write(
        lambda s: s.connection().exec_driver_sql(
            "CREATE TRIGGER cheio BEFORE INSERT ON campaign_drafts "
            "BEGIN SELECT RAISE(ABORT, 'disco cheio'); END"
        )
    )
    secret = "OTREBOCNE"[::-1]  # montado aqui: o rastro do erro mostra as linhas deste arquivo
    with pytest.raises(SQLAlchemyError) as failure:
        editor.drafts.create({"title": secret}, campaign_id=None, base_version=None)
    assert secret not in "".join(traceback.format_exception(failure.value))


@pytest.mark.parametrize("column", ["errors = 'abc'", "campaign_id = '../../etc'", "id = 'NÃO É'"])
def test_a_tampered_row_does_not_hide_the_others(editor, folder, column):
    tampered = draft_of(editor, folder)
    good = editor.drafts.create({"title": "Boa"}, campaign_id=None, base_version=None)
    tamper(editor, tampered.id, column)
    assert [d.id for d in editor.drafts.list()] == [good.id]


@pytest.mark.parametrize("content", ["{", '["lista"]', "[" * 200_000, "null"])
def test_a_draft_that_cannot_be_read_says_so(editor, folder, content):
    draft = draft_of(editor, folder)
    tamper(editor, draft.id, "content = :content", content=content)
    refused(409, "draft_unreadable", lambda: editor.drafts.read(draft.id))
    editor.drafts.delete(draft.id)
    assert editor.drafts.list() == []


def tamper(editor, draft_id, change, **values):
    """Mexe numa linha à mão, como quem abre o banco por fora."""
    sql = text(f"UPDATE campaign_drafts SET {change} WHERE id = :draft")  # noqa: S608 — texto do teste
    editor.storage.database.write(lambda s: s.execute(sql, {"draft": draft_id, **values}))


@pytest.mark.parametrize("number", [float("nan"), float("inf")])
def test_a_number_that_json_does_not_have_is_refused(editor, number):
    refused(
        422,
        "campaign_invalid",
        lambda: editor.drafts.create({"x": number}, campaign_id=None, base_version=None),
    )


def test_a_draft_that_grows_when_stored_has_a_ceiling(editor):
    refused(
        413,
        "payload_too_large",
        lambda: editor.drafts.create({"x": "a" * MAX_CONTENT}, campaign_id=None, base_version=None),
    )


def test_saving_again_updates_the_title_and_the_errors_of_the_list(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.save(
        draft.id, campaign(folder, title="Mudou", npcs="sem lista"), revision=draft.revision
    )
    (listed,) = editor.drafts.list()
    assert listed.title == "Mudou"
    assert listed.errors > 0


def test_a_draft_deleted_in_another_tab_does_not_stop_finishing(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.delete(draft.id)
    finish(editor, draft, campaign(folder, title="Pronta"))
    assert editor.get_campaign(ID).title == "Pronta"


def test_a_new_campaign_does_not_throw_away_what_another_tab_saved(editor, folder):
    data = campaign(folder, id="outra")
    draft = editor.drafts.create(data, campaign_id=None, base_version=None)
    editor.drafts.save(draft.id, {"title": "Aba 2"}, revision=draft.revision)
    ref = DraftRef(id=draft.id, revision=draft.revision)
    refused(409, "draft_changed", lambda: editor.create(data, draft=ref))
    assert not (folder / "outra.json").exists()
    assert editor.drafts.read(draft.id).campaign == {"title": "Aba 2"}


def test_the_draft_stays_when_the_id_of_the_new_campaign_is_taken(editor, folder):
    draft = editor.drafts.create(campaign(folder), campaign_id=None, base_version=None)
    ref = DraftRef(id=draft.id, revision=draft.revision)
    refused(409, "campaign_exists", lambda: editor.create(campaign(folder), draft=ref))
    assert [d.id for d in editor.drafts.list()] == [draft.id]


def test_replacing_a_newer_campaign_still_respects_what_another_tab_saved(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.save(draft.id, campaign(folder, title="Aba 2"), revision=draft.revision)
    refused(
        409,
        "draft_changed",
        lambda: finish(editor, draft, campaign(folder, title="Aba 1"), replace_newer=True),
    )
    assert editor.drafts.read(draft.id).campaign["title"] == "Aba 2"


def test_the_draft_stays_when_the_campaign_could_not_be_written(editor, folder, monkeypatch):
    draft = draft_of(editor, folder)

    def full(_source, _target):
        raise OSError("disco cheio")

    monkeypatch.setattr("devaneio.server.editor.os.replace", full)
    refused(500, "internal", lambda: finish(editor, draft, campaign(folder, title="Pronta")))
    assert [d.id for d in editor.drafts.list()] == [draft.id]


def test_a_tab_without_a_draft_is_also_warned_of_a_newer_campaign(editor, folder):
    old = version(editor)
    editor.update(ID, campaign(folder, title="Outra aba"))
    refused(
        409,
        "campaign_overtaken",
        lambda: editor.update(ID, campaign(folder, title="Atrasada"), base_version=old),
    )
    assert editor.get_campaign(ID).title == "Outra aba"


def test_a_campaign_finished_again_and_then_played_is_locked(editor, folder):
    draft_of(editor, folder)
    editor.update(ID, campaign(folder, title="Outra aba"))
    play(editor)
    assert editor.drafts.list()[0].state == "locked"  # confirmar a substituição não adiantaria


# --- duas abas ao mesmo tempo -----------------------------------------------------------------

WAIT = 30  # teto de um teste travado; no caminho certo ninguém espera


class Tab(threading.Thread):
    """Uma aba: roda ``call`` e guarda o código da recusa, ou ``None`` se deu certo."""

    def __init__(self, call):
        super().__init__(daemon=True)
        self._call = call
        self.outcome = "não terminou"
        self.start()

    def run(self):
        try:
            self._call()
            self.outcome = None
        except ApiFailure as failure:
            self.outcome = failure.code


def test_of_two_saves_of_the_same_revision_at_the_same_time_one_is_refused(
    editor, folder, monkeypatch
):
    draft = draft_of(editor, folder)
    together = threading.Barrier(2, timeout=WAIT)
    # A hora é a última coisa lida antes de gravar: as duas abas só gravam depois de as duas chegarem ali.
    monkeypatch.setattr(editor.storage, "wall_time", lambda: float(together.wait()))
    tabs = {
        title: Tab(
            lambda title=title: editor.drafts.save(
                draft.id, {"title": title}, revision=draft.revision
            )
        )
        for title in ("Aba 1", "Aba 2")
    }
    for tab in tabs.values():
        tab.join(WAIT)
    winners = [title for title, tab in tabs.items() if tab.outcome is None]
    assert sorted(str(tab.outcome) for tab in tabs.values()) == ["None", "draft_changed"]
    saved = editor.drafts.read(draft.id)
    assert saved.campaign == {"title": winners[0]}
    assert saved.draft.revision == draft.revision + 1


def test_what_another_tab_saves_while_the_campaign_is_finished_stays(editor, folder, monkeypatch):
    draft = draft_of(editor, folder)
    check = editor.drafts.check

    def check_then_the_other_tab_saves(ref, **asked):
        check(ref, **asked)
        other = Tab(
            lambda: editor.drafts.save(draft.id, {"title": "Aba 2"}, revision=draft.revision)
        )
        other.join(WAIT)
        assert other.outcome is None

    monkeypatch.setattr(editor.drafts, "check", check_then_the_other_tab_saves)
    finish(editor, draft, campaign(folder, title="Aba 1"))
    assert editor.get_campaign(ID).title == "Aba 1"
    (left,) = editor.drafts.list()
    assert editor.drafts.read(left.id).campaign == {"title": "Aba 2"}
    assert left.state == "overtaken"


def test_of_two_tabs_finishing_at_the_same_time_the_second_is_warned(editor, folder, monkeypatch):
    draft = draft_of(editor, folder)
    check = editor.drafts.check
    second = []

    def check_with_the_other_tab_waiting(ref, **asked):
        check(ref, **asked)
        if not second:
            second.append(Tab(lambda: finish(editor, draft, campaign(folder, title="Aba 2"))))
            second[0].join(0.2)  # a segunda fica na trava; sem ela, passaria da conferência aqui

    monkeypatch.setattr(editor.drafts, "check", check_with_the_other_tab_waiting)
    finish(editor, draft, campaign(folder, title="Aba 1"))
    second[0].join(WAIT)
    assert second[0].outcome == "campaign_overtaken"
    assert editor.get_campaign(ID).title == "Aba 1"


# --- o que a tela pede para não apagar nem duplicar trabalho ---------------------------------


def test_deleting_what_one_tab_saw_spares_what_another_saved(editor, folder):
    draft = draft_of(editor, folder)
    editor.drafts.save(draft.id, campaign(folder, title="Aba 2"), revision=draft.revision)
    refused(409, "draft_changed", lambda: editor.drafts.delete(draft.id, revision=draft.revision))
    assert editor.drafts.read(draft.id).campaign["title"] == "Aba 2"
    editor.drafts.delete(draft.id, revision=2)
    assert editor.drafts.list() == []


def test_a_draft_that_became_a_copy_leaves_the_campaign_it_came_from(editor, folder):
    draft = draft_of(editor, folder)
    play(editor)
    copied = campaign(folder, id="copia", title="Cópia")
    saved = editor.drafts.save(draft.id, copied, revision=draft.revision)
    assert (saved.campaign_id, saved.base_version, saved.state) == (None, None, "ready")
    assert draft_of(editor, folder).campaign_id == ID  # a campanha pode ter outro rascunho


def test_an_unreadable_identifier_does_not_take_the_draft_from_its_campaign(editor, folder):
    draft = draft_of(editor, folder)
    saved = editor.drafts.save(draft.id, {"title": "Sem id"}, revision=draft.revision)
    assert saved.campaign_id == ID


NEW_ID = "0123456789abcdef" * 2


def test_repeating_a_creation_whose_answer_was_lost_does_not_make_a_second_draft(editor):
    def create(title):
        return editor.drafts.create(
            {"title": title}, campaign_id=None, base_version=None, draft_id=NEW_ID
        )

    first = create("Ideia")
    assert first.id == NEW_ID
    assert create("Ideia") == first
    again = create("Ideia, com mais")  # a pessoa continuou a escrever antes de tentar de novo
    assert (again.id, again.revision) == (NEW_ID, 2)
    assert [d.title for d in editor.drafts.list()] == ["Ideia, com mais"]


def test_a_repeated_creation_does_not_undo_what_was_saved_since(editor):
    editor.drafts.create({}, campaign_id=None, base_version=None, draft_id=NEW_ID)
    editor.drafts.save(NEW_ID, {"title": "Aba 2"}, revision=1)
    refused(
        409,
        "draft_changed",
        lambda: editor.drafts.create(
            {"title": "Aba 1"}, campaign_id=None, base_version=None, draft_id=NEW_ID
        ),
    )
    assert editor.drafts.list()[0].title == "Aba 2"

"""Contas: cadastro, entrada, sessões, senha, código de recuperação, limite de tentativas e o que não pode ficar no banco."""

import hashlib
from itertools import count

import pytest
from sqlalchemy import text

from conftest import make_storage
from devaneio.server import ApiFailure
from devaneio.server.accounts import (
    ABSOLUTE_SESSION,
    IDLE_SESSION,
    MAX_PENDING_SIGNUP_INVITES,
    ORIGIN_FREE,
    SIGNUP_INVITE_LIFETIME,
    TOUCH_EVERY,
    AccountNotFound,
    AccountService,
    SignupInvitesFull,
    canonical_code,
)
from devaneio.server.passwords import Passwords
from devaneio.server.rate_limit import AttemptLimiter

CORRECT = "uma senha longa"
OTHER = "outra senha longa"
HOUR = 3600
DAY = 24 * HOUR


class Clock:
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def scrypt_calls():
    return []


@pytest.fixture
def db(tmp_path):
    return make_storage(tmp_path / "dados", max_tables=5).database


@pytest.fixture
def accounts(db, clock, scrypt_calls):
    def counting_scrypt(*args, **kwargs):
        scrypt_calls.append(1)
        return hashlib.scrypt(*args, **kwargs)

    tokens = count(1)
    return AccountService(
        db,
        passwords=Passwords(n=2**4, scrypt=counting_scrypt),
        clock=clock,
        token_source=lambda: f"token-{next(tokens)}",
        max_accounts=3,
    )


def signup(accounts, handle="ana", phrase=CORRECT, **kwargs):
    kwargs.setdefault("origin", "10.0.0.1")
    kwargs.setdefault("local", True)
    return accounts.signup(handle, "Ana", phrase, **kwargs)


def failure(call, *args, **kwargs):
    with pytest.raises(ApiFailure) as caught:
        call(*args, **kwargs)
    return caught.value


# --- cadastro -----------------------------------------------------------------


def test_signup_creates_the_account_and_starts_a_session(accounts):
    started = signup(accounts, "Ana_01")
    assert started.account.handle == "ana_01"
    assert started.account.display_name == "Ana"
    assert accounts.authenticate(started.token).account_id == started.account.id


def test_signup_shows_the_recovery_code_once_in_groups_of_four(accounts):
    code = signup(accounts).recovery_code
    groups = code.split("-")
    assert [len(g) for g in groups] == [4, 4, 4, 4]
    assert code == code.upper()


def test_the_same_handle_in_another_case_is_taken(accounts):
    signup(accounts, "ana")
    assert failure(signup, accounts, "ANA").code == "handle_taken"
    assert failure(signup, accounts, "ana").status == 409


@pytest.mark.parametrize(
    "handle", ["", "ab", "a" * 25, "ana maria", "ânia", "ana.x", "\uff41\uff4e\uff41"]
)
def test_a_handle_outside_the_alphabet_is_refused(accounts, handle):
    error = failure(signup, accounts, handle)
    assert (error.status, error.code) == (422, "bad_handle")


def test_a_weak_password_is_refused(accounts):
    assert failure(signup, accounts, phrase="curta").code == "bad_password"


def test_the_display_name_is_cleaned_like_a_player_name(accounts):
    started = accounts.signup("ana", "  Ana   Souza ", CORRECT, origin="x", local=True, label="")
    assert started.account.display_name == "Ana Souza"
    with pytest.raises(ApiFailure) as caught:
        accounts.signup("bia", "Bia\u200b", CORRECT, origin="x", local=True, label="")
    assert caught.value.code == "bad_display_name"


def test_the_account_cap_applies(accounts):
    for handle in ("ana", "bia", "caio"):
        signup(accounts, handle)
    error = failure(signup, accounts, "dani")
    assert (error.status, error.code) == (409, "accounts_full")


def test_a_remote_signup_needs_a_signup_invite(accounts):
    assert failure(signup, accounts, local=False).code == "invite_required"
    wrong = failure(signup, accounts, local=False, signup_code="errado")
    assert (wrong.status, wrong.code) == (401, "invalid_invite")
    invite = accounts.issue_signup_invite()
    started = signup(accounts, local=False, signup_code=invite.code)
    assert started.account.handle == "ana"


def test_a_bad_signup_invite_is_refused_before_any_password_hashing(accounts, clock, scrypt_calls):
    used = accounts.issue_signup_invite()
    signup(accounts, local=False, signup_code=used.code)
    expired = accounts.issue_signup_invite()
    clock.advance(SIGNUP_INVITE_LIFETIME + 1)
    scrypt_calls.clear()
    for code in ("errado", used.code, expired.code):
        error = failure(signup, accounts, "bia", local=False, signup_code=code)
        assert (error.status, error.code) == (401, "invalid_invite")
    assert scrypt_calls == []  # recusar não gasta CPU de scrypt


def test_a_signup_invite_works_once(accounts):
    invite = accounts.issue_signup_invite()
    signup(accounts, local=False, signup_code=invite.code)
    again = failure(signup, accounts, "bia", local=False, signup_code=invite.code)
    assert (again.status, again.code) == (401, "invalid_invite")


def test_a_signup_invite_is_typed_without_caring_for_case_dashes_or_spaces(accounts):
    invite = accounts.issue_signup_invite()
    typed = " " + invite.code.lower().replace("-", " ") + " "
    assert signup(accounts, local=False, signup_code=typed).account.handle == "ana"


def test_a_signup_invite_expires(accounts, clock):
    invite = accounts.issue_signup_invite()
    assert invite.expires_at == clock.now + SIGNUP_INVITE_LIFETIME
    clock.advance(SIGNUP_INVITE_LIFETIME + 1)
    error = failure(signup, accounts, local=False, signup_code=invite.code)
    assert (error.status, error.code) == (401, "invalid_invite")


def test_a_refused_signup_does_not_burn_the_invite(accounts):
    signup(accounts, "ana")
    invite = accounts.issue_signup_invite()
    assert failure(signup, accounts, "ana", local=False, signup_code=invite.code).code == (
        "handle_taken"
    )
    assert signup(accounts, "bia", local=False, signup_code=invite.code).account.handle == "bia"


def test_a_local_signup_needs_no_invite_and_leaves_one_unused(accounts):
    invite = accounts.issue_signup_invite()
    assert signup(accounts, local=True).account.handle == "ana"
    assert signup(accounts, "bia", local=False, signup_code=invite.code).account.handle == "bia"


def test_signup_attempts_with_a_wrong_invite_are_rate_limited_per_origin(accounts):
    invite = accounts.issue_signup_invite()
    for _ in range(5):
        failure(signup, accounts, local=False, signup_code="errado", origin="8.8.8.8")
    error = failure(signup, accounts, local=False, signup_code="errado", origin="8.8.8.8")
    assert (error.status, error.code) == (429, "rate_limited")
    assert error.retry_after is not None
    other = signup(accounts, local=False, signup_code=invite.code, origin="7.7.7.7")
    assert other.account.handle == "ana"


def test_signup_invites_are_capped_while_pending(accounts, clock):
    for _ in range(MAX_PENDING_SIGNUP_INVITES):
        accounts.issue_signup_invite()
    with pytest.raises(SignupInvitesFull):
        accounts.issue_signup_invite()
    clock.advance(SIGNUP_INVITE_LIFETIME + 1)  # vencidos não contam
    assert accounts.issue_signup_invite().code


def test_signup_invite_codes_differ_and_the_database_keeps_only_the_hash(accounts, db):
    first, second = accounts.issue_signup_invite(), accounts.issue_signup_invite()
    assert first.code != second.code
    stored = db.read(lambda session: session.execute(text("SELECT * FROM signup_invites")).all())
    assert all(first.code not in str(row) for row in stored)
    assert hashlib.sha256(canonical_code(first.code).encode()).hexdigest() in str(stored)


# --- o que fica no banco --------------------------------------------------------


def test_no_secret_is_stored_in_clear(accounts, db):
    started = signup(accounts)

    def dump(session):
        accounts_rows = session.execute(text("SELECT * FROM accounts"))
        sessions_rows = session.execute(text("SELECT * FROM account_sessions"))
        return repr([tuple(r) for r in accounts_rows] + [tuple(r) for r in sessions_rows])

    stored = db.read(dump)
    assert CORRECT not in stored
    assert started.token not in stored
    assert started.recovery_code not in stored
    assert started.recovery_code.replace("-", "") not in stored


# --- entrar e sair --------------------------------------------------------------


def test_login_with_the_right_password_starts_a_new_session(accounts):
    signup(accounts)
    started = accounts.login("ANA", CORRECT, origin="1.1.1.1", label="celular")
    assert started.recovery_code is None
    assert accounts.authenticate(started.token) is not None


def test_login_answers_the_same_for_a_wrong_password_and_an_unknown_handle(accounts, scrypt_calls):
    signup(accounts)
    scrypt_calls.clear()
    wrong = failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    after_wrong = len(scrypt_calls)
    scrypt_calls.clear()
    unknown = failure(accounts.login, "ninguem", OTHER, origin="1.1.1.1")
    assert (wrong.status, wrong.code, wrong.message) == (
        unknown.status,
        unknown.code,
        unknown.message,
    )
    assert wrong.code == "invalid_credentials"
    assert len(scrypt_calls) == after_wrong == 1


def test_repeated_failures_block_even_the_right_password_until_the_wait_ends(accounts, clock):
    signup(accounts)
    for _ in range(5):
        failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    blocked = failure(accounts.login, "ana", CORRECT, origin="1.1.1.1")
    assert (blocked.status, blocked.code) == (429, "rate_limited")
    clock.advance(blocked.retry_after + 1)
    assert accounts.login("ana", CORRECT, origin="1.1.1.1").token


def test_the_wait_grows_with_each_further_failure(accounts, clock):
    signup(accounts)
    for _ in range(5):
        failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    first = failure(accounts.login, "ana", CORRECT, origin="1.1.1.1").retry_after
    clock.advance(first + 1)
    failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    second = failure(accounts.login, "ana", CORRECT, origin="1.1.1.1").retry_after
    assert second > first


def test_failures_from_one_origin_do_not_block_another(accounts):
    signup(accounts)
    for _ in range(6):
        failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    assert accounts.login("ana", CORRECT, origin="2.2.2.2").token


def test_a_success_clears_the_failures(accounts):
    signup(accounts)
    for _ in range(4):
        failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    accounts.login("ana", CORRECT, origin="1.1.1.1")
    for _ in range(4):
        failure(accounts.login, "ana", OTHER, origin="1.1.1.1")
    assert accounts.login("ana", CORRECT, origin="1.1.1.1").token


def test_logout_revokes_only_that_session(accounts):
    first = signup(accounts)
    second = accounts.login("ana", CORRECT, origin="x")
    accounts.logout(second.token)
    assert accounts.authenticate(second.token) is None
    assert accounts.authenticate(first.token) is not None


def test_an_unknown_token_does_not_authenticate(accounts):
    assert accounts.authenticate("nada") is None


# --- ciclo de vida da sessão ----------------------------------------------------


def test_an_idle_session_expires_and_use_slides_the_window(accounts, clock):
    started = signup(accounts)
    clock.advance(IDLE_SESSION - DAY)
    assert accounts.authenticate(started.token) is not None  # renova a janela
    clock.advance(IDLE_SESSION - DAY)
    assert accounts.authenticate(started.token) is not None
    clock.advance(IDLE_SESSION + DAY)
    assert accounts.authenticate(started.token) is None


def test_a_session_dies_at_the_absolute_cap_even_if_always_used(accounts, clock):
    started = signup(accounts)
    elapsed = 0
    while elapsed < ABSOLUTE_SESSION - 10 * DAY:
        clock.advance(10 * DAY)
        elapsed += 10 * DAY
        assert accounts.authenticate(started.token) is not None
    clock.advance(11 * DAY)
    assert accounts.authenticate(started.token) is None


def test_last_seen_is_rewritten_at_most_once_an_hour(accounts, clock):
    started = signup(accounts)
    assert accounts.authenticate(started.token).renew is False
    clock.advance(TOUCH_EVERY - 1)
    assert accounts.authenticate(started.token).renew is False
    clock.advance(2)
    assert accounts.authenticate(started.token).renew is True
    assert accounts.authenticate(started.token).renew is False


def test_sessions_are_listed_with_the_current_one_marked_and_can_be_revoked(accounts, clock):
    first = signup(accounts)
    clock.advance(1)
    second = accounts.login("ana", CORRECT, origin="x", label="celular")
    current = accounts.authenticate(first.token)
    listed = accounts.sessions(current.account_id, current.session_id)
    assert [s.label for s in listed] == ["", "celular"]
    assert [s.current for s in listed] == [True, False]
    target = next(s for s in listed if not s.current)
    accounts.revoke(current.account_id, target.id)
    assert accounts.authenticate(second.token) is None


def test_one_cannot_revoke_a_session_of_another_account(accounts):
    ana = signup(accounts, "ana")
    bia = signup(accounts, "bia")
    ana_session = accounts.authenticate(ana.token)
    bia_session = accounts.authenticate(bia.token)
    error = failure(accounts.revoke, bia_session.account_id, ana_session.session_id)
    assert (error.status, error.code) == (404, "session_not_found")
    assert accounts.authenticate(ana.token) is not None


def test_sign_out_everywhere_needs_the_password_and_keeps_the_current_session(accounts):
    first = signup(accounts)
    other = accounts.login("ana", CORRECT, origin="x")
    current = accounts.authenticate(first.token)
    assert (
        failure(accounts.revoke_all, current.account_id, OTHER, keep=current.session_id).status
        == 401
    )
    accounts.revoke_all(current.account_id, CORRECT, keep=current.session_id)
    assert accounts.authenticate(other.token) is None
    assert accounts.authenticate(first.token) is not None


# --- senha ----------------------------------------------------------------------


def test_changing_the_password_needs_the_current_one(accounts):
    started = signup(accounts)
    current = accounts.authenticate(started.token)
    error = failure(
        accounts.change_password,
        current.account_id,
        OTHER,
        "nova senha longa",
        keep=current.session_id,
    )
    assert (error.status, error.code) == (401, "invalid_credentials")


def test_a_new_password_replaces_the_old_and_ends_the_other_sessions(accounts):
    first = signup(accounts)
    other = accounts.login("ana", CORRECT, origin="x")
    current = accounts.authenticate(first.token)
    accounts.change_password(
        current.account_id, CORRECT, "nova senha longa", keep=current.session_id
    )
    assert accounts.authenticate(other.token) is None
    assert accounts.authenticate(first.token) is not None
    assert failure(accounts.login, "ana", CORRECT, origin="y").code == "invalid_credentials"
    assert accounts.login("ana", "nova senha longa", origin="y").token


def test_password_checks_by_session_are_rate_limited_too(accounts):
    started = signup(accounts)
    current = accounts.authenticate(started.token)
    for _ in range(5):
        failure(accounts.revoke_all, current.account_id, OTHER, keep=current.session_id)
    assert (
        failure(accounts.revoke_all, current.account_id, CORRECT, keep=current.session_id).code
        == "rate_limited"
    )


# --- código de recuperação -------------------------------------------------------


def test_the_recovery_code_sets_a_new_password_ends_all_sessions_and_issues_a_new_code(accounts):
    started = signup(accounts)
    recovered = accounts.recover(
        "ana", started.recovery_code.lower(), "nova senha longa", origin="x"
    )
    assert accounts.authenticate(started.token) is None
    assert recovered.recovery_code != started.recovery_code
    assert accounts.login("ana", "nova senha longa", origin="x").token
    assert failure(accounts.login, "ana", CORRECT, origin="x").code == "invalid_credentials"


def test_a_recovery_code_works_only_once(accounts):
    started = signup(accounts)
    accounts.recover("ana", started.recovery_code, "nova senha longa", origin="x")
    error = failure(accounts.recover, "ana", started.recovery_code, "mais uma senha", origin="x")
    assert (error.status, error.code) == (401, "invalid_credentials")


def test_a_wrong_recovery_code_and_an_unknown_handle_answer_the_same(accounts):
    signup(accounts)
    wrong = failure(accounts.recover, "ana", "AAAA-AAAA-AAAA-AAAA", "nova senha longa", origin="x")
    unknown = failure(
        accounts.recover, "ninguem", "AAAA-AAAA-AAAA-AAAA", "nova senha longa", origin="x"
    )
    assert (wrong.status, wrong.code, wrong.message) == (
        unknown.status,
        unknown.code,
        unknown.message,
    )


def test_recovery_attempts_are_rate_limited(accounts):
    signup(accounts)
    for _ in range(5):
        failure(accounts.recover, "ana", "AAAA-AAAA-AAAA-AAAA", "nova senha longa", origin="x")
    assert (
        failure(accounts.recover, "ana", "AAAA-AAAA-AAAA-AAAA", "nova senha longa", origin="x").code
        == "rate_limited"
    )


def test_regenerating_the_code_needs_the_password_and_voids_the_old_one(accounts):
    started = signup(accounts)
    current = accounts.authenticate(started.token)
    assert (
        failure(accounts.renew_recovery_code, current.account_id, OTHER).code
        == "invalid_credentials"
    )
    fresh = accounts.renew_recovery_code(current.account_id, CORRECT)
    assert fresh != started.recovery_code
    assert (
        failure(
            accounts.recover, "ana", started.recovery_code, "nova senha longa", origin="x"
        ).status
        == 401
    )
    assert accounts.recover("ana", fresh, "nova senha longa", origin="x").token


def test_a_reset_by_the_machine_owner_locks_the_password_and_ends_the_sessions(accounts):
    started = signup(accounts)
    code = accounts.reset("ANA")
    assert accounts.authenticate(started.token) is None
    assert failure(accounts.login, "ana", CORRECT, origin="x").code == "invalid_credentials"
    assert accounts.recover("ana", code, "nova senha longa", origin="x").token


def test_resetting_an_unknown_handle_is_an_error_for_the_owner(accounts):
    with pytest.raises(AccountNotFound):
        accounts.reset("ninguem")


def rows(db, sql):
    return db.read(lambda session: session.scalar(text(sql)))


def test_a_login_forgets_the_dead_sessions_of_that_account_only(accounts, db, clock):
    ana = accounts.signup("ana", "Ana", CORRECT, origin="x", local=True)
    bia = accounts.signup("bia", "Bia", CORRECT, origin="x", local=True)
    revoked = accounts.login("ana", CORRECT, origin="x")
    accounts.logout(revoked.token)
    clock.advance(ABSOLUTE_SESSION + 1)  # a sessão da Ana, sem uso, passa do teto
    accounts.login("ana", CORRECT, origin="x")
    assert rows(db, "SELECT count(*) FROM account_sessions WHERE revoked_at IS NOT NULL") == 0
    assert accounts.authenticate(ana.token) is None
    assert rows(db, "SELECT count(*) FROM account_sessions") == 2  # a nova da Ana e a da Bia
    assert bia.token


def test_the_limiter_keeps_a_blocked_key_when_the_table_is_full(monkeypatch):
    monkeypatch.setattr("devaneio.server.rate_limit.MAX_KEYS", 3)
    now = [1000.0]
    limiter = AttemptLimiter(lambda: now[0])
    for _ in range(5):
        limiter.failed("culpado")
    for other in ("a", "b", "c", "d"):
        now[0] += 1
        limiter.failed(other)
    with pytest.raises(ApiFailure) as caught:
        limiter.check("culpado")
    assert caught.value.code == "rate_limited"


def test_renaming_changes_the_display_name_with_the_same_cleaning_as_signup(accounts):
    started = signup(accounts)
    renamed = accounts.rename(started.account.id, "  Ana   Maria ")
    assert renamed.display_name == "Ana Maria"
    assert accounts.account(started.account.id).display_name == "Ana Maria"
    assert accounts.account(started.account.id).handle == "ana"  # o usuário não muda


def test_renaming_refuses_an_empty_name_and_an_unknown_account(accounts):
    started = signup(accounts)
    assert failure(accounts.rename, started.account.id, "   ").code == "bad_display_name"
    assert failure(accounts.rename, "conta-que-nao-existe", "Ana").code == "unauthorized"


def test_login_failures_from_one_origin_are_limited_across_handles(accounts, scrypt_calls):
    signup(accounts)
    for index in range(ORIGIN_FREE):
        failure(accounts.login, f"ninguem-{index}", CORRECT, origin="10.0.0.9")
    scrypt_calls.clear()

    blocked = failure(accounts.login, "outro-nome", CORRECT, origin="10.0.0.9")

    assert (blocked.status, blocked.code) == (429, "rate_limited")
    assert scrypt_calls == []  # a recusa não ocupa vaga de senha
    assert accounts.login("ana", CORRECT, origin="10.0.0.1").account.handle == "ana"

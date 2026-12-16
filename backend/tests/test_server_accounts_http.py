"""Contas pelo HTTP: cookie, CSRF, conexão segura, reivindicação do assento e entrada na mesa com a sessão."""

import hashlib
import json
import threading
import urllib.error
import urllib.request
from itertools import count

import pytest

from conftest import CAMPAIGN_PATH, make_storage, open_for_play
from devaneio.server import Catalog, TableService
from devaneio.server.accounts import IDLE_SESSION, TOUCH_EVERY, AccountService
from devaneio.server.http import make_server
from devaneio.server.models import CreateTableRequest
from devaneio.server.passwords import Passwords

CORRECT = "uma senha longa"
CSRF = {"X-Devaneio": "1"}
HTTPS = {"X-Forwarded-Proto": "https"}
TOKENS = count(1)


class Clock:
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now


class Web:
    """Cliente de teste que guarda o cookie como um navegador guardaria."""

    def __init__(self, base_url):
        self.base_url = base_url
        self.cookie = None

    def call(self, method, path, body=None, *, headers=None, auth=None, jar=True, csrf=True):
        hdrs = dict(headers or {})
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        if method != "GET" and csrf:
            hdrs.update(CSRF)
        if auth:
            hdrs["Authorization"] = f"Bearer {auth}"
        if jar and self.cookie:
            hdrs["Cookie"] = self.cookie
        request = urllib.request.Request(  # noqa: S310 — URL local do teste
            self.base_url + path, data=data, headers=hdrs, method=method
        )
        try:
            with urllib.request.urlopen(request, timeout=5) as response:  # noqa: S310 — URL local do teste
                status, raw, received = response.status, response.read(), response.headers
        except urllib.error.HTTPError as exc:
            status, raw, received = exc.code, exc.read(), exc.headers
        set_cookie = received.get("Set-Cookie")
        if set_cookie and jar:
            name_value = set_cookie.split(";")[0]
            self.cookie = None if name_value.endswith("=") else name_value
        return status, json.loads(raw), received


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def world(tmp_path, clock):
    storage = make_storage(tmp_path / "dados", max_tables=5)
    tables = TableService(
        Catalog(CAMPAIGN_PATH.parent),
        storage,
        token_source=lambda: f"token-{next(TOKENS)}",
        invite_source=lambda: "convite",
    )
    accounts = AccountService(
        storage.database,
        passwords=Passwords(n=2**4, scrypt=hashlib.scrypt),
        clock=clock,
        max_accounts=10,
    )
    return tables, accounts


def serve(world, *, trust_proxy=False):
    tables, accounts = world
    server = make_server("127.0.0.1", 0, tables, accounts=accounts, trust_proxy=trust_proxy)
    thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


@pytest.fixture
def web(world):
    server, url = serve(world)
    try:
        yield Web(url)
    finally:
        server.shutdown()


@pytest.fixture
def proxied(world):
    server, url = serve(world, trust_proxy=True)
    try:
        yield Web(url)
    finally:
        server.shutdown()


def new_invite(world) -> dict[str, str]:
    """O corpo de cadastro de fora: um convite de cadastro novo, como o dono do servidor o gera."""
    _, accounts = world
    return {"signup_code": accounts.issue_signup_invite().code}


def signup(web, handle="ana", **kwargs):
    body = {"handle": handle, "display_name": "Ana", "password": CORRECT, **kwargs.pop("body", {})}
    return web.call("POST", "/accounts", body, **kwargs)


# --- cadastro, cookie e sessão -------------------------------------------------------


def test_signup_sets_an_http_only_strict_cookie_and_never_shows_the_token(web):
    status, body, headers = signup(web)
    assert status == 201
    cookie = headers["Set-Cookie"]
    assert cookie.startswith("dv_session_")
    for flag in ("HttpOnly", "SameSite=Strict", "Path=/", "Max-Age="):
        assert flag in cookie
    assert "Secure" not in cookie  # loopback por HTTP
    assert body["account"]["handle"] == "ana"
    assert len(body["recovery_code"]) == 19
    token = cookie.split(";")[0].split("=", 1)[1]
    assert token not in json.dumps(body)


def test_me_answers_with_the_cookie_and_401_without_it(web):
    assert web.call("GET", "/accounts/me")[0] == 401
    signup(web)
    status, body, _ = web.call("GET", "/accounts/me")
    assert (status, body["handle"], body["display_name"]) == (200, "ana", "Ana")


def test_logout_clears_the_cookie_and_ends_the_session(web):
    signup(web)
    token_cookie = web.cookie
    status, _, headers = web.call("POST", "/accounts/logout")
    assert status == 200
    assert "Max-Age=0" in headers["Set-Cookie"]
    web.cookie = token_cookie  # o navegador mandaria o cookie velho: não vale mais
    assert web.call("GET", "/accounts/me")[0] == 401


def test_login_sets_a_new_cookie_and_a_wrong_password_is_401_without_one(web):
    signup(web)
    web.cookie = None
    bad = web.call("POST", "/accounts/login", {"handle": "ana", "password": "errada errada"})
    assert (bad[0], bad[1]["error"]["code"]) == (401, "invalid_credentials")
    assert "Set-Cookie" not in bad[2]
    good = web.call("POST", "/accounts/login", {"handle": "ana", "password": CORRECT})
    assert good[0] == 200
    assert good[1]["recovery_code"] is None
    assert web.call("GET", "/accounts/me")[0] == 200


def test_the_cookie_is_renewed_when_last_seen_is_rewritten(web, clock):
    signup(web)
    clock.now += TOUCH_EVERY + 1
    _, _, headers = web.call("GET", "/accounts/me")
    assert f"Max-Age={int(IDLE_SESSION)}" in headers["Set-Cookie"]
    _, _, again = web.call("GET", "/accounts/me")
    assert "Set-Cookie" not in again


def test_the_device_list_and_revoking_the_current_one(web):
    signup(web)
    web.call("POST", "/accounts/login", {"handle": "ana", "password": CORRECT}, jar=False)
    status, listed, _ = web.call("GET", "/accounts/me/sessions")
    assert status == 200
    assert [s["current"] for s in listed].count(True) == 1
    current = next(s for s in listed if s["current"])
    status, _, headers = web.call("DELETE", f"/accounts/me/sessions/{current['id']}")
    assert status == 200
    assert "Max-Age=0" in headers["Set-Cookie"]
    assert web.call("GET", "/accounts/me")[0] == 401


def test_sign_out_of_the_others_and_change_password_ask_for_the_password(web):
    signup(web)
    other = Web(web.base_url)
    other.call("POST", "/accounts/login", {"handle": "ana", "password": CORRECT})
    wrong = web.call("POST", "/accounts/me/logout-others", {"password": "errada errada"})
    assert (wrong[0], wrong[1]["error"]["code"]) == (401, "invalid_credentials")
    assert web.call("POST", "/accounts/me/logout-others", {"password": CORRECT})[0] == 200
    assert other.call("GET", "/accounts/me")[0] == 401
    assert web.call("GET", "/accounts/me")[0] == 200
    changed = web.call(
        "POST", "/accounts/me/password", {"current": CORRECT, "new": "nova senha longa"}
    )
    assert changed[0] == 200


def test_recovery_by_code_over_http_starts_a_session_and_issues_a_new_code(web):
    code = signup(web)[1]["recovery_code"]
    web.cookie = None
    status, body, _ = web.call(
        "POST", "/accounts/recover", {"handle": "ana", "code": code, "password": "nova senha longa"}
    )
    assert status == 200
    assert body["recovery_code"] not in (None, code)
    assert web.call("GET", "/accounts/me")[0] == 200
    fresh = web.call("POST", "/accounts/me/recovery", {"password": "nova senha longa"})
    assert (fresh[0], len(fresh[1]["recovery_code"])) == (200, 19)


# --- CSRF e conexão segura ---------------------------------------------------------------


def test_a_write_without_the_custom_header_is_refused(web):
    status, body, _ = signup(web, csrf=False)
    assert (status, body["error"]["code"]) == (403, "csrf")


def test_a_write_from_another_origin_is_refused(web):
    status, body, _ = signup(web, headers={"Origin": "http://evil.example"})
    assert (status, body["error"]["code"]) == (403, "origin_not_allowed")


def test_a_write_from_the_servers_own_origin_passes(web):
    status, _, _ = signup(web, headers={"Origin": web.base_url})
    assert status == 201


def test_forwarding_headers_without_the_proxy_option_make_the_connection_insecure(web):
    for path, body in (
        ("/accounts", {"handle": "ana", "display_name": "Ana", "password": CORRECT}),
        ("/accounts/login", {"handle": "ana", "password": CORRECT}),
    ):
        status, reply, _ = web.call("POST", path, body, headers=HTTPS)
        assert (status, reply["error"]["code"]) == (403, "https_required")
    assert web.call("GET", "/accounts/me", headers=HTTPS)[1]["error"]["code"] == "https_required"


def test_behind_a_declared_https_proxy_the_cookie_is_secure_and_the_signup_needs_an_invite(proxied):
    missing = signup(proxied, headers=HTTPS)
    assert (missing[0], missing[1]["error"]["code"]) == (403, "invite_required")
    wrong = signup(proxied, headers=HTTPS, body={"signup_code": "x"})
    assert (wrong[0], wrong[1]["error"]["code"]) == (401, "invalid_invite")


def test_the_signup_policy_says_a_local_signup_needs_no_invite(web):
    status, body, _ = web.call("GET", "/accounts/signup-policy")
    assert (status, body) == (200, {"requires_invite": False})


def test_the_signup_policy_says_a_remote_signup_needs_an_invite(proxied):
    status, body, _ = proxied.call("GET", "/accounts/signup-policy", headers=HTTPS)
    assert (status, body) == (200, {"requires_invite": True})


def test_the_signup_policy_follows_what_the_signup_then_demands(proxied):
    policy = proxied.call("GET", "/accounts/signup-policy", headers=HTTPS)[1]
    refused = signup(proxied, headers=HTTPS)
    assert policy["requires_invite"] is True
    assert (refused[0], refused[1]["error"]["code"]) == (403, "invite_required")


def test_the_signup_policy_needs_no_session_and_spends_nothing(world, proxied):
    invite = new_invite(world)
    for _ in range(3):
        assert proxied.call("GET", "/accounts/signup-policy", headers=HTTPS)[0] == 200
    assert signup(proxied, headers=HTTPS, body=invite)[0] == 201


def test_the_signup_policy_is_refused_on_an_insecure_connection(web):
    status, body, _ = web.call("GET", "/accounts/signup-policy", headers=HTTPS)
    assert (status, body["error"]["code"]) == (403, "https_required")


def test_a_remote_signup_with_a_valid_invite_gets_a_secure_cookie(world, proxied):
    status, _, headers = signup(proxied, headers=HTTPS, body=new_invite(world))
    assert status == 201
    assert headers["Set-Cookie"].endswith("; Secure")


def test_behind_https_an_http_origin_is_refused(proxied):
    status, body, _ = signup(proxied, headers={**HTTPS, "Origin": "http://127.0.0.1"})
    assert (status, body["error"]["code"]) == (403, "origin_not_allowed")


def test_without_accounts_the_routes_are_404(world):
    tables, _ = world
    server = make_server("127.0.0.1", 0, tables)
    thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.02), daemon=True)
    thread.start()
    try:
        web = Web(f"http://127.0.0.1:{server.server_address[1]}")
        assert web.call("GET", "/accounts/me")[0] == 404
    finally:
        server.shutdown()


# --- criar mesa: a conta, ou a própria máquina ---------------------------------------------

CREATE = {"campaign_id": "sombra-do-vale", "host_name": "Ana", "seed": 7}
REMOTE = {"X-Forwarded-For": "203.0.113.9"}  # passou por proxy ou túnel: não é "esta máquina"


def test_creating_a_table_on_this_machine_needs_no_account(web):
    status, body, _ = web.call("POST", "/tables", CREATE)
    assert status == 201
    assert body["host_token"]


def test_creating_a_table_through_a_proxy_without_a_session_is_refused(web, proxied):
    for client, headers in ((web, REMOTE), (proxied, HTTPS)):
        status, body, _ = client.call("POST", "/tables", CREATE, headers=headers)
        assert (status, body["error"]["code"]) == (401, "sign_in_required")


def test_a_bearer_or_an_invalid_cookie_does_not_replace_the_account(web):
    status, body, _ = web.call("POST", "/tables", CREATE, headers=REMOTE, auth="qualquer-token")
    assert (status, body["error"]["code"]) == (401, "sign_in_required")
    web.cookie = "dv_session_x=valor-que-nao-vale"
    status, body, _ = web.call("POST", "/tables", CREATE, headers=REMOTE)
    assert (status, body["error"]["code"]) == (401, "sign_in_required")


def test_a_remote_account_creates_a_table_that_shows_in_its_account(world, proxied):
    assert signup(proxied, headers=HTTPS, body=new_invite(world))[0] == 201
    status, body, _ = proxied.call("POST", "/tables", CREATE, headers=HTTPS)
    assert status == 201
    mine = proxied.call("GET", "/accounts/me/tables", headers=HTTPS)[1]
    assert [(m["table_id"], m["role"]) for m in mine] == [(body["table_id"], "host")]


def test_a_logged_in_host_on_this_machine_also_gets_the_table_in_the_account(web):
    signup(web)
    created = web.call("POST", "/tables", CREATE)[1]
    mine = web.call("GET", "/accounts/me/tables")[1]
    assert [(m["table_id"], m["role"]) for m in mine] == [(created["table_id"], "host")]


def test_the_session_needs_the_csrf_header_to_create_a_table(proxied, world):
    signup(proxied, headers=HTTPS, body=new_invite(world))
    assert proxied.call("POST", "/tables", CREATE, headers=HTTPS, csrf=False)[0] == 403


# --- a mesa com a sessão da conta --------------------------------------------------------


@pytest.fixture
def table(world, web):
    tables, _ = world
    created = tables.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Dora", seed=7)
    )
    open_for_play(tables, created.table_id)
    return created


def test_joining_logged_in_gives_the_seat_to_the_account_and_no_token(web, table):
    signup(web)
    status, body, _ = web.call(
        "POST", f"/tables/{table.table_id}/players", {"name": "Bia", "invite_code": "convite"}
    )
    assert (status, body["token"]) == (201, None)
    seen = web.call("GET", f"/tables/{table.table_id}")
    assert (seen[0], seen[1]["you"]) == (200, body["player_id"])


def test_a_table_write_with_the_cookie_needs_the_csrf_header(web, table):
    signup(web)
    web.call("POST", f"/tables/{table.table_id}/players", {"name": "Bia", "invite_code": "convite"})
    status, body, _ = web.call("POST", f"/tables/{table.table_id}/chat", {"text": "oi"}, csrf=False)
    assert (status, body["error"]["code"]) == (403, "csrf")
    assert web.call("POST", f"/tables/{table.table_id}/chat", {"text": "oi"})[0] == 201


def test_a_guest_keeps_working_with_the_bearer_alone_and_needs_no_csrf_header(web, table):
    guest = web.call(
        "POST",
        f"/tables/{table.table_id}/players",
        {"name": "Bia", "invite_code": "convite"},
        csrf=False,
        jar=False,
    )[1]
    status, _, _ = web.call(
        "POST",
        f"/tables/{table.table_id}/chat",
        {"text": "oi"},
        auth=guest["token"],
        csrf=False,
        jar=False,
    )
    assert status == 201


def test_claiming_a_guest_seat_with_the_cookie_and_the_bearer(web, table):
    guest = web.call(
        "POST",
        f"/tables/{table.table_id}/players",
        {"name": "Bia", "invite_code": "convite"},
        jar=False,
    )[1]
    signup(web)
    status, body, _ = web.call("POST", f"/tables/{table.table_id}/claim", auth=guest["token"])
    assert (status, body["you"]) == (200, guest["player_id"])
    assert web.call("GET", f"/tables/{table.table_id}", auth=guest["token"], jar=False)[0] == 401
    assert web.call("GET", f"/tables/{table.table_id}")[0] == 200


def test_claiming_needs_the_session_and_the_guest_token(web, table):
    guest = web.call(
        "POST",
        f"/tables/{table.table_id}/players",
        {"name": "Bia", "invite_code": "convite"},
        jar=False,
    )[1]
    no_session = web.call("POST", f"/tables/{table.table_id}/claim", auth=guest["token"])
    assert no_session[0] == 401
    signup(web)
    no_token = web.call("POST", f"/tables/{table.table_id}/claim")
    assert no_token[0] == 401


def test_an_invalid_cookie_leaves_the_table_to_the_bearer_or_to_nobody(web, table):
    web.cookie = f"dv_session_{web.base_url.rsplit(':', 1)[1]}=aaaaaaaa"
    assert web.call("GET", f"/tables/{table.table_id}")[0] == 401


def test_a_field_over_the_limit_is_a_bad_request_before_reaching_the_service(web):
    status, body, _ = signup(web, body={"handle": "a" * 600})
    assert (status, body["error"]["code"]) == (400, "bad_request")


def test_a_foreign_host_name_pointing_at_the_loopback_gets_no_local_signup(web):
    status, body, _ = signup(web, headers={"Host": "evil.example"})
    assert (status, body["error"]["code"]) == (403, "origin_not_allowed")


def test_my_tables_lists_the_seats_of_the_session_account(web, table):
    signup(web)
    joined = web.call(
        "POST", f"/tables/{table.table_id}/players", {"name": "Bia", "invite_code": "convite"}
    )[1]
    status, mine, _ = web.call("GET", "/accounts/me/tables")
    assert status == 200
    assert [(m["table_id"], m["player_id"], m["role"]) for m in mine] == [
        (table.table_id, joined["player_id"], "player")
    ]
    assert mine[0]["title"] == "A Sombra do Vale"
    assert "convite" not in json.dumps(mine)


def test_my_tables_needs_a_session_and_the_secure_connection(web):
    assert web.call("GET", "/accounts/me/tables")[1]["error"]["code"] == "unauthorized"
    status, body, _ = web.call("GET", "/accounts/me/tables", headers=HTTPS)
    assert (status, body["error"]["code"]) == (403, "https_required")


def test_renaming_the_account_over_http(web):
    signup(web)
    status, body, _ = web.call("PUT", "/accounts/me", {"display_name": "Ana Maria"})
    assert (status, body["display_name"]) == (200, "Ana Maria")
    assert web.call("GET", "/accounts/me")[1]["display_name"] == "Ana Maria"
    bad = web.call("PUT", "/accounts/me", {"display_name": "  "})
    assert (bad[0], bad[1]["error"]["code"]) == (422, "bad_display_name")


def test_renaming_needs_the_csrf_header(web):
    signup(web)
    status, body, _ = web.call("PUT", "/accounts/me", {"display_name": "X"}, csrf=False)
    assert (status, body["error"]["code"]) == (403, "csrf")


def two_people(web):
    """Ana e Caio, cada um com o próprio cookie; devolve o cliente de Caio e o id dele."""
    signup(web)
    caio = Web(web.base_url)
    caio_id = signup(caio, "caio")[1]["account"]["id"]
    return caio, caio_id


def test_friends_ask_accept_and_remove_over_http(web):
    caio, caio_id = two_people(web)
    ana_id = web.call("GET", "/accounts/me")[1]["id"]
    status, body, _ = web.call("POST", "/accounts/me/friends", {"handle": "caio"})
    assert status == 200
    assert [p["handle"] for p in body["outgoing"]] == ["caio"]
    assert [p["handle"] for p in caio.call("GET", "/accounts/me/friends")[1]["incoming"]] == ["ana"]
    status, body, _ = caio.call("POST", f"/accounts/me/friends/{ana_id}/accept")
    assert (status, [p["handle"] for p in body["friends"]]) == (200, ["ana"])
    assert body["friends"][0].keys() == {"id", "handle", "display_name"}
    status, body, _ = web.call("DELETE", f"/accounts/me/friends/{caio_id}")
    assert (status, body["friends"]) == (200, [])
    assert caio.call("GET", "/accounts/me/friends")[1]["friends"] == []


def test_friends_errors_have_stable_codes(web):
    two_people(web)
    code = lambda r: (r[0], r[1]["error"]["code"])  # noqa: E731 — só neste teste
    assert code(web.call("POST", "/accounts/me/friends", {"handle": "ninguem"})) == (
        404,
        "account_not_found",
    )
    assert code(web.call("POST", "/accounts/me/friends", {"handle": "ana"})) == (422, "friend_self")
    web.call("POST", "/accounts/me/friends", {"handle": "caio"})
    assert code(web.call("POST", "/accounts/me/friends", {"handle": "caio"})) == (
        409,
        "request_pending",
    )
    assert code(web.call("POST", "/accounts/me/friends/outro/accept")) == (
        404,
        "friendship_not_found",
    )


def test_friends_need_a_session_the_secure_connection_and_the_csrf_header(web):
    assert web.call("GET", "/accounts/me/friends")[1]["error"]["code"] == "unauthorized"
    signup(web)
    assert (
        web.call("GET", "/accounts/me/friends", headers=HTTPS)[1]["error"]["code"]
        == "https_required"
    )
    status, body, _ = web.call("POST", "/accounts/me/friends", {"handle": "x"}, csrf=False)
    assert (status, body["error"]["code"]) == (403, "csrf")


def host_and_friend(web, table):
    """Ana, anfitriã da mesa com a conta (cookie dela), e Caio, amigo dela; devolve o cliente de Caio e o id dele."""
    signup(web)
    assert web.call("POST", f"/tables/{table.table_id}/claim", auth=table.host_token)[0] == 200
    caio = Web(web.base_url)
    caio_id = signup(caio, "caio")[1]["account"]["id"]
    web.call("POST", "/accounts/me/friends", {"handle": "caio"})
    ana_id = web.call("GET", "/accounts/me")[1]["id"]
    caio.call("POST", f"/accounts/me/friends/{ana_id}/accept")
    return caio, caio_id


def test_direct_invite_over_http_invite_accept_and_play(web, table):
    caio, caio_id = host_and_friend(web, table)
    path = f"/tables/{table.table_id}/invites"
    status, body, _ = web.call("POST", path, {"account_id": caio_id})
    assert status == 201
    assert [(i["account_id"], i["handle"]) for i in body] == [(caio_id, "caio")]
    assert web.call("GET", path)[1] == body
    status, mine, _ = caio.call("GET", "/accounts/me/invites")
    assert status == 200
    assert [(i["table_id"], i["title"], i["host_name"], i["players"]) for i in mine] == [
        (table.table_id, "A Sombra do Vale", "Dora", 1)
    ]
    assert "convite" not in json.dumps(mine)
    status, seat, _ = caio.call("POST", f"/accounts/me/invites/{table.table_id}/accept", {})
    assert (status, seat["role"], seat["player_name"]) == (
        200,
        "player",
        "Ana",
    )  # nome da conta (o auxiliar dá "Ana" a todas)
    assert caio.call("GET", f"/tables/{table.table_id}")[0] == 200  # entra pelo cookie, sem token
    assert caio.call("GET", "/accounts/me/invites")[1] == []
    assert web.call("GET", path)[1] == []


def test_declining_and_cancelling_over_http(web, table):
    caio, caio_id = host_and_friend(web, table)
    path = f"/tables/{table.table_id}/invites"
    web.call("POST", path, {"account_id": caio_id})
    status, body, _ = caio.call("DELETE", f"/accounts/me/invites/{table.table_id}")
    assert (status, body) == (200, {"ok": True})
    web.call("POST", path, {"account_id": caio_id})
    status, body, _ = web.call("DELETE", f"{path}/{caio_id}")
    assert (status, body) == (200, [])
    gone = web.call("DELETE", f"{path}/{caio_id}")
    assert (gone[0], gone[1]["error"]["code"]) == (404, "invite_not_found")


def test_direct_invite_errors_and_who_may_ask(web, table):
    caio, caio_id = host_and_friend(web, table)
    path = f"/tables/{table.table_id}/invites"
    # quem não é anfitrião, com o cookie de Caio (ainda sem assento): 401; com o token de convidado de um jogador: 403
    assert caio.call("POST", path, {"account_id": caio_id})[0] == 401
    guest = web.call(
        "POST",
        f"/tables/{table.table_id}/players",
        {"name": "Eva", "invite_code": "convite"},
        jar=False,
    )[1]
    forbidden = web.call("POST", path, {"account_id": caio_id}, auth=guest["token"], jar=False)
    assert (forbidden[0], forbidden[1]["error"]["code"]) == (403, "forbidden")
    # amizade desfeita: não é mais amigo
    ana_id = web.call("GET", "/accounts/me")[1]["id"]
    caio.call("DELETE", f"/accounts/me/friends/{ana_id}")
    refused = web.call("POST", path, {"account_id": caio_id})
    assert (refused[0], refused[1]["error"]["code"]) == (409, "not_a_friend")
    assert (
        caio.call("POST", f"/accounts/me/invites/{table.table_id}/accept", {})[1]["error"]["code"]
        == "invite_not_found"
    )


def test_direct_invites_need_a_session_the_secure_connection_and_the_csrf_header(web, table):
    assert web.call("GET", "/accounts/me/invites")[1]["error"]["code"] == "unauthorized"
    signup(web)
    assert (
        web.call("GET", "/accounts/me/invites", headers=HTTPS)[1]["error"]["code"]
        == "https_required"
    )
    status, body, _ = web.call("DELETE", f"/accounts/me/invites/{table.table_id}", csrf=False)
    assert (status, body["error"]["code"]) == (403, "csrf")


def test_the_character_library_over_http(web, table):
    guest = web.call(
        "POST",
        f"/tables/{table.table_id}/players",
        {"name": "Bia", "invite_code": "convite"},
        jar=False,
    )[1]
    revision = web.call("GET", f"/tables/{table.table_id}", auth=guest["token"], jar=False)[1][
        "revision"
    ]
    web.call(
        "POST",
        f"/tables/{table.table_id}/commands",
        {"line": 'entrar bia "Bia"', "revision": revision},
        auth=guest["token"],
        jar=False,
    )
    signup(web)
    web.call("POST", f"/tables/{table.table_id}/claim", auth=guest["token"])
    status, saved, _ = web.call(
        "POST", "/accounts/me/characters", {"table_id": table.table_id, "character_id": "bia"}
    )
    assert (status, saved["name"]) == (201, "Bia")
    assert [c["id"] for c in web.call("GET", "/accounts/me/characters")[1]] == [saved["id"]]
    status, edited, _ = web.call(
        "PUT",
        f"/accounts/me/characters/{saved['id']}",
        {"name": "Bia Dois", "sheet": {}, "inventory": ["mapa"]},
    )
    assert (status, edited["name"]) == (200, "Bia Dois")
    status, fit, _ = web.call(
        "POST", f"/accounts/me/characters/{saved['id']}/fit", {"table_id": table.table_id}
    )
    assert (status, fit["inventory"]) == (200, ["mapa"])
    assert web.call("DELETE", f"/accounts/me/characters/{saved['id']}")[0] == 200
    assert web.call("GET", "/accounts/me/characters")[1] == []


def test_the_library_needs_a_session(web):
    assert web.call("GET", "/accounts/me/characters")[0] == 401


# --- o convite de cadastro: só o dono do servidor gera --------------------------------------


def test_a_signup_invite_opens_one_signup_over_http(world, proxied):
    body = new_invite(world)
    assert signup(proxied, headers=HTTPS, body=body)[0] == 201
    again = signup(proxied, "bia", headers=HTTPS, body=body)
    assert (again[0], again[1]["error"]["code"]) == (401, "invalid_invite")


def test_a_table_invite_no_longer_opens_a_signup(world, proxied):
    tables, _ = world
    created = tables.create_table(
        CreateTableRequest(campaign_id="sombra-do-vale", host_name="Dora", seed=7)
    )
    status, _, _ = signup(
        proxied, headers=HTTPS, body={"signup_code": "convite", "table_id": created.table_id}
    )
    assert status == 400  # o corpo antigo (table_id) deixou de existir
    assert signup(proxied, headers=HTTPS, body={"signup_code": "convite"})[0] == 401

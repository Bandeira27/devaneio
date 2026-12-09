"""Conexão segura (rule do cabeçalho de proxy), origem do pedido, CSRF e o cookie da sessão."""

from http.client import HTTPMessage

import pytest

from devaneio.server import ApiFailure
from devaneio.server.cookies import clear_cookie, read_cookie, session_cookie
from devaneio.server.secure_connection import check_csrf, describe


def headers(*pairs):
    message = HTTPMessage()
    for name, value in pairs:
        message[name] = value
    return message


# --- a matriz de conexão segura ----------------------------------------------------


@pytest.mark.parametrize("peer", ["127.0.0.1", "127.8.8.8", "::1", "::ffff:127.0.0.1"])
def test_a_browser_on_the_server_machine_is_secure_and_local(peer):
    connection = describe(peer, headers(), trust_proxy=False)
    assert (connection.secure, connection.local, connection.https) == (True, True, False)


def test_a_peer_on_the_network_without_headers_is_insecure():
    connection = describe("192.168.0.7", headers(), trust_proxy=False)
    assert (connection.secure, connection.local) == (False, False)


def test_forwarding_headers_are_ignored_when_the_host_did_not_declare_a_proxy():
    connection = describe("127.0.0.1", headers(("X-Forwarded-Proto", "https")), trust_proxy=False)
    assert (connection.secure, connection.local, connection.https) == (False, False, False)


def test_a_declared_local_proxy_saying_https_is_secure_but_not_local():
    connection = describe("127.0.0.1", headers(("X-Forwarded-Proto", "https")), trust_proxy=True)
    assert (connection.secure, connection.local, connection.https) == (True, False, True)


@pytest.mark.parametrize("value", ["http", "", "https, http", "ftp", "httpss"])
def test_a_declared_proxy_not_saying_exactly_https_is_insecure(value):
    connection = describe("127.0.0.1", headers(("X-Forwarded-Proto", value)), trust_proxy=True)
    assert connection.secure is False


def test_a_declared_proxy_sending_other_forwarding_headers_without_the_proto_is_insecure():
    connection = describe("127.0.0.1", headers(("X-Forwarded-For", "1.2.3.4")), trust_proxy=True)
    assert connection.secure is False


def test_two_proto_headers_are_insecure():
    pairs = (("X-Forwarded-Proto", "https"), ("X-Forwarded-Proto", "https"))
    assert describe("127.0.0.1", headers(*pairs), trust_proxy=True).secure is False


def test_a_client_from_outside_cannot_declare_itself_https_even_with_the_proxy_option_on():
    connection = describe("203.0.113.5", headers(("X-Forwarded-Proto", "https")), trust_proxy=True)
    assert (connection.secure, connection.https) == (False, False)


def test_a_declared_proxy_with_direct_local_traffic_is_still_local():
    connection = describe("127.0.0.1", headers(), trust_proxy=True)
    assert (connection.secure, connection.local) == (True, True)


# --- de onde o pedido veio (chave do limite de tentativas) --------------------------


def test_the_origin_is_the_peer_address_by_default():
    assert describe("192.168.0.7", headers(), trust_proxy=False).origin == "192.168.0.7"


def test_behind_a_declared_proxy_the_origin_is_the_last_forwarded_address():
    pairs = (("X-Forwarded-Proto", "https"), ("X-Forwarded-For", "6.6.6.6, 203.0.113.9"))
    assert describe("127.0.0.1", headers(*pairs), trust_proxy=True).origin == "203.0.113.9"


def test_the_forwarded_address_is_ignored_without_the_proxy_option():
    pairs = (("X-Forwarded-For", "203.0.113.9"),)
    assert describe("127.0.0.1", headers(*pairs), trust_proxy=False).origin == "127.0.0.1"


def test_a_garbage_forwarded_address_falls_back_to_the_peer():
    pairs = (("X-Forwarded-Proto", "https"), ("X-Forwarded-For", "nao-e-ip"))
    assert describe("127.0.0.1", headers(*pairs), trust_proxy=True).origin == "127.0.0.1"


# --- CSRF -----------------------------------------------------------------------


def csrf(method="POST", *pairs, peer="127.0.0.1", trust_proxy=False):
    message = headers(*pairs)
    check_csrf(
        method, message, describe(peer, message, trust_proxy=trust_proxy), trust_proxy=trust_proxy
    )


def test_a_read_needs_no_csrf_proof():
    csrf("GET")


def test_a_write_without_the_custom_header_is_refused():
    with pytest.raises(ApiFailure) as caught:
        csrf("POST", ("Host", "localhost:8765"))
    assert (caught.value.status, caught.value.code) == (403, "csrf")


def test_a_write_with_the_header_and_no_origin_passes():
    csrf("POST", ("Host", "localhost:8765"), ("X-Devaneio", "1"))


def test_a_write_from_the_same_origin_passes():
    csrf(
        "DELETE",
        ("Host", "localhost:8765"),
        ("X-Devaneio", "1"),
        ("Origin", "http://localhost:8765"),
    )


def test_a_write_from_another_origin_is_refused():
    with pytest.raises(ApiFailure) as caught:
        csrf(
            "POST",
            ("Host", "localhost:8765"),
            ("X-Devaneio", "1"),
            ("Origin", "http://evil.example"),
        )
    assert (caught.value.status, caught.value.code) == (403, "origin_not_allowed")


def test_behind_https_the_origin_must_use_https():
    base = (("Host", "jogo.exemplo.net"), ("X-Devaneio", "1"), ("X-Forwarded-Proto", "https"))
    csrf("POST", *base, ("Origin", "https://jogo.exemplo.net"), trust_proxy=True)
    with pytest.raises(ApiFailure):
        csrf("POST", *base, ("Origin", "http://jogo.exemplo.net"), trust_proxy=True)


def test_a_trusted_proxy_may_rewrite_host_if_it_forwards_the_original():
    pairs = (
        ("Host", "127.0.0.1:8765"),
        ("X-Forwarded-Host", "jogo.exemplo.net"),
        ("X-Forwarded-Proto", "https"),
        ("X-Devaneio", "1"),
        ("Origin", "https://jogo.exemplo.net"),
    )
    csrf("POST", *pairs, trust_proxy=True)


def test_forwarded_host_means_nothing_without_the_proxy_option():
    pairs = (
        ("Host", "127.0.0.1:8765"),
        ("X-Forwarded-Host", "evil.example"),
        ("X-Devaneio", "1"),
        ("Origin", "http://evil.example"),
    )
    with pytest.raises(ApiFailure):
        csrf("POST", *pairs)


# --- cookie -------------------------------------------------------------------------


def test_the_session_cookie_is_http_only_strict_and_scoped_to_the_whole_site():
    cookie = session_cookie("dv_session_8765", "abc-DEF_123", max_age=90, secure=False)
    assert cookie == "dv_session_8765=abc-DEF_123; Max-Age=90; Path=/; HttpOnly; SameSite=Strict"


def test_the_cookie_is_secure_behind_https():
    assert session_cookie("dv_session_8765", "abc", max_age=90, secure=True).endswith("; Secure")


def test_clearing_the_cookie_expires_it():
    cleared = clear_cookie("dv_session_8765", secure=True)
    assert cleared.startswith("dv_session_8765=; Max-Age=0;")
    assert "HttpOnly" in cleared
    assert cleared.endswith("; Secure")


def test_the_named_cookie_is_found_among_others():
    header = "a=1; dv_session_8765=tok-en_1; dv_session_9999=outro"
    assert read_cookie(header, "dv_session_8765") == "tok-en_1"


@pytest.mark.parametrize(
    "header",
    [None, "", "a=1", "dv_session_8765=", "dv_session_8765=com espaço", 'dv_session_8765="x"'],
)
def test_a_missing_or_malformed_cookie_reads_as_nothing(header):
    assert read_cookie(header, "dv_session_8765") is None


def test_the_origin_is_the_last_forwarded_line_when_the_proxy_appends_lines():
    headers = HTTPMessage()
    headers["X-Forwarded-Proto"] = "https"
    headers["X-Forwarded-For"] = "6.6.6.6"  # o que o cliente escreveu
    headers["X-Forwarded-For"] = "203.0.113.9"  # o que o proxy acrescentou
    found = describe("127.0.0.1", headers, trust_proxy=True)
    assert found.origin == "203.0.113.9"

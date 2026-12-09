"""Senhas: formato do hash, parâmetros dentro do texto, normalização, hash trancado e o semáforo do scrypt."""

import threading

import pytest

from devaneio.server import ApiFailure
from devaneio.server.passwords import LOCKED, Passwords

FAST = {"n": 2**4}  # custo mínimo: o teste não precisa dos 32 MiB do valor de jogo


def test_hash_carries_its_parameters_and_a_random_salt():
    passwords = Passwords(**FAST)
    first = passwords.hash("uma senha longa")
    second = passwords.hash("uma senha longa")
    assert first.startswith("scrypt$16$8$1$")
    assert first != second


def test_right_password_verifies_and_wrong_one_does_not():
    passwords = Passwords(**FAST)
    stored = passwords.hash("uma senha longa")
    assert passwords.verify("uma senha longa", stored)
    assert not passwords.verify("outra senha longa", stored)


def test_verify_uses_the_parameters_in_the_hash_not_the_current_ones():
    stored = Passwords(n=2**4).hash("uma senha longa")
    assert Passwords(n=2**5).verify("uma senha longa", stored)


def test_equivalent_unicode_forms_are_the_same_password():
    passwords = Passwords(**FAST)
    stored = passwords.hash(
        "\uff53\uff45\uff4e\uff48\uff41\uff11\uff12\uff13\uff14"
    )  # largura total
    assert passwords.verify("senha1234", stored)


def test_a_locked_hash_never_verifies():
    passwords = Passwords(**FAST)
    assert not passwords.verify("", LOCKED)
    assert not passwords.verify("!", LOCKED)


@pytest.mark.parametrize(
    "stored", ["", "lixo", "scrypt$x$8$1$aa$bb", "scrypt$16$8$1$%%%$bb", "md5$1$2$3$a$b"]
)
def test_a_malformed_hash_never_verifies(stored):
    assert not Passwords(**FAST).verify("uma senha longa", stored)


def test_a_hash_asking_for_absurd_cost_is_refused_not_computed():
    stored = "scrypt$1073741824$8$1$AAAA$AAAA"
    assert not Passwords(**FAST).verify("uma senha longa", stored)


@pytest.mark.parametrize("password", ["curta", "x" * 129, "com\x00controle1"])
def test_unusable_passwords_are_refused(password):
    with pytest.raises(ApiFailure) as caught:
        Passwords(**FAST).hash(password)
    assert caught.value.status == 422
    assert caught.value.code == "bad_password"


def test_the_gate_answers_429_when_every_slot_is_taken():
    inside = threading.Event()
    release = threading.Event()

    def slow_scrypt(*_args, **_kwargs):
        inside.set()
        release.wait(5)
        return b"x" * 32

    passwords = Passwords(concurrency=1, scrypt=slow_scrypt, **FAST)
    holder = threading.Thread(target=lambda: passwords.hash("uma senha longa"))
    holder.start()
    assert inside.wait(5)
    try:
        with pytest.raises(ApiFailure) as caught:
            passwords.hash("uma senha longa")
        assert caught.value.status == 429
        assert caught.value.code == "busy"
    finally:
        release.set()
        holder.join()


def test_the_slot_is_released_after_a_failure():
    passwords = Passwords(concurrency=1, **FAST)
    with pytest.raises(ApiFailure):
        passwords.hash("curta")
    assert passwords.hash("uma senha longa").startswith("scrypt$")

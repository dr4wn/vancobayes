import hashlib
import logging
import statistics
import time
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from api import auth, db
from api.app import DISCLAIMER, MAX_BODY_BYTES, app
from tests.api.conftest import COOKIE, CSRF, PUBLIC, PW, Clock, last_token, mails, make_user, rows

SPEC = yaml.safe_load((Path(__file__).parents[2] / "api" / "openapi.yaml").read_text())
EMAIL = "user@example.com"
POSTS = ["/api/auth/signup", "/api/auth/resend-verification", "/api/auth/verify-email", "/api/auth/login",
         "/api/auth/logout", "/api/auth/forgot-password", "/api/auth/reset-password", "/api/auth/change-password",
         "/api/auth/logout-others", "/api/auth/delete-account", "/api/contact"]


def validate(data: Any, name: str) -> None:
    Draft202012Validator({"$ref": f"#/components/schemas/{name}", "components": SPEC["components"]}).validate(data)


def new_client(**kw: Any) -> TestClient:
    return TestClient(app, base_url="https://testserver", raise_server_exceptions=False, **{"headers": CSRF, **kw})


def login(c: TestClient, email: str = EMAIL, pw: str = PW, **kw: Any) -> Any:
    return c.post("/api/auth/login", json={"email": email, "password": pw}, **kw)


def policy_error(r: Any) -> str:
    assert r.status_code == 422, r.text
    return str(r.json()["detail"][0]["type"])


# full flow, contract shapes

@pytest.mark.req("REQ-054", "REQ-056", "REQ-057")
def test_signup_verify_login_me_logout(client: TestClient, outbox: Path) -> None:
    r = client.post("/api/auth/signup", json={"email": "  User@Example.COM ", "password": PW,
                                              "display_name": "Dr Test"})
    assert r.status_code == 202
    validate(r.json(), "Message")
    [m] = mails(outbox)
    assert m["to"] == EMAIL and set(m) == {"to", "subject", "text", "sent_at"}
    assert f"{PUBLIC}/verify-email?token=" in m["text"]

    r = login(client)
    assert r.status_code == 403 and r.json()["code"] == "email_unverified" and r.json()["disclaimer"] == DISCLAIMER
    assert "set-cookie" not in r.headers

    r = client.post("/api/auth/verify-email", json={"token": last_token(outbox), "password": PW})
    assert r.status_code == 200
    validate(r.json(), "Message")

    r = login(client)
    assert r.status_code == 200
    validate(r.json(), "UserResponse")
    u = r.json()["user"]
    assert u["email"] == EMAIL and u["display_name"] == "Dr Test" and u["email_verified"] is True
    assert u["active_sessions"] == 1 and u["created_at"].endswith("Z") and u["last_login_at"].endswith("Z")

    me = client.get("/api/auth/me")
    assert me.status_code == 200 and me.json() == r.json()

    r = client.post("/api/auth/logout")
    assert r.status_code == 204 and 'vb_session=""' in r.headers["set-cookie"]
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/logout").status_code == 204  # idempotent


@pytest.mark.req("REQ-054")
def test_password_stored_as_argon2id_only(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)
    [(h,)] = rows("SELECT password_hash FROM users")
    assert h.startswith("$argon2id$v=19$")
    params = dict(p.split("=") for p in h.split("$")[3].split(","))
    assert int(params["m"]) >= 19456 and int(params["t"]) >= 2 and int(params["p"]) >= 1
    assert PW not in h


@pytest.mark.req("REQ-054")
def test_rehash_on_login_when_parameters_change(client: TestClient, outbox: Path,
                                                monkeypatch: pytest.MonkeyPatch) -> None:
    from argon2 import PasswordHasher
    strong = auth._ph
    weak = PasswordHasher(time_cost=1, memory_cost=8192, parallelism=1)
    monkeypatch.setattr(auth, "_ph", weak)
    make_user(client, outbox, login=False)
    assert rows("SELECT password_hash FROM users")[0][0].startswith("$argon2id$v=19$m=8192,t=1")
    monkeypatch.setattr(auth, "_ph", strong)
    assert login(client).status_code == 200
    assert rows("SELECT password_hash FROM users")[0][0].startswith("$argon2id$v=19$m=19456,t=3,p=1")


# password policy

@pytest.mark.req("REQ-054")
@pytest.mark.parametrize("pw", [
    "a1b2c3d4e5f6g7",  # 14
    "1234567890qwerty",  # listed verbatim
    "monkey1234567890",  # listed word padded with digits
    "!!!sunshine2024!!!",
    "dragondragondragon",  # repeated
    "passwordpasswor",  # repeated, truncated
    "abcdefghijklmnopq",  # sequence
    "aaaaaaaaaaaabbbbbbbb",  # too few distinct
    "my user mailbox is great",  # contains email local part "user"
    "i really like VancoBayes!",
])
def test_weak_passwords_rejected(client: TestClient, pw: str) -> None:
    assert policy_error(client.post("/api/auth/signup", json={"email": EMAIL, "password": pw})) in (
        "password_policy", "string_too_short")


@pytest.mark.req("REQ-054")
@pytest.mark.parametrize("pw", [
    "password" + "\x00" * 7,  # RT1-4: control padding hid a listed word
    "password" + "\t" * 7,
    "qwerty" + "\t" * 9 + "Z",
    "pass\u200dword plum orbit",  # zero-width joiner (Cf)
    "plum orbit candle\u202eferry",  # bidi override (Cf)
    "plum orbit\x7fcandle ferry",
])
def test_control_and_format_characters_rejected(client: TestClient, pw: str) -> None:
    r = client.post("/api/auth/signup", json={"email": EMAIL, "password": pw})
    assert policy_error(r) == "password_policy"


@pytest.mark.req("REQ-054")
@pytest.mark.parametrize("pw", ["pass word 1234567", "s u n s h i n e 2024", "dragon dragon dragon"])
def test_whitespace_ignored_for_blocklist(client: TestClient, pw: str) -> None:
    assert policy_error(client.post("/api/auth/signup", json={"email": EMAIL, "password": pw})) == "password_policy"


@pytest.mark.req("REQ-054")
def test_length_bounds_after_nfkc(client: TestClient, outbox: Path) -> None:
    ok = "tangerine wobble"[:15]
    assert len(ok) == 15
    assert client.post("/api/auth/signup", json={"email": "a@example.com", "password": ok}).status_code == 202
    long_ok = ("tangerine wobble quartz " * 11)[:256]
    assert client.post("/api/auth/signup", json={"email": "b@example.com", "password": long_ok}).status_code == 202
    assert policy_error(client.post("/api/auth/signup", json={"email": "c@example.com",
                                                              "password": long_ok + "x"})) == "password_policy"
    # 15 code points raw, 8 after nfkc (e + combining acute composes)
    composed = "e\u0301" * 7 + "x"
    assert len(composed) == 15
    assert policy_error(client.post("/api/auth/signup", json={"email": "d@example.com",
                                                              "password": composed})) == "password_policy"
    # fullwidth letters normalize to ascii: login with the ascii form works
    wide = "".join(chr(ord(ch) + 0xFEE0) if ch != " " else "　" for ch in PW)
    make_user(client, outbox, "e@example.com", pw=wide, login=False)
    assert login(client, "e@example.com", PW).status_code == 200


@pytest.mark.req("REQ-054")
@pytest.mark.parametrize("n", [257, 1024, 5000])
def test_huge_passwords_rejected_before_hashing(client: TestClient, monkeypatch: pytest.MonkeyPatch, n: int) -> None:
    calls: list[str] = []
    monkeypatch.setattr(auth, "_hash", lambda pw: calls.append(pw) or "x")
    pw = ("quartz tangerine " * 400)[:n]
    r = client.post("/api/auth/signup", json={"email": EMAIL, "password": pw})
    assert r.status_code == 422 and calls == []
    assert pw not in r.text


# enumeration

@pytest.mark.req("REQ-055")
def test_signup_identical_for_new_unverified_and_verified(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, "verified@example.com", login=False)
    client.post("/api/auth/signup", json={"email": "pending@example.com", "password": PW})
    resp = [client.post("/api/auth/signup", json={"email": e, "password": "violet harbor engine 77"})
            for e in ("new@example.com", "pending@example.com", "verified@example.com")]
    assert {r.status_code for r in resp} == {202}
    assert len({r.text for r in resp}) == 1
    assert len({tuple(sorted((k, v) for k, v in r.headers.items() if k != "content-length")) for r in resp}) == 1


@pytest.mark.req("REQ-055")
@pytest.mark.parametrize("path", ["/api/auth/resend-verification", "/api/auth/forgot-password"])
def test_mail_endpoints_identical_for_any_email(client: TestClient, outbox: Path, path: str) -> None:
    make_user(client, outbox, "verified@example.com", login=False)
    client.post("/api/auth/signup", json={"email": "pending@example.com", "password": PW})
    resp = [client.post(path, json={"email": e})
            for e in ("nobody@example.com", "pending@example.com", "verified@example.com")]
    assert {r.status_code for r in resp} == {202}
    assert len({r.text for r in resp}) == 1


@pytest.mark.req("REQ-055")
def test_login_failure_generic(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)
    unknown = login(client, "ghost@example.com")
    wrong = login(client, EMAIL, "violet harbor engine 77")
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json() == {"detail": "Incorrect email or password.", "disclaimer": DISCLAIMER}


@pytest.mark.req("REQ-055")
def test_unverified_hint_only_with_correct_password(client: TestClient, outbox: Path) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    assert login(client, EMAIL, "violet harbor engine 77").status_code == 401
    assert login(client).status_code == 403


@pytest.mark.req("REQ-055")
def test_login_timing_independent_of_account(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)

    def timed(email: str) -> float:
        t = time.perf_counter()
        assert login(client, email, "violet harbor engine 77").status_code == 401
        return time.perf_counter() - t

    known = statistics.median(timed(EMAIL) for _ in range(5))
    unknown = statistics.median(timed(f"ghost{i}@example.com") for i in range(5))
    print(f"known {known * 1000:.1f} ms, unknown {unknown * 1000:.1f} ms")
    assert 0.5 < unknown / known < 2.0


# verification tokens

@pytest.mark.req("REQ-056")
def test_verify_token_single_use_and_hashed(client: TestClient, outbox: Path) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    token = last_token(outbox)
    stored = rows("SELECT token_hash FROM tokens")
    assert stored == [(hashlib.sha256(token.encode()).hexdigest(),)]
    assert client.post("/api/auth/verify-email", json={"token": token, "password": PW}).status_code == 200
    r = client.post("/api/auth/verify-email", json={"token": token, "password": PW})
    assert r.status_code == 400 and r.json()["detail"] == "This link is invalid or has expired."


@pytest.mark.req("REQ-056")
@pytest.mark.parametrize(("age", "status"), [(24 * 3600 - 5, 200), (24 * 3600 + 1, 400)])
def test_verify_token_expires_after_24h(client: TestClient, outbox: Path, clock: Clock, age: int,
                                        status: int) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    clock.advance(age)
    r = client.post("/api/auth/verify-email", json={"token": last_token(outbox), "password": PW})
    assert r.status_code == status


@pytest.mark.req("REQ-056")
@pytest.mark.parametrize("token", ["", "x" * 129, "' OR 1=1 --", "A" * 43])
def test_bogus_verify_tokens(client: TestClient, token: str) -> None:
    assert client.post("/api/auth/verify-email", json={"token": token, "password": PW}).status_code in (400, 422)


@pytest.mark.req("REQ-056")
def test_links_use_public_url_not_host_header(client: TestClient, outbox: Path) -> None:
    # non-browser attacker controls Host and a matching Origin; links must still use the public url
    evil = {"Host": "evil.example", "Origin": "https://evil.example", "X-Forwarded-Host": "evil.example", "X-Forwarded-Proto": "http",
            "Forwarded": "host=evil.example"}
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW}, headers=evil)
    client.post("/api/auth/forgot-password", json={"email": EMAIL}, headers=evil)
    texts = [m["text"] for m in mails(outbox)]
    assert len(texts) == 2 and all(f"{PUBLIC}/" in t and "evil" not in t for t in texts)


ATTACKER_PW = "attacker chosen secret 42"


def verify(c: TestClient, token: str, pw: str) -> int:
    return c.post("/api/auth/verify-email", json={"token": token, "password": pw}).status_code


@pytest.mark.req("REQ-056")
@pytest.mark.parametrize("victim_clicks", ["attacker_link", "own_link"])
def test_pre_hijack_attacker_first(client: TestClient, outbox: Path, victim_clicks: str) -> None:
    # RT1-1: attacker signs up the victim's address first; victim signs up later and clicks either mail
    client.post("/api/auth/signup", json={"email": EMAIL, "password": ATTACKER_PW})
    attacker_link = last_token(outbox)
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    own_link = last_token(outbox)
    if victim_clicks == "attacker_link":
        assert verify(client, attacker_link, PW) == 400  # victim's password does not open attacker's link
        assert rows("SELECT email_verified FROM users") == [(0,)]  # nothing went live
    assert verify(client, own_link, PW) == 200
    assert login(client, EMAIL, ATTACKER_PW).status_code == 401
    assert login(client).status_code == 200
    assert verify(client, attacker_link, ATTACKER_PW) == 400  # siblings die with verification
    assert login(client, EMAIL, ATTACKER_PW).status_code == 401


@pytest.mark.req("REQ-056")
def test_pre_hijack_victim_first(client: TestClient, outbox: Path) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    own_link = last_token(outbox)
    client.post("/api/auth/signup", json={"email": EMAIL, "password": ATTACKER_PW})
    attacker_link = last_token(outbox)
    assert verify(client, attacker_link, PW) == 400
    assert verify(client, own_link, PW) == 200
    assert login(client, EMAIL, ATTACKER_PW).status_code == 401 and login(client).status_code == 200


@pytest.mark.req("REQ-056")
def test_lone_unsolicited_signup_cannot_be_activated_by_victim(client: TestClient, outbox: Path) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": ATTACKER_PW})
    client.post("/api/auth/resend-verification", json={"email": EMAIL})  # resend binds the current (attacker) hash
    links = [m["text"].split("token=")[1].split()[0] for m in mails(outbox)]
    assert len(links) == 2
    for link in links:
        assert verify(client, link, PW) == 400  # victim does not know the attacker's password
    assert rows("SELECT email_verified FROM users") == [(0,)]
    # victim recovers by signing up: their own link then works
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    assert verify(client, last_token(outbox), PW) == 200
    assert login(client, EMAIL, ATTACKER_PW).status_code == 401


@pytest.mark.req("REQ-056")
def test_wrong_verify_password_keeps_token_until_burnt(client: TestClient, outbox: Path) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    token = last_token(outbox)
    limit = auth.LIMITS["verify_token"][0]
    bad = [client.post("/api/auth/verify-email", json={"token": token, "password": "wrong but long enough"})
           for _ in range(limit)]
    assert {r.status_code for r in bad} == {400}
    assert {r.json()["detail"] for r in bad} == {"This link is invalid or has expired."}
    assert verify(client, token, PW) == 400  # burnt after the limit, even with the right password
    client.post("/api/auth/resend-verification", json={"email": EMAIL})
    assert verify(client, last_token(outbox), "wrong but long enough") == 400
    assert verify(client, last_token(outbox), PW) == 200  # one miss does not consume the link


# sessions

@pytest.mark.req("REQ-057")
def test_session_cookie_attributes_and_hashed_storage(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)
    r = login(client)
    cookie = r.headers["set-cookie"]
    assert cookie.startswith(f"{COOKIE}=") and "Domain" not in cookie
    for attr in ("HttpOnly", "Secure", "SameSite=lax", "Path=/", "Max-Age=43200"):
        assert attr in cookie
    token = r.cookies[COOKIE]
    assert len(token) >= 43
    assert rows("SELECT token_hash FROM sessions") == [(hashlib.sha256(token.encode()).hexdigest(),)]


@pytest.mark.req("REQ-057")
def test_cookie_secure_can_be_disabled(client: TestClient, outbox: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    make_user(client, outbox, login=False)
    monkeypatch.setenv("VANCOBAYES_COOKIE_SECURE", "0")
    cookie = login(client).headers["set-cookie"]
    assert cookie.startswith("vb_session=") and "Secure" not in cookie  # __Host- needs Secure
    assert client.get("/api/auth/me").status_code == 200


@pytest.mark.req("REQ-057")
def test_fresh_token_at_login_revokes_presented_session(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)
    first = login(client).cookies[COOKIE]
    second = login(client).cookies[COOKIE]
    assert first != second
    stale = new_client(cookies={COOKIE: first})
    assert stale.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me").status_code == 200
    # fixation: attacker-planted cookie value never becomes a session
    planted = new_client(cookies={COOKIE: "attacker-chosen-value"})
    r = login(planted)
    assert r.cookies[COOKIE] != "attacker-chosen-value"


@pytest.mark.req("REQ-057")
def test_idle_timeout_is_sliding(client: TestClient, outbox: Path, clock: Clock) -> None:
    make_user(client, outbox)
    for _ in range(3):
        clock.advance(59 * 60)
        assert client.get("/api/auth/me").status_code == 200
    clock.advance(60 * 60 + 1)
    assert client.get("/api/auth/me").status_code == 401
    assert rows("SELECT count(*) FROM sessions") == [(0,)]


@pytest.mark.req("REQ-057")
def test_absolute_timeout_12h(client: TestClient, outbox: Path, clock: Clock) -> None:
    make_user(client, outbox)
    for _ in range(14):  # 14 x 50 min = 11 h 40 min
        clock.advance(50 * 60)
        assert client.get("/api/auth/me").status_code == 200
    clock.advance(30 * 60)
    assert client.get("/api/auth/me").status_code == 401


@pytest.mark.req("REQ-057")
def test_logout_revokes_server_side(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    token = client.cookies[COOKIE]
    assert client.post("/api/auth/logout").status_code == 204
    assert rows("SELECT count(*) FROM sessions") == [(0,)]
    assert new_client(cookies={COOKIE: token}).get("/api/auth/me").status_code == 401


@pytest.mark.req("REQ-057")
@pytest.mark.parametrize("cookie", ["", "x" * 5000, "' OR '1'='1", "%00%ff"])
def test_garbage_cookies_401(client: TestClient, cookie: str) -> None:
    assert client.get("/api/auth/me", headers={"Cookie": f"{COOKIE}={cookie}"}).status_code == 401


# throttling

def statuses(c: TestClient, email: str, n: int, pw: str = "violet harbor engine 77", **kw: Any) -> list[int]:
    return [login(c, email, pw, **kw).status_code for _ in range(n)]


def from_ip(ip: str, **kw: Any) -> TestClient:
    return new_client(client=(ip, 40000), **kw)


@pytest.mark.req("REQ-058")
def test_per_email_ip_pair_throttle_same_for_known_and_unknown(client: TestClient, outbox: Path,
                                                               clock: Clock) -> None:
    make_user(client, outbox, login=False)
    limit, window, _ = auth.LIMITS["login_pair"]
    known = statuses(client, EMAIL, limit + 1)
    unknown = statuses(client, "ghost@example.com", limit + 1)
    assert known == unknown == [401] * limit + [429]
    r = login(client)  # correct password still refused from this ip while locked
    assert r.status_code == 429 and 0 < int(r.headers["retry-after"]) <= window
    assert r.json() == {"detail": "Too many attempts. Try again later.", "disclaimer": DISCLAIMER}
    clock.advance(window + 1)
    assert login(client).status_code == 200


@pytest.mark.req("REQ-058")
def test_one_ip_cannot_lock_owner_out(client: TestClient, outbox: Path) -> None:
    # RT1-2: hammering one address from one ip only locks that (email, ip) pair
    make_user(client, outbox, login=False)
    assert statuses(from_ip("203.0.113.66"), EMAIL, 15)[-1] == 429
    assert login(from_ip("198.51.100.20")).status_code == 200


@pytest.mark.req("REQ-058")
@pytest.mark.parametrize("email", [EMAIL, "ghost@example.com"])
def test_global_email_lock_needs_many_ips_and_is_capped(client: TestClient, outbox: Path, clock: Clock,
                                                        email: str) -> None:
    make_user(client, outbox, login=False)
    limit, _, max_lock = auth.LIMITS["login_email"]
    per_pair = auth.LIMITS["login_pair"][0]
    codes = [c for i in range(limit // per_pair) for c in statuses(from_ip(f"203.0.113.{i}"), email, per_pair)]
    assert codes == [401] * limit
    r = login(from_ip("198.51.100.20"), email, PW)
    assert r.status_code == 429 and int(r.headers["retry-after"]) <= max_lock
    clock.advance(max_lock + 1)  # a single lock lasts at most max_lock
    assert login(from_ip("198.51.100.20"), email, PW).status_code == (200 if email == EMAIL else 401)


@pytest.mark.req("REQ-058")
def test_successful_logins_do_not_consume_budget(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)
    assert statuses(client, EMAIL, auth.LIMITS["login_pair"][0] + 3, pw=PW) == [200] * 13


def ip_flood(c: TestClient, n: int, spoof: bool) -> list[int]:
    out = []
    for i in range(n):
        h = {"X-Forwarded-For": f"203.0.113.{i}", "X-Real-IP": f"198.51.100.{i}"} if spoof else {}
        out.append(login(c, f"u{i}@example.com", headers=h).status_code)
    return out


@pytest.mark.req("REQ-058")
def test_per_ip_throttle_ignores_spoofed_headers_from_untrusted_peer(client: TestClient) -> None:
    limit = auth.LIMITS["login_ip"][0]
    assert ip_flood(client, limit + 1, spoof=True) == [401] * limit + [429]


@pytest.mark.req("REQ-058")
def test_forwarded_headers_untrusted_by_default_even_from_loopback(outbox: Path) -> None:
    # RT1-5 / RT3-2: no trusted proxies unless configured (fail closed)
    limit = auth.LIMITS["login_ip"][0]
    assert ip_flood(from_ip("127.0.0.1"), limit + 1, spoof=True) == [401] * limit + [429]
    assert rows("SELECT DISTINCT ip FROM audit") == [("127.0.0.1",)]


@pytest.mark.req("REQ-058")
def test_x_real_ip_honoured_only_from_configured_proxy(outbox: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    limit = auth.LIMITS["login_ip"][0]
    monkeypatch.setenv("VANCOBAYES_TRUSTED_PROXIES", "10.213.18.10/32")
    assert 429 not in ip_flood(from_ip("10.213.18.10"), limit + 1, spoof=True)  # each X-Real-IP its own bucket
    assert rows("SELECT DISTINCT ip FROM audit WHERE event = 'login_failure' LIMIT 2") == [
        ("198.51.100.0",), ("198.51.100.1",)]
    # any other peer, loopback included, cannot set it
    monkeypatch.setenv("VANCOBAYES_DB", str(outbox.parent / "second.db"))
    assert ip_flood(from_ip("127.0.0.1"), limit + 1, spoof=True) == [401] * limit + [429]


@pytest.mark.req("REQ-058")
def test_garbage_x_real_ip_from_proxy_falls_back_to_peer(outbox: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VANCOBAYES_TRUSTED_PROXIES", "127.0.0.1/32")
    login(from_ip("127.0.0.1"), headers={"X-Real-IP": "1.2.3.4, 5.6.7.8'; DROP TABLE users;--"})
    assert rows("SELECT ip FROM audit") == [("127.0.0.1",)]


@pytest.mark.req("REQ-058")
@pytest.mark.parametrize("path", ["/api/auth/resend-verification", "/api/auth/forgot-password"])
def test_mail_endpoints_throttled_per_ip_and_quota_per_email(client: TestClient, outbox: Path, path: str) -> None:
    make_user(client, outbox, login=False)
    sent_before = len(mails(outbox))
    resp = [client.post(path, json={"email": EMAIL}).status_code for _ in range(auth.LIMITS["forgot_ip"][0] + 1)]
    assert resp[-1] == 429 and set(resp[:-1]) == {202}
    # per-inbox quota: no mail bombing, silent so responses stay generic
    assert len(mails(outbox)) - sent_before <= auth.LIMITS["mail_inbox"][0]


@pytest.mark.req("REQ-058")
def test_mail_quota_per_email_across_ips(outbox: Path) -> None:
    limit = auth.LIMITS["mail_inbox"][0]
    for i in range(limit + 3):
        assert from_ip(f"192.0.2.{i}").post("/api/auth/signup", json={"email": EMAIL, "password": PW}).status_code == 202
    assert len(mails(outbox)) == limit


@pytest.mark.req("REQ-058")
@pytest.mark.parametrize("variants", [
    [f"bomb+{i}@example.com" for i in range(8)],
    ["jane.doe@gmail.com", "janedoe@gmail.com", "j.a.n.e.d.o.e@gmail.com", "janedoe+x@googlemail.com",
     "Jane.Doe+y@GMAIL.com", "jan.edoe@gmail.com", "janedoe+1@gmail.com", "j.anedoe@googlemail.com"],
])
def test_mail_quota_keyed_on_canonical_inbox(outbox: Path, variants: list[str]) -> None:
    # RT1-3: +tags and gmail dots share one quota; accounts stay distinct per exact address
    one = from_ip("192.0.2.200")
    for e in variants:
        assert one.post("/api/auth/signup", json={"email": e, "password": PW}).status_code == 202
    assert len(mails(outbox)) == auth.LIMITS["mail_pair"][0]
    for i, e in enumerate(variants * 2):
        assert from_ip(f"192.0.2.{i}").post("/api/auth/signup", json={"email": e, "password": PW}).status_code == 202
    assert len(mails(outbox)) == auth.LIMITS["mail_inbox"][0]
    assert rows("SELECT count(*) FROM users")[0][0] == len({v.lower() for v in variants})


@pytest.mark.req("REQ-058")
def test_alias_flood_cannot_starve_owner_of_mail(outbox: Path) -> None:
    # RT4-1: one attacker ip burning the inbox quota via aliases must not silence the owner's own mail
    attacker, owner = from_ip("198.51.100.7"), from_ip("192.0.2.50")
    for i in range(8):
        attacker.post("/api/auth/signup", json={"email": f"victim+atk{i}@example.com", "password": PW})
    sent = len(mails(outbox))
    assert owner.post("/api/auth/signup", json={"email": "victim@example.com", "password": PW}).status_code == 202
    assert owner.post("/api/auth/forgot-password", json={"email": "victim@example.com"}).status_code == 202
    assert [m["to"] for m in mails(outbox)[sent:]] == ["victim@example.com"] * 2


@pytest.mark.req("REQ-058")
def test_mail_quota_keeps_dots_for_other_providers(outbox: Path) -> None:
    limit = auth.LIMITS["mail_inbox"][0]
    for i in range(limit):
        from_ip(f"192.0.2.{i}").post("/api/auth/signup", json={"email": "a.b@example.com", "password": PW})
    from_ip("192.0.2.99").post("/api/auth/signup", json={"email": "ab@example.com", "password": PW})
    assert len(mails(outbox)) == limit + 1


@pytest.mark.req("REQ-058")
def test_signup_throttled_per_ip(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth, "_hash", lambda pw: "x")
    limit = auth.LIMITS["signup_ip"][0]
    codes = [client.post("/api/auth/signup", json={"email": f"s{i}@example.com", "password": PW}).status_code
             for i in range(limit + 1)]
    assert codes == [202] * limit + [429]


@pytest.mark.req("REQ-058")
def test_reauth_shares_login_throttle(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    limit = auth.LIMITS["login_pair"][0]
    codes = [client.post("/api/auth/delete-account", json={"password": "violet harbor engine 77"}).status_code
             for _ in range(limit + 1)]
    assert codes == [401] * limit + [429]
    assert login(new_client()).status_code == 429


@pytest.mark.req("REQ-058")
def test_hash_overload_503_and_gives_back_budget(client: TestClient, outbox: Path,
                                                 monkeypatch: pytest.MonkeyPatch) -> None:
    # RT3-4: waiters for a hash slot give up fast instead of pinning the shared threadpool
    make_user(client, outbox, login=False)
    monkeypatch.setattr(auth, "SLOT_WAIT_S", 0.05)
    held = [auth._hash_slots.acquire(timeout=1) for _ in range(2)]
    try:
        assert all(held)
        t = time.perf_counter()
        r = login(client)
        assert r.status_code == 503 and int(r.headers["retry-after"]) > 0 and time.perf_counter() - t < 1
        assert r.json()["disclaimer"] == DISCLAIMER
        assert client.post("/api/auth/signup", json={"email": "n@example.com", "password": PW}).status_code == 503
    finally:
        for _ in held:
            auth._hash_slots.release()
    assert rows("SELECT count(*) FROM throttle WHERE key LIKE 'login:%'") == [(0,)]
    assert login(client).status_code == 200


@pytest.mark.req("REQ-058")
def test_hash_queue_full_refuses_at_once(client: TestClient, outbox: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # beyond running + waiting hashes, requests do not wait at all (threadpool stays free for /api/estimate)
    make_user(client, outbox, login=False)
    monkeypatch.setattr(auth, "SLOT_WAIT_S", 30)
    held = 0
    while auth._hash_queue.acquire(blocking=False):
        held += 1
    try:
        t = time.perf_counter()
        assert login(client).status_code == 503 and time.perf_counter() - t < 1
    finally:
        for _ in range(held):
            auth._hash_queue.release()
    assert held == 6 and login(client).status_code == 200


# cross-site defences

@pytest.mark.req("REQ-059")
@pytest.mark.parametrize("path", POSTS)
@pytest.mark.parametrize("headers", [
    {},
    {"X-Requested-With": "XMLHttpRequest", "Origin": "https://testserver"},
    {"X-Requested-With": "fetch"},  # RT2-2: neither Origin nor Sec-Fetch-Site
    {**CSRF, "Origin": "https://evil.example"},
    {**CSRF, "Origin": "null"},
    {**CSRF, "Origin": "https://vb.example.evil.example"},
    {**CSRF, "Sec-Fetch-Site": "cross-site"},
    {**CSRF, "Sec-Fetch-Site": "same-site"},
    {**CSRF, "Sec-Fetch-Site": "none"},
    {"X-Requested-With": "fetch", "Sec-Fetch-Site": "cross-site"},
])
def test_cross_site_posts_rejected(outbox: Path, path: str, headers: dict[str, str]) -> None:
    c = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    r = c.post(path, json={}, headers=headers)
    assert r.status_code == 403
    assert r.json() == {"detail": "Cross-site request rejected.", "disclaimer": DISCLAIMER}


@pytest.mark.req("REQ-059")
@pytest.mark.parametrize("headers", [
    {"X-Requested-With": "fetch", "Origin": PUBLIC, "Sec-Fetch-Site": "same-origin"},
    {"X-Requested-With": "fetch", "Origin": "https://testserver"},  # same host as request (dev proxy)
    {"X-Requested-With": "fetch", "Sec-Fetch-Site": "same-origin"},  # browser that omits Origin
])
def test_same_origin_posts_accepted(outbox: Path, headers: dict[str, str]) -> None:
    c = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    assert c.post("/api/auth/forgot-password", json={"email": EMAIL}, headers=headers).status_code == 202


@pytest.mark.req("REQ-059")
def test_no_cors_at_all(client: TestClient) -> None:
    # RT2-1: no cors middleware; preflights fail and nothing grants cross-origin reads
    r = client.options("/api/auth/login", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-requested-with"})
    assert r.status_code == 405
    for path in ("/api/auth/me", "/api/health", "/api/model"):
        r = client.get(path, headers={"Origin": "http://localhost:5173"})
        assert not [k for k in r.headers if k.startswith("access-control-")]


@pytest.mark.req("REQ-059")
@pytest.mark.parametrize(("method", "path"), [("POST", "/api/auth/login/"), ("POST", "/api/contact/"),
                                              ("GET", "/api/auth/me/")])
def test_trailing_slash_is_404_not_redirect(client: TestClient, method: str, path: str) -> None:
    # RT2-3: no 307 hop around handlers and nginx's strict zone
    r = client.request(method, path, json={}, follow_redirects=False)
    assert r.status_code == 404 and "location" not in r.headers and r.json()["disclaimer"] == DISCLAIMER


# password reset

@pytest.mark.req("REQ-060")
def test_reset_flow_revokes_all_sessions(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    other = new_client()
    assert login(other).status_code == 200
    assert client.post("/api/auth/forgot-password", json={"email": EMAIL}).status_code == 202
    token = last_token(outbox, "reset-password")
    assert rows("SELECT token_hash FROM tokens WHERE purpose = 'reset'") == [
        (hashlib.sha256(token.encode()).hexdigest(),)]
    new_pw = "violet harbor engine 77"
    r = client.post("/api/auth/reset-password", json={"token": token, "password": new_pw})
    assert r.status_code == 200
    validate(r.json(), "Message")
    assert client.get("/api/auth/me").status_code == 401 and other.get("/api/auth/me").status_code == 401
    assert login(client).status_code == 401 and login(client, EMAIL, new_pw).status_code == 200
    assert client.post("/api/auth/reset-password", json={"token": token, "password": PW}).status_code == 400
    assert mails(outbox)[-1]["subject"] == "Your VancoBayes password was changed"


@pytest.mark.req("REQ-060")
@pytest.mark.parametrize(("age", "status"), [(30 * 60 - 5, 200), (30 * 60 + 1, 400)])
def test_reset_token_expires_after_30_min(client: TestClient, outbox: Path, clock: Clock, age: int,
                                          status: int) -> None:
    make_user(client, outbox, login=False)
    client.post("/api/auth/forgot-password", json={"email": EMAIL})
    clock.advance(age)
    r = client.post("/api/auth/reset-password", json={"token": last_token(outbox, "reset-password"),
                                                       "password": "violet harbor engine 77"})
    assert r.status_code == status


@pytest.mark.req("REQ-060")
def test_weak_reset_password_keeps_token(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox, login=False)
    client.post("/api/auth/forgot-password", json={"email": EMAIL})
    token = last_token(outbox, "reset-password")
    r = client.post("/api/auth/reset-password", json={"token": token, "password": "password1234567890"})
    assert policy_error(r) == "password_policy"
    assert client.post("/api/auth/reset-password",
                       json={"token": token, "password": "violet harbor engine 77"}).status_code == 200


@pytest.mark.req("REQ-060")
def test_verify_token_cannot_reset_and_vice_versa(client: TestClient, outbox: Path) -> None:
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    verify = last_token(outbox)
    assert client.post("/api/auth/reset-password", json={"token": verify, "password": PW}).status_code == 400
    client.post("/api/auth/forgot-password", json={"email": EMAIL})
    assert client.post("/api/auth/verify-email",
                       json={"token": last_token(outbox, "reset-password"), "password": PW}).status_code == 400


# account management

@pytest.mark.req("REQ-062")
def test_change_password_revokes_other_sessions(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    other = new_client()
    login(other)
    new_pw = "violet harbor engine 77"
    r = client.post("/api/auth/change-password",
                    json={"current_password": "wrong but long enough", "new_password": new_pw})
    assert r.status_code == 401 and r.json()["detail"] == "Current password is incorrect."
    assert policy_error(client.post("/api/auth/change-password",
                                    json={"current_password": PW, "new_password": "short"})) == "password_policy"
    r = client.post("/api/auth/change-password", json={"current_password": PW, "new_password": new_pw})
    assert r.status_code == 200
    assert client.get("/api/auth/me").status_code == 200 and other.get("/api/auth/me").status_code == 401
    assert login(new_client(), EMAIL, new_pw).status_code == 200


@pytest.mark.req("REQ-062")
def test_logout_others(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    others = [new_client() for _ in range(2)]
    for o in others:
        login(o)
    assert client.get("/api/auth/me").json()["user"]["active_sessions"] == 3
    r = client.post("/api/auth/logout-others")
    assert r.status_code == 200 and r.json() == {"revoked": 2}
    assert all(o.get("/api/auth/me").status_code == 401 for o in others)
    assert client.get("/api/auth/me").json()["user"]["active_sessions"] == 1


@pytest.mark.req("REQ-062")
def test_delete_account(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    client.post("/api/auth/forgot-password", json={"email": EMAIL})
    assert client.post("/api/auth/delete-account", json={"password": "wrong but long enough"}).status_code == 401
    r = client.post("/api/auth/delete-account", json={"password": PW})
    assert r.status_code == 204 and 'vb_session=""' in r.headers["set-cookie"]
    assert client.get("/api/auth/me").status_code == 401
    assert login(client).status_code == 401
    assert rows("SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM sessions), "
                "(SELECT count(*) FROM tokens)") == [(0, 0, 0)]


@pytest.mark.req("REQ-062")
@pytest.mark.parametrize(("path", "body"), [
    ("/api/auth/change-password", {"current_password": PW, "new_password": "violet harbor engine 77"}),
    ("/api/auth/logout-others", None),
    ("/api/auth/delete-account", {"password": PW}),
])
def test_account_actions_need_session(client: TestClient, path: str, body: Any) -> None:
    r = client.post(path, json=body)
    assert r.status_code == 401 and r.json()["detail"] == "Not signed in."


# headers, injection, secrets

@pytest.mark.req("REQ-063")
def test_auth_and_contact_responses_not_cacheable(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    resp = [client.get("/api/auth/me"), client.post("/api/auth/login", json={}),
            login(client, "ghost@example.com"), client.post("/api/contact", json={}),
            TestClient(app, base_url="https://testserver").post("/api/auth/login", json={}),
            client.post("/api/auth/login", content=b"x" * (MAX_BODY_BYTES + 1)),
            client.post("/api/auth/logout")]
    assert [r.headers.get("cache-control") for r in resp] == ["no-store"] * len(resp)
    assert resp[5].status_code == 413 and resp[5].json()["disclaimer"] == DISCLAIMER
    assert client.get("/api/health").headers.get("cache-control") != "no-store"


@pytest.mark.req("REQ-054", "REQ-064")
def test_sql_injection_strings_are_inert(client: TestClient, outbox: Path) -> None:
    email, name = "o'brien--@example.com", "Robert'); DROP TABLE users;--"
    r = client.post("/api/auth/signup", json={"email": email, "password": PW, "display_name": name})
    assert r.status_code == 202
    client.post("/api/auth/verify-email", json={"token": last_token(outbox), "password": PW})
    assert login(client, "x'OR'1'='1@example.com").status_code == 401
    assert login(client, "' OR 1=1 --@example.com").status_code == 422
    assert login(client, email).json()["user"]["display_name"] == name
    assert {"users", "sessions", "tokens", "audit"} <= {t for (t,) in rows("SELECT name FROM sqlite_master")}
    assert rows("SELECT email, display_name FROM users") == [(email, name)]


@pytest.mark.req("REQ-064")
def test_no_secrets_in_responses_or_logs(client: TestClient, outbox: Path, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    new_pw = "violet harbor engine 77"
    secrets, bodies = {PW, new_pw}, []

    def call(path: str, body: Any = None) -> None:
        r = client.request("GET" if body is None and path.endswith("/me") else "POST", path, json=body)
        bodies.append(r.text)
        if COOKIE in r.cookies:
            secrets.add(r.cookies[COOKIE])
        secrets.update(h for (h,) in rows("SELECT password_hash FROM users"))
        secrets.update(h for (h,) in rows("SELECT token_hash FROM tokens"))

    call("/api/auth/signup", {"email": EMAIL, "password": PW})
    call("/api/auth/signup", {"email": EMAIL, "password": PW})
    call("/api/auth/verify-email", {"token": last_token(outbox), "password": PW})
    call("/api/auth/login", {"email": EMAIL, "password": "wrong but long enough"})
    call("/api/auth/login", {"email": EMAIL, "password": PW})
    call("/api/auth/me")
    call("/api/auth/change-password", {"current_password": PW, "new_password": new_pw})
    call("/api/auth/forgot-password", {"email": EMAIL})
    call("/api/auth/reset-password", {"token": last_token(outbox, "reset-password"), "password": PW})
    call("/api/auth/login", {"email": EMAIL, "password": PW})
    call("/api/auth/logout")
    call("/api/auth/login", {"email": EMAIL, "password": PW})
    call("/api/auth/delete-account", {"password": PW})

    secrets.update(m["text"].split("token=")[1].split()[0] for m in mails(outbox) if "token=" in m["text"])
    audit = repr(rows("SELECT * FROM audit"))
    assert len(secrets) > 8
    for secret in secrets:
        assert all(secret not in b for b in bodies)
        assert secret not in caplog.text and secret not in audit
    assert "argon2" not in "".join(bodies)


@pytest.mark.req("REQ-064")
def test_audit_log_records_events(client: TestClient, outbox: Path) -> None:
    make_user(client, outbox)
    login(client, EMAIL, "wrong but long enough")
    client.post("/api/auth/change-password", json={"current_password": PW, "new_password": "violet harbor engine 77"})
    client.post("/api/auth/forgot-password", json={"email": EMAIL})
    client.post("/api/auth/reset-password", json={"token": last_token(outbox, "reset-password"), "password": PW})
    login(client)
    client.post("/api/auth/logout")
    login(client)
    client.post("/api/auth/delete-account", json={"password": PW})
    events = {e for (e,) in rows("SELECT event FROM audit")}
    assert events >= {"signup", "verify_email", "login", "login_failure", "logout", "password_change",
                      "reset_requested", "password_reset", "account_deleted"}
    assert rows("SELECT count(*) FROM audit WHERE ip IS NULL OR at IS NULL") == [(0,)]


@pytest.mark.req("REQ-064")
def test_dropped_mail_warning_has_no_link(client: TestClient, monkeypatch: pytest.MonkeyPatch,
                                          caplog: pytest.LogCaptureFixture) -> None:
    monkeypatch.delenv("VANCOBAYES_MAIL_OUTBOX")
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    assert "message dropped" in caplog.text and "token" not in caplog.text


@pytest.mark.req("REQ-064")
def test_console_transport_is_opt_in_stdout(client: TestClient, monkeypatch: pytest.MonkeyPatch,
                                            capsys: pytest.CaptureFixture[str],
                                            caplog: pytest.LogCaptureFixture) -> None:
    monkeypatch.delenv("VANCOBAYES_MAIL_OUTBOX")
    monkeypatch.setenv("VANCOBAYES_MAIL_CONSOLE", "1")
    client.post("/api/auth/signup", json={"email": EMAIL, "password": PW})
    assert f"{PUBLIC}/verify-email?token=" in capsys.readouterr().out
    assert "token" not in caplog.text


@pytest.mark.req("REQ-064")
def test_audit_and_contact_retention(client: TestClient, outbox: Path, clock: Clock) -> None:
    # RT3-1: aged rows go first, then a hard cap keeps the newest rows
    conn = db.connect()
    t = clock.t
    conn.executemany("INSERT INTO audit (at, event) VALUES (?, 'x')",
                     [(t - 91 * 86400,)] * 10 + [(t - 89 * 86400,)] * 3 + [(t,)] * (db.MAX_ROWS + 5))
    conn.executemany("INSERT INTO contact_messages (at, name, email, message) VALUES (?, 'n', 'e@x.co', 'm')",
                     [(t - 181 * 86400,)] * 4 + [(t - 179 * 86400,)] * 2)
    conn.close()
    db.purge(db.connect())
    assert rows("SELECT count(*), min(at) >= ? FROM audit", t - 86400) == [(db.MAX_ROWS, 1)]
    assert rows("SELECT count(*) FROM contact_messages") == [(2,)]


@pytest.mark.req("REQ-064")
def test_audit_cap_keeps_trusted_events(client: TestClient, outbox: Path, clock: Clock) -> None:
    # RT4-2: a flood of failures past the row cap must not purge earlier sign-ins, resets or deletions
    conn = db.connect()
    conn.executemany("INSERT INTO audit (at, event) VALUES (?, ?)",
                     [(clock.t, "login"), (clock.t, "password_reset")]
                     + [(clock.t, "login_failure")] * (db.MAX_ROWS + 100))
    conn.close()
    db.purge(db.connect())
    assert rows("SELECT event FROM audit WHERE event != 'login_failure' ORDER BY id") == [("login",),
                                                                                          ("password_reset",)]
    assert rows("SELECT count(*) FROM audit WHERE event = 'login_failure'") == [(db.MAX_ROWS,)]


@pytest.mark.req("REQ-056")
def test_verify_with_bad_token_spends_same_hash_work(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # RT4-4: bogus or expired links run argon2 too, so timing does not reveal live tokens
    calls: list[str] = []
    real = auth._verify
    monkeypatch.setattr(auth, "_verify", lambda h, pw: calls.append(pw) or real(h, pw))
    r = client.post("/api/auth/verify-email", json={"token": "bogus" * 8, "password": PW})
    assert r.status_code == 400 and calls == [PW]

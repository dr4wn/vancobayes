import sqlite3
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from api import contact, db
from api.app import DISCLAIMER, MAX_BODY_BYTES, app
from tests.api.conftest import CSRF, PUBLIC, Clock, rows

OK = {"name": "Dr Test", "email": "doc@example.com", "message": "Hello, a question about the model.", "website": ""}


def post(c: TestClient, **changes: Any) -> Any:
    return c.post("/api/contact", json={**OK, **changes})


@pytest.mark.req("REQ-053")
def test_accepted_message_stored_verbatim(client: TestClient) -> None:
    html = "<script>alert(1)</script> <img src=x onerror=alert(1)> and more"
    r = post(client, name="  Dr Test  ", email="Doc@Example.com", message=html)
    assert r.status_code == 202 and r.json() == {"message": contact.MESSAGE}
    assert html not in r.text  # never echoed
    assert rows("SELECT name, email, message, ip FROM contact_messages") == [("Dr Test", "doc@example.com", html,
                                                                             "testclient")]


@pytest.mark.req("REQ-053")
def test_honeypot_silently_dropped(client: TestClient) -> None:
    ok, bot = post(client), post(client, website="http://spam.example")
    assert bot.status_code == ok.status_code == 202 and bot.text == ok.text
    assert rows("SELECT count(*) FROM contact_messages") == [(1,)]


@pytest.mark.req("REQ-053")
@pytest.mark.parametrize("changes", [
    {"name": ""}, {"name": "   "}, {"name": "x" * 121}, {"name": "a\u202eb"}, {"name": "a\x00b"},
    {"email": "not-an-email"}, {"email": "a@b"}, {"email": "x" * 250 + "@example.com"}, {"email": "a b@example.com"},
    {"message": "too short"}, {"message": "          padded          "}, {"message": "x" * 5001},
    {"message": "bell \x07 char here"}, {"website": "x" * 201}, {"extra": "field"}, {"name": 123},
])
def test_invalid_input_422(client: TestClient, changes: dict[str, Any]) -> None:
    r = post(client, **changes)
    assert r.status_code == 422 and r.json()["disclaimer"] == DISCLAIMER
    assert rows("SELECT count(*) FROM contact_messages") == [(0,)]


@pytest.mark.req("REQ-053")
def test_limits_inclusive(client: TestClient) -> None:
    assert post(client, name="x" * 120, message="m" * 5000).status_code == 202
    assert post(client, message="line one\nline two\ttabbed").status_code == 202
    assert post(client, message="0123456789").status_code == 202


@pytest.mark.req("REQ-053")
def test_rate_limited_per_ip(client: TestClient, clock: Clock) -> None:
    limit, window, _ = contact.CONTACT_LIMIT
    codes = [post(client, website="bot" if i % 2 else "").status_code for i in range(limit + 1)]
    assert codes == [202] * limit + [429]
    r = client.post("/api/contact", json={**OK, "email": "other@example.com"},
                    headers={"X-Real-IP": "198.51.100.7", "X-Forwarded-For": "1.1.1.1"})
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    clock.advance(window + 1)
    assert post(client).status_code == 202


@pytest.mark.req("REQ-053", "REQ-059")
def test_contact_requires_same_origin(fresh_db: Path) -> None:
    c = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    assert c.post("/api/contact", json=OK).status_code == 403
    assert c.post("/api/contact", json=OK, headers={**CSRF, "Origin": "https://evil.example"}).status_code == 403
    assert rows("SELECT count(*) FROM contact_messages") == [(0,)]


# client ip: forwarded headers trusted only from a configured proxy

def from_ip(ip: str) -> TestClient:
    return TestClient(app, base_url="https://testserver", headers=CSRF, raise_server_exceptions=False,
                      client=(ip, 40000))


def stored_ips(c: TestClient, n: int) -> list[str]:
    for i in range(n):
        c.post("/api/contact", json=OK, headers={"X-Forwarded-For": f"203.0.113.{i}", "X-Real-IP": f"198.51.100.{i}"})
    return [ip for (ip,) in rows("SELECT ip FROM contact_messages ORDER BY id")]


@pytest.mark.req("REQ-058")
def test_forwarded_headers_untrusted_by_default_even_from_loopback(fresh_db: Path) -> None:
    # RT1-5 / RT3-2: no trusted proxies unless configured (fail closed)
    limit = contact.CONTACT_LIMIT[0]
    c = from_ip("127.0.0.1")
    assert stored_ips(c, limit) == ["127.0.0.1"] * limit
    r = c.post("/api/contact", json=OK, headers={"X-Real-IP": "198.51.100.99"})
    assert r.status_code == 429


@pytest.mark.req("REQ-058")
def test_x_real_ip_honoured_only_from_configured_proxy(fresh_db: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    limit = contact.CONTACT_LIMIT[0]
    monkeypatch.setenv("VANCOBAYES_TRUSTED_PROXIES", "10.213.17.10/32")
    proxy = from_ip("10.213.17.10")
    # each X-Real-IP its own bucket, so no 429 past the per-ip limit
    assert stored_ips(proxy, limit + 1) == [f"198.51.100.{i}" for i in range(limit + 1)]
    # any other peer, loopback included, cannot set it
    monkeypatch.setenv("VANCOBAYES_DB", str(fresh_db.parent / "second.db"))
    assert stored_ips(from_ip("127.0.0.1"), limit) == ["127.0.0.1"] * limit


@pytest.mark.req("REQ-058")
def test_garbage_x_real_ip_from_proxy_falls_back_to_peer(fresh_db: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VANCOBAYES_TRUSTED_PROXIES", "127.0.0.1/32")
    r = from_ip("127.0.0.1").post("/api/contact", json=OK,
                                  headers={"X-Real-IP": "1.2.3.4, 5.6.7.8'; DROP TABLE contact_messages;--"})
    assert r.status_code == 202
    assert rows("SELECT ip FROM contact_messages") == [("127.0.0.1",)]


# cross-site defences

@pytest.mark.req("REQ-059")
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
def test_cross_site_posts_rejected(fresh_db: Path, headers: dict[str, str]) -> None:
    c = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    r = c.post("/api/contact", json=OK, headers=headers)
    assert r.status_code == 403
    assert r.json() == {"detail": "Cross-site request rejected.", "disclaimer": DISCLAIMER}
    assert rows("SELECT count(*) FROM contact_messages") == [(0,)]


@pytest.mark.req("REQ-059")
@pytest.mark.parametrize("headers", [
    {"X-Requested-With": "fetch", "Origin": PUBLIC, "Sec-Fetch-Site": "same-origin"},
    {"X-Requested-With": "fetch", "Origin": "https://testserver"},  # same host as request (dev proxy)
    {"X-Requested-With": "fetch", "Sec-Fetch-Site": "same-origin"},  # browser that omits Origin
])
def test_same_origin_posts_accepted(fresh_db: Path, headers: dict[str, str]) -> None:
    c = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    assert c.post("/api/contact", json=OK, headers=headers).status_code == 202


@pytest.mark.req("REQ-059")
def test_no_cors_at_all(client: TestClient) -> None:
    # RT2-1: no cors middleware; preflights fail and nothing grants cross-origin reads
    r = client.options("/api/contact", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-requested-with"})
    assert r.status_code == 405
    for path in ("/api/health", "/api/model"):
        r = client.get(path, headers={"Origin": "http://localhost:5173"})
        assert not [k for k in r.headers if k.startswith("access-control-")]


@pytest.mark.req("REQ-059")
def test_trailing_slash_is_404_not_redirect(client: TestClient) -> None:
    # RT2-3: no 307 hop around the handler and nginx's contact zone
    r = client.post("/api/contact/", json=OK, follow_redirects=False)
    assert r.status_code == 404 and "location" not in r.headers and r.json()["disclaimer"] == DISCLAIMER


@pytest.mark.parametrize("path", ["/api/auth/login", "/api/auth/signup", "/api/auth/me"])
def test_removed_account_endpoints_are_gone(client: TestClient, path: str) -> None:
    assert client.post(path, json={}).status_code in (404, 405)
    assert client.get(path).status_code in (404, 405)


# headers and retention

@pytest.mark.req("REQ-063")
def test_contact_responses_not_cacheable(client: TestClient) -> None:
    resp = [post(client), client.post("/api/contact", json={}),
            TestClient(app, base_url="https://testserver").post("/api/contact", json=OK),
            client.post("/api/contact", content=b"x" * (MAX_BODY_BYTES + 1))]
    assert [r.status_code for r in resp] == [202, 422, 403, 413]
    assert [r.headers.get("cache-control") for r in resp] == ["no-store"] * len(resp)
    assert resp[3].json()["disclaimer"] == DISCLAIMER
    assert client.get("/api/health").headers.get("cache-control") != "no-store"


@pytest.mark.req("REQ-053")
def test_contact_retention(client: TestClient, clock: Clock) -> None:
    # RT3-1: aged rows go first, then a hard cap keeps the newest rows
    conn = db.connect()
    t = clock.t
    conn.executemany("INSERT INTO contact_messages (at, name, email, message) VALUES (?, 'n', 'e@x.co', 'm')",
                     [(t - 181 * 86400,)] * 4 + [(t - 179 * 86400,)] * 2 + [(t,)] * (db.MAX_ROWS + 3))
    conn.execute("INSERT INTO throttle (key, at) VALUES ('old', ?), ('new', ?)", (t - 86401, t))
    conn.close()
    db.purge(db.connect())
    assert rows("SELECT count(*), min(at) >= ? FROM contact_messages", t - 86400) == [(db.MAX_ROWS, 1)]
    assert rows("SELECT key FROM throttle") == [("new",)]


@pytest.mark.req("REQ-053")
def test_migration_drops_account_tables_and_keeps_contact(fresh_db: Path) -> None:
    # db created before accounts were removed (D-061): schema v1 with a user and a contact message
    old = sqlite3.connect(fresh_db)
    old.executescript(db.MIGRATIONS[0])
    old.execute("INSERT INTO users (email, password_hash, created_at) VALUES ('a@example.com', 'h', 0)")
    old.execute("INSERT INTO sessions (token_hash, user_id, created_at, last_seen) VALUES ('s', 1, 0, 0)")
    old.execute("INSERT INTO contact_messages (at, name, email, message) VALUES (1, 'n', 'e@x.co', 'kept message')")
    old.execute("INSERT INTO throttle (key, at) VALUES ('contact:ip:x', 1)")
    old.execute("PRAGMA user_version = 1")
    old.commit()
    old.close()
    assert rows("PRAGMA user_version") == [(len(db.MIGRATIONS),)]
    assert rows("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name") == [
        ("contact_messages",), ("throttle",)]
    assert rows("SELECT message FROM contact_messages") == [("kept message",)]
    assert rows("SELECT key FROM throttle") == [("contact:ip:x",)]

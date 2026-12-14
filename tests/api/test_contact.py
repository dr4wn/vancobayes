from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from api import contact
from api.app import DISCLAIMER, app
from tests.api.conftest import CSRF, Clock, rows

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
def test_contact_requires_same_origin(outbox: Path) -> None:
    c = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    assert c.post("/api/contact", json=OK).status_code == 403
    assert c.post("/api/contact", json=OK, headers={**CSRF, "Origin": "https://evil.example"}).status_code == 403
    assert rows("SELECT count(*) FROM contact_messages") == [(0,)]

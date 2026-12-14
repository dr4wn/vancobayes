import json
import re
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from api import db
from api.app import app

PUBLIC = "https://vb.example"
PW = "plum orbit candle ferry 91"
# browsers add Origin (and Sec-Fetch-Site) to fetch POSTs; TestClient sends Host: testserver
CSRF = {"X-Requested-With": "fetch", "Origin": "https://testserver"}
COOKIE = "__Host-vb_session"


class Clock:
    def __init__(self) -> None:
        self.t = time.time()

    def __call__(self) -> float:
        return self.t

    def advance(self, seconds: float) -> None:
        self.t += seconds


@pytest.fixture
def outbox(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Fresh temp db and mail outbox per test."""
    for k in ("VANCOBAYES_SMTP_HOST", "VANCOBAYES_MAIL_CONSOLE", "VANCOBAYES_TRUSTED_PROXIES",
              "VANCOBAYES_COOKIE_SECURE"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("VANCOBAYES_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("VANCOBAYES_MAIL_OUTBOX", str(tmp_path / "outbox"))
    monkeypatch.setenv("VANCOBAYES_PUBLIC_URL", PUBLIC)
    return tmp_path / "outbox"


@pytest.fixture
def client(outbox: Path) -> TestClient:
    # https base url so Secure cookies round-trip
    return TestClient(app, base_url="https://testserver", headers=CSRF, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _fresh_purge(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(db, "_last_purge", 0.0)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    c = Clock()
    monkeypatch.setattr(db, "now", c)
    return c


def mails(outbox: Path) -> list[dict[str, Any]]:
    return [json.loads(p.read_text()) for p in sorted(outbox.glob("*.json"))] if outbox.exists() else []


def last_token(outbox: Path, kind: str = "verify-email") -> str:
    for m in reversed(mails(outbox)):
        if found := re.search(rf"{PUBLIC}/{kind}\?token=([A-Za-z0-9_-]+)", m["text"]):
            return found.group(1)
    raise AssertionError(f"no {kind} mail in outbox")


def make_user(c: TestClient, outbox: Path, email: str = "user@example.com", pw: str = PW,
              login: bool = True) -> None:
    assert c.post("/api/auth/signup", json={"email": email, "password": pw}).status_code == 202
    assert c.post("/api/auth/verify-email", json={"token": last_token(outbox), "password": pw}).status_code == 200
    if login:
        assert c.post("/api/auth/login", json={"email": email, "password": pw}).status_code == 200


def rows(sql: str, *args: Any) -> list[Any]:
    conn = db.connect()
    try:
        return [tuple(r) for r in conn.execute(sql, args).fetchall()]
    finally:
        conn.close()

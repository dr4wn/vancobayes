import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from api import db
from api.app import app

PUBLIC = "https://vb.example"
# browsers add Origin (and Sec-Fetch-Site) to fetch POSTs; TestClient sends Host: testserver
CSRF = {"X-Requested-With": "fetch", "Origin": "https://testserver"}


class Clock:
    def __init__(self) -> None:
        self.t = time.time()

    def __call__(self) -> float:
        return self.t

    def advance(self, seconds: float) -> None:
        self.t += seconds


@pytest.fixture
def fresh_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Fresh temp db per test; returns its path."""
    monkeypatch.delenv("VANCOBAYES_TRUSTED_PROXIES", raising=False)
    monkeypatch.setenv("VANCOBAYES_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("VANCOBAYES_PUBLIC_URL", PUBLIC)
    return tmp_path / "test.db"


@pytest.fixture
def client(fresh_db: Path) -> TestClient:
    return TestClient(app, base_url="https://testserver", headers=CSRF, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _fresh_purge(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(db, "_last_purge", 0.0)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    c = Clock()
    monkeypatch.setattr(db, "now", c)
    return c


def rows(sql: str, *args: Any) -> list[Any]:
    conn = db.connect()
    try:
        return [tuple(r) for r in conn.execute(sql, args).fetchall()]
    finally:
        conn.close()

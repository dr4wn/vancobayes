"""SQLite storage for accounts, sessions, tokens, throttling, audit and contact. Educational demo. Not for clinical use."""

import os
import sqlite3
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

# list index = schema version; append, never edit shipped entries
MIGRATIONS = [
    """
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      created_at REAL NOT NULL,
      last_login_at REAL
    );
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at REAL NOT NULL,
      last_seen REAL NOT NULL
    );
    CREATE INDEX sessions_user ON sessions(user_id);
    CREATE TABLE tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
      expires_at REAL NOT NULL,
      password_hash TEXT
    );
    CREATE INDEX tokens_user ON tokens(user_id, purpose);
    CREATE TABLE throttle (key TEXT NOT NULL, at REAL NOT NULL);
    CREATE INDEX throttle_key ON throttle(key, at);
    CREATE TABLE audit (
      id INTEGER PRIMARY KEY,
      at REAL NOT NULL,
      event TEXT NOT NULL,
      user_id INTEGER,
      email_hash TEXT,
      ip TEXT,
      detail TEXT
    );
    CREATE TABLE contact_messages (
      id INTEGER PRIMARY KEY,
      at REAL NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      message TEXT NOT NULL,
      ip TEXT
    );
    """,
]

_ready: set[str] = set()
_ready_lock = threading.Lock()


def now() -> float:
    """Single clock for all expiry and throttle math (tests monkeypatch this)."""
    return time.time()


def path() -> str:
    return os.environ.get("VANCOBAYES_DB", "./data/vancobayes.db")


def connect() -> sqlite3.Connection:
    p = path()
    Path(p).parent.mkdir(parents=True, exist_ok=True)
    # autocommit; multi-statement writes go through tx(). one connection per request, used by one thread at a time
    conn = sqlite3.connect(p, isolation_level=None, check_same_thread=False, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")
    if p not in _ready:
        with _ready_lock:
            if p not in _ready:
                migrate(conn)
                _ready.add(p)
    return conn


def migrate(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode = WAL")
    with tx(conn):
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        for i, script in enumerate(MIGRATIONS[version:], start=version + 1):
            for stmt in filter(str.strip, script.split(";")):
                conn.execute(stmt)
            conn.execute(f"PRAGMA user_version = {i}")


@contextmanager
def tx(conn: sqlite3.Connection) -> Iterator[None]:
    """Write transaction taken up front (BEGIN IMMEDIATE) so read-then-write is race free."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def get_db() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


_last_purge = 0.0
# retention (auth_design.md): days kept, then hard row cap, oldest deleted first
AUDIT_DAYS, CONTACT_DAYS, MAX_ROWS = 90, 180, 5000
# events that need a valid password, session or emailed token; kept apart so a flood of failures cannot push them out
TRUSTED_EVENTS = ("login", "logout", "verify_email", "password_reset", "password_change", "logout_others",
                  "account_deleted")
MAX_TRUSTED_ROWS = 50000
SESSION_IDLE_S, SESSION_ABSOLUTE_S = 60 * 60, 12 * 60 * 60


def purge(conn: sqlite3.Connection) -> None:
    """Drop expired sessions/tokens, old throttle rows, aged or excess audit and contact rows; at most every 5 min."""
    global _last_purge
    t = now()
    if t - _last_purge < 300:
        return
    _last_purge = t
    conn.execute("DELETE FROM sessions WHERE last_seen < ? OR created_at < ?",
                 (t - SESSION_IDLE_S, t - SESSION_ABSOLUTE_S))
    conn.execute("DELETE FROM tokens WHERE expires_at < ?", (t,))
    conn.execute("DELETE FROM throttle WHERE at < ?", (t - 86400,))
    conn.execute("DELETE FROM audit WHERE at < ?", (t - AUDIT_DAYS * 86400,))
    conn.execute("DELETE FROM contact_messages WHERE at < ?", (t - CONTACT_DAYS * 86400,))
    trusted = f"event IN ({','.join('?' * len(TRUSTED_EVENTS))})"
    for table, where, args, cap in (("audit", f"NOT {trusted}", TRUSTED_EVENTS, MAX_ROWS),
                                    ("audit", trusted, TRUSTED_EVENTS, MAX_TRUSTED_ROWS),
                                    ("contact_messages", "1", (), MAX_ROWS)):
        conn.execute(f"DELETE FROM {table} WHERE id IN (SELECT id FROM {table} WHERE {where} "
                     f"ORDER BY id DESC LIMIT -1 OFFSET ?)", (*args, cap))

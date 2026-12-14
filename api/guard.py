"""Request guards for auth and contact: client IP, cross-site checks, throttling.

Educational demo. Not for clinical use.
"""

import hashlib
import math
import os
import sqlite3
from ipaddress import ip_address, ip_network
from urllib.parse import urlsplit

from fastapi import HTTPException, Request

from api import db
from api.mail import public_url


def client_ip(request: Request) -> str:
    """TCP peer, or nginx's X-Real-IP when the peer is a trusted proxy (VANCOBAYES_TRUSTED_PROXIES, default none)."""
    peer = request.client.host if request.client else ""
    try:
        addr = ip_address(peer)
    except ValueError:
        return peer
    trusted = os.environ.get("VANCOBAYES_TRUSTED_PROXIES", "")  # fail closed when mis-deployed
    if any(addr in ip_network(n.strip(), strict=False) for n in trusted.split(",") if n.strip()):
        try:
            return str(ip_address(request.headers.get("x-real-ip", "").strip()))
        except ValueError:
            pass
    return peer


def same_origin(request: Request) -> None:
    """CSRF defence for state-changing POSTs: custom header, plus Origin and/or Sec-Fetch-Site.

    At least one of the two must be present and every one present must say same-origin; browsers always send
    them on fetch POSTs, so only non-browser clients have to add Origin themselves.
    """
    h = request.headers
    site, origin = h.get("sec-fetch-site"), h.get("origin")
    ok = h.get("x-requested-with") == "fetch" and (site is not None or origin is not None)
    if site is not None:
        ok = ok and site == "same-origin"
    if origin is not None:
        # public origin, or same host:port as the Host header (dev proxies keep it); "null" never matches
        o = urlsplit(origin)
        p = urlsplit(public_url())
        ok = ok and bool(o.netloc) and ((o.scheme, o.netloc) == (p.scheme, p.netloc) or o.netloc == h.get("host"))
    if not ok:
        raise HTTPException(403, "Cross-site request rejected.")


def email_key(email: str) -> str:
    return hashlib.sha256(email.encode()).hexdigest()


def canonical_inbox(email: str) -> str:
    """Mailbox an address delivers to, for mail quotas only: +tag dropped, gmail dots ignored."""
    local, _, domain = email.rpartition("@")
    local = local.split("+", 1)[0]
    if domain in ("gmail.com", "googlemail.com"):
        local, domain = local.replace(".", ""), "gmail.com"
    return f"{local}@{domain}"


def take(conn: sqlite3.Connection, buckets: list[tuple[str, int, int, int]]) -> list[int]:
    """Record one hit in every (key, limit, window_s, max_lock_s) bucket, or raise 429 if any is full.

    A full bucket blocks until its oldest hit leaves the window, but never longer than max_lock_s after
    its newest hit (then one more attempt passes and re-arms the lock). All or nothing in one write
    transaction, so parallel requests cannot overshoot. Returns rowids so callers can give back hits that
    should not count (e.g. successful logins).
    """
    t = db.now()
    with db.tx(conn):
        for key, limit, window, max_lock in buckets:
            n, oldest, newest = conn.execute(
                "SELECT count(*), min(at), max(at) FROM throttle WHERE key = ? AND at > ?", (key, t - window)
            ).fetchone()
            until = min(oldest + window, newest + max_lock) if n else t
            if n >= limit and until > t:
                raise HTTPException(429, "Too many attempts. Try again later.",
                                    headers={"Retry-After": str(max(1, math.ceil(until - t)))})
        return [conn.execute("INSERT INTO throttle (key, at) VALUES (?, ?)", (k, t)).lastrowid or 0
                for k, *_ in buckets]


def give_back(conn: sqlite3.Connection, rowids: list[int]) -> None:
    conn.executemany("DELETE FROM throttle WHERE rowid = ?", [(r,) for r in rowids])


def allow(conn: sqlite3.Connection, key: str, limit: int, window: int, max_lock: int) -> bool:
    """Silent variant: False instead of 429 (mail quotas, so callers keep generic responses)."""
    try:
        take(conn, [(key, limit, window, max_lock)])
    except HTTPException:
        return False
    return True

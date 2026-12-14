"""Account endpoints under /api/auth (docs/dhf/auth_design.md). Educational demo. Not for clinical use."""

import hashlib
import os
import secrets
import sqlite3
import string
import threading
import unicodedata
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Annotated, Any

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from api import db, guard, mail
from api.schemas import ChangePasswordIn, EmailIn, LoginIn, PasswordIn, ResetIn, SignupIn, VerifyIn

DISCLAIMER = "Educational demo. Not for clinical use."
IDLE_S, ABSOLUTE_S = db.SESSION_IDLE_S, db.SESSION_ABSOLUTE_S
VERIFY_TTL_S = 24 * 60 * 60
RESET_TTL_S = 30 * 60
PW_MIN, PW_MAX = 15, 256
# (limit, window s, longest single lock s); login buckets count failures plus in-flight attempts
LIMITS = {
    # one ip cannot lock an owner out from elsewhere: pair bucket fills (40/h max) before the email one (50/h)
    "login_pair": (10, 15 * 60, 15 * 60),
    "login_email": (50, 60 * 60, 15 * 60),
    "login_ip": (30, 15 * 60, 15 * 60),
    "signup_ip": (30, 60 * 60, 60 * 60),
    "resend_ip": (10, 60 * 60, 60 * 60),
    "forgot_ip": (10, 60 * 60, 60 * 60),
    # mail per canonical inbox, silent (no mail, same 202): one ip fills only its own pair bucket, so starving
    # someone of their verify/reset mail takes 4+ ips; bombing an inbox tops out at 10/h
    "mail_pair": (3, 60 * 60, 60 * 60),
    "mail_inbox": (10, 60 * 60, 60 * 60),
    "verify_token": (5, VERIFY_TTL_S, VERIFY_TTL_S),  # wrong passwords per verification link, then it is burnt
}
MSG = {
    "signup": "Check your email to finish creating your account. The link expires in 24 hours.",
    "resend": "If an unverified account exists for this email, a new verification link is on its way.",
    "forgot": "If an account exists for this email, a password reset link is on its way. It expires in 30 minutes.",
    "login_failed": "Incorrect email or password.",
    "unverified": "Verify your email before signing in. Check your inbox or request a new link.",
    "bad_token": "This link is invalid or has expired.",
    "not_signed_in": "Not signed in.",
    "wrong_current": "Current password is incorrect.",
}

router = APIRouter(prefix="/api/auth")
CSRF = [Depends(guard.same_origin)]

# argon2id m=19 MiB, t=3, p=1: above owasp minimum (m=19 MiB, t=2, p=1), ~35 ms on one core
_ph = PasswordHasher(time_cost=3, memory_cost=19456, parallelism=1)
# ponytail: per process at most 2 hashes run (cpu 2 cores, memory 38 MiB) and 4 more wait up to 0.5 s; the
# rest get 503 at once, so a hash flood holds at most 6 of the threadpool threads /api/estimate shares.
# dedicated executor or global budget across workers if it ever bites
_hash_slots = threading.BoundedSemaphore(2)
_hash_queue = threading.BoundedSemaphore(6)
SLOT_WAIT_S = 0.5


class Busy(HTTPException):
    def __init__(self) -> None:
        super().__init__(503, "Server busy, please retry shortly.", headers={"Retry-After": "2"})


@contextmanager
def _hash_slot() -> Iterator[None]:
    if not _hash_queue.acquire(blocking=False):
        raise Busy
    try:
        if not _hash_slots.acquire(timeout=SLOT_WAIT_S):
            raise Busy
        try:
            yield
        finally:
            _hash_slots.release()
    finally:
        _hash_queue.release()


def _hash(pw: str) -> str:
    with _hash_slot():
        return _ph.hash(pw)


def _verify(h: str, pw: str) -> bool:
    with _hash_slot():
        try:
            return _ph.verify(h, pw)
        except (VerificationError, InvalidHashError):
            return False


@cache
def _dummy_hash() -> str:
    # verified against for unknown emails so login timing does not reveal accounts
    return _ph.hash(secrets.token_urlsafe(32))


@cache
def blocklist() -> frozenset[str]:
    lines = Path(__file__).with_name("common_passwords.txt").read_text(encoding="utf-8").splitlines()
    return frozenset(x for x in lines if x and not x.startswith("#"))


_PAD = string.digits + string.punctuation + " "
_SEQS = ("0123456789", string.ascii_lowercase, "qwertyuiop", "asdfghjkl", "zxcvbnm",
         "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p")


def _period(s: str) -> int:
    """Smallest p with s[p:] == s[:-p] (s is a prefix of its first p chars repeated)."""
    return next((p for p in range(1, len(s)) if s[p:] == s[:-p]), len(s))


def password_problem(pw: str, email: str) -> str | None:
    """Reason a normalized password is rejected, or None."""
    if len(pw) < PW_MIN:
        return f"Password must be at least {PW_MIN} characters."
    if len(pw) > PW_MAX:
        return f"Password must be at most {PW_MAX} characters."
    if any(unicodedata.category(c) in ("Cc", "Cf") for c in pw):
        return "Password must not contain control or invisible formatting characters."
    low = pw.casefold()
    local = email.split("@")[0]
    if "vancobayes" in low or (len(local) >= 3 and local in low):
        return "Password must not contain your email address or the site name."
    bl = blocklist()
    bare = "".join(low.split())  # all unicode whitespace removed
    for s in {low, low.strip(_PAD), bare, bare.strip(_PAD)}:
        unit = s[:_period(s)]
        # listed word as is, padded with digits/symbols, or repeated
        if s in bl or unit in bl or unit.strip(_PAD) in bl:
            return "This password is too common. Choose a longer phrase that is unique to you."
    if len(set(low)) < 5 or any(low in q * 3 or low in q[::-1] * 3 for q in _SEQS):
        return "This password is too predictable. Avoid repeated or sequential characters."
    return None


def checked_password(raw: str, email: str, field: str) -> str:
    pw = unicodedata.normalize("NFKC", raw)
    if problem := password_problem(pw, email):
        raise RequestValidationError([{"loc": ("body", field), "msg": problem, "type": "password_policy"}])
    return pw


def _sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _iso(t: float | None) -> str | None:
    return None if t is None else datetime.fromtimestamp(t, UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _audit(conn: sqlite3.Connection, request: Request, event: str, user_id: int | None = None,
           email: str | None = None, detail: str | None = None) -> None:
    conn.execute("INSERT INTO audit (at, event, user_id, email_hash, ip, detail) VALUES (?, ?, ?, ?, ?, ?)",
                 (db.now(), event, user_id, email and guard.email_key(email), guard.client_ip(request), detail))


def _new_token(conn: sqlite3.Connection, user_id: int, purpose: str, ttl: int, pw_hash: str | None = None) -> str:
    token = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO tokens (token_hash, user_id, purpose, expires_at, password_hash) VALUES (?, ?, ?, ?, ?)",
                 (_sha(token), user_id, purpose, db.now() + ttl, pw_hash))
    return token


def _secure() -> bool:
    return os.environ.get("VANCOBAYES_COOKIE_SECURE", "1") != "0"


def cookie_name() -> str:
    # __Host- prefix: browser refuses it unless Secure, Path=/ and no Domain (no subdomain/http overwrite)
    return "__Host-vb_session" if _secure() else "vb_session"


def _clear_cookie(response: Response) -> None:
    response.delete_cookie(cookie_name(), path="/", secure=_secure(), httponly=True, samesite="lax")


def _login_buckets(email: str, ip: str) -> list[tuple[str, int, int, int]]:
    e = guard.email_key(email)
    return [(f"login:pair:{e}:{ip}", *LIMITS["login_pair"]),
            (f"login:email:{e}", *LIMITS["login_email"]),
            (f"login:ip:{ip}", *LIMITS["login_ip"])]


def _may_mail(conn: sqlite3.Connection, request: Request, email: str) -> bool:
    e = guard.email_key(guard.canonical_inbox(email))
    return guard.allow(conn, [(f"mail:pair:{e}:{guard.client_ip(request)}", *LIMITS["mail_pair"]),
                              (f"mail:{e}", *LIMITS["mail_inbox"])])


def _checked_verify(conn: sqlite3.Connection, hits: list[int], h: str, pw: str) -> bool:
    """Password check that gives back throttle hits when the server is too busy to check at all."""
    try:
        return _verify(h, pw)
    except Busy:
        guard.give_back(conn, hits)
        raise


Conn = Annotated[sqlite3.Connection, Depends(db.get_db)]


def current_user(request: Request, conn: Conn) -> sqlite3.Row:
    """User row joined with its session (sid = session token hash); 401 if missing or expired."""
    token = request.cookies.get(cookie_name(), "")
    t = db.now()
    row = conn.execute(
        "SELECT s.token_hash AS sid, s.created_at AS s_created, s.last_seen, u.* "
        "FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?", (_sha(token),)
    ).fetchone() if 0 < len(token) <= 128 else None
    if row is None or row["last_seen"] < t - IDLE_S or row["s_created"] < t - ABSOLUTE_S:
        if row is not None:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (row["sid"],))
        raise HTTPException(401, MSG["not_signed_in"])
    conn.execute("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", (t, row["sid"]))
    return row


CurrentUser = Annotated[sqlite3.Row, Depends(current_user)]


def _user_out(conn: sqlite3.Connection, u: sqlite3.Row) -> dict[str, Any]:
    t = db.now()
    n = conn.execute("SELECT count(*) FROM sessions WHERE user_id = ? AND last_seen >= ? AND created_at >= ?",
                     (u["id"], t - IDLE_S, t - ABSOLUTE_S)).fetchone()[0]
    return {"email": u["email"], "display_name": u["display_name"], "email_verified": bool(u["email_verified"]),
            "created_at": _iso(u["created_at"]), "last_login_at": _iso(u["last_login_at"]), "active_sessions": n}


def _mail_verify(email: str, token: str) -> tuple[str, str, str]:
    return (email, "Verify your VancoBayes email",
            (f"Open this link to verify your email and finish creating your VancoBayes account:\n\n"
             f"{mail.public_url()}/verify-email?token={token}\n\n"
             f"The link expires in 24 hours and works once. If you did not sign up, ignore this message.\n\n"
             f"{DISCLAIMER}\n"))


def _verify_password_or_401(conn: sqlite3.Connection, request: Request, u: sqlite3.Row, raw: str) -> None:
    """Re-authentication for account changes; shares the login throttle buckets."""
    hits = guard.take(conn, _login_buckets(u["email"], guard.client_ip(request)))
    if not _checked_verify(conn, hits, u["password_hash"], unicodedata.normalize("NFKC", raw)):
        _audit(conn, request, "reauth_failure", u["id"])
        raise HTTPException(401, MSG["wrong_current"])
    guard.give_back(conn, hits)


@router.post("/signup", status_code=202, dependencies=CSRF)
def signup(body: SignupIn, request: Request, bg: BackgroundTasks,
           conn: Conn) -> dict[str, str]:
    guard.take(conn, [(f"signup:ip:{guard.client_ip(request)}", *LIMITS["signup_ip"])])
    pw = checked_password(body.password, body.email, "password")
    pw_hash = _hash(pw)  # every branch hashes, so timing matches
    may_mail = _may_mail(conn, request, body.email)
    db.purge(conn)
    with db.tx(conn):
        u = conn.execute("SELECT id, email_verified FROM users WHERE email = ?", (body.email,)).fetchone()
        if u is None:
            uid = conn.execute("INSERT INTO users (email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)",
                               (body.email, body.display_name, pw_hash, db.now())).lastrowid
            assert uid is not None
            # token is bound to the password chosen with it; verify-email demands that password (pre-hijacking)
            message = _mail_verify(body.email, _new_token(conn, uid, "verify", VERIFY_TTL_S, pw_hash))
            _audit(conn, request, "signup", uid)
        elif not u["email_verified"]:
            uid = u["id"]
            conn.execute("UPDATE users SET password_hash = ?, display_name = ? WHERE id = ?",
                         (pw_hash, body.display_name, uid))
            message = _mail_verify(body.email, _new_token(conn, uid, "verify", VERIFY_TTL_S, pw_hash))
            _audit(conn, request, "signup", uid, detail="unverified account existed")
        else:
            message = (body.email, "VancoBayes sign-up attempt",
                       (f"Someone tried to create a VancoBayes account with this email, which already has one.\n\n"
                        f"If it was you, sign in at {mail.public_url()}/login or reset your password at "
                        f"{mail.public_url()}/forgot-password. Otherwise ignore this message.\n\n{DISCLAIMER}\n"))
            _audit(conn, request, "signup", u["id"], detail="verified account existed")
    if may_mail:
        bg.add_task(mail.send, *message)
    return {"message": MSG["signup"]}


@router.post("/resend-verification", status_code=202, dependencies=CSRF)
def resend_verification(body: EmailIn, request: Request, bg: BackgroundTasks,
                        conn: Conn) -> dict[str, str]:
    guard.take(conn, [(f"resend:ip:{guard.client_ip(request)}", *LIMITS["resend_ip"])])
    may_mail = _may_mail(conn, request, body.email)
    u = conn.execute("SELECT id, email_verified, password_hash FROM users WHERE email = ?", (body.email,)).fetchone()
    if u is not None and not u["email_verified"] and may_mail:
        bg.add_task(mail.send, *_mail_verify(body.email, _new_token(conn, u["id"], "verify", VERIFY_TTL_S,
                                                                    u["password_hash"])))
    return {"message": MSG["resend"]}


@router.post("/verify-email", dependencies=CSRF)
def verify_email(body: VerifyIn, request: Request, conn: Conn) -> dict[str, str]:
    """Token plus the password chosen at that sign-up: a link only activates the password of whoever
    created it, so an attacker's earlier sign-up for someone else's address can never go live."""
    h = _sha(body.token)
    t = conn.execute("SELECT user_id, expires_at, password_hash FROM tokens WHERE token_hash = ? AND purpose = 'verify'",
                     (h,)).fetchone()
    if t is None or t["expires_at"] < db.now() or t["password_hash"] is None:
        _verify(_dummy_hash(), body.password)  # same argon2 cost as a live link, so timing hides token validity
        raise HTTPException(400, MSG["bad_token"])
    try:
        hits = guard.take(conn, [(f"verify:token:{h}", *LIMITS["verify_token"])])
    except HTTPException:
        conn.execute("DELETE FROM tokens WHERE token_hash = ?", (h,))  # burnt after too many wrong passwords
        raise HTTPException(400, MSG["bad_token"]) from None
    if not _checked_verify(conn, hits, t["password_hash"], unicodedata.normalize("NFKC", body.password)):
        _audit(conn, request, "verify_email_failure", t["user_id"])
        raise HTTPException(400, MSG["bad_token"])  # same as a bad link; token stays usable
    with db.tx(conn):
        if conn.execute("DELETE FROM tokens WHERE token_hash = ? AND purpose = 'verify' AND expires_at >= ?",
                        (h, db.now())).rowcount != 1:
            raise HTTPException(400, MSG["bad_token"])  # lost a race with a parallel verify
        conn.execute("UPDATE users SET email_verified = 1, password_hash = ? WHERE id = ?",
                     (t["password_hash"], t["user_id"]))
        conn.execute("DELETE FROM tokens WHERE user_id = ? AND purpose = 'verify'", (t["user_id"],))
        conn.execute("DELETE FROM throttle WHERE key = ?", (f"verify:token:{h}",))
        _audit(conn, request, "verify_email", t["user_id"])
    return {"message": "Your email is verified. You can now sign in."}


@router.post("/login", dependencies=CSRF, response_model=None)
def login(body: LoginIn, request: Request, response: Response,
          conn: Conn) -> dict[str, Any] | JSONResponse:
    hits = guard.take(conn, _login_buckets(body.email, guard.client_ip(request)))
    db.purge(conn)
    pw = unicodedata.normalize("NFKC", body.password)
    u = conn.execute("SELECT * FROM users WHERE email = ?", (body.email,)).fetchone()
    ok = _checked_verify(conn, hits, u["password_hash"] if u else _dummy_hash(), pw)
    if u is None or not ok:
        _audit(conn, request, "login_failure", u and u["id"], body.email)
        raise HTTPException(401, MSG["login_failed"])
    guard.give_back(conn, hits)
    if not u["email_verified"]:
        _audit(conn, request, "login_unverified", u["id"])
        return JSONResponse({"detail": MSG["unverified"], "code": "email_unverified", "disclaimer": DISCLAIMER},
                            status_code=403)
    if _ph.check_needs_rehash(u["password_hash"]):
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (_hash(pw), u["id"]))
    token, t = secrets.token_urlsafe(32), db.now()
    with db.tx(conn):
        # fresh token every login; a session cookie sent along is revoked (no fixation, no orphans)
        if old := request.cookies.get(cookie_name()):
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_sha(old),))
        conn.execute("INSERT INTO sessions (token_hash, user_id, created_at, last_seen) VALUES (?, ?, ?, ?)",
                     (_sha(token), u["id"], t, t))
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (t, u["id"]))
        _audit(conn, request, "login", u["id"])
    response.set_cookie(cookie_name(), token, max_age=ABSOLUTE_S, path="/", secure=_secure(), httponly=True,
                        samesite="lax")
    return {"user": _user_out(conn, conn.execute("SELECT * FROM users WHERE id = ?", (u["id"],)).fetchone())}


@router.post("/logout", status_code=204, dependencies=CSRF)
def logout(request: Request, conn: Conn) -> Response:
    if token := request.cookies.get(cookie_name()):
        row = conn.execute("DELETE FROM sessions WHERE token_hash = ? RETURNING user_id", (_sha(token),)).fetchone()
        if row is not None:
            _audit(conn, request, "logout", row["user_id"])
    response = Response(status_code=204)
    _clear_cookie(response)
    return response


@router.get("/me")
def me(u: CurrentUser, conn: Conn) -> dict[str, Any]:
    return {"user": _user_out(conn, u)}


@router.post("/forgot-password", status_code=202, dependencies=CSRF)
def forgot_password(body: EmailIn, request: Request, bg: BackgroundTasks,
                    conn: Conn) -> dict[str, str]:
    guard.take(conn, [(f"forgot:ip:{guard.client_ip(request)}", *LIMITS["forgot_ip"])])
    may_mail = _may_mail(conn, request, body.email)
    u = conn.execute("SELECT id FROM users WHERE email = ?", (body.email,)).fetchone()
    if u is not None and may_mail:
        token = _new_token(conn, u["id"], "reset", RESET_TTL_S)
        _audit(conn, request, "reset_requested", u["id"])
        bg.add_task(mail.send, body.email, "Reset your VancoBayes password",
                    f"Open this link to choose a new VancoBayes password:\n\n"
                    f"{mail.public_url()}/reset-password?token={token}\n\n"
                    f"The link expires in 30 minutes and works once. If you did not ask for this, ignore this "
                    f"message; your password stays unchanged.\n\n{DISCLAIMER}\n")
    return {"message": MSG["forgot"]}


def _notify_changed(bg: BackgroundTasks, email: str) -> None:
    bg.add_task(mail.send, email, "Your VancoBayes password was changed",
                f"The password for your VancoBayes account was just changed and other sessions were signed out.\n\n"
                f"If this was not you, reset your password at {mail.public_url()}/forgot-password.\n\n"
                f"{DISCLAIMER}\n")


@router.post("/reset-password", dependencies=CSRF)
def reset_password(body: ResetIn, request: Request, response: Response, bg: BackgroundTasks,
                   conn: Conn) -> dict[str, str]:
    h = _sha(body.token)
    t = conn.execute("SELECT t.user_id, t.expires_at, u.email FROM tokens t JOIN users u ON u.id = t.user_id "
                     "WHERE t.token_hash = ? AND t.purpose = 'reset'", (h,)).fetchone()
    if t is None or t["expires_at"] < db.now():
        raise HTTPException(400, MSG["bad_token"])
    # policy before consuming, so a weak choice does not burn the link
    pw_hash = _hash(checked_password(body.password, t["email"], "password"))
    with db.tx(conn):
        if conn.execute("DELETE FROM tokens WHERE token_hash = ? AND purpose = 'reset' AND expires_at >= ?",
                        (h, db.now())).rowcount != 1:
            raise HTTPException(400, MSG["bad_token"])  # lost a race with a parallel reset
        uid = t["user_id"]
        conn.execute("UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?", (pw_hash, uid))
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
        conn.execute("DELETE FROM tokens WHERE user_id = ?", (uid,))
        e = guard.email_key(t["email"])
        conn.execute("DELETE FROM throttle WHERE key = ? OR key LIKE ?", (f"login:email:{e}", f"login:pair:{e}:%"))
        _audit(conn, request, "password_reset", uid)
    _notify_changed(bg, t["email"])
    _clear_cookie(response)
    return {"message": "Your password has been reset. Sign in with your new password."}


@router.post("/change-password", dependencies=CSRF)
def change_password(body: ChangePasswordIn, request: Request, bg: BackgroundTasks,
                    u: CurrentUser,
                    conn: Conn) -> dict[str, str]:
    pw = checked_password(body.new_password, u["email"], "new_password")
    _verify_password_or_401(conn, request, u, body.current_password)
    pw_hash = _hash(pw)
    with db.tx(conn):
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (pw_hash, u["id"]))
        conn.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", (u["id"], u["sid"]))
        conn.execute("DELETE FROM tokens WHERE user_id = ? AND purpose = 'reset'", (u["id"],))
        _audit(conn, request, "password_change", u["id"])
    _notify_changed(bg, u["email"])
    return {"message": "Password changed. Your other sessions have been signed out."}


@router.post("/logout-others", dependencies=CSRF)
def logout_others(request: Request, u: CurrentUser,
                  conn: Conn) -> dict[str, int]:
    n = conn.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", (u["id"], u["sid"])).rowcount
    _audit(conn, request, "logout_others", u["id"], detail=f"revoked {n}")
    return {"revoked": n}


@router.post("/delete-account", status_code=204, dependencies=CSRF)
def delete_account(body: PasswordIn, request: Request, u: CurrentUser,
                   conn: Conn) -> Response:
    _verify_password_or_401(conn, request, u, body.password)
    with db.tx(conn):
        conn.execute("DELETE FROM users WHERE id = ?", (u["id"],))  # sessions and tokens cascade
        _audit(conn, request, "account_deleted", u["id"])
    response = Response(status_code=204)
    _clear_cookie(response)
    return response

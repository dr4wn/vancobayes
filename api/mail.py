"""Outgoing mail: SMTP, JSON outbox directory (tests, demos) or opt-in console. Educational demo. Not for clinical use."""

import json
import logging
import os
import smtplib
import ssl
import uuid
from datetime import UTC, datetime
from email.message import EmailMessage
from pathlib import Path

log = logging.getLogger("vancobayes.mail")


def public_url() -> str:
    """Base for links in mail; never derived from request Host header."""
    return os.environ.get("VANCOBAYES_PUBLIC_URL", "http://localhost:8080").rstrip("/")


def send(to: str, subject: str, text: str) -> None:
    """Deliver one message; failures are logged without content and never raised."""
    env = os.environ
    try:
        if host := env.get("VANCOBAYES_SMTP_HOST"):
            _smtp(host, to, subject, text)
        elif outbox := env.get("VANCOBAYES_MAIL_OUTBOX"):
            d = Path(outbox)
            d.mkdir(parents=True, exist_ok=True)
            name = f"{datetime.now(UTC):%Y%m%dT%H%M%S%f}-{uuid.uuid4().hex}.json"
            data = json.dumps({"to": to, "subject": subject, "text": text,
                               "sent_at": datetime.now(UTC).isoformat().replace("+00:00", "Z")})
            # written beside the outbox then renamed in: readers listing the dir never see partial files
            tmp = d.parent / f".{d.name}-{name}.tmp"
            try:
                tmp.write_text(data)
                tmp.replace(d / name)
            except OSError:  # parent read-only or other filesystem (outbox is a mount point)
                tmp.unlink(missing_ok=True)
                (d / name).write_text(data)
        elif env.get("VANCOBAYES_MAIL_CONSOLE") == "1":
            # opt-in dev transport: prints links (secrets) to stdout on purpose, never via logging
            print(f"--- mail to {to}: {subject}\n{text}\n--- end mail", flush=True)
        else:
            log.warning("no mail transport configured, message dropped (subject: %s)", subject)
    except (OSError, ValueError) as e:  # smtp errors are OSError
        log.error("mail delivery failed (subject: %s): %s", subject, type(e).__name__)


def _smtp(host: str, to: str, subject: str, text: str) -> None:
    env = os.environ
    msg = EmailMessage()
    msg["From"] = env.get("VANCOBAYES_SMTP_FROM", "VancoBayes <no-reply@localhost>")
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    port = int(env.get("VANCOBAYES_SMTP_PORT", "587"))
    ctx = ssl.create_default_context()
    # 465 implicit tls, otherwise starttls is mandatory (fails closed)
    with (smtplib.SMTP_SSL(host, port, context=ctx, timeout=20) if port == 465
          else smtplib.SMTP(host, port, timeout=20)) as s:
        if port != 465:
            s.starttls(context=ctx)
        if user := env.get("VANCOBAYES_SMTP_USER"):
            s.login(user, env.get("VANCOBAYES_SMTP_PASSWORD", ""))
        s.send_message(msg)

"""Contact form endpoint (REQ-053). Educational demo. Not for clinical use."""

import sqlite3
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from api import db, guard
from api.schemas import ContactIn

CONTACT_LIMIT = (5, 60 * 60, 60 * 60)  # per client ip (limit, window s, max lock s), honeypot hits included
MESSAGE = "Thanks, your message has been received."

router = APIRouter()


@router.post("/api/contact", status_code=202, dependencies=[Depends(guard.same_origin)])
def contact(body: ContactIn, request: Request,
            conn: Annotated[sqlite3.Connection, Depends(db.get_db)]) -> dict[str, str]:
    ip = guard.client_ip(request)
    guard.take(conn, [(f"contact:ip:{ip}", *CONTACT_LIMIT)])
    db.purge(conn)
    if not body.website:  # honeypot filled: same 202, nothing stored
        conn.execute("INSERT INTO contact_messages (at, name, email, message, ip) VALUES (?, ?, ?, ?, ?)",
                     (db.now(), body.name, body.email, body.message, ip))
    return {"message": MESSAGE}

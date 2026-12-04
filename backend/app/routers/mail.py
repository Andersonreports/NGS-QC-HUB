import logging
import re
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from .. import config, email_notify, models
from ..deps import require_role

logger = logging.getLogger("ngsqc.mail")
router = APIRouter(prefix="/api/mail", tags=["mail"])

_ADDR = re.compile(r"^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$")
MAX_RECIPIENTS = 25


class SendMailRequest(BaseModel):
    to: List[str] = Field(min_length=1)
    cc: List[str] = []
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=20000)


def _clean(addrs: List[str], label: str) -> List[str]:
    out: List[str] = []
    for a in addrs:
        a = a.strip()
        if not a:
            continue
        if not _ADDR.match(a):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"'{a}' is not a valid {label} email address")
        if a.lower() not in (x.lower() for x in out):
            out.append(a)
    return out


@router.get("/config")
def mail_config(user: models.User = Depends(require_role("bioinfo_head"))):
    return {"configured": bool(config.SMTP_HOST), "default_to": config.BIOINFO_NOTIFY_EMAIL}


@router.post("")
def send_mail(req: SendMailRequest, user: models.User = Depends(require_role("bioinfo_head"))):
    to = _clean(req.to, "recipient")
    cc = _clean(req.cc, "Cc")
    if not to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Add at least one recipient")
    if len(to) + len(cc) > MAX_RECIPIENTS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"At most {MAX_RECIPIENTS} recipients per mail")
    # Single-line header values only — blocks header injection via the subject.
    subject = " ".join(req.subject.split())
    body = f"{req.body.rstrip()}\n\n— {user.full_name}, Bioinformatics Head\n"
    try:
        email_notify.send_user_email(to, cc, subject, body)
    except RuntimeError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc))
    logger.info("Mail %r sent by %s to %d recipient(s)", subject, user.username, len(to) + len(cc))
    return {"ok": True, "sent_to": to + cc}

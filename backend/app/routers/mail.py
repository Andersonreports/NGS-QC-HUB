"""Run Completion Report email. Opened by the approving head (Primary Team Head or Bioinfo
Head) right after the final approval: GET builds the preview from the run's saved data, POST
sends exactly that report — never automatically. One mail per approval, enforced here: when an approval is reverted (or the run is sent back / reopened)
and later approved again, the earlier mail no longer covers the run and a fresh report can be sent."""
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import config, email_notify, mail_report, models
from ..database import get_db
from ..deps import require_role
from .consolidated import _draft

logger = logging.getLogger("ngsqc.mail")
router = APIRouter(prefix="/api/mail", tags=["mail"])

HEADS = require_role("bioinfo_head", "primary_head")
STALE_CLAIM = timedelta(minutes=5)  # a "sending" claim older than this is a crashed attempt


SUPERSEDING = ("rejected", "reset", "reverted")  # history actions that withdraw an earlier approval


def _utc(dt):
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _current_approval(run: models.Run):
    """The latest head approval, unless a later revert / send-back / reopen withdrew it."""
    hist = sorted(run.history, key=lambda h: _utc(h.created_at))
    last = next((h for h in reversed(hist) if h.action == "approved"), None)
    if last and any(_utc(h.created_at) > _utc(last.created_at) and h.action in SUPERSEDING for h in hist):
        return None
    return last


def _completed_run(db: Session, run_number: str) -> models.Run:
    run = db.query(models.Run).filter(models.Run.run_number == run_number).first()
    if not run:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    if not any(h.action == "approved" for h in run.history):
        raise HTTPException(status.HTTP_409_CONFLICT, "The report can be sent only after a head has approved the run")
    if _current_approval(run) is None:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "The approval was reverted or the run was sent back — approve it again to send the report")
    return run


def _approver(run: models.Run) -> dict:
    """The head who gave the run's final approval (from the history)."""
    last = next((h for h in sorted(run.history, key=lambda h: h.created_at, reverse=True) if h.action == "approved"), None)
    return {"role": last.actor_role, "name": last.actor_name} if last else {}


def _mail_row(db: Session, run: models.Run) -> models.RunMail:
    row = db.query(models.RunMail).filter(models.RunMail.run_id == run.id).first()
    if row:
        # A mail sent before the approval was reverted / the run was sent back belongs to the old
        # approval. The run has been approved again since, so the report is unsent again.
        if row.state == "sent" and row.sent_at and any(
            _utc(h.created_at) > _utc(row.sent_at) and h.action in SUPERSEDING for h in run.history
        ):
            logger.info("Report mail for %s re-opened: approval was reverted after it was sent", run.run_number)
            row.state, row.sent_at, row.error, row.claimed_at = "pending", None, None, None
            db.commit()
        return row
    row = models.RunMail(run_id=run.id, state="pending")
    db.add(row)
    try:
        db.commit()
    except IntegrityError:  # a concurrent request created it first
        db.rollback()
        row = db.query(models.RunMail).filter(models.RunMail.run_id == run.id).first()
    return row


def _status_out(row: models.RunMail) -> dict:
    return {
        "state": row.state, "sent_at": row.sent_at, "to": row.to_addr, "error": row.error,
        "approved_by_role": row.approved_by_role, "approved_by_name": row.approved_by_name,
        "initiated_by_role": row.initiated_by_role, "initiated_by_name": row.initiated_by_name,
    }


def _report(db: Session, run: models.Run):
    draft = _draft(db, run, required=False)
    if draft is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This run has no consolidated data to report on")
    report = mail_report.build_report(run, draft, _approver(run))
    return report, mail_report.render_html(report), mail_report.render_text(report)


@router.get("/report/{run_number}")
def report_preview(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(HEADS)):
    run = _completed_run(db, run_number)
    report, html, _ = _report(db, run)
    row = _mail_row(db, run)
    return {
        "run_number": run.run_number,
        "to": config.RUN_REPORT_EMAIL,
        "from": config.SMTP_FROM,
        "subject": report["subject"],
        "html": html,
        "configured": bool(config.SMTP_HOST) and bool(config.RUN_REPORT_EMAIL),
        "approver": report["approver"],
        "attention": report["attention"],
        "mail": _status_out(row),
    }


@router.post("/report/{run_number}/send")
def report_send(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(HEADS)):
    run = _completed_run(db, run_number)
    to = config.RUN_REPORT_EMAIL
    if not config.SMTP_HOST or not to:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Mail is not configured on this server (SMTP_HOST / recipient missing)")
    report, html, text = _report(db, run)
    row = _mail_row(db, run)
    approver = report["approver"]

    # Atomic claim: only one request can move pending/failed (or a stale claim) to "sending",
    # so double clicks and both heads acting at once can never send two mails.
    now = datetime.now(timezone.utc)
    claimed = (
        db.query(models.RunMail)
        .filter(models.RunMail.id == row.id)
        .filter((models.RunMail.state.in_(["pending", "failed"])) | (
            (models.RunMail.state == "sending") & (models.RunMail.claimed_at < now - STALE_CLAIM)))
        .update({
            "state": "sending", "claimed_at": now, "error": None, "to_addr": to, "subject": report["subject"],
            "approved_by_role": approver.get("role"), "approved_by_name": approver.get("name"),
            "initiated_by_role": user.role, "initiated_by_name": user.full_name,
        }, synchronize_session=False)
    )
    db.commit()
    if not claimed:
        db.refresh(row)
        msg = "This report has already been sent." if row.state == "sent" else "This report is already being sent."
        raise HTTPException(status.HTTP_409_CONFLICT, msg)

    try:
        email_notify.send_user_email([to], [], report["subject"], text, html=html)
    except RuntimeError as exc:
        db.query(models.RunMail).filter(models.RunMail.id == row.id).update({"state": "failed", "error": str(exc)})
        db.commit()
        logger.warning("Report mail for %s failed (%s by %s)", run.run_number, user.role, user.username)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc))
    db.query(models.RunMail).filter(models.RunMail.id == row.id).update({"state": "sent", "sent_at": datetime.now(timezone.utc)})
    db.commit()
    db.refresh(row)
    logger.info("Report mail for %s sent by %s (%s) to %s", run.run_number, user.username, user.role, to)
    return {"ok": True, "mail": _status_out(row)}

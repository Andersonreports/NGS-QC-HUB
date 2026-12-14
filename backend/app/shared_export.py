"""Copies each approved document to the shared network drive, one folder per run.

When a head approves the consolidated Excel or the consolidated PDF, that file is copied to
    <export dir>/<run number>/<file name>
e.g. \\\\192.168.2.37\\ngs qc hub\\run135a\\run135a_consolidated.xlsx.

The export dir is set per organization in backend/.env: NGS_EXPORT_DIR for NGS, CMC_EXPORT_DIR
for CMC, ... Use the network path, written with forward slashes (NGS_EXPORT_DIR=//192.168.2.37/ngs qc hub:
backslashes get eaten when .env is read), not a mapped drive letter like Y: (drive letters belong
to one Windows login, and the backend may run under another account). Unset = no copies.

The copy is a best-effort extra: the run's own stored file stays the record. A failure never
undoes the approval; the caller tells the Primary Team so someone can copy the file by hand.
"""
import logging
import os
import re
import shutil
from pathlib import Path
from typing import Optional

from .tenancy import current_org

log = logging.getLogger(__name__)

# The head-review step -> the upload step that holds the document it approves.
APPROVED_DOCUMENT = {"excel_head_review": "excel_uploaded", "pdf_head_review": "pdf_uploaded"}


def export_dir() -> Optional[Path]:
    """The shared folder of the current request's organization, or None when not configured."""
    value = os.environ.get(f"{current_org.get().upper()}_EXPORT_DIR", "").strip()
    return Path(value) if value else None


def _safe(name: str) -> str:
    """A file / folder name Windows accepts (no \\ / : * ? " < > |, no trailing dots or spaces)."""
    return re.sub(r'[\\/:*?"<>|]+', "_", str(name)).strip().rstrip(". ") or "unnamed"


def _approved_attachment(run, upload_stage: str):
    """The newest file submitted at the upload step (the one the head just approved)."""
    from .sheet_ingest import looks_like_excel
    is_doc = (lambda n: n.lower().endswith(".pdf")) if upload_stage == "pdf_uploaded" else looks_like_excel
    atts = [a for h in run.history if h.stage_id == upload_stage and h.action == "completed"
            for a in h.attachments if is_doc(a.filename) and Path(a.stored_path).exists()]
    return max(atts, key=lambda a: a.created_at) if atts else None


def copy_approved(run, review_stage: str) -> Optional[str]:
    """Copy the document approved at `review_stage` to the shared drive.
    Returns None when done (or not configured / nothing to copy), else a short error message."""
    root = export_dir()
    upload_stage = APPROVED_DOCUMENT.get(review_stage)
    if root is None or upload_stage is None:
        return None
    att = _approved_attachment(run, upload_stage)
    if att is None:
        return None
    dest = root / _safe(run.run_number) / _safe(Path(att.filename).name)
    tmp = dest.with_name(dest.name + ".partial")
    try:
        dest.parent.mkdir(parents=True, exist_ok=True)
        # Write next to the target, then swap it in, so the drive never shows a half-copied file.
        shutil.copyfile(att.stored_path, tmp)
        os.replace(tmp, dest)
    except OSError as e:
        log.warning("Could not copy %s to the shared drive (%s): %s", att.filename, dest, e)
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        return f"{att.filename} could not be copied to the shared drive ({dest.parent}): {e.strerror or e}"
    log.info("Copied %s to %s", att.filename, dest)
    return None

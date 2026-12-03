"""Stage-by-stage consolidated Excel (Workflow 2).

Wet Lab (or Primary Team) uploads the RAW Excel workbook; Primary Team then builds the
consolidated Excel in four saved stages and submits it. Submission hands the generated
workbook to the existing `advance_run` handler as if it had been uploaded directly, so
everything after it (history, notifications, ingest, approvals, PDF…) is unchanged.
"""
import asyncio
import io
import json
from collections import defaultdict
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session
from starlette.datastructures import Headers

from .. import consolidated as C
from .. import models
from ..config import MAX_UPLOAD_BYTES, uploads_dir
from ..database import get_db
from ..deps import get_current_user, require_role
from ..workflow import STAGE_INDEX
from . import runs as runs_router

router = APIRouter(prefix="/api/runs/{run_number}/consolidated", tags=["consolidated"])
overview_router = APIRouter(prefix="/api/consolidated", tags=["consolidated"])

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_submit_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)


# --------------------------------------------------------------------------- plumbing

def _run(db: Session, run_number: str) -> models.Run:
    run = db.query(models.Run).filter(models.Run.run_number == run_number).first()
    if not run:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"No run found with run number '{run_number}'")
    return run


def _adopt_raw_attachment(db: Session, run: models.Run) -> Optional[models.ConsolidatedDraft]:
    """A raw .xlsx already uploaded at the 'Raw CSV & Excel upload' step is the RAW Excel.
    Share it with the Build Excel module (as a draft) so nobody uploads it a second time.
    Files that are not a valid RAW Excel are skipped, so the normal upload flow still applies."""
    rows = (
        db.query(models.Attachment, models.HistoryEntry)
        .join(models.HistoryEntry, models.Attachment.history_entry_id == models.HistoryEntry.id)
        .filter(models.HistoryEntry.run_id == run.id, models.HistoryEntry.stage_id == "drive_checked")
        .order_by(models.HistoryEntry.created_at.desc())
        .all()
    )
    for att, entry in rows:
        src = Path(att.stored_path)
        if src.suffix.lower() not in (".xlsx", ".xlsm") or not src.exists():
            continue
        run_dir = uploads_dir() / run.run_number / "standard_al"
        run_dir.mkdir(parents=True, exist_ok=True)
        dest = run_dir / Path(att.filename).name
        n = 2
        while dest.exists():
            dest = run_dir / f"{Path(att.filename).stem}_v{n}{Path(att.filename).suffix}"
            n += 1
        dest.write_bytes(src.read_bytes())  # a copy: the original attachment stays untouched
        try:
            al = C.parse_standard_al(str(dest))
        except Exception:
            dest.unlink(missing_ok=True)
            continue
        d = models.ConsolidatedDraft(
            run_id=run.id, standard_al_path=str(dest), standard_al_filename=Path(att.filename).name,
            standard_al_source=entry.actor_role, standard_al_by=entry.actor_name,
            samples_json=json.dumps(al), data_json=json.dumps({}),
        )
        db.add(d)
        db.commit()
        return d
    return None


def _draft(db: Session, run: models.Run, required: bool = True) -> Optional[models.ConsolidatedDraft]:
    d = db.query(models.ConsolidatedDraft).filter(models.ConsolidatedDraft.run_id == run.id).first()
    if d is None:
        d = _adopt_raw_attachment(db, run)
    if d is None and required:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No RAW Excel has been uploaded for this run yet")
    return d


def _data(d: models.ConsolidatedDraft) -> dict:
    data = json.loads(d.data_json or "{}")
    data.setdefault("sample_info", {})
    data.setdefault("fastp", {})
    data.setdefault("hs", {})
    data.setdefault("tat", {})
    data.setdefault("review", {})
    data.setdefault("done", {})
    data.setdefault("hs_files", [])
    return data


def _save(db: Session, d: models.ConsolidatedDraft, data: dict, user: models.User):
    d.data_json = json.dumps(data)
    d.updated_by = user.full_name
    db.commit()


def _editable(run: models.Run):
    if run.status == "completed" or STAGE_INDEX[run.current_stage] > STAGE_INDEX["excel_uploaded"]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "The consolidated Excel has already been submitted for this run; it can only be edited again "
            "if a reviewer sends it back.",
        )


def _samples(d: models.ConsolidatedDraft) -> dict:
    return json.loads(d.samples_json)


async def _read_upload(f: UploadFile) -> bytes:
    raw = await f.read()
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{f.filename} exceeds the maximum upload size")
    if not raw:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{f.filename} is empty")
    return raw


def _stage_errors(stage: str, al: dict, data: dict) -> tuple[list, list]:
    samples = al["samples"]
    if stage == "sample_info":
        return C.validate_sample_info(samples, data["sample_info"])
    if stage == "fastp":
        return C.validate_fastp(samples, data["fastp"])
    if stage == "hs_metrics":
        return C.validate_hs(samples, data["hs"], data["fastp"])
    if stage == "checklist":
        errs = []
        for prior in ("sample_info", "fastp"):
            if not data["done"].get(prior):
                errs.append(f"Complete the '{C.STAGE_TITLES[prior]}' stage first — the checklist is built from it.")
        warns = [] if data["hs"] else ["1X and 20X are filled from the HS Metrics stage (not uploaded yet)."]
        return errs, warns
    raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown stage")


def _has_data(stage: str, data: dict) -> bool:
    return bool({"sample_info": data["sample_info"], "fastp": data["fastp"], "hs_metrics": data["hs"],
                 "checklist": data["tat"] or data["done"].get("checklist")}[stage])


def _status(stage: str, data: dict) -> str:
    if data["done"].get(stage):
        return "completed"
    return "in_progress" if _has_data(stage, data) else "pending"


def _invalidate(data: dict, *stages: str):
    for s in stages:
        data["done"][s] = False
    # The checklist is derived from Sample Info and Fastp, so editing either re-opens it.
    # HS Metrics only supplies its 1X/20X columns, which always show the latest values,
    # so an HS upload does not undo a finished checklist review.
    if any(s != "hs_metrics" for s in stages):
        data["done"]["checklist"] = False


def _state(run: models.Run, d: models.ConsolidatedDraft) -> dict:
    al = _samples(d)
    data = _data(d)
    samples = al["samples"]
    ordered = C.ordered_samples(samples, data["sample_info"])
    stages = {}
    for sid in C.STAGE_IDS:
        errors, warnings = _stage_errors(sid, al, data)
        stages[sid] = {
            "id": sid, "title": C.STAGE_TITLES[sid], "status": _status(sid, data),
            "errors": errors if _has_data(sid, data) or sid == "checklist" else [],
            "warnings": warnings,
            "can_complete": not errors,
        }
    hs_labels = C.hs_metric_labels()
    out = {
        "run_number": run.run_number,
        "run_stage": run.current_stage,
        "editable": not (run.status == "completed" or STAGE_INDEX[run.current_stage] > STAGE_INDEX["excel_uploaded"]),
        "can_submit_now": run.current_stage in ("drive_checked", "excel_uploaded"),
        "standard_al": {
            "filename": d.standard_al_filename, "source": d.standard_al_source, "uploaded_by": d.standard_al_by,
            "uploaded_at": d.standard_al_at, "sample_count": len(samples),
            "run_label": al.get("run_label"), "platform": al.get("platform"),
        },
        "samples": samples,
        "sample_info_fields": [{"key": k, "label": h, "required": r} for k, h, r in C.SAMPLE_INFO_FIELDS],
        "stages": stages,
        "all_complete": all(stages[s]["status"] == "completed" for s in C.STAGE_IDS),
        "updated_by": d.updated_by, "updated_at": d.updated_at,
        # data
        "sample_info": [{"sample_id": s["sample_id"], **{k: data["sample_info"].get(s["sample_id"], {}).get(k) for k in C.FIELD_KEYS}}
                        for s in samples],
        "fastp": [{
            "sample_id": s["sample_id"], "sample_name": s["sample_name"],
            "gen_id": data["sample_info"].get(s["sample_id"], {}).get("gen_id"),
            **{part: {f: (data["fastp"].get(s["sample_id"], {}).get(part) or {}).get(f) for f in C.FASTP_PARTS}
               for part in ("before", "after")},
        } for s in ordered],
        "checklist_columns": ["S.No", "Anderson_ID", "Sample_Name", "Test", "TAT", "Gen_ID", "Gender_TRF", "Gender_IGV",
                              "Before Data", "After Data", "Q30", "1X", "20X", "ITDose status", "Repeat Expansion", "Status", "Review"],
        "checklist": [{"sample_id": s["sample_id"], "values": row}
                      for s, row in zip(ordered, C.checklist_rows(ordered, data["sample_info"], data["fastp"], data["hs"], data["tat"], data["review"]))],
        "hs": [{
            "sample_id": s["sample_id"],
            "present": s["sample_id"] in data["hs"],
            "missing": [l for l in hs_labels if l != C.HS_FORMULA_METRIC and (data["hs"].get(s["sample_id"]) or {}).get(l) is None]
            if s["sample_id"] in data["hs"] else None,
            "total_reads": (data["hs"].get(s["sample_id"]) or {}).get("TOTAL_READS"),
            "x1": (data["hs"].get(s["sample_id"]) or {}).get("PCT_TARGET_BASES_1X"),
            "x20": (data["hs"].get(s["sample_id"]) or {}).get("PCT_TARGET_BASES_20X"),
        } for s in ordered],
        "hs_files": data["hs_files"],
        "hs_metric_labels": [l for l in hs_labels if l != C.HS_FORMULA_METRIC],
        "hs_values": {sid: m for sid, m in data["hs"].items()},
    }
    return out


def _require_complete(al: dict, data: dict):
    """Re-validates every stage from scratch (never trusts the stored 'done' flags alone)."""
    pending = []
    for sid in C.STAGE_IDS:
        errs, _ = _stage_errors(sid, al, data)
        if errs or not data["done"].get(sid):
            pending.append(f"{C.STAGE_TITLES[sid]}" + (f": {errs[0]}" if errs else " is not marked completed"))
    if pending:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot generate yet — " + "; ".join(pending))


def _generate(run: models.Run, d: models.ConsolidatedDraft):
    al = _samples(d)
    data = _data(d)
    _require_complete(al, data)
    ordered = C.ordered_samples(al["samples"], data["sample_info"])
    xlsx, preview, _ = C.build_workbook(
        d.standard_al_path, ordered, data["sample_info"], data["fastp"], data["hs"], data["tat"],
        al.get("run_label"), al.get("platform"), run.run_number,
        review=data["review"],
    )
    problems = C.validate_generated(xlsx, ordered)
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The generated workbook failed validation: " + "; ".join(problems))
    return xlsx, preview


# --------------------------------------------------------------------------- Standard AL

@router.get("/standard-al")
def standard_al_status(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    """Whether (and by whom) a RAW Excel has been uploaded — visible to Wet Lab and
    Primary Team; the other roles have no part in this step."""
    if user.role not in ("wetlab", "primary_team"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You are not permitted to perform this action")
    d = _draft(db, _run(db, run_number), required=False)
    if not d:
        return {"uploaded": False}
    return {"uploaded": True, "filename": d.standard_al_filename, "source": d.standard_al_source,
            "uploaded_by": d.standard_al_by, "uploaded_at": d.standard_al_at,
            "sample_count": len(_samples(d)["samples"])}


@router.post("/standard-al")
async def upload_standard_al(
    run_number: str, file: UploadFile = File(...),
    db: Session = Depends(get_db), user: models.User = Depends(require_role("wetlab", "primary_team")),
):
    run = _run(db, run_number)
    _editable(run)
    raw = await _read_upload(file)
    if Path(file.filename or "").suffix.lower() not in (".xlsx", ".xlsm"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The RAW Excel file must be an .xlsx workbook")

    run_dir = uploads_dir() / run.run_number / "standard_al"
    run_dir.mkdir(parents=True, exist_ok=True)
    existing = _draft(db, run, required=False)
    name = Path(file.filename).name
    dest = run_dir / name
    n = 2
    while dest.exists():
        dest = run_dir / f"{Path(name).stem}_v{n}{Path(name).suffix}"
        n += 1
    dest.write_bytes(raw)
    try:
        al = C.parse_standard_al(str(dest))
    except C.StageError as e:
        dest.unlink(missing_ok=True)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {"message": e.message, "details": e.details})

    if existing is None:
        existing = models.ConsolidatedDraft(
            run_id=run.id, standard_al_path=str(dest), standard_al_filename=name,
            standard_al_source=user.role, standard_al_by=user.full_name, samples_json=json.dumps(al),
            data_json=json.dumps({}),
        )
        db.add(existing)
    else:
        old = Path(existing.standard_al_path)
        data = _data(existing)
        ids = {s["sample_id"] for s in al["samples"]}
        # keep whatever was entered for samples that are still in the new file
        for key in ("sample_info", "fastp", "hs", "tat", "review"):
            data[key] = {k: v for k, v in data[key].items() if k in ids}
        data["done"] = {}
        existing.data_json = json.dumps(data)
        existing.standard_al_path, existing.standard_al_filename = str(dest), name
        existing.standard_al_source, existing.standard_al_by = user.role, user.full_name
        existing.samples_json = json.dumps(al)
        if old != dest:
            old.unlink(missing_ok=True)

    if user.role == "wetlab":
        runs_router._push_notification(
            db, run, "primary_team",
            f"Run {run.run_number}: Wet Lab uploaded the RAW Excel ({len(al['samples'])} samples). "
            f"Open the run to create the consolidated Excel.",
            kind="new_transfer",
        )
    db.commit()
    return {"uploaded": True, "filename": name, "sample_count": len(al["samples"]), "run_label": al.get("run_label")}


@router.get("/standard-al/file")
def download_standard_al(run_number: str, db: Session = Depends(get_db),
                         user: models.User = Depends(require_role("wetlab", "primary_team"))):
    d = _draft(db, _run(db, run_number))
    p = Path(d.standard_al_path)
    if not p.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return Response(p.read_bytes(), media_type=XLSX_TYPE,
                    headers={"Content-Disposition": f'attachment; filename="{d.standard_al_filename}"'})


# --------------------------------------------------------------------------- builder (Primary Team)

primary = require_role("primary_team")


@router.get("")
def get_state(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    return _state(run, _draft(db, run))


class SampleInfoRows(BaseModel):
    rows: List[dict]


@router.put("/stages/sample_info")
def save_sample_info(run_number: str, body: SampleInfoRows, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    ids = {s["sample_id"] for s in _samples(d)["samples"]}
    for row in body.rows:
        sid = row.get("sample_id")
        if sid not in ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown sample '{sid}'")
        cur = data["sample_info"].setdefault(sid, {})
        for k in C.FIELD_KEYS:
            if k in row:
                v = row[k]
                v = None if v is None or str(v).strip() == "" else str(v).strip()
                if v is None:
                    cur.pop(k, None)
                else:
                    cur[k] = v
    _invalidate(data, "sample_info")
    _save(db, d, data, user)
    return _state(run, d)


@router.post("/stages/sample_info/upload")
async def upload_sample_info(run_number: str, file: UploadFile = File(...), db: Session = Depends(get_db),
                             user: models.User = Depends(primary)):
    return await _sample_info_upload(run_number, file, db, user)


@router.post("/stages/checklist/gender/upload")
async def upload_gender(run_number: str, file: UploadFile = File(...), db: Session = Depends(get_db),
                        user: models.User = Depends(primary)):
    """Excel with Sample_ID / Anderson ID and Gender_IGV: fills only Gender_IGV."""
    return await _sample_info_upload(run_number, file, db, user, only=["gender_igv"])


async def _sample_info_upload(run_number, file, db, user, only=None):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    raw = await _read_upload(file)
    import os, tempfile
    fd, tmp = tempfile.mkstemp(suffix=Path(file.filename or "x.xlsx").suffix)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw)
        try:
            matched, notes = C.parse_sample_info_upload(tmp, file.filename or "", _samples(d)["samples"], only)
        except C.StageError as e:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {"message": e.message, "details": e.details})
        except Exception:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {"message": "This file could not be read.", "details": []})
    finally:
        os.unlink(tmp)
    data = _data(d)
    for sid, vals in matched.items():
        cur = data["sample_info"].setdefault(sid, {})
        cur.update({k: v for k, v in vals.items() if v is not None})
    _invalidate(data, *(() if only else ("sample_info",)))
    data["done"]["checklist"] = False
    _save(db, d, data, user)
    return {"matched": len(matched), "notes": notes, "state": _state(run, d)}


class FastpRows(BaseModel):
    rows: List[dict]  # {sample_id, before:{reads,size,q30}, after:{...}}


@router.put("/stages/fastp")
def save_fastp(run_number: str, body: FastpRows, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    ids = {s["sample_id"] for s in _samples(d)["samples"]}
    for row in body.rows:
        sid = row.get("sample_id")
        if sid not in ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown sample '{sid}'")
        cur = data["fastp"].setdefault(sid, {"before": {}, "after": {}})
        for part in ("before", "after"):
            for f in C.FASTP_PARTS:
                if f in (row.get(part) or {}):
                    v = row[part][f]
                    v = None if v is None or str(v).strip() == "" else str(v).strip()
                    cur.setdefault(part, {})[f] = v
    _invalidate(data, "fastp")
    _save(db, d, data, user)
    return _state(run, d)


@router.post("/stages/fastp/upload")
async def upload_fastp(run_number: str, files: List[UploadFile] = File(...), db: Session = Depends(get_db),
                       user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    if not data["sample_info"] or not any(v.get("gen_id") for v in data["sample_info"].values()):
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Fill in the Sample Info stage (Gen_IDs) first — fastp reports are matched to samples by Gen_ID.")
    uploaded = [(f.filename or "file", await _read_upload(f)) for f in files]
    result, notes = C.parse_fastp_files(uploaded, _samples(d)["samples"], data["sample_info"])
    for sid, parts in result.items():
        data["fastp"][sid] = parts
    _invalidate(data, "fastp")
    _save(db, d, data, user)
    return {"matched": len(result), "notes": notes, "state": _state(run, d)}


class TatRows(BaseModel):
    rows: List[dict]  # {sample_id, tat}


@router.put("/stages/checklist")
def save_checklist(run_number: str, body: TatRows, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """The checklist is derived; the only value entered here is TAT (blank in the reference).
    Gender columns are copied from Sample Info and are never changed by this stage."""
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    ids = {s["sample_id"] for s in _samples(d)["samples"]}
    for row in body.rows:
        sid = row.get("sample_id")
        if sid not in ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown sample '{sid}'")
        for field in ("tat", "review"):
            if field not in row:
                continue
            v = row.get(field)
            if v is None or str(v).strip() == "":
                data[field].pop(sid, None)
            else:
                data[field][sid] = str(v).strip()
    data["done"]["checklist"] = False
    _save(db, d, data, user)
    return _state(run, d)


class HsRows(BaseModel):
    rows: List[dict]  # {sample_id, metrics: {METRIC_NAME: value}}


@router.put("/stages/hs_metrics")
def save_hs(run_number: str, body: HsRows, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """Manual entry / paste of HS metrics. Values are stored with the precision typed."""
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    ids = {s["sample_id"] for s in _samples(d)["samples"]}
    known = set(C.hs_metric_labels()) - {C.HS_FORMULA_METRIC}
    for row in body.rows:
        sid = row.get("sample_id")
        if sid not in ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown sample '{sid}'")
        cur = data["hs"].setdefault(sid, {})
        for k, v in (row.get("metrics") or {}).items():
            if k not in known:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown metric '{k}'")
            v = None if v is None or str(v).strip() == "" else C._num(str(v).strip())
            if v is None:
                cur.pop(k, None)
            else:
                cur[k] = v
        if not cur:
            data["hs"].pop(sid, None)
    _invalidate(data, "hs_metrics")
    _save(db, d, data, user)
    return _state(run, d)


@router.post("/stages/hs_metrics/upload")
async def upload_hs(run_number: str, files: List[UploadFile] = File(...), db: Session = Depends(get_db),
                    user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    uploaded = [(f.filename or "file", await _read_upload(f)) for f in files]
    result, notes = C.parse_hs_files(uploaded, _samples(d)["samples"],
                                     {k: v.get("gen_id") for k, v in data["sample_info"].items()})
    if not result:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {
            "message": "No HS metrics were read from this file — no sample matched.",
            "details": notes or ["Make sure the Gen_IDs are filled in (Sample Info) and match the column headers of the file."]})
    for sid, m in result.items():
        data["hs"][sid] = m
    data["hs_files"] = sorted(set(data["hs_files"]) | {n for n, _ in uploaded})[:200]
    _invalidate(data, "hs_metrics")
    _save(db, d, data, user)
    return {"matched": len(result), "notes": notes, "state": _state(run, d)}


@router.delete("/stages/checklist/gender")
def clear_gender(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """Undo a gender upload: blank Gender_IGV for every sample (nothing else is touched)."""
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    for v in data["sample_info"].values():
        v.pop("gender_igv", None)
    data["done"]["checklist"] = False
    _save(db, d, data, user)
    return _state(run, d)


@router.delete("/stages/{stage}/data")
def clear_stage(run_number: str, stage: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    data = _data(d)
    key = {"sample_info": "sample_info", "fastp": "fastp", "hs_metrics": "hs", "checklist": "tat"}.get(stage)
    if not key:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown stage")
    data[key] = {}
    if stage == "checklist":
        data["review"] = {}
    if stage == "hs_metrics":
        data["hs_files"] = []
    _invalidate(data, stage)
    _save(db, d, data, user)
    return _state(run, d)


@router.post("/stages/{stage}/complete")
def complete_stage(run_number: str, stage: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    al, data = _samples(d), _data(d)
    errors, _ = _stage_errors(stage, al, data)
    if errors:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            {"message": f"'{C.STAGE_TITLES[stage]}' cannot be completed yet.", "details": errors[:50]})
    data["done"][stage] = True
    _save(db, d, data, user)
    return _state(run, d)


@router.post("/stages/{stage}/reopen")
def reopen_stage(run_number: str, stage: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _editable(run)
    d = _draft(db, run)
    if stage not in C.STAGE_IDS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown stage")
    data = _data(d)
    _invalidate(data, stage)
    _save(db, d, data, user)
    return _state(run, d)


# --------------------------------------------------------------------------- generate / submit

@router.get("/preview")
def preview(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    _, pv = _generate(run, _draft(db, run))
    return pv


@router.get("/download")
def download(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    run = _run(db, run_number)
    xlsx, _ = _generate(run, _draft(db, run))
    return Response(xlsx, media_type=XLSX_TYPE,
                    headers={"Content-Disposition": f'attachment; filename="{run.run_number}_consolidated.xlsx"'})


# Sheets each stage contributes, in stage order. "with previous" adds every earlier stage's sheets.
_STAGE_SHEETS = {"sample_info": "Sample-Info", "fastp": "Fastp", "checklist": "Checklist", "hs_metrics": "HS-Metrices"}


@router.get("/stages/{stage}/download")
def download_stage(run_number: str, stage: str, with_previous: bool = False,
                   db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """Excel of one stage's data as it stands now (no completion required), either just that
    stage's sheet or that stage plus every stage before it."""
    if stage not in _STAGE_SHEETS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown stage")
    run = _run(db, run_number)
    d = _draft(db, run)
    al, data = _samples(d), _data(d)
    if not _has_data(stage, data):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "There is no data in this stage yet")
    stages = C.STAGE_IDS[: C.STAGE_IDS.index(stage) + 1] if with_previous else [stage]
    ordered = C.ordered_samples(al["samples"], data["sample_info"])
    xlsx, _, _ = C.build_workbook(
        d.standard_al_path, ordered, data["sample_info"], data["fastp"], data["hs"], data["tat"],
        al.get("run_label"), al.get("platform"), run.run_number,
        only_sheets=[_STAGE_SHEETS[x] for x in stages], review=data["review"],
    )
    suffix = f"{stage}_with_previous" if with_previous else stage
    return Response(xlsx, media_type=XLSX_TYPE,
                    headers={"Content-Disposition": f'attachment; filename="{run.run_number}_{suffix}.xlsx"'})


@router.post("/reopen")
def reopen_for_editing(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """Lets Primary Team edit the consolidated Excel again after it was submitted. The run goes
    back to the 'Consolidated Excel upload' step exactly as it does when the uploaded file is
    removed (history entry + notices), because whatever was approved is no longer the current
    file. Re-submitting replaces the file through the normal re-upload path."""
    run = _run(db, run_number)
    d = _draft(db, run)
    if STAGE_INDEX[run.current_stage] <= STAGE_INDEX["excel_uploaded"]:
        return _state(run, d)  # already editable
    was = runs_router.STAGE_BY_ID[run.current_stage]["title"]
    run.current_stage = "excel_uploaded"
    run.status = "in_progress"
    db.add(models.HistoryEntry(
        run_id=run.id, stage_id="excel_uploaded", action="reset",
        note=f"{user.full_name} reopened the consolidated Excel to edit it (it was at: {was}). Awaiting re-submission.",
        actor_user_id=user.id, actor_name=user.full_name, actor_role=user.role,
    ))
    for role in runs_router.ROLLBACK_NOTIFY_ROLES.get("excel_uploaded", []):
        runs_router._push_notification(
            db, run, role,
            f"Run {run.run_number}: {user.full_name} reopened the consolidated Excel for editing. "
            f"Any earlier approval no longer holds until it is re-submitted.",
        )
    runs_router._push_notification(
        db, run, "primary_team",
        f"Run {run.run_number}: the consolidated Excel is open for editing. Re-submit it when done.",
    )
    db.commit()
    return _state(run, d)


async def _accept_raw(run, draft, db, user):
    """Completes the 'Raw CSV & Excel upload' step with the RAW Excel that was
    uploaded in the website — through the same handler as a manual upload."""
    al_bytes = Path(draft.standard_al_path).read_bytes()
    return await runs_router.advance_run(
        run_number=run.run_number,
        note="Raw Excel received from Wet Lab in the website (RAW Excel) used as the backup.",
        action=None,
        files=[UploadFile(file=io.BytesIO(al_bytes), size=len(al_bytes), filename=draft.standard_al_filename,
                          headers=Headers({"content-type": XLSX_TYPE}))],
        db=db, user=user,
    )


@router.post("/accept-raw")
async def accept_raw(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """Primary Team confirms the RAW Excel from Wet Lab is the raw file, so the
    'Raw CSV & Excel upload' step is done and the run moves on."""
    async with _submit_locks[run_number]:
        run = _run(db, run_number)
        if run.current_stage != "drive_checked":
            raise HTTPException(status.HTTP_409_CONFLICT, "The run is not at the 'Raw CSV & Excel upload' step")
        return await _accept_raw(run, _draft(db, run), db, user)


@router.post("/submit")
async def submit(run_number: str, db: Session = Depends(get_db), user: models.User = Depends(primary)):
    """Generates the workbook and submits it exactly like a directly uploaded consolidated
    XLSX (same `advance_run` handler: history, notifications, ingest, next step)."""
    async with _submit_locks[run_number]:
        run = _run(db, run_number)
        if run.current_stage not in ("drive_checked", "excel_uploaded"):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "The run is not at a step where the consolidated Excel can be submitted"
                + ("; it has already been submitted." if STAGE_INDEX[run.current_stage] > STAGE_INDEX["excel_uploaded"] else "."),
            )
        draft = _draft(db, run)
        xlsx, _ = _generate(run, draft)  # validate everything before moving the run at all
        if run.current_stage == "drive_checked":
            await _accept_raw(run, draft, db, user)
            db.expire_all()
            run = _run(db, run_number)
        upload = UploadFile(file=io.BytesIO(xlsx), size=len(xlsx),
                            filename=f"{run.run_number}_consolidated.xlsx",
                            headers=Headers({"content-type": XLSX_TYPE}))
        return await runs_router.advance_run(
            run_number=run_number, note="Consolidated Excel created stage by stage in the website.",
            action=None, files=[upload], db=db, user=user,
        )


@overview_router.get("/runs")
def list_buildable_runs(db: Session = Depends(get_db), user: models.User = Depends(require_role("primary_team"))):
    """Runs whose consolidated Excel has not been submitted yet — the Primary Team's
    "Build Excel" worklist — with whether the Standard AL arrived and how far each stage is."""
    out = []
    last = STAGE_INDEX["excel_uploaded"]
    drafts = {d.run_id: d for d in db.query(models.ConsolidatedDraft).all()}
    for run in db.query(models.Run).order_by(models.Run.updated_at.desc()).all():
        submitted = STAGE_INDEX[run.current_stage] > last
        d = drafts.get(run.id)
        if not d and not submitted:
            d = _adopt_raw_attachment(db, run)  # RAW Excel already uploaded at the raw-file step
        if submitted and not d:
            continue  # submitted without the builder: nothing to reopen here
        item = {"run_number": run.run_number, "current_stage": run.current_stage, "created_at": run.created_at,
                "standard_al": None, "stages": None, "done_count": 0, "submitted": submitted}
        if d:
            data = _data(d)
            samples = _samples(d)["samples"]
            item["standard_al"] = {"filename": d.standard_al_filename, "source": d.standard_al_source,
                                   "uploaded_by": d.standard_al_by, "uploaded_at": d.standard_al_at,
                                   "sample_count": len(samples)}
            item["stages"] = {sid: _status(sid, data) for sid in C.STAGE_IDS}
            item["done_count"] = sum(1 for v in item["stages"].values() if v == "completed")
            item["updated_at"] = d.updated_at
        out.append(item)
    # received RAW Excel files first, then the rest
    out.sort(key=lambda r: (r["submitted"], r["standard_al"] is None))
    return out

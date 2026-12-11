"""Automatic Consolidated PDF for workflow step 8-9 (pdf_uploaded).

GET  /api/runs/{run}/auto-pdf           analysis: which samples have FastQC output on the share,
                                        which are left out, warnings, the random quality picks
GET  /api/runs/{run}/auto-pdf/preview   the PDF, without submitting it
POST /api/runs/{run}/auto-pdf/submit    builds the PDF and submits it as the step's file

`seed` makes the random quality-page picks repeatable, so the preview and the submitted
PDF are the same document. Primary Team and either head may use it.
"""
import io
import random
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session
from starlette.datastructures import Headers, UploadFile

from .. import models, run_pdf
from ..database import get_db
from ..deps import get_current_user
from .runs import _run_or_404, _submitted_excel, complete_current_stage

router = APIRouter(prefix="/api/runs", tags=["auto-pdf"])

STAGE = "pdf_uploaded"
ROLES = {"primary_team", "primary_head", "bioinfo_head"}


def _guard(db: Session, run_number: str, user: models.User) -> models.Run:
    if user.role not in ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the Primary Team or a team head can generate the PDF")
    run = _run_or_404(db, run_number)
    if run.status == "completed" or run.current_stage != STAGE:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The run is not at the Consolidated PDF step")
    return run


def _plan(run: models.Run, seed: Optional[int]) -> run_pdf.Plan:
    att = _submitted_excel(run)
    if att is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No approved consolidated Excel found for this run")
    try:
        return run_pdf.analyse(run.run_number, att.stored_path, seed)
    except run_pdf.PdfError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e


@router.get("/{run_number}/auto-pdf")
def analyse(run_number: str, seed: Optional[int] = None, db: Session = Depends(get_db),
            user: models.User = Depends(get_current_user)):
    run = _guard(db, run_number, user)
    seed = seed if seed is not None else random.randrange(1, 2**31)
    return {"seed": seed, **_plan(run, seed).summary()}


@router.get("/{run_number}/auto-pdf/preview")
def preview(run_number: str, seed: int, db: Session = Depends(get_db),
            user: models.User = Depends(get_current_user)):
    run = _guard(db, run_number, user)
    plan = _plan(run, seed)
    data = run_pdf.build_pdf(plan)
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{run_pdf.file_name(plan)}"'})


class SubmitBody(BaseModel):
    seed: int
    note: Optional[str] = None


@router.post("/{run_number}/auto-pdf/submit")
async def submit(run_number: str, body: SubmitBody, db: Session = Depends(get_db),
                 user: models.User = Depends(get_current_user)):
    run = _guard(db, run_number, user)
    plan = await run_in_threadpool(_plan, run, body.seed)
    data = await run_in_threadpool(run_pdf.build_pdf, plan)
    lines = [f"Generated automatically from FastQC output on {plan.share} "
             f"({len(plan.samples)} sample(s); quality pages: {', '.join(plan.quality_samples)})."]
    if plan.left_out:
        lines.append(f"Left out (no FastQC files): {', '.join(s['sample_id'] for s in plan.left_out)}.")
    if plan.warnings:
        lines.append("Warnings: " + " | ".join(plan.warnings[:20]))
    if body.note and body.note.strip():
        lines.append(body.note.strip())
    upload = UploadFile(file=io.BytesIO(data), filename=run_pdf.file_name(plan),
                        headers=Headers({"content-type": "application/pdf"}))
    return await complete_current_stage(db, run, user, "\n".join(lines), None, [upload])

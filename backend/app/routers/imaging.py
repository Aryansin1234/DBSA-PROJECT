"""DICOM / medical imaging endpoints — ordering + fulfilment workflow.

Workflow:
  1. Doctor  → POST /imaging/order              create PENDING study (no file)
  2. Lab tech → GET  /imaging/pending            see all pending orders
  3. Lab tech → POST /imaging/study/{id}/fulfill upload scan → COMPLETED
  4. Anyone  → GET  /imaging/patient/{pid}       list studies for a patient
  5. Anyone  → GET  /imaging/study/{id}          fetch study + full image b64
  6. Direct  → POST /imaging/upload              upload without prior order
"""
from __future__ import annotations

import base64
import io
import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import CurrentUser, get_current_user
from app.models import DicomStudy, Patient, Person

router = APIRouter(prefix="/imaging", tags=["imaging"])

UPLOAD_DIR = "/code/uploads/dicom"
os.makedirs(UPLOAD_DIR, exist_ok=True)

try:
    import pydicom
    import numpy as np
    from PIL import Image
    _LIBS = True
except ImportError:
    _LIBS = False


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _dicom_to_png(raw: bytes) -> tuple[bytes, str]:
    import pydicom, numpy as np
    from PIL import Image
    ds  = pydicom.dcmread(io.BytesIO(raw))
    arr = ds.pixel_array.astype(float)
    lo, hi = arr.min(), arr.max()
    arr = (arr - lo) / (hi - lo + 1e-9) * 255 if hi > lo else arr * 0
    arr = arr.astype("uint8")
    img = Image.fromarray(arr, mode="L" if arr.ndim == 2 else "RGB")
    buf = io.BytesIO(); img.save(buf, "PNG")
    return buf.getvalue(), f"{img.width}x{img.height}"


def _image_to_png(raw: bytes) -> tuple[bytes, str]:
    from PIL import Image
    img = Image.open(io.BytesIO(raw)).convert("L")
    buf = io.BytesIO(); img.save(buf, "PNG")
    return buf.getvalue(), f"{img.width}x{img.height}"


def _thumbnail(png: bytes, size: int = 256) -> bytes:
    from PIL import Image
    img = Image.open(io.BytesIO(png)); img.thumbnail((size, size))
    buf = io.BytesIO(); img.save(buf, "PNG"); return buf.getvalue()


def _b64(path: Optional[str]) -> Optional[str]:
    if path and os.path.exists(path):
        with open(path, "rb") as f:
            return "data:image/png;base64," + base64.b64encode(f.read()).decode()
    return None


def _person_name(db: Session, person_id: Optional[uuid.UUID]) -> Optional[str]:
    if not person_id:
        return None
    p = db.scalar(select(Person).where(Person.person_id == person_id))
    return f"{p.first_name} {p.last_name}" if p else None


def _save_image(raw: bytes, fname: str, sdir: str) -> tuple[str, str, str]:
    """Save raw bytes as PNG + thumbnail. Returns (img_path, thumb_path, shape)."""
    os.makedirs(sdir, exist_ok=True)
    png, shape = None, "unknown"
    if _LIBS:
        if fname.endswith(".dcm"):
            try: png, shape = _dicom_to_png(raw)
            except Exception: pass
        if png is None:
            try: png, shape = _image_to_png(raw)
            except Exception: pass
    if png is None:
        png = raw
    img_path   = os.path.join(sdir, "image.png")
    thumb_path = os.path.join(sdir, "thumb.png")
    with open(img_path, "wb") as f: f.write(png)
    if _LIBS:
        try:
            with open(thumb_path, "wb") as f: f.write(_thumbnail(png))
        except Exception: thumb_path = img_path
    else:
        thumb_path = img_path
    return img_path, thumb_path, shape


def _study_dict(s: DicomStudy, db: Session, full: bool = False) -> dict:
    patient = db.scalar(select(Patient).where(Patient.patient_id == s.patient_id))
    return {
        "study_id":            str(s.study_id),
        "patient_id":          str(s.patient_id),
        "patient_name":        _person_name(db, s.patient_id),
        "mrn":                 patient.mrn if patient else None,
        "uploaded_by":         str(s.uploaded_by) if s.uploaded_by else None,
        "uploaded_by_name":    _person_name(db, s.uploaded_by),
        "ordered_by_doctor":   str(s.ordered_by_doctor) if s.ordered_by_doctor else None,
        "ordered_by_name":     _person_name(db, s.ordered_by_doctor),
        "uploaded_at":         s.uploaded_at.isoformat() if s.uploaded_at else None,
        "status":              s.status,
        "modality":            s.modality,
        "body_part":           s.body_part,
        "description":         s.description,
        "clinical_indication": s.clinical_indication,
        "study_date":          s.study_date.isoformat() if s.study_date else None,
        "pixel_shape":         s.pixel_shape,
        "study_uid":           s.study_uid,
        "thumbnail_b64":       _b64(s.thumbnail_path),
        "image_b64":           _b64(s.file_path) if full else None,
    }


# ---------------------------------------------------------------------------
# endpoints
# ---------------------------------------------------------------------------

class OrderRequest(BaseModel):
    patient_id:          str
    modality:            str = "XR"
    body_part:           str = ""
    clinical_indication: Optional[str] = None
    appointment_id:      Optional[str] = None


@router.post("/order", status_code=201)
def order_imaging(
    body: OrderRequest,
    db:   Session     = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    """Doctor creates a PENDING imaging order (no file yet)."""
    study = DicomStudy(
        study_id            = uuid.uuid4(),
        patient_id          = uuid.UUID(body.patient_id),
        uploaded_by         = None,
        ordered_by_doctor   = uuid.UUID(user.user_id),
        modality            = body.modality.upper(),
        body_part           = body.body_part,
        clinical_indication = body.clinical_indication,
        appointment_id      = uuid.UUID(body.appointment_id) if body.appointment_id else None,
        status              = "PENDING",
        study_uid           = str(uuid.uuid4()),
    )
    db.add(study)
    db.commit()
    db.refresh(study)
    return _study_dict(study, db)


@router.get("/pending")
def pending_imaging(
    db:   Session     = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    """PENDING imaging orders — for the lab/radiology queue."""
    rows = db.scalars(
        select(DicomStudy)
        .where(DicomStudy.status == "PENDING")
        .order_by(DicomStudy.uploaded_at.asc())
    ).all()
    return [_study_dict(s, db) for s in rows]


@router.post("/study/{study_id}/fulfill")
async def fulfill_imaging(
    study_id:        str,
    professional_id: str        = Form(...),
    file:            UploadFile = File(...),
    db:              Session    = Depends(get_db),
    user:            CurrentUser = Depends(get_current_user),
):
    """Lab tech uploads the scan to complete a PENDING order."""
    s = db.scalar(select(DicomStudy).where(DicomStudy.study_id == uuid.UUID(study_id)))
    if not s:
        raise HTTPException(404, "Study not found")
    if s.status == "COMPLETED":
        raise HTTPException(400, "Study already completed")

    raw = await file.read()
    sdir = os.path.join(UPLOAD_DIR, study_id)
    img_path, thumb_path, shape = _save_image(raw, (file.filename or "").lower(), sdir)

    s.uploaded_by    = uuid.UUID(professional_id)
    s.file_path      = img_path
    s.thumbnail_path = thumb_path
    s.pixel_shape    = shape
    s.study_date     = datetime.now(timezone.utc)
    s.status         = "COMPLETED"
    db.commit(); db.refresh(s)
    return _study_dict(s, db)


@router.post("/upload", status_code=201)
async def upload_study(
    patient_id:      str        = Form(...),
    professional_id: str        = Form(...),
    modality:        str        = Form("XR"),
    body_part:       str        = Form(""),
    description:     str        = Form(""),
    file:            UploadFile = File(...),
    db:              Session    = Depends(get_db),
    user:            CurrentUser = Depends(get_current_user),
):
    """Direct upload without a prior order (doctor / admin)."""
    raw  = await file.read()
    sid  = uuid.uuid4()
    sdir = os.path.join(UPLOAD_DIR, str(sid))
    img_path, thumb_path, shape = _save_image(raw, (file.filename or "").lower(), sdir)

    study = DicomStudy(
        study_id       = sid,
        patient_id     = uuid.UUID(patient_id),
        uploaded_by    = uuid.UUID(professional_id),
        modality       = modality.upper(),
        body_part      = body_part,
        description    = description,
        study_date     = datetime.now(timezone.utc),
        file_path      = img_path,
        thumbnail_path = thumb_path,
        pixel_shape    = shape,
        study_uid      = str(uuid.uuid4()),
        status         = "COMPLETED",
    )
    db.add(study); db.commit(); db.refresh(study)
    return _study_dict(study, db)


@router.get("/patient/{patient_id}")
def list_studies(
    patient_id: str,
    db:   Session     = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    rows = db.scalars(
        select(DicomStudy)
        .where(DicomStudy.patient_id == uuid.UUID(patient_id))
        .order_by(DicomStudy.uploaded_at.desc())
    ).all()
    return [_study_dict(s, db) for s in rows]


@router.get("/study/{study_id}")
def get_study(
    study_id: str,
    db:   Session     = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    s = db.scalar(select(DicomStudy).where(DicomStudy.study_id == uuid.UUID(study_id)))
    if not s:
        raise HTTPException(404, "Study not found")
    return _study_dict(s, db, full=True)


@router.get("/all")
def list_all_studies(
    limit: int         = 50,
    db:    Session     = Depends(get_db),
    user:  CurrentUser = Depends(get_current_user),
):
    rows = db.scalars(
        select(DicomStudy).order_by(DicomStudy.uploaded_at.desc()).limit(limit)
    ).all()
    return [_study_dict(s, db) for s in rows]

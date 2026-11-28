"""Time-series vital signs endpoints."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import CurrentUser, get_current_user
from app.models import VitalSign

router = APIRouter(prefix="/vitals", tags=["vitals"])


class VitalCreate(BaseModel):
    patient_id: str
    recorded_by: str
    recorded_at: Optional[datetime] = None
    heart_rate: Optional[float] = None
    systolic_bp: Optional[float] = None
    diastolic_bp: Optional[float] = None
    temperature: Optional[float] = None
    spo2: Optional[float] = None
    respiratory_rate: Optional[float] = None
    weight_kg: Optional[float] = None
    height_cm: Optional[float] = None
    notes: Optional[str] = None


def _serialize(v: VitalSign) -> dict:
    def _f(x):
        return float(x) if x is not None else None

    return {
        "vital_id": str(v.vital_id),
        "patient_id": str(v.patient_id),
        "recorded_by": str(v.recorded_by),
        "recorded_at": v.recorded_at.isoformat() if v.recorded_at else None,
        "heart_rate": _f(v.heart_rate),
        "systolic_bp": _f(v.systolic_bp),
        "diastolic_bp": _f(v.diastolic_bp),
        "temperature": _f(v.temperature),
        "spo2": _f(v.spo2),
        "respiratory_rate": _f(v.respiratory_rate),
        "weight_kg": _f(v.weight_kg),
        "height_cm": _f(v.height_cm),
        "notes": v.notes,
    }


@router.post("/")
def record_vitals(
    data: VitalCreate,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    payload = data.model_dump()
    payload["patient_id"] = uuid.UUID(payload["patient_id"])
    payload["recorded_by"] = uuid.UUID(payload["recorded_by"])
    if payload.get("recorded_at") is None:
        payload["recorded_at"] = datetime.now(timezone.utc)
    v = VitalSign(vital_id=uuid.uuid4(), **payload)
    db.add(v)
    db.commit()
    db.refresh(v)
    return _serialize(v)


@router.get("/{patient_id}")
def get_vitals(
    patient_id: str,
    limit: int = 50,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    rows = db.scalars(
        select(VitalSign)
        .where(VitalSign.patient_id == uuid.UUID(patient_id))
        .order_by(VitalSign.recorded_at.asc())
        .limit(limit)
    ).all()
    return [_serialize(r) for r in rows]


@router.get("/{patient_id}/latest")
def get_latest_vitals(
    patient_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    v = db.scalar(
        select(VitalSign)
        .where(VitalSign.patient_id == uuid.UUID(patient_id))
        .order_by(VitalSign.recorded_at.desc())
        .limit(1)
    )
    if not v:
        raise HTTPException(status_code=404, detail="No vitals recorded")
    return _serialize(v)

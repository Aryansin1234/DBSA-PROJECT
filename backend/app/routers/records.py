"""Clinical Record (SOAP) routes with optimistic-locking version control."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select, text
from sqlalchemy.exc import DatabaseError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user, require_role
from app.models import ClinicalRecord
from app.schemas import ClinicalRecordIn, ClinicalRecordOut

router = APIRouter(prefix="/records", tags=["clinical-records"])


class CompleteEncounterIn(BaseModel):
    appointment_id: uuid.UUID
    subjective: str | None = None
    objective: str | None = None
    assessment: str | None = None
    plan: str | None = None
    icd10_code: str | None = None
    severity: str = "MILD"
    dx_notes: str | None = None
    medicine_id: uuid.UUID | None = None
    dosage: str | None = None
    frequency: str | None = None
    duration_days: int = 1


class CompleteEncounterOut(BaseModel):
    appointment_id: uuid.UUID
    message: str


@router.get("/{appointment_id}", response_model=ClinicalRecordOut | None)
def get_record(
    appointment_id: uuid.UUID, db: Session = Depends(get_db), _=Depends(get_current_user)
):
    """Return the SOAP record for an appointment (or null if none yet)."""
    rec = db.execute(
        select(ClinicalRecord).where(ClinicalRecord.appointment_id == appointment_id)
    ).scalar_one_or_none()
    return rec


@router.post("", response_model=ClinicalRecordOut)
def upsert_record(
    body: ClinicalRecordIn,
    db: Session = Depends(get_db),
    _=Depends(require_role("DOCTOR", "ADMIN")),
):
    """Create or update the SOAP note for an appointment.

    Uses **optimistic locking**: on update the client must send the `version`
    it last read; a mismatch means someone else edited it first → 409.
    """
    rec = db.execute(
        select(ClinicalRecord).where(ClinicalRecord.appointment_id == body.appointment_id)
    ).scalar_one_or_none()

    if rec is None:
        rec = ClinicalRecord(
            appointment_id=body.appointment_id,
            subjective=body.subjective,
            objective=body.objective,
            assessment=body.assessment,
            plan=body.plan,
            version=1,
        )
        db.add(rec)
    else:
        if body.version is not None and body.version != rec.version:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"Record was modified by someone else (your v{body.version}, "
                f"current v{rec.version}). Reload and try again.",
            )
        rec.subjective = body.subjective
        rec.objective = body.objective
        rec.assessment = body.assessment
        rec.plan = body.plan
        rec.version += 1

    db.commit()
    db.refresh(rec)
    return rec


@router.post("/complete", response_model=CompleteEncounterOut)
def complete_encounter(
    body: CompleteEncounterIn,
    db: Session = Depends(get_db),
    _=Depends(require_role("DOCTOR", "ADMIN")),
):
    """Call sp_complete_encounter — atomically finalises a clinical encounter.

    Locks the appointment, upserts the SOAP record, optionally adds a
    diagnosis and/or prescription, then marks the appointment COMPLETED.
    All six steps share one database transaction.
    """
    try:
        db.execute(
            text("""
                CALL sp_complete_encounter(
                    :appt_id, :subj, :obj, :assessment, :plan,
                    :icd10, :severity, :dx_notes,
                    :med_id, :dosage, :freq, :days
                )
            """),
            {
                "appt_id":    str(body.appointment_id),
                "subj":       body.subjective,
                "obj":        body.objective,
                "assessment": body.assessment,
                "plan":       body.plan,
                "icd10":      body.icd10_code,
                "severity":   body.severity,
                "dx_notes":   body.dx_notes,
                "med_id":     str(body.medicine_id) if body.medicine_id else None,
                "dosage":     body.dosage,
                "freq":       body.frequency,
                "days":       body.duration_days,
            },
        )
        db.commit()
    except DatabaseError as exc:
        db.rollback()
        msg = str(exc.orig) if exc.orig else str(exc)
        if "ENCOUNTER_NOT_FOUND" in msg:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found") from exc
        if "ENCOUNTER_STATUS_INVALID" in msg:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                                "Appointment must be IN_PROGRESS to complete") from exc
        if "ICD10_NOT_FOUND" in msg:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"ICD-10 code not found: {body.icd10_code}") from exc
        if "OUT_OF_STOCK" in msg:
            raise HTTPException(status.HTTP_409_CONFLICT, "Medicine out of stock") from exc
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Encounter completion failed") from exc

    return CompleteEncounterOut(
        appointment_id=body.appointment_id,
        message="Encounter completed successfully",
    )

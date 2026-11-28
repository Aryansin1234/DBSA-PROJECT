"""AI-powered clinical summary — smart template engine using real patient data.
Route: GET /api/ai-summary/{patient_id}
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import CurrentUser, get_current_user
from app.models import (
    Appointment,
    Diagnosis,
    DiagnosisCode,
    LabInvestigation,
    LabResult,
    LabTest,
    Patient,
    Person,
    VitalSign,
)

router = APIRouter(prefix="/ai-summary", tags=["ai-summary"])


# ---------------------------------------------------------------------------
# Clinical interpretation helpers
# ---------------------------------------------------------------------------

def _bp_flag(sys: Optional[float], dia: Optional[float]) -> str:
    if sys is None or dia is None:
        return "unknown"
    sys, dia = float(sys), float(dia)
    if sys >= 180 or dia >= 120:
        return "hypertensive_crisis"
    if sys >= 140 or dia >= 90:
        return "stage2_hypertension"
    if sys >= 130 or dia >= 80:
        return "stage1_hypertension"
    if sys >= 120:
        return "elevated"
    return "normal"


def _hr_flag(hr: Optional[float]) -> str:
    if hr is None:
        return "unknown"
    hr = float(hr)
    if hr < 50:
        return "bradycardia"
    if hr > 100:
        return "tachycardia"
    return "normal"


def _spo2_flag(spo2: Optional[float]) -> str:
    if spo2 is None:
        return "unknown"
    spo2 = float(spo2)
    if spo2 < 90:
        return "critical_hypoxia"
    if spo2 < 94:
        return "hypoxia"
    return "normal"


def _temp_flag(temp: Optional[float]) -> str:
    if temp is None:
        return "unknown"
    temp = float(temp)
    if temp >= 39.5:
        return "high_fever"
    if temp >= 38.0:
        return "fever"
    if temp < 36.0:
        return "hypothermia"
    return "normal"


def _bmi(w: Optional[float], h: Optional[float]) -> Optional[float]:
    if not w or not h or float(h) == 0:
        return None
    return round(float(w) / (float(h) / 100) ** 2, 1)


_HIGH_RISK = {"I10", "E11", "E10", "I25", "I50", "J44", "N18"}
_SEV_SCORE = {"MILD": 8, "MODERATE": 15, "SEVERE": 22, "CRITICAL": 30}


def _age(dob) -> int:
    if not dob:
        return 0
    return (datetime.now(timezone.utc).date() - dob).days // 365


def _risk_base(icd: Optional[str]) -> int:
    if not icd:
        return 0
    return 10 if any(icd.startswith(h) for h in _HIGH_RISK) else 5


def _build_recommendations(
    diagnoses: list[dict],
    latest: Optional[VitalSign],
    lab_flags: list[dict],
    age: int,
) -> list[str]:
    recs: list[str] = []

    if latest:
        flag = _bp_flag(latest.systolic_bp, latest.diastolic_bp)
        if flag in ("stage1_hypertension", "stage2_hypertension", "hypertensive_crisis"):
            recs.append("Review antihypertensive therapy — BP consistently above target")
        if _hr_flag(latest.heart_rate) == "tachycardia":
            recs.append("Investigate persistent tachycardia — consider 12-lead ECG")
        if _spo2_flag(latest.spo2) != "normal":
            recs.append("Assess respiratory function — SpO₂ below normal range")
        bmi = _bmi(latest.weight_kg, latest.height_cm)
        if bmi and bmi >= 30:
            recs.append("Refer to dietitian for structured weight-management programme")

    dx_codes = {d["icd10_code"] for d in diagnoses}
    for d in diagnoses:
        if d["severity"] in ("SEVERE", "CRITICAL"):
            recs.append(f"Urgent specialist review: {d['description']}")

    for lab in lab_flags:
        if lab["flag"] == "CRITICAL":
            recs.append(f"⚠ Urgent action required — {lab['test']} is CRITICAL")
        elif lab["flag"] in ("HIGH", "LOW"):
            recs.append(f"Follow-up {lab['test']} in 4–6 weeks")

    if any(c.startswith("E11") or c.startswith("E10") for c in dx_codes):
        recs.append("Order HbA1c if not done in last 3 months; reinforce diabetes self-management")
    if any(c.startswith("I10") for c in dx_codes):
        recs.append("Consider 24-hour ambulatory BP monitoring")

    if not recs:
        recs.append("Continue current management plan; routine follow-up in 6 months")

    return recs[:6]


# ---------------------------------------------------------------------------
# Main endpoint
# ---------------------------------------------------------------------------

@router.get("/{patient_id}")
def patient_summary(
    patient_id: str,
    db: Session = Depends(get_db),
    user: CurrentUser = Depends(get_current_user),
):
    pid = uuid.UUID(patient_id)
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=90)

    patient = db.scalar(select(Patient).where(Patient.patient_id == pid))
    if not patient:
        raise HTTPException(404, "Patient not found")
    person = db.scalar(select(Person).where(Person.person_id == pid))
    if not person:
        raise HTTPException(404, "Person record not found")

    age = _age(person.date_of_birth)
    name = f"{person.first_name} {person.last_name}"

    # Diagnoses via appointments
    dx_rows = db.execute(
        select(Diagnosis, DiagnosisCode, Appointment)
        .join(DiagnosisCode, DiagnosisCode.icd10_code == Diagnosis.icd10_code)
        .join(Appointment, Appointment.appointment_id == Diagnosis.appointment_id)
        .where(Appointment.patient_id == pid)
        .order_by(Appointment.start_time.desc())
    ).all()

    diagnoses = [
        {
            "icd10_code": d.icd10_code,
            "description": dc.description,
            "severity": d.severity.value,
            "appointment_date": a.start_time.isoformat(),
            "notes": d.notes,
        }
        for d, dc, a in dx_rows
    ]

    # Lab results (last 90 days)
    lab_rows = db.execute(
        select(LabResult, LabInvestigation)
        .join(LabInvestigation, LabInvestigation.investigation_id == LabResult.investigation_id)
        .join(Appointment, Appointment.appointment_id == LabInvestigation.appointment_id)
        .where(Appointment.patient_id == pid, LabResult.recorded_at >= cutoff)
        .order_by(LabResult.recorded_at.desc())
    ).all()

    lab_summary = []
    for lr, li in lab_rows[:8]:
        test = db.scalar(select(LabTest).where(LabTest.test_id == li.test_id))
        lab_summary.append({
            "test": test.name if test else "Unknown",
            "value": float(lr.value) if lr.value is not None else None,
            "unit": test.unit if test else None,
            "flag": lr.flag.value,
            "recorded_at": lr.recorded_at.isoformat(),
        })

    # Latest vitals
    latest_v = db.scalar(
        select(VitalSign)
        .where(VitalSign.patient_id == pid)
        .order_by(VitalSign.recorded_at.desc())
        .limit(1)
    )

    # Risk score
    risk = max(0, (age - 40) // 5) if age > 40 else 0
    for d in diagnoses:
        risk += _SEV_SCORE.get(d["severity"], 8) + _risk_base(d["icd10_code"])
    for lab in lab_summary:
        if lab["flag"] == "CRITICAL":
            risk += 15
        elif lab["flag"] in ("HIGH", "LOW"):
            risk += 7
    if latest_v:
        flag = _bp_flag(latest_v.systolic_bp, latest_v.diastolic_bp)
        if flag == "hypertensive_crisis":
            risk += 25
        elif flag in ("stage1_hypertension", "stage2_hypertension"):
            risk += 10
        if _spo2_flag(latest_v.spo2) == "critical_hypoxia":
            risk += 20
        bmi = _bmi(latest_v.weight_kg, latest_v.height_cm)
        if bmi and bmi >= 30:
            risk += 10
    risk = min(risk, 100)

    if risk <= 25:
        risk_level = "Low"
    elif risk <= 55:
        risk_level = "Moderate"
    elif risk <= 75:
        risk_level = "High"
    else:
        risk_level = "Critical"

    # Narrative
    gender_str = person.gender.value.lower() if person.gender else "patient"
    lines = [
        f"{name} is a {age}-year-old {gender_str} patient"
        + (f" with blood group {patient.blood_group.value}" if patient.blood_group else "")
        + ".",
    ]
    if diagnoses:
        dx_names = ", ".join(d["description"] for d in diagnoses[:3])
        lines.append(
            f"Clinical history includes {dx_names}"
            + (f" and {len(diagnoses) - 3} additional conditions." if len(diagnoses) > 3 else ".")
        )
    else:
        lines.append("No diagnosis history on record.")

    crit_labs = [l for l in lab_summary if l["flag"] == "CRITICAL"]
    abn_labs = [l for l in lab_summary if l["flag"] in ("HIGH", "LOW")]
    if crit_labs:
        lines.append(f"CRITICAL lab findings: {', '.join(l['test'] for l in crit_labs)}.")
    elif abn_labs:
        lines.append(f"Recent abnormal lab results: {', '.join(l['test'] for l in abn_labs[:3])}.")

    if latest_v:
        vitals_notes = []
        bpf = _bp_flag(latest_v.systolic_bp, latest_v.diastolic_bp)
        if bpf not in ("normal", "unknown"):
            vitals_notes.append(bpf.replace("_", " "))
        hrf = _hr_flag(latest_v.heart_rate)
        if hrf not in ("normal", "unknown"):
            vitals_notes.append(hrf)
        if vitals_notes:
            lines.append(f"Vital signs indicate {', '.join(vitals_notes)}.")
        else:
            lines.append("Vital signs within acceptable limits.")

    # Vitals summary dict
    vitals_out = None
    if latest_v:
        vitals_out = {
            "recorded_at": latest_v.recorded_at.isoformat(),
            "heart_rate": float(latest_v.heart_rate) if latest_v.heart_rate else None,
            "heart_rate_flag": _hr_flag(latest_v.heart_rate),
            "systolic_bp": float(latest_v.systolic_bp) if latest_v.systolic_bp else None,
            "diastolic_bp": float(latest_v.diastolic_bp) if latest_v.diastolic_bp else None,
            "bp_flag": _bp_flag(latest_v.systolic_bp, latest_v.diastolic_bp),
            "temperature": float(latest_v.temperature) if latest_v.temperature else None,
            "temp_flag": _temp_flag(latest_v.temperature),
            "spo2": float(latest_v.spo2) if latest_v.spo2 else None,
            "spo2_flag": _spo2_flag(latest_v.spo2),
            "respiratory_rate": float(latest_v.respiratory_rate) if latest_v.respiratory_rate else None,
            "weight_kg": float(latest_v.weight_kg) if latest_v.weight_kg else None,
            "height_cm": float(latest_v.height_cm) if latest_v.height_cm else None,
            "bmi": _bmi(latest_v.weight_kg, latest_v.height_cm),
        }

    recs = _build_recommendations(diagnoses, latest_v, lab_summary, age)

    return {
        "patient_id": patient_id,
        "patient_name": name,
        "age": age,
        "gender": person.gender.value if person.gender else None,
        "blood_group": patient.blood_group.value if patient.blood_group else None,
        "mrn": patient.mrn,
        "summary": " ".join(lines),
        "risk_score": risk,
        "risk_level": risk_level,
        "diagnoses": diagnoses,
        "lab_summary": lab_summary,
        "vitals_summary": vitals_out,
        "recommendations": recs,
        "last_updated": now.isoformat(),
    }

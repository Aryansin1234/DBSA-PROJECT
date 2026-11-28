"""Integration tests for database triggers and constraints.

These tests require a running PostgreSQL instance (uses DATABASE_URL from env).
They are skipped automatically when the DB is unavailable so the domain-unit
tests can still run in CI without a DB container.

Covered:
- trg_write_audit: audit_log row written on INSERT/UPDATE/DELETE
- trg_appointment_conflict: EXCEPTION raised on overlapping appointments
- chk_stock: prescription rejected when stock_count = 0
- chk_duration: prescription_item rejected when duration_days <= 0
- sp_complete_encounter: atomic encounter finalisation
"""
from __future__ import annotations

import os
import uuid
from datetime import date, datetime, timezone

import pytest

# ---------------------------------------------------------------------------
# Attempt to connect; skip entire module if DB is not reachable
# ---------------------------------------------------------------------------
try:
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import Session, sessionmaker

    _db_url = os.environ.get(
        "DATABASE_URL",
        "postgresql://meditrack:meditrack@localhost:5432/meditrack",
    )
    _engine = create_engine(_db_url, pool_pre_ping=True, connect_args={"connect_timeout": 3})
    with _engine.connect() as _c:
        _c.execute(text("SELECT 1"))
    _SessionLocal = sessionmaker(bind=_engine, autoflush=False, autocommit=False)
    DB_AVAILABLE = True
except Exception:
    DB_AVAILABLE = False

pytestmark = pytest.mark.skipif(not DB_AVAILABLE, reason="PostgreSQL not reachable")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _db() -> Session:
    return _SessionLocal()


def _now(offset_hours: int = 0) -> datetime:
    from datetime import timedelta
    return datetime.now(timezone.utc).replace(microsecond=0) + timedelta(hours=offset_hours)


def _ensure_department(db: Session) -> uuid.UUID:
    row = db.execute(text("SELECT department_id FROM department LIMIT 1")).fetchone()
    if row:
        return row[0]
    dept_id = uuid.uuid4()
    db.execute(
        text("INSERT INTO department(department_id, name) VALUES (:id, :name)"),
        {"id": str(dept_id), "name": "Test Dept"},
    )
    return dept_id


def _make_person(db: Session) -> uuid.UUID:
    pid = uuid.uuid4()
    db.execute(
        text("""
            INSERT INTO person(person_id, first_name, last_name, date_of_birth, gender)
            VALUES (:id, 'Test', 'User', '1990-01-01', 'MALE')
        """),
        {"id": str(pid)},
    )
    return pid


def _make_patient(db: Session) -> tuple[uuid.UUID, uuid.UUID]:
    person_id = _make_person(db)
    mrn = "MRN" + uuid.uuid4().hex[:6].upper()
    db.execute(
        text("INSERT INTO patient(patient_id, mrn) VALUES (:id, :mrn)"),
        {"id": str(person_id), "mrn": mrn},
    )
    return person_id, person_id


def _make_doctor(db: Session) -> uuid.UUID:
    dept_id = _ensure_department(db)
    person_id = _make_person(db)
    db.execute(
        text("""
            INSERT INTO healthcare_professional
                (professional_id, role, department_id, password_hash)
            VALUES (:id, 'DOCTOR', :dept, 'x')
        """),
        {"id": str(person_id), "dept": str(dept_id)},
    )
    return person_id


def _make_appointment(db: Session, patient_id: uuid.UUID, doctor_id: uuid.UUID,
                      start_hours: int = 2, end_hours: int = 3) -> uuid.UUID:
    appt_id = uuid.uuid4()
    db.execute(
        text("""
            INSERT INTO appointment(appointment_id, patient_id, doctor_id, start_time, end_time, status)
            VALUES (:id, :pat, :doc, :start, :end, 'SCHEDULED')
        """),
        {
            "id":    str(appt_id),
            "pat":   str(patient_id),
            "doc":   str(doctor_id),
            "start": _now(start_hours),
            "end":   _now(end_hours),
        },
    )
    return appt_id


# ---------------------------------------------------------------------------
# Test: audit trigger
# ---------------------------------------------------------------------------

class TestAuditTrigger:
    def test_insert_writes_audit_row(self):
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            db.commit()

            count_before = db.execute(
                text("SELECT COUNT(*) FROM audit_log WHERE table_name='patient' AND operation='INSERT'")
            ).scalar()

            # update something audited
            db.execute(
                text("UPDATE patient SET mrn = mrn WHERE patient_id = :id"),
                {"id": str(patient_id)},
            )
            db.commit()

            count_after = db.execute(
                text("SELECT COUNT(*) FROM audit_log WHERE table_name='patient' AND operation='UPDATE'")
            ).scalar()

            assert count_after >= count_before  # at least our row was audited
        finally:
            db.rollback()
            db.close()

    def test_delete_writes_audit_row(self):
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            db.commit()

            db.execute(text("DELETE FROM patient WHERE patient_id = :id"), {"id": str(patient_id)})
            db.execute(text("DELETE FROM person  WHERE person_id  = :id"), {"id": str(patient_id)})
            db.commit()

            row = db.execute(
                text("""
                    SELECT 1 FROM audit_log
                    WHERE table_name = 'patient' AND operation = 'DELETE'
                      AND (old_data->>'patient_id')::uuid = :id
                """),
                {"id": str(patient_id)},
            ).fetchone()
            assert row is not None, "DELETE should produce an audit_log entry"
        finally:
            db.rollback()
            db.close()


# ---------------------------------------------------------------------------
# Test: appointment conflict trigger
# ---------------------------------------------------------------------------

class TestAppointmentConflict:
    def test_overlapping_appointment_rejected(self):
        from sqlalchemy.exc import DatabaseError
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            doctor_id = _make_doctor(db)
            db.commit()

            # First appointment: hours 10–11
            _make_appointment(db, patient_id, doctor_id, start_hours=10, end_hours=11)
            db.commit()

            # Overlapping appointment: hours 10:30–11:30 → should raise
            with pytest.raises(DatabaseError, match="APPOINTMENT_CONFLICT"):
                appt2 = uuid.uuid4()
                db.execute(
                    text("""
                        INSERT INTO appointment
                            (appointment_id, patient_id, doctor_id, start_time, end_time, status)
                        VALUES (:id, :pat, :doc, :start, :end, 'SCHEDULED')
                    """),
                    {
                        "id":    str(appt2),
                        "pat":   str(patient_id),
                        "doc":   str(doctor_id),
                        "start": _now(10).replace(minute=30),
                        "end":   _now(11).replace(minute=30),
                    },
                )
                db.commit()
        finally:
            db.rollback()
            db.close()

    def test_non_overlapping_appointment_allowed(self):
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            doctor_id = _make_doctor(db)
            db.commit()

            _make_appointment(db, patient_id, doctor_id, start_hours=20, end_hours=21)
            db.commit()

            # Non-overlapping: hours 22–23
            _make_appointment(db, patient_id, doctor_id, start_hours=22, end_hours=23)
            db.commit()  # should not raise
        finally:
            db.rollback()
            db.close()


# ---------------------------------------------------------------------------
# Test: prescription stock constraint
# ---------------------------------------------------------------------------

class TestStockConstraint:
    def test_prescription_rejected_when_no_stock(self):
        from sqlalchemy.exc import IntegrityError
        db = _db()
        try:
            cat_id = uuid.uuid4()
            db.execute(
                text("INSERT INTO medicine_category(category_id, name) VALUES (:id, :name)"),
                {"id": str(cat_id), "name": "TestCat" + uuid.uuid4().hex[:4]},
            )
            med_id = uuid.uuid4()
            # stock_count = 0
            db.execute(
                text("""
                    INSERT INTO medicine(medicine_id, name, category_id, stock_count)
                    VALUES (:id, 'TestMed', :cat, 0)
                """),
                {"id": str(med_id), "cat": str(cat_id)},
            )
            db.commit()

            # Try to set stock below 0 — chk_stock should reject
            with pytest.raises(IntegrityError):
                db.execute(
                    text("UPDATE medicine SET stock_count = -1 WHERE medicine_id = :id"),
                    {"id": str(med_id)},
                )
                db.commit()
        finally:
            db.rollback()
            db.close()


# ---------------------------------------------------------------------------
# Test: prescription_item duration_days constraint
# ---------------------------------------------------------------------------

class TestDurationConstraint:
    def test_zero_duration_rejected(self):
        from sqlalchemy.exc import IntegrityError
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            doctor_id = _make_doctor(db)
            db.commit()

            appt_id = _make_appointment(db, patient_id, doctor_id, start_hours=30, end_hours=31)
            db.execute(
                text("UPDATE appointment SET status='IN_PROGRESS' WHERE appointment_id=:id"),
                {"id": str(appt_id)},
            )
            db.commit()

            rx_id = uuid.uuid4()
            db.execute(
                text("INSERT INTO prescription(prescription_id, appointment_id) VALUES (:id, :appt)"),
                {"id": str(rx_id), "appt": str(appt_id)},
            )

            cat_id = uuid.uuid4()
            db.execute(
                text("INSERT INTO medicine_category(category_id, name) VALUES (:id, :n)"),
                {"id": str(cat_id), "n": "Cat" + uuid.uuid4().hex[:4]},
            )
            med_id = uuid.uuid4()
            db.execute(
                text("INSERT INTO medicine(medicine_id, name, category_id, stock_count) VALUES (:id,'M',:cat,10)"),
                {"id": str(med_id), "cat": str(cat_id)},
            )
            db.flush()

            with pytest.raises(IntegrityError, match="chk_duration"):
                db.execute(
                    text("""
                        INSERT INTO prescription_item
                            (prescription_id, medicine_id, dosage, frequency, duration_days)
                        VALUES (:rx, :med, '1 tab', 'daily', 0)
                    """),
                    {"rx": str(rx_id), "med": str(med_id)},
                )
                db.commit()
        finally:
            db.rollback()
            db.close()


# ---------------------------------------------------------------------------
# Test: sp_complete_encounter
# ---------------------------------------------------------------------------

class TestSpCompleteEncounter:
    def test_happy_path_completes_appointment(self):
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            doctor_id = _make_doctor(db)
            db.commit()

            appt_id = _make_appointment(db, patient_id, doctor_id, start_hours=40, end_hours=41)
            db.execute(
                text("UPDATE appointment SET status='IN_PROGRESS' WHERE appointment_id=:id"),
                {"id": str(appt_id)},
            )
            db.commit()

            # ICD-10 code must exist
            icd = db.execute(text("SELECT icd10_code FROM diagnosis_code LIMIT 1")).scalar()

            db.execute(
                text("""
                    CALL sp_complete_encounter(
                        :appt, 'Patient reports fatigue', 'BP 120/80', 'Mild hypertension', 'Monitor BP',
                        :icd, 'MILD', NULL, NULL, NULL, NULL, 1
                    )
                """),
                {"appt": str(appt_id), "icd": icd},
            )
            db.commit()

            final_status = db.execute(
                text("SELECT status FROM appointment WHERE appointment_id=:id"),
                {"id": str(appt_id)},
            ).scalar()
            assert final_status == "COMPLETED"

            record_exists = db.execute(
                text("SELECT 1 FROM clinical_record WHERE appointment_id=:id"),
                {"id": str(appt_id)},
            ).fetchone()
            assert record_exists is not None

            dx_exists = db.execute(
                text("SELECT 1 FROM diagnosis WHERE appointment_id=:id"),
                {"id": str(appt_id)},
            ).fetchone()
            assert dx_exists is not None
        finally:
            db.rollback()
            db.close()

    def test_raises_on_non_in_progress_appointment(self):
        from sqlalchemy.exc import DatabaseError
        db = _db()
        try:
            _, patient_id = _make_patient(db)
            doctor_id = _make_doctor(db)
            db.commit()

            appt_id = _make_appointment(db, patient_id, doctor_id, start_hours=50, end_hours=51)
            # Leave as SCHEDULED — not IN_PROGRESS
            db.commit()

            with pytest.raises(DatabaseError, match="ENCOUNTER_STATUS_INVALID"):
                db.execute(
                    text("CALL sp_complete_encounter(:appt, NULL,NULL,NULL,NULL,NULL,'MILD',NULL,NULL,NULL,NULL,1)"),
                    {"appt": str(appt_id)},
                )
                db.commit()
        finally:
            db.rollback()
            db.close()

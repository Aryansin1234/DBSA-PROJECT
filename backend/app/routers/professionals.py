"""Healthcare professional routes — list, create, update (ADMIN only for writes)."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import CurrentUser, get_current_user, require_role
from app.core.security import hash_password
from app.models import Department, Gender, HealthcareProfessional, Person, ProfessionalRole
from app.schemas import DoctorOut

router = APIRouter(prefix="/professionals", tags=["professionals"])

_admin_or_self = Depends(get_current_user)
_admin         = Depends(require_role("ADMIN"))


class StaffCreate(BaseModel):
    first_name:      str
    last_name:       str
    email:           EmailStr
    password:        str
    role:            str           # DOCTOR | NURSE | LAB_TECHNICIAN | RECEPTIONIST | ADMIN
    gender:          str = "OTHER" # MALE | FEMALE | OTHER
    phone:           str | None = None
    department_name: str | None = None  # e.g. "Cardiology"
    license_number:  str | None = None


class StaffUpdate(BaseModel):
    first_name:      str | None = None
    last_name:       str | None = None
    phone:           str | None = None
    department_name: str | None = None
    license_number:  str | None = None
    role:            str | None = None


def _to_out(prof: HealthcareProfessional, person: Person, dept: Department | None) -> DoctorOut:
    return DoctorOut(
        professional_id = prof.professional_id,
        first_name      = person.first_name,
        last_name       = person.last_name,
        role            = prof.role.value,
        department      = dept.name if dept else None,
    )


@router.get("", response_model=list[DoctorOut])
def list_professionals(
    role: str | None = Query(None, description="Filter by role, e.g. DOCTOR"),
    db:   Session    = Depends(get_db),
    _=    _admin_or_self,
):
    stmt = (
        select(HealthcareProfessional, Person, Department)
        .join(Person,       Person.person_id       == HealthcareProfessional.professional_id)
        .outerjoin(Department, Department.department_id == HealthcareProfessional.department_id)
    )
    if role:
        stmt = stmt.where(HealthcareProfessional.role == ProfessionalRole(role))
    stmt = stmt.order_by(Person.first_name)
    return [_to_out(p, per, d) for p, per, d in db.execute(stmt).all()]


@router.post("", status_code=201)
def create_staff(
    body: StaffCreate,
    db:   Session = Depends(get_db),
    _=    _admin,
):
    """Admin creates a new doctor, nurse, lab tech or receptionist."""
    existing = db.scalar(select(Person).where(Person.email == body.email))
    if existing:
        raise HTTPException(400, f"Email {body.email} already registered")

    # Resolve or create department
    dept_id = None
    if body.department_name:
        dept = db.scalar(select(Department).where(Department.name == body.department_name))
        if not dept:
            dept = Department(department_id=uuid.uuid4(), name=body.department_name)
            db.add(dept); db.flush()
        dept_id = dept.department_id

    pid = uuid.uuid4()
    person = Person(
        person_id     = pid,
        first_name    = body.first_name,
        last_name     = body.last_name,
        date_of_birth = __import__("datetime").date(1980, 1, 1),  # placeholder
        gender        = Gender(body.gender.upper()),
        email         = body.email,
        phone         = body.phone,
    )
    prof = HealthcareProfessional(
        professional_id = pid,
        role            = ProfessionalRole(body.role.upper()),
        department_id   = dept_id,
        license_number  = body.license_number,
        password_hash   = hash_password(body.password),
    )
    db.add(person); db.add(prof); db.commit()
    dept_obj = db.scalar(select(Department).where(Department.department_id == dept_id)) if dept_id else None
    return _to_out(prof, person, dept_obj)


@router.get("/departments")
def list_departments(db: Session = Depends(get_db), _=_admin_or_self):
    """Return all department names (for dropdowns)."""
    rows = db.scalars(select(Department).order_by(Department.name)).all()
    return [{"department_id": str(d.department_id), "name": d.name} for d in rows]


@router.get("/{professional_id}")
def get_professional(
    professional_id: str,
    db:  Session     = Depends(get_db),
    _=   _admin_or_self,
):
    stmt = (
        select(HealthcareProfessional, Person, Department)
        .join(Person, Person.person_id == HealthcareProfessional.professional_id)
        .outerjoin(Department, Department.department_id == HealthcareProfessional.department_id)
        .where(HealthcareProfessional.professional_id == uuid.UUID(professional_id))
    )
    row = db.execute(stmt).first()
    if not row:
        raise HTTPException(404, "Professional not found")
    prof, person, dept = row
    return {
        **vars(_to_out(prof, person, dept)),
        "email":          person.email,
        "phone":          person.phone,
        "license_number": prof.license_number,
    }


@router.put("/{professional_id}")
def update_staff(
    professional_id: str,
    body: StaffUpdate,
    db:   Session     = Depends(get_db),
    _=    _admin,
):
    prof = db.scalar(
        select(HealthcareProfessional)
        .where(HealthcareProfessional.professional_id == uuid.UUID(professional_id))
    )
    if not prof:
        raise HTTPException(404, "Professional not found")
    person = db.scalar(select(Person).where(Person.person_id == uuid.UUID(professional_id)))

    if body.first_name:              person.first_name    = body.first_name
    if body.last_name:               person.last_name     = body.last_name
    if body.phone:                   person.phone         = body.phone
    if body.license_number is not None: prof.license_number = body.license_number
    if body.role:                    prof.role            = ProfessionalRole(body.role.upper())
    if body.department_name:
        dept = db.scalar(select(Department).where(Department.name == body.department_name))
        if not dept:
            dept = Department(department_id=uuid.uuid4(), name=body.department_name)
            db.add(dept); db.flush()
        prof.department_id = dept.department_id

    db.commit()
    dept_obj = db.scalar(select(Department).where(Department.department_id == prof.department_id)) if prof.department_id else None
    return _to_out(prof, person, dept_obj)

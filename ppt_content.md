# MediTrack — Presentation Content
> 11 slides · 5–10 min · BITS Pilani WILP · SESAP ZC337
> Theme: deep navy `#0f2c4c` · accent green `#2fa27a`

---

## Slide 1 — Title

**MediTrack**
Smart Patient & Clinical Record Management System

BITS Pilani WILP · SESAP ZC337 · Database Systems & Applications

**Tech stack pills:**
`PostgreSQL 16` · `FastAPI` · `React 18` · `JWT + bcrypt` · `Docker Compose`

---

## Slide 2 — The Problem → MediTrack Fixes It

| ✗ Paper-Based Clinic Today | ✓ MediTrack Fixes It |
|---|---|
| Patient re-entered in every register | Single FK-linked patient record |
| Prescriptions with no audit trail | PostgreSQL trigger captures every change |
| Doctors double-booked at same time | Conflict trigger + SELECT FOR UPDATE lock |
| Abnormal lab results go unnoticed | Auto-flag: NORMAL / LOW / HIGH / CRITICAL |
| Anyone can access any record | 5 roles, least-privilege RBAC |
| No clinical timeline per patient | 360° patient timeline with one API call |

---

## Slide 3 — System Architecture

```
[ React 18 + TypeScript ]        [ FastAPI + SQLAlchemy 2.0 ]     [ PostgreSQL 16 + Redis 7 ]
  Vite · TanStack Query    →       Python 3.11 · Pydantic v2   →    15 tables · 6 ENUMs
  Zustand · Recharts         HTTP  JWT + bcrypt auth           SQL  Triggers · Views · Indexes
  Framer Motion · GSAP       REST  14 routers · require_role()      Stored procedures · RBAC
  JWT interceptor            /api  Simulation Engine thread         Audit log (JSONB)
```

**Badge pills:** `Docker Compose` · `JWT Auth` · `Role Guards x3` · `Live Simulation`

---

## Slide 4 — Data Model

### 17 Tables
```
person               patient              department
healthcare_professional  appointment      diagnosis
diagnosis_code       prescription         prescription_item
medicine             medicine_category    lab_test
lab_investigation    lab_result           clinical_record
referral             audit_log
```

### Key Design Decisions
| Decision | Detail |
|---|---|
| **UUID PKs** | No enumeration attacks · no auto-increment gaps |
| **ISA Hierarchy** | `person` → `patient` / `healthcare_professional` |
| **Weak Entity** | `prescription_item`: composite PK (`rx_id`, `med_id`) |
| **BCNF** | All critical tables normalised beyond 3NF |

### CHECK Constraints
`DOB < today` · `end > start` · `value ≥ 0` · `stock ≥ 0` · `duration > 0`

---

## Slide 5 — Database Layer

> Applied idempotently at every startup via `bootstrap.py`

### ⚡ Triggers
| Trigger | Fires on | What it does |
|---|---|---|
| `trg_write_audit` | AFTER INSERT/UPDATE/DELETE (7 tables) | Writes `old_data` + `new_data` as JSONB to `audit_log` |
| `trg_appointment_conflict` | BEFORE INSERT on `appointment` | Raises `APPOINTMENT_CONFLICT` on tstzrange overlap |
| `trg_set_updated_at` | BEFORE UPDATE (7 tables) | Sets `updated_at = NOW()` |
| `trg_decrement_stock` | BEFORE INSERT on `prescription_item` | Raises `OUT_OF_STOCK` if `stock_count = 0` |

### ƒ Functions
| Function | Returns | Note |
|---|---|---|
| `fn_calculate_age(dob DATE)` | `INT` | `IMMUTABLE` — safe to index |
| `fn_flag_lab_result(test_id, val)` | `lab_flag_enum` | `NORMAL / LOW / HIGH / CRITICAL` · `val < ref_low×0.5` → `CRITICAL` |

### 👁 Views
- `vw_patient_summary` — demographics + visit/prescription counts
- `vw_doctor_schedule_today` — today's appointments per doctor
- `vw_pending_lab_results` — ordered tests with no result yet
- `vw_audit_recent` — last 100 audit entries

### 📊 Indexes (15 total)
| Type | Example | Purpose |
|---|---|---|
| FK B-tree | `idx_appointment_patient` | Cover all foreign keys PG skips |
| Composite | `(doctor_id, start_time)` | Doctor schedule range scans |
| Partial | `WHERE status='SCHEDULED'` | Hot path — only live appointments |
| GIN | `audit_log.new_data` | JSONB field search |

---

## Slide 6 — Advanced SQL Showcase

> All 4 live in the SQL Insights panel (Admin only) · each has EXPLAIN ANALYZE output

### WINDOW FUNCTION
```sql
RANK() OVER (
  PARTITION BY dept
  ORDER BY visit_count DESC
)
```
Top patients ranked by visit count per department.

### CTE
```sql
WITH daily AS (
  SELECT date_trunc('day', start_time), COUNT(*)
  FROM appointment
  GROUP BY 1
)
SELECT ...
```
Daily appointment volume + completion rate trend.

### RECURSIVE CTE
```sql
WITH RECURSIVE chain AS (
  SELECT from_doctor_id, to_doctor_id, 1 AS depth
  UNION ALL
  SELECT r.from_doctor_id, r.to_doctor_id, c.depth + 1
  FROM referral r
  JOIN chain c ON r.from_doctor_id = c.to_doctor_id
  WHERE c.depth < 8
)
```
Doctor referral chain traversal (depth-limited to 8).

### LATERAL JOIN
```sql
LEFT JOIN LATERAL (
  SELECT value, flag
  FROM lab_result
  WHERE investigation_id = i.investigation_id
  ORDER BY recorded_at DESC
  LIMIT 1
) latest ON true
```
Latest lab result per test type per patient.

---

## Slide 7 — Role-Based Access Control

> 3-layer enforcement: **PostgreSQL DB roles** → **FastAPI `require_role()`** → **React `RoleRoute`**

| Action | ADMIN | DOCTOR | NURSE | LAB TECH | RECEPTIONIST |
|---|:---:|:---:|:---:|:---:|:---:|
| Register Patient | ✅ | — | — | — | ✅ |
| View Patients | ✅ | Own | ✅ | List | List |
| Patient 360° Detail | ✅ | Own | ✅ | Labs only | — |
| Book Appointment | ✅ | ✅ | — | — | ✅ |
| Diagnose | ✅ | ✅ | — | — | — |
| Prescribe | ✅ | ✅ | — | — | — |
| Order Lab Test | ✅ | ✅ | — | — | — |
| Enter Lab Result | ✅ | — | — | ✅ | — |
| SQL Insights / Audit | ✅ | — | — | — | — |

**PostgreSQL roles created:** `app_admin` · `app_doctor` · `app_nurse` · `app_lab_tech` · `app_receptionist`

---

## Slide 8 — Transactions, Locking & Concurrency

### ACID Transaction: Prescribe Medicine
```
Step 1  INSERT prescription           → flush for ID
Step 2  SELECT medicine FOR UPDATE    ← row-level lock
Step 3  Validate stock_count > 0
Step 4  stock_count -= 1
Step 5  INSERT prescription_item
─────────────────────────────────────────────────────
        Single db.commit()  — all or nothing
```
Badges: `Atomicity` · `Consistency` · `Isolation` · `Durability`

### Optimistic Locking: SOAP Clinical Notes
```
Client reads note   →  { version: 3 }
Client submits save →  sends version: 3
Server checks       →  body.version == record.version?
  ✅ Match          →  save · version becomes 4
  ✗  Mismatch       →  409 Conflict returned
```
Concurrent edit detection **without** holding DB locks.

---

## Slide 9 — Stored Procedure: sp_complete_encounter

> **1 CALL** replaces 5 separate API round-trips · rollback on any failure

### 6-Step Atomic Flow
```
①  LOCK      SELECT appointment FOR UPDATE
②  VALIDATE  Status must be IN_PROGRESS · else RAISE EXCEPTION
③  SOAP      INSERT or UPDATE clinical_record · version += 1
④  DIAGNOSE  Optional INSERT diagnosis (ICD-10 code)
⑤  STOCK     SELECT medicine FOR UPDATE · stock_count -= 1
⑥  COMPLETE  UPDATE appointment SET status = 'COMPLETED'
```

### CALL Example
```sql
CALL sp_complete_encounter(
  p_appointment_id := :appt,
  p_subjective     := 'Patient reports fatigue',
  p_icd10_code     := 'J06.9',
  p_medicine_id    := :med_id,
  p_dosage         := '500mg',
  p_duration_days  := 7
);
```

Exposed as `POST /api/v1/records/complete` — FastAPI maps errors (`ENCOUNTER_STATUS_INVALID`, `ICD10_NOT_FOUND`, `OUT_OF_STOCK`) to proper HTTP codes.

---

## Slide 10 — Build Timeline & Term 2 Roadmap

```
●─────────────────────●─────────────────────●
WEEK 1 (Sep 1–11)     WEEK 2 (Sep 12–20)    WEEK 3 (Sep 21–27)

· Docker + PostgreSQL  · FastAPI 14 routers  · 3-layer RBAC
· 15-table schema      · React 18 all pages  · Doctor workflow
· JWT auth + bcrypt    · SQL Insights panel  · Lab tech queue
· All triggers/views   · SOAP optimistic     · 97 ICD-10 codes
· 15 indexes             lock               · sp_complete_encounter
                       · Simulation engine
```

### Term 2 — Coming Next
`🏥 DICOM Viewer` · `🤖 AI Drug Interaction (OpenFDA)` · `📈 Demand Forecasting (Prophet)` · `🔐 pgcrypto Encryption` · `🌍 PostGIS Proximity`

---

## Slide 11 — Thank You

**MediTrack**
Thank You · Questions Welcome

| 17 | 15 | 4 | 5 | 97 |
|:---:|:---:|:---:|:---:|:---:|
| Database Tables | Query Indexes | Trigger Functions | RBAC Roles | ICD-10 Codes |

BITS Pilani WILP · SESAP ZC337 · Database Systems & Applications

---

## Speaker Notes (per slide)

**S1 — Title (30s)**
"MediTrack is a production-grade clinical record system we built from scratch for this course. Full PostgreSQL database layer — not just an ORM wrapper."

**S2 — Problem (60s)**
"Every bullet on the left is a real failure mode in paper-based clinics. We enforced a DB-level solution for each — not just application logic."

**S3 — Architecture (45s)**
"Three containers in Docker Compose. React talks to FastAPI over REST; FastAPI uses SQLAlchemy ORM plus raw SQL for the complex queries. PostgreSQL does the heavy lifting — triggers, functions, indexes all live there."

**S4 — Data Model (60s)**
"17 tables. UUID primary keys — no sequential IDs to enumerate. ISA generalisation: one `person` row for both patients and staff. `prescription_item` is a classic weak entity with a composite PK."

**S5 — DB Layer (90s)**
"This is the core of the DBSA rubric. Four triggers run inside PostgreSQL — the conflict trigger uses `tstzrange &&` for robust overlap detection. Two SQL functions mirror Python helpers but are callable from raw SQL. Four views pre-join common query patterns. 15 indexes — including a partial index only on SCHEDULED appointments so the conflict scan stays fast."

**S6 — Advanced SQL (60s)**
"All four advanced SQL patterns from the course — window functions, CTEs, recursive CTEs, and LATERAL joins — are live in the app's Insights panel with real EXPLAIN ANALYZE output."

**S7 — RBAC (60s)**
"Five roles, three enforcement layers. PostgreSQL has actual DB roles with GRANT/REVOKE. FastAPI has a `require_role()` dependency factory on every route. React has `RoleRoute` guards that hide UI elements before an API call is even made."

**S8 — Transactions (60s)**
"Two concurrency patterns. Left: prescribing uses SELECT FOR UPDATE to lock the medicine row, then decrements stock — all in one commit. Right: SOAP notes use optimistic locking with a version counter — no DB lock held, 409 returned on conflict."

**S9 — Stored Procedure (60s)**
"sp_complete_encounter wraps the entire end-of-visit workflow in one PostgreSQL stored procedure. Lock → validate → upsert SOAP → optional diagnosis → optional prescription with stock decrement → mark completed. One CALL, one transaction boundary, automatic rollback on any failure."

**S10 — Timeline (30s)**
"Three weeks from blank repo to production-grade system. Term 2 adds DICOM images, AI drug-interaction checking, and time-series vitals with TimescaleDB."

**S11 — Thank You (15s)**
"Happy to demo any part — the conflict trigger, the RBAC table, the EXPLAIN ANALYZE output, or the stored procedure."

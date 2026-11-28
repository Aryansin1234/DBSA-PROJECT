-- =====================================================================
-- MediTrack — Functions & Triggers (applied at startup, idempotent)
-- =====================================================================

-- ---------------------------------------------------------------------
-- FUNCTION: fn_calculate_age(dob) -> INT
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_calculate_age(dob DATE)
RETURNS INT AS $$
    SELECT EXTRACT(YEAR FROM AGE(CURRENT_DATE, dob))::INT;
$$ LANGUAGE sql IMMUTABLE;

-- ---------------------------------------------------------------------
-- FUNCTION: fn_flag_abnormal_lab_result(test_id, value) -> lab_flag_enum
-- Mirrors the Python domain helper so flagging can also be done in-DB.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_flag_abnormal_lab_result(p_test_id UUID, p_value NUMERIC)
RETURNS lab_flag_enum AS $$
DECLARE lo NUMERIC; hi NUMERIC;
BEGIN
    SELECT ref_low, ref_high INTO lo, hi FROM lab_test WHERE test_id = p_test_id;
    IF lo IS NULL OR hi IS NULL THEN RETURN 'NORMAL'; END IF;
    IF p_value < lo * 0.5 OR p_value > hi * 1.5 THEN RETURN 'CRITICAL';
    ELSIF p_value < lo THEN RETURN 'LOW';
    ELSIF p_value > hi THEN RETURN 'HIGH';
    ELSE RETURN 'NORMAL';
    END IF;
END;
$$ LANGUAGE plpgsql STABLE;

-- ---------------------------------------------------------------------
-- TRIGGER FN: set updated_at = now() on every UPDATE
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- TRIGGER FN: audit_log writer (INSERT / UPDATE / DELETE)
-- Captures old/new row as JSONB. The application may set the current
-- user via  SET LOCAL meditrack.user_id = '<uuid>';  otherwise NULL.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_write_audit()
RETURNS TRIGGER AS $$
DECLARE
    v_user UUID;
    v_old  JSONB;
    v_new  JSONB;
BEGIN
    BEGIN
        v_user := NULLIF(current_setting('meditrack.user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN
        v_user := NULL;
    END;

    IF (TG_OP = 'DELETE') THEN
        v_old := to_jsonb(OLD); v_new := NULL;
    ELSIF (TG_OP = 'UPDATE') THEN
        v_old := to_jsonb(OLD); v_new := to_jsonb(NEW);
    ELSE  -- INSERT
        v_old := NULL; v_new := to_jsonb(NEW);
    END IF;

    INSERT INTO audit_log(table_name, operation, user_id, old_data, new_data)
    VALUES (TG_TABLE_NAME, TG_OP, v_user, v_old, v_new);

    IF (TG_OP = 'DELETE') THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- TRIGGER FN: appointment conflict prevention (DB-level guard)
-- Uses tstzrange overlap for a robust interval check.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_appointment_conflict()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'SCHEDULED' AND EXISTS (
        SELECT 1 FROM appointment a
        WHERE a.doctor_id = NEW.doctor_id
          AND a.appointment_id <> NEW.appointment_id
          AND a.status = 'SCHEDULED'
          AND tstzrange(a.start_time, a.end_time) && tstzrange(NEW.start_time, NEW.end_time)
    ) THEN
        RAISE EXCEPTION 'APPOINTMENT_CONFLICT: doctor % already booked in this window', NEW.doctor_id
            USING ERRCODE = 'exclusion_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
-- TRIGGER FN: decrement medicine stock when a prescription item is added
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_decrement_stock()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE medicine
       SET stock_count = stock_count - 1
     WHERE medicine_id = NEW.medicine_id
       AND stock_count > 0;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'OUT_OF_STOCK: medicine % has no stock', NEW.medicine_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Note: the application already decrements stock inside its transaction, so
-- this trigger is intentionally NOT attached by default (would double-count).
-- It is provided to demonstrate the pattern and can be enabled if the app
-- stops doing it. See bootstrap.py.

-- ---------------------------------------------------------------------
-- STORED PROCEDURE: sp_complete_encounter(appointment_id, soap, icd10,
--                   severity, med_id, dosage, freq, days)
--
-- Atomically finalises a clinical encounter:
--   1. Locks the appointment row (FOR UPDATE).
--   2. Validates it is IN_PROGRESS.
--   3. Upserts the SOAP clinical record (increments version).
--   4. Optionally inserts a diagnosis (icd10_code may be NULL to skip).
--   5. Optionally creates a prescription + item with stock decrement
--      (p_medicine_id may be NULL to skip).
--   6. Sets appointment status → COMPLETED.
--
-- All six steps share one transaction; any failure rolls everything back.
-- Called from the backend via CALL sp_complete_encounter(...).
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE sp_complete_encounter(
    p_appointment_id  UUID,
    p_subjective      TEXT    DEFAULT NULL,
    p_objective       TEXT    DEFAULT NULL,
    p_assessment      TEXT    DEFAULT NULL,
    p_plan            TEXT    DEFAULT NULL,
    p_icd10_code      VARCHAR DEFAULT NULL,
    p_severity        VARCHAR DEFAULT 'MILD',
    p_dx_notes        TEXT    DEFAULT NULL,
    p_medicine_id     UUID    DEFAULT NULL,
    p_dosage          VARCHAR DEFAULT NULL,
    p_frequency       VARCHAR DEFAULT NULL,
    p_duration_days   INT     DEFAULT 1
)
LANGUAGE plpgsql AS $$
DECLARE
    v_appt          appointment%ROWTYPE;
    v_record_id     UUID;
    v_rx_id         UUID;
    v_stock         INT;
BEGIN
    -- 1. Lock appointment row
    SELECT * INTO v_appt
      FROM appointment
     WHERE appointment_id = p_appointment_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ENCOUNTER_NOT_FOUND: appointment % does not exist', p_appointment_id;
    END IF;

    IF v_appt.status <> 'IN_PROGRESS' THEN
        RAISE EXCEPTION 'ENCOUNTER_STATUS_INVALID: appointment % is %, expected IN_PROGRESS',
            p_appointment_id, v_appt.status;
    END IF;

    -- 2. Upsert clinical record (insert or update + increment version)
    SELECT record_id INTO v_record_id
      FROM clinical_record
     WHERE appointment_id = p_appointment_id
     LIMIT 1;

    IF v_record_id IS NULL THEN
        INSERT INTO clinical_record(appointment_id, subjective, objective, assessment, plan, version)
        VALUES (p_appointment_id, p_subjective, p_objective, p_assessment, p_plan, 1);
    ELSE
        UPDATE clinical_record
           SET subjective   = COALESCE(p_subjective,  subjective),
               objective    = COALESCE(p_objective,   objective),
               assessment   = COALESCE(p_assessment,  assessment),
               plan         = COALESCE(p_plan,         plan),
               version      = version + 1
         WHERE record_id = v_record_id;
    END IF;

    -- 3. Optionally insert diagnosis
    IF p_icd10_code IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM diagnosis_code WHERE icd10_code = p_icd10_code) THEN
            RAISE EXCEPTION 'ICD10_NOT_FOUND: code % not in catalogue', p_icd10_code;
        END IF;
        INSERT INTO diagnosis(appointment_id, icd10_code, severity, notes)
        VALUES (p_appointment_id, p_icd10_code, p_severity::severity_enum, p_dx_notes);
    END IF;

    -- 4. Optionally create prescription + single item with stock decrement
    IF p_medicine_id IS NOT NULL THEN
        SELECT stock_count INTO v_stock
          FROM medicine
         WHERE medicine_id = p_medicine_id
           FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'MEDICINE_NOT_FOUND: %', p_medicine_id;
        END IF;
        IF v_stock <= 0 THEN
            RAISE EXCEPTION 'OUT_OF_STOCK: medicine % has no stock', p_medicine_id;
        END IF;

        UPDATE medicine SET stock_count = stock_count - 1 WHERE medicine_id = p_medicine_id;

        INSERT INTO prescription(appointment_id) VALUES (p_appointment_id)
        RETURNING prescription_id INTO v_rx_id;

        INSERT INTO prescription_item(prescription_id, medicine_id, dosage, frequency, duration_days)
        VALUES (v_rx_id, p_medicine_id, COALESCE(p_dosage,'as directed'),
                COALESCE(p_frequency,'once daily'), p_duration_days);
    END IF;

    -- 5. Mark appointment COMPLETED
    UPDATE appointment SET status = 'COMPLETED' WHERE appointment_id = p_appointment_id;
END;
$$;

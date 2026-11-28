-- 05_migrations.sql
-- Idempotent column additions for the imaging-queue workflow.
-- Adds status / ordering metadata to dicom_study without touching existing rows.

DO $$
BEGIN

  -- status: PENDING (order placed, no file) | COMPLETED (scan uploaded)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'dicom_study' AND column_name = 'status'
  ) THEN
    ALTER TABLE dicom_study
      ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED';
  END IF;

  -- appointment_id: optional link back to the clinical appointment
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'dicom_study' AND column_name = 'appointment_id'
  ) THEN
    ALTER TABLE dicom_study
      ADD COLUMN appointment_id UUID
        REFERENCES appointment(appointment_id) ON DELETE SET NULL;
  END IF;

  -- ordered_by_doctor: the clinician who requested the scan
  --   (distinct from uploaded_by, which is the radiographer/lab tech)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'dicom_study' AND column_name = 'ordered_by_doctor'
  ) THEN
    ALTER TABLE dicom_study
      ADD COLUMN ordered_by_doctor UUID
        REFERENCES healthcare_professional(professional_id) ON DELETE SET NULL;
  END IF;

  -- clinical_indication: doctor's reason for ordering
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'dicom_study' AND column_name = 'clinical_indication'
  ) THEN
    ALTER TABLE dicom_study ADD COLUMN clinical_indication TEXT;
  END IF;

END $$;

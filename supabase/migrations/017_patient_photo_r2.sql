-- Migration 017: Patient Profile Photograph Storage Reference (Cloudflare R2)
-- Adds nullable photo_r2_key to public.patients without affecting existing records.

ALTER TABLE public.patients
ADD COLUMN IF NOT EXISTS photo_r2_key TEXT DEFAULT NULL;

COMMENT ON COLUMN public.patients.photo_r2_key IS
  'Private Cloudflare R2 object key (e.g., patients/photos/{patient_id}/{timestamp}-{uuid}.jpg) for patient profile photograph';

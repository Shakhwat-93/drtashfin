-- Rollback Migration 017: Remove patient photo_r2_key column

ALTER TABLE public.patients
DROP COLUMN IF EXISTS photo_r2_key;

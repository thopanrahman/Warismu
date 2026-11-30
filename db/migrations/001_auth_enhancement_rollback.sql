-- ============================================================================
-- ROLLBACK MIGRASI 001: PENYEMPURNAAN AUTENTIKASI WARISMU
-- ============================================================================
-- PERINGATAN:
-- Menjalankan skrip ini akan menghapus tabel `auth_rate_limits`, `auth_tokens`,
-- dan `auth_sessions` (seluruh sesi login aktif akan berakhir).
-- Tabel bisnis inti `users`, `sessions` (riwayat chat), `consultations`,
-- `reports`, dan `prompts` TIDAK dihapus.
--
-- Jalankan hanya jika diperlukan pembatalan ke skema D1-D5 versi sebelumnya.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS idx_auth_rate_limits_window;
DROP TABLE IF EXISTS auth_rate_limits;

DROP INDEX IF EXISTS idx_auth_tokens_expires_at;
DROP INDEX IF EXISTS idx_auth_tokens_user_purpose;
DROP TABLE IF EXISTS auth_tokens;

DROP INDEX IF EXISTS idx_auth_sessions_expires_at;
DROP INDEX IF EXISTS idx_auth_sessions_family_id;
DROP INDEX IF EXISTS idx_auth_sessions_user_id;
DROP TABLE IF EXISTS auth_sessions;

DROP INDEX IF EXISTS idx_users_status;
DROP INDEX IF EXISTS idx_users_email_lower_unique;
DROP INDEX IF EXISTS idx_users_email_lower;

ALTER TABLE users
  DROP COLUMN IF EXISTS password_changed_at,
  DROP COLUMN IF EXISTS email_verified_at,
  DROP COLUMN IF EXISTS status;

COMMIT;

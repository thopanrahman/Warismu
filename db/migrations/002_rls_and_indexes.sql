-- ============================================================================
-- MIGRASI 002: KEAMANAN RLS SUPABASE, INDEKS KINERJA, & PEMELIHARAAN RETENSI
-- ============================================================================
-- Aman dijalankan berulang (Idempotent) di Supabase SQL Editor.
--
-- Dampak terhadap data lama:
-- - TIDAK mengubah atau menghapus data eksisting.
-- - Mengaktifkan Row Level Security (RLS) pada seluruh tabel D1-D8 tanpa
--   policy publik (`anon`/`authenticated`), sehingga mencegah kebocoran data
--   melalui Supabase PostgREST API bila `anon` key tidak sengaja terekspos.
-- - Backend WarisMu terhubung melalui PostgreSQL connection pooler (`pg`)
--   sebagai role `postgres` (pemilik tabel / bypass RLS), sehingga fungsi
--   serverless `/api/*` tetap berjalan penuh tanpa hambatan.
--
-- Cara membatalkan (Rollback):
--   ALTER TABLE <nama_tabel> DISABLE ROW LEVEL SECURITY;
--   DROP INDEX IF EXISTS idx_sessions_user_created;
--   DROP INDEX IF EXISTS idx_reports_user_id;
--   DROP INDEX IF EXISTS idx_auth_tokens_active_lookup;
--   DROP INDEX IF EXISTS idx_auth_sessions_active_user;
--   DROP FUNCTION IF EXISTS bersihkan_data_kedaluwarsa();
-- ============================================================================

-- 1. Aktifkan RLS ketat pada seluruh tabel (blokir akses PostgREST publik)
ALTER TABLE IF EXISTS users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS prompts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS auth_rate_limits ENABLE ROW LEVEL SECURITY;

-- 2. Indeks efisiensi query untuk endpoint /api/riwayat & /api/laporan
CREATE INDEX IF NOT EXISTS idx_sessions_user_created
  ON sessions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_user_id
  ON reports (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_active_lookup
  ON auth_tokens (token_hash, purpose)
  WHERE used_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_active_user
  ON auth_sessions (user_id)
  WHERE revoked_at IS NULL;

-- 3. Fungsi pembersihan berkala (mendukung retensi data NFR-25 & cegah bloat DB)
--    Dapat dipanggil manual atau melalui pg_cron: SELECT bersihkan_data_kedaluwarsa();
CREATE OR REPLACE FUNCTION bersihkan_data_kedaluwarsa()
RETURNS TABLE(
  auth_tokens_dihapus INT,
  auth_sessions_dihapus INT,
  rate_limits_dihapus INT,
  riwayat_lama_dihapus INT
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_tokens INT := 0;
  v_sessions INT := 0;
  v_limits INT := 0;
  v_riwayat INT := 0;
BEGIN
  DELETE FROM auth_tokens
   WHERE expires_at < now() - INTERVAL '7 days'
      OR (used_at IS NOT NULL AND used_at < now() - INTERVAL '7 days');
  GET DIAGNOSTICS v_tokens = ROW_COUNT;

  DELETE FROM auth_sessions
   WHERE expires_at < now() - INTERVAL '30 days'
      OR (revoked_at IS NOT NULL AND revoked_at < now() - INTERVAL '30 days');
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  DELETE FROM auth_rate_limits
   WHERE window_start < now() - INTERVAL '1 day'
     AND (locked_until IS NULL OR locked_until < now());
  GET DIAGNOSTICS v_limits = ROW_COUNT;

  -- NFR-25: Retensi riwayat konsultasi maksimal 12 bulan
  DELETE FROM sessions
   WHERE created_at < now() - INTERVAL '12 months';
  GET DIAGNOSTICS v_riwayat = ROW_COUNT;

  RETURN QUERY SELECT v_tokens, v_sessions, v_limits, v_riwayat;
END;
$$;

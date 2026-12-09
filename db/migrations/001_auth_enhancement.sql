-- ============================================================================
-- MIGRASI 001: PENYEMPURNAAN AUTENTIKASI WARISMU (DUAL-TOKEN & EMAIL VERIFIKASI)
-- Jalankan skrip ini di Supabase SQL Editor. Aman dijalankan berulang (Idempotent).
-- ============================================================================

-- 1. Perluasan Tabel D1: users (Benar-benar Idempotent & aman dijalankan berulang)
-- Backfill akun legacy HANYA berjalan satu kali apabila kolom `email_verified_at`
-- belum ada sebelumnya. Dengan demikian, eksekusi ulang migrasi ini TIDAK PERNAH
-- mengubah akun baru berstatus `pending_verification` atau `suspended` menjadi `active`.
DO $$
DECLARE
  v_butuh_backfill_legacy BOOLEAN := FALSE;
BEGIN
  SELECT NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'users'
      AND column_name = 'email_verified_at'
  ) INTO v_butuh_backfill_legacy;

  ALTER TABLE users
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending_verification',
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

  -- Backfill sekali saja untuk akun lama yang sudah eksis sebelum kolom verifikasi ditambahkan
  IF v_butuh_backfill_legacy THEN
    UPDATE users
    SET status = 'active',
        email_verified_at = COALESCE(email_verified_at, created_at, now())
    WHERE email_verified_at IS NULL
      AND status = 'pending_verification';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (lower(email));
CREATE INDEX IF NOT EXISTS idx_users_status ON users (status);

-- Jamin keunikan email case-insensitive pada tingkat DB secara aman tanpa menghapus data.
-- Jika terdapat duplikat legacy berbeda kapitalisasi, migrasi tetap aman & mencetak NOTICE.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT lower(email)
    FROM users
    GROUP BY lower(email)
    HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower_unique
      ON users (lower(email));
  ELSE
    RAISE NOTICE 'Indeks unik idx_users_email_lower_unique dilewati: ditemukan duplikat email berbeda kapitalisasi yang perlu ditinjau manual.';
  END IF;
END $$;

-- 2. Tabel Sesi Perangkat & Refresh Token (auth_sessions)
-- Catatan: Tabel `sessions` (D2) tetap dipakai khusus untuk riwayat konsultasi chat.
CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID NOT NULL DEFAULT gen_random_uuid(),
  token_hash TEXT UNIQUE NOT NULL,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT,
  replaced_by_id UUID REFERENCES auth_sessions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_family_id ON auth_sessions (family_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);

-- 3. Tabel Token Sekali Pakai: Verifikasi Email & Reset Password (auth_tokens)
CREATE TABLE IF NOT EXISTS auth_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('email_verification', 'password_reset')),
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_purpose ON auth_tokens (user_id, purpose);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires_at ON auth_tokens (expires_at);

-- 4. Tabel Rate Limiting Serverless (auth_rate_limits)
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 1,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_window ON auth_rate_limits (window_start);

-- ============================================================================
-- MIGRASI 003: FITUR DONASI WARISMU (MIDTRANS SNAP) + RLS KETAT
-- ============================================================================
-- Aman dijalankan berulang (Idempotent) pada Supabase Staging / PostgreSQL.
-- Tidak mengubah atau menghapus data pada tabel D1-D8 yang sudah berjalan.
--
-- Keamanan:
-- - Mengaktifkan Row Level Security (RLS) pada `donations` dan `donation_events`
--   tanpa policy publik (`anon`/`authenticated`), mencegah pembacaan seluruh
--   data donasi melalui Supabase PostgREST API.
-- - Tidak menyimpan data kartu kredit, CVV, PIN, atau kredensial pembayaran.
-- - `snap_token` hanya digunakan untuk sesi checkout awal dan tidak pernah
--   dikembalikan oleh endpoint publik cek status.
-- ============================================================================

-- D9 | donations — catatan transaksi donasi sukarela WarisMu
CREATE TABLE IF NOT EXISTS donations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  donor_name TEXT NOT NULL DEFAULT 'Hamba Allah',
  donor_message TEXT,
  amount BIGINT NOT NULL CHECK (amount >= 5000 AND amount <= 50000000),
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'failed', 'expired')),
  payment_type TEXT,
  transaction_id TEXT,
  midtrans_transaction_status TEXT,
  fraud_status TEXT,
  snap_token TEXT,
  snap_redirect_url TEXT,
  last_synced_at TIMESTAMPTZ,
  created_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_donations_status_created
  ON donations (payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_donations_user_created
  ON donations (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_donations_created_at
  ON donations (created_at DESC);

-- D10 | donation_events — audit trail event pembayaran & webhook tersanitasi
CREATE TABLE IF NOT EXISTS donation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id UUID NOT NULL REFERENCES donations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('create', 'webhook', 'status_sync')),
  transaction_status TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_donation_events_donation_created
  ON donation_events (donation_id, created_at DESC);

-- Aktifkan RLS ketat (blokir akses PostgREST publik)
ALTER TABLE IF EXISTS donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS donation_events ENABLE ROW LEVEL SECURITY;

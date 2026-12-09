# Laporan Fase 5C — Persiapan & Validasi Supabase Staging WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Fase:** Fase 5C — Persiapan & Validasi Supabase Staging Terpisah (Tahap 0–8 Lengkap)
- **Acuan Sebelumnya:** `docs/audit/PHASE_5B_STAGING_BLOCKER_REPORT.md`
- **Tanggal:** 30 November 2026
- **Status Akhir Fase 5C:** **`READY`** *(Siap melangkah ke Fase 5D — Vercel Staging Deployment & Live E2E, tanpa mengeksekusi Fase 5D secara otomatis)*

> [!NOTE]
> Seluruh pengujian koneksi, migrasi, verifikasi struktur, dan smoke test concurrency dilakukan terhadap proyek **Supabase Staging terpisah (`warismu-staging`, PostgreSQL 17.12)** melalui Transaction Pooler port `6543` dengan role `postgres`. **Supabase Production, branch `main`, `.env.local`, fitur Faraid, dan AI Chat tidak disentuh.** Tidak ada satu pun nilai `DATABASE_URL`, `JWT_SECRET`, password, API key, atau hostname sensitif yang dicetak ke terminal maupun laporan ini.

---

## 1. Ringkasan Eksekutif

| Tahap Fase 5C | Deskripsi | Status | Ringkasan Bukti Aktual |
|---|---|---|---|
| **Tahap 0** | Pemeriksaan Repository & Git Branch `staging` | **PASS** | Branch aktif `staging` terverifikasi; 9 helper di `warismu/lib/`; `warismu/api/lib/` tidak ada; `main` utuh di `c1a7d12`; tidak ada push/deploy; usulan commit siap ditinjau. |
| **Tahap 1** | Audit SQL Sebelum Eksekusi | **PASS** | `db/schema.sql`, `001_auth_enhancement.sql`, `002_rls_and_indexes.sql`, `lib/db.js`, `lib/rateLimit.js`, dan seluruh 47 referensi SQL API teraudit 100%. |
| **Tahap 2** | Persiapan Proyek & Kredensial Supabase Staging | **PASS** | Proyek `warismu-staging` aktif; `warismu/.env.staging.local` ada, diabaikan `.gitignore` (`.gitignore:20:.env.*.local`), dan seluruh 7 variabel inti berstatus `TERSEDIA`. |
| **Tahap 3** | Validasi Target Database & Koneksi Awal | **PASS** | Format URI valid (`postgresql://`, `.pooler.supabase.com`, port `6543`, role `postgres`), terverifikasi berbeda 100% (via SHA-256 hash) dari `.env.local`, koneksi ke PostgreSQL `17.12` berhasil, `rolbypassrls = true`, dan schema `public` awal kosong (`0` tabel). |
| **Tahap 4** | Eksekusi `db/schema.sql` → `002_rls_and_indexes.sql` | **PASS** | Keduanya dieksekusi berurutan dalam transaksi atomik: `db/schema.sql` (`569 ms`) & `db/migrations/002_rls_and_indexes.sql` (`400 ms`), `0` error, menghasilkan tepat `8` tabel. |
| **Tahap 5** | Verifikasi Struktur Database Live | **PASS** | 8 tabel, seluruh kolom & tipe data, 8 PK, 8 FK (`ON DELETE` tepat), 5 unique constraint + unique expression index `idx_users_email_lower`, CHECK `auth_tokens_purpose_check`, 25 indeks (termasuk 2 partial index), RLS aktif pada 8/8 tabel (`0` policy publik), fungsi `bersihkan_data_kedaluwarsa()`, dan hak akses penuh role `postgres` terverifikasi langsung dari katalog sistem PostgreSQL. |
| **Tahap 6** | Database Smoke Test & Atomic Rate Limiter Live | **PASS** *(Pasca Perbaikan Bug `42883`)* | Smoke test menemukan bug nyata PostgreSQL 17.12 di `lib/rateLimit.js:135-177` (`SQLSTATE 42883: function make_interval(secs => text) does not exist`). Setelah penambahan explicit SQL type casts (`$1::text`, `$2::int`, `$3::double precision`, `$4::double precision`), seluruh uji live — query sederhana, transaksi + constraint + `FOR UPDATE` + rollback, rate limit sequential, cooldown, **concurrency paralel nyata 10 request (tepat 5 lolos / 5 ditolak / DB count=5)**, dan cleanup (`0` baris tersisa di 8 tabel) — lulus **`PASS`**. |
| **Tahap 7** | Regression Test Lokal (`npm test`) & Production Build | **PASS** | **80/80 PASS** (`7881.80 ms`) dan **`vite build` PASS** (`60 modules transformed`, `2.90 s`) pasca perbaikan `lib/rateLimit.js`. |

---

## 2. Status Git Branch Staging (`PASS`)

### 2.1 Kondisi Branch & Working Tree

| Pemeriksaan Git | Hasil Aktual | Status |
|---|---|---|
| Branch aktif | **`staging`** (dibuat dari working tree via `git checkout -b staging`, belum di-push) | **PASS** |
| Branch `main` | Tetap utuh di commit `c1a7d12 [origin/main] push 81%` (tidak disentuh / tidak di-push) | **PASS** |
| Keutuhan struktur Fase 5B | 9 helper utuh di `warismu/lib/`; `warismu/api/lib/` tidak ada; 6 endpoint valid di `warismu/api/` | **PASS** |
| Perubahan tambahan pada Fase 5C | 1 perbaikan bug terverifikasi di `lib/rateLimit.js:131-178` (explicit SQL cast PostgreSQL untuk `make_interval`) + pembaruan laporan `docs/audit/PHASE_5C_SUPABASE_STAGING_REPORT.md` | **PASS** |
| File rahasia / build output di Git | `0` file `.env*`, `.vercel/`, `dist/`, atau `node_modules/` terlacak | **PASS** |

### 2.2 Usulan Commit pada Branch `staging` (Menunggu Eksekusi / Persetujuan Pengguna)

- **Usulan Pesan Commit:**
  ```text
  feat(auth,staging): selesaikan hardening autentikasi fase 1-4, relokasi lib fase 5b, dan fix cast postgresql rate limiter fase 5c
  ```
- **Ringkasan Berkas yang Disertakan (Terverifikasi Bebas Rahasia & Build Output):**
  - Konfigurasi: `.env.example`, `.gitignore`, `vercel.json`, `vite.config.js`, `index.html`
  - Endpoint API (`api/`): `api/auth/[action].js`, `api/chat.js`, `api/laporan.js`, `api/riwayat.js`
  - Relokasi Helper (`api/lib/*` → `lib/*`): hapus 8 file lama di `api/lib/*`, sertakan 9 file di `lib/*` (termasuk perbaikan explicit cast di `lib/rateLimit.js`)
  - Database SQL: `db/schema.sql`, `db/migrations/001_auth_enhancement.sql`, `db/migrations/001_auth_enhancement_rollback.sql`
  - Frontend (`src/`): `src/components/ChatSidebar.vue`, `src/lib/{akun,faraidhCalculator,routeGuard,urlToken}.js`, `src/pages/{Chat,Login,Register,ResetPassword,VerifyEmail}Page.vue`, `src/router/index.js`
  - Tests (`tests/`): seluruh 9 file `tests/*.test.js` + `tests/integration/email-real.integration.mjs`
  - Laporan Audit (`docs/audit/`): `AUTHENTICATION_AUDIT.md`, `PHASE_1` s.d. `PHASE_5C` reports
- **Dikecualikan Otomatis oleh `.gitignore`:** `.env.local`, `.env.staging.local`, `.vercel/`, `dist/`, `node_modules/`.

---

## 3. Status Keamanan Kredensial (`PASS`)

| Pemeriksaan Keamanan | Status | Bukti |
|---|---|---|
| `git check-ignore -v .env.staging.local` | **PASS** | Diabaikan oleh `.gitignore:20:.env.*.local`. |
| Isolasi proyek DB vs `.env.local` | **PASS** | Perbandingan hash SHA-256 mengonfirmasi `DATABASE_URL` dan project ref pada `.env.staging.local` **100% berbeda** dari `.env.local`. |
| Isolasi `JWT_SECRET` vs `.env.local` | **PASS** | Hash SHA-256 `JWT_SECRET` staging **berbeda** dari `.env.local` dan memenuhi panjang `>= 32` karakter. |
| Kebocoran kredensial ke output / laporan | **PASS** | `0` nilai secret, password, connection string, atau hostname dicetak. |

### Status Variabel pada `warismu/.env.staging.local` (Tanpa Mencetak Nilai)

| Variabel | Status | Catatan Validasi |
|---|---|---|
| `DATABASE_URL` | **TERSEDIA** | Valid (`postgresql://`, host `.pooler.supabase.com`, port `6543`, role `postgres`, database `postgres`). *(Catatan minor: query `?pgbouncer=true` tidak tercantum, namun `pg` v8.23.1 tetap berjalan bersih memakai unnamed queries).* |
| `JWT_SECRET` | **TERSEDIA** | Panjang `>= 32` karakter dan berbeda dari `.env.local`. |
| `APP_BASE_URL` | **TERSEDIA** | Format URL HTTPS non-localhost valid *(catatan: kesiapan domain Vercel aktual baru diverifikasi pada Fase 5D — pengujian DB tidak bergantung pada URL Vercel)*. |
| `JWT_ACCESS_EXPIRES_IN` | **TERSEDIA** | Terisi. |
| `REFRESH_TOKEN_TTL_DAYS` | **TERSEDIA** | Terisi. |
| `TRUST_PROXY` | **TERSEDIA** | Terisi. |
| `COOKIE_SAMESITE` | **TERSEDIA** | Terisi. |

---

## 4. Status Proyek Supabase Staging (`PASS`)

- **Status:** **`PASS` (Aktif, Terisolasi, & Termigrasi)**
- **Engine Database:** `PostgreSQL 17.12` (Supabase Transaction Pooler, port `6543`)
- **Database & Role Aktif:** `database = postgres`, `current_user = postgres` (`rolbypassrls = true`, `rolcreaterole = true`, `rolcreatedb = true`)
- **Kondisi Awal Sebelum Migrasi:** Schema `public` kosong (`0` tabel) — membuktikan instance staging baru yang benar-benar bersih dan terpisah dari Production.

---

## 5. File SQL yang Dijalankan (`PASS`)

| Urutan | File SQL | Status | Durasi | Keterangan |
|---:|---|---|---:|---|
| **1** | `db/schema.sql` | **PASS** | `569 ms` | Dijalankan dalam transaksi `BEGIN ... COMMIT`, `0` error; membuat seluruh 8 tabel D1–D8, PK/FK, unique/check constraints, dan 25 indeks. |
| **2** | `db/migrations/002_rls_and_indexes.sql` | **PASS** | `400 ms` | Dijalankan dalam transaksi `BEGIN ... COMMIT`, `0` error; mengaktifkan RLS pada 8/8 tabel tanpa policy publik, memastikan 4 indeks kinerja/partial, dan membuat fungsi `bersihkan_data_kedaluwarsa()`. |
| *Tidak dijalankan* | `db/migrations/001_auth_enhancement.sql` | **DILEWATI (Sesuai Rencana)** | — | Khusus upgrade database legacy; seluruh tabel, kolom, dan unique index `lower(email)` sudah tercakup penuh di `db/schema.sql`. |
| *Tidak dijalankan* | `db/migrations/001_auth_enhancement_rollback.sql` | **TIDAK DIJALANKAN** | — | Skrip rollback destruktif; tidak digunakan pada setup staging. |

---

## 6. Urutan Migrasi (`PASS`)

Urutan yang dieksekusi pada database staging kosong `warismu-staging`:
1. `db/schema.sql` (`tablesBefore: 0` → 8 tabel dibuat)
2. `db/migrations/002_rls_and_indexes.sql` (RLS aktif pada 8/8 tabel + fungsi `bersihkan_data_kedaluwarsa()`)

Tidak ada statement yang gagal, tidak ada objek yang terlewat, dan tidak ada duplikasi indeks (hanya 1 unique expression index `idx_users_email_lower` pada `users (lower(email))`).

---

## 7. Hasil Verifikasi Tabel (`PASS`)

Diverifikasi langsung dari katalog `pg_class` & `information_schema.columns` pada PostgreSQL Staging: **tepat 8 tabel** di schema `public`:

| No | Nama Tabel | Jumlah Kolom | RLS Aktif (`relrowsecurity`) | RLS Forced | Hak Akses Role `postgres` | Status |
|---:|---|---:|---|---|---|--|
| 1 | `users` | 10 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 2 | `sessions` | 8 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 3 | `consultations` | 9 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 4 | `reports` | 6 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 5 | `prompts` | 6 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 6 | `auth_sessions` | 12 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 7 | `auth_tokens` | 8 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |
| 8 | `auth_rate_limits` | 4 | `true` | `false` | `SELECT, INSERT, UPDATE, DELETE` | **PASS** |

---

## 8. Hasil Verifikasi Kolom, Foreign Key, Index, Constraint, dan RLS (`PASS`)

### 8.1 Kolom Penting per Tabel (Diverifikasi via `information_schema.columns`)
- **`users`:** `id (uuid)`, `email (text)`, `password_hash (text)`, `nama (text)`, `role (text)`, `status (text)`, `email_verified_at (timestamptz)`, `password_changed_at (timestamptz)`, `created_at (timestamptz)`, `updated_at (timestamptz)`.
- **`auth_sessions`:** `id (uuid)`, `user_id (uuid)`, `family_id (uuid)`, `token_hash (text)`, `user_agent (text)`, `ip_address (text)`, `expires_at (timestamptz)`, `revoked_at (timestamptz)`, `revoke_reason (text)`, `replaced_by_id (uuid)`, `created_at (timestamptz)`, `last_used_at (timestamptz)`.
- **`auth_tokens`:** `id (uuid)`, `user_id (uuid)`, `purpose (text)`, `token_hash (text)`, `expires_at (timestamptz)`, `used_at (timestamptz)`, `created_ip (text)`, `created_at (timestamptz)`.
- **`auth_rate_limits`:** `key (text)`, `count (integer)`, `window_start (timestamptz)`, `locked_until (timestamptz)`.
- **`sessions`, `consultations`, `reports`, `prompts`:** Seluruh kolom (`jsonb`, `uuid`, `boolean`, `integer`, `text`, `timestamptz`) cocok 100% dengan `db/schema.sql`, `api/riwayat.js`, dan `api/laporan.js`.

### 8.2 Primary Key, Foreign Key, Unique, & Check Constraints (Diverifikasi via `pg_constraint`)
- **Primary Keys (8/8 PASS):** `users_pkey (id)`, `sessions_pkey (id)`, `consultations_pkey (id)`, `reports_pkey (id)`, `prompts_pkey (id)`, `auth_sessions_pkey (id)`, `auth_tokens_pkey (id)`, `auth_rate_limits_pkey (key)`.
- **Foreign Keys (8/8 PASS):**
  - `auth_sessions_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
  - `auth_sessions_replaced_by_id_fkey`: `FOREIGN KEY (replaced_by_id) REFERENCES auth_sessions(id) ON DELETE SET NULL`
  - `auth_tokens_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
  - `sessions_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL`
  - `consultations_user_id_fkey` & `consultations_session_id_fkey`: `ON DELETE SET NULL`
  - `reports_user_id_fkey` & `reports_consultation_id_fkey`: `ON DELETE SET NULL`
- **Unique Constraints (5/5 PASS):** `users_email_key (email)`, `auth_sessions_token_hash_key (token_hash)`, `auth_tokens_token_hash_key (token_hash)`, `sessions_session_token_key (session_token)`, `prompts_nama_key (nama)`.
- **Check Constraint (1/1 PASS):** `auth_tokens_purpose_check`: `CHECK ((purpose = ANY (ARRAY['email_verification'::text, 'password_reset'::text])))`.

### 8.3 Indeks & Fungsi Pemeliharaan (Diverifikasi via `pg_index` & `pg_proc`)
- **Total 25 indeks terverifikasi**, termasuk:
  - **`idx_users_email_lower` (`UNIQUE`):** `CREATE UNIQUE INDEX idx_users_email_lower ON public.users USING btree (lower(email))` — **PASS**
  - **`idx_users_status`:** `ON public.users USING btree (status)` — **PASS**
  - **`idx_auth_sessions_active_user` (Partial):** `ON public.auth_sessions USING btree (user_id) WHERE (revoked_at IS NULL)` — **PASS**
  - **`idx_auth_tokens_active_lookup` (Partial):** `ON public.auth_tokens USING btree (token_hash, purpose) WHERE (used_at IS NULL)` — **PASS**
  - **`idx_auth_sessions_{user_id,family_id,expires_at}`**, **`idx_auth_tokens_{user_purpose,expires_at}`**, **`idx_auth_rate_limits_window`**, **`idx_sessions_user_created`**, **`idx_reports_user_id`** — **PASS**
- **Fungsi Retensi (`pg_proc`):** `bersihkan_data_kedaluwarsa()` terverifikasi ada dengan return `TABLE(auth_tokens_dihapus integer, auth_sessions_dihapus integer, rate_limits_dihapus integer, riwayat_lama_dihapus integer)` — **PASS**.

### 8.4 RLS & Policies (Diverifikasi via `pg_class` & `pg_policies`)
- Seluruh **8/8 tabel** memiliki `relrowsecurity = true` dan `relforcerowsecurity = false`.
- **`pg_policies` pada schema `public`:** **`0` policy** — seluruh akses PostgREST publik (`anon`/`authenticated`) berada dalam mode **default-deny**, sementara backend serverless yang terhubung sebagai role `postgres` (`rolbypassrls = true`) memiliki akses penuh `SELECT/INSERT/UPDATE/DELETE`.

---

## 9. Hasil Koneksi PostgreSQL (`PASS`)

- **Modul Diuji:** `lib/db.js` (`dapatkanPool`, `tanya`, `dalamTransaksi`) langsung terhadap `warismu-staging`.
- **Hasil:**
  - Koneksi TLS ke Supabase Transaction Pooler port `6543` **BERHASIL** (`PostgreSQL 17.12`, `current_database() = postgres`, `current_user = postgres`).
  - Query sederhana `SELECT 1 AS ok, current_user AS role, now() AS server_time` via `tanya()` **PASS** (`latencyMs: 1063 ms` pada koneksi awal dari lokal).
  - Transaksi `BEGIN` → `SAVEPOINT` → `SELECT ... FOR UPDATE` → `ROLLBACK` via `dalamTransaksi()` **PASS** bersih di atas Transaction Pooler port `6543`.

---

## 10. Hasil Smoke Test Database (`PASS`)

Dijalankan langsung terhadap `warismu-staging` dengan `NODE_ENV=production` (memastikan mode memori rate limiter 100% nonaktif) dan seluruh data dummy di-rollback / dibersihkan (`runId: 0bdfd0c141ce`):

| No | Skenario Smoke Test Live PostgreSQL | Status | Bukti Hasil Aktual |
|---:|---|---|---|
| 1 | Koneksi & query sederhana (`tanya`) | **PASS** | `ok = 1`, `role = postgres`, `1063 ms`. |
| 2 | Insert user + pencarian `WHERE lower(email) = $1` | **PASS** | Akun dummy huruf campuran ditemukan oleh pencarian lowercase (`rowCount = 1`). |
| 3 | Penegakan unique index `idx_users_email_lower` | **PASS** | Insert duplikat beda kapitalisasi ditolak PostgreSQL dengan **`SQLSTATE 23505`**. |
| 4 | Penegakan `CHECK` constraint `auth_tokens.purpose` | **PASS** | Insert `purpose = 'invalid_purpose'` ditolak PostgreSQL dengan **`SQLSTATE 23514`**. |
| 5 | `SELECT ... FOR UPDATE` + conditional `UPDATE ... WHERE used_at IS NULL RETURNING id` (`H-01`) | **PASS** | Klaim pertama `rowCount = 1`, klaim kedua `rowCount = 0`. |
| 6 | `SELECT ... FROM auth_sessions s JOIN users u ... FOR UPDATE OF s` (`H-02`) | **PASS** | Query lock join berjalan bersih di pooler `6543` (`rowCount = 1`). |
| 7 | Atomisitas `ROLLBACK` transaksi (`dalamTransaksi`) | **PASS** | Setelah rollback, `users = 0`, `auth_tokens = 0`, `auth_sessions = 0`. |
| 8 | Pembersihan data uji pasca semua pengujian | **PASS** | Seluruh 8 tabel terverifikasi memiliki **`0` baris tersisa**. |

---

## 11. Hasil Pengujian Atomic Rate Limiter (`PASS` — Setelah Perbaikan Bug Live `42883`)

### 11.1 Temuan Kritis pada Pengujian Live Pertama (Tertangkap Berkat Staging!)
- Pada percobaan live pertama terhadap PostgreSQL 17.12, query `cekRateLimit()` di `lib/rateLimit.js:135-177` **GAGAL** dengan error nyata dari PostgreSQL:
  ```text
  SQLSTATE 42883: function make_interval(secs => text) does not exist
  ```
- **Akar Masalah:** Ekspresi polimorfik `GREATEST($3, $4)` pada `lib/rateLimit.js:141, 159` membuat PostgreSQL menyimpulkan tipe parameter tak bertipe (`unknown`) dari `pg` sebagai `text`, sehingga pemanggilan `make_interval(secs => text)` gagal. Bug ini sebelumnya tidak terdeteksi oleh simulator JavaScript in-memory dan akan menyebabkan seluruh endpoint autentikasi mengembalikan `503 RATE_LIMIT_UNAVAILABLE` di staging/produksi jika tidak diuji live.
- **Perbaikan yang Dilakukan (`lib/rateLimit.js:131-178`):** Menambahkan explicit PostgreSQL type cast (`$1::text`, `$2::int`, `$3::double precision`, `$4::double precision`) pada seluruh parameter query upsert atomik tanpa mengubah satu pun logika bisnis atau perilaku rate limit.

### 11.2 Hasil Pengujian Live Ulang pada PostgreSQL 17.12 (`warismu-staging`)

| Skenario Uji Live `lib/rateLimit.js` | Konfigurasi | Hasil Aktual PostgreSQL 17.12 | Status |
|---|---|---|---|
| **Uji Sequential + Pre-check (`langsungTambah: false`)** | `maks = 3`, `jendelaDetik = 60`, `cooldownDetik = 0` | Panggilan 1–3: `boleh: true` (`sisa: 2, 1, 0`); panggilan 4: `boleh: false` (`retryAfterSeconds: 57`); pre-check `langsungTambah: false`: `boleh: false` (`retryAfterSeconds: 57`); DB: `count = 3`, `has_lock = true`. | **PASS** |
| **Uji Cooldown (`WHEN $4::double precision > 0`)** | `maks = 3`, `jendelaDetik = 60`, `cooldownDetik = 30` | Panggilan 1: `boleh: true` (`sisa: 2`); panggilan 2 langsung: `boleh: false` (`retryAfterSeconds: 27`). | **PASS** |
| **Uji Concurrency Paralel Nyata (`Promise.all`)** | **10 request paralel simultan**, `maks = 5`, `jendelaDetik = 60` | Tepat **`allowedCount = 5`**, **`blockedCount = 5`**, dan state DB tepat **`count = 5`, `has_lock = true`** — **0 overshoot, 0 inkonsistensi**. | **PASS** |
| **Pembersihan Record Uji (`resetRateLimit`)** | Hapus hanya 3 key dummy milik `runId` | `auth_rate_limits` dan seluruh 7 tabel lain kembali **`0` baris**. | **PASS** |

---

## 12. Hasil Regression Test Lokal dan Production Build (`PASS`)

Dijalankan ulang setelah perbaikan cast PostgreSQL di `lib/rateLimit.js`:

| Pemeriksaan | Perintah | Status | Hasil Aktual |
|---|---|---|---|
| **Automated Test Suite** | `npm --prefix warismu test` | **PASS** | **80/80 PASS**, `0 fail`, `0 skipped` (`7881.80 ms`, exit code `0`) — 0 regresi Autentikasi, Faraid (`26/26`), AI Chat (`6/6`), dan Staging Readiness (`S5B-01`–`S5B-03`). |
| **Production Build** | `npm --prefix warismu run build` | **PASS** | `vite v8.3.4`, `60 modules transformed`, `2.90 s` (`dist/index.html` `1.37 kB`, `index-BXqGb59m.css` `122.53 kB`, `index-wEFb8Ftz.js` `323.20 kB`, exit code `0`). |

---

## 13. Semua Temuan dan Risiko yang Masih Tersisa

1. **`[FIXED DI FASE 5C]` Bug `SQLSTATE 42883` pada `lib/rateLimit.js`:** Ditemukan pada uji live PostgreSQL 17.12 dan telah diperbaiki dengan explicit cast (`$1::text`, `$2::int`, `$3::double precision`, `$4::double precision`), lalu diverifikasi `PASS` baik pada PostgreSQL staging nyata (termasuk 10-way parallel concurrency) maupun 80/80 unit test.
2. **`[BELUM DIUJI — LINGKUP FASE 5D]` Deployment Vercel Staging, `APP_BASE_URL` Aktual, & Pengiriman Email Staging:** `APP_BASE_URL` di `.env.staging.local` belum diverifikasi terhadap deployment Vercel Staging nyata; alur browser HTTPS (`SameSite=Strict; Secure; HttpOnly`), email verifikasi/reset via Brevo/Resend di Vercel Staging, dan E2E multi-tab masih berstatus **`NOT TESTED`** (bagian dari Fase 5D).
3. **`[TINDAKAN GIT]` Commit pada Branch `staging`:** Perubahan Fase 1–5C (termasuk perbaikan `lib/rateLimit.js`) berada di working tree branch `staging` dan belum di-commit/di-push.
4. **`[CATATAN MINOR NON-BLOCKER]`:**
   - `DATABASE_URL` di `.env.staging.local` belum menyertakan query `?pgbouncer=true` (tidak menjadi masalah untuk driver `pg` v8.23.1, namun boleh ditambahkan di Vercel Staging agar konsisten dengan `.env.example`).
   - Fungsi `bersihkan_data_kedaluwarsa()` (`002_rls_and_indexes.sql:51`) belum memakai `SET search_path = public` (peringatan minor Supabase Security Advisor) dan belum dijadwalkan di `pg_cron`.
   - `users.status` belum memiliki `CHECK` constraint di level DB (saat ini dijaga oleh aplikasi).
   - `lib/db.js:16` memakai `ssl: { rejectUnauthorized: false }` untuk kompatibilitas pooler Supabase.

---

## 14. Langkah Berikutnya untuk Fase 5D (Tidak Dijalankan Otomatis)

1. **Tinjau & Commit Perubahan di Branch `staging`:** Review `git status` dan commit perubahan Fase 1–5C ke branch `staging` (jangan push ke `main` sebelum Fase 5D lulus).
2. **Setup Deployment Vercel Staging (Fase 5D):**
   - Push branch `staging` ke remote dan hubungkan ke proyek/environment Vercel Staging terpisah (dengan domain HTTPS stabil).
   - Isi seluruh Environment Variables Staging pada Vercel (`DATABASE_URL` milik `warismu-staging`, `JWT_SECRET` staging, `APP_BASE_URL` HTTPS staging, strategi email staging pilihan — Brevo Verified Single Sender atau Resend berdomain, serta API key LLM).
3. **Jalankan Pengujian End-to-End (E2E) Browser & Email Nyata di Vercel Staging (Fase 5D):**
   - Register → Terima Email → Verify Email → Login → Refresh (`F5` & cek cookie `HttpOnly; Secure; SameSite=Strict`) → Chat + Riwayat + Laporan → Multi-Tab Logout → Forgot Password → Reset Password (cek pencabutan sesi instan) → Rate Limiting 429 live.

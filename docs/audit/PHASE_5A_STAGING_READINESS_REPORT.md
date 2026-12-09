# Laporan Audit Kesiapan Staging WarisMu — Tahap 5A

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Tahap:** Tahap 5A — Audit Kesiapan Staging (Read-Only)
- **Tanggal Audit:** 30 November 2026
- **Stack Terverifikasi:** Vue 3 + Vite (`vite v8.3.4`), Vercel Serverless Functions (Node.js ESM), Supabase PostgreSQL (`pg v8.23.1`), JWT HS256 + Cookie `HttpOnly` Refresh Token, Resend/Brevo HTTP Email Adapter
- **Dokumen Rujukan yang Diperiksa:**
  - `docs/audit/AUTHENTICATION_AUDIT.md`
  - `docs/audit/PHASE_1_IMPLEMENTATION_REPORT.md`
  - `docs/audit/PHASE_2_IMPLEMENTATION_REPORT.md`
  - `docs/audit/PHASE_3_IMPLEMENTATION_REPORT.md`
  - `docs/audit/PHASE_3_EMAIL_LOCAL_TEST_REPORT.md`
  - `docs/audit/PHASE_4_IMPLEMENTATION_REPORT.md`
- **Status Kesimpulan:** **`READY WITH CONDITIONS`**

> [!IMPORTANT]
> Audit ini dijalankan secara **READ-ONLY** terhadap kode sumber, Git, database, dan infrastruktur. Tidak ada file proyek yang diubah, tidak ada commit/push/deploy, tidak ada migrasi SQL yang dijalankan, dan tidak ada nilai rahasia (API key, JWT secret, password, atau connection string) yang dibaca atau dicetak.

---

## 1. Ringkasan Kondisi Repositori

Berdasarkan eksekusi `git status --short --branch`, `git branch -a`, `git log -n 5 --oneline --decorate`, `git stash list`, dan `git diff --stat` pada direktori `warismu/`:

| Aspek Repositori | Kondisi Aktual | Bukti / Keterangan |
|---|---|---|
| **Branch Aktif** | `main` (`main...origin/main`) | Hanya ada 1 branch lokal (`main`) dan 1 remote tracking (`origin/main`). **Belum ada branch `staging` terpisah.** |
| **Commit Terakhir (`HEAD`)** | `c1a7d12` (`push 81%`) | Seluruh pekerjaan Fase 1–4 belum di-commit; riwayat sebelumnya: `95d5f71`, `19b9e2d`, `9ed2c29`, `83dd66a`. |
| **Perubahan Belum Di-commit** | **25 file dimodifikasi**, **13 file baru (untracked)**, **0 file terhapus** | Total **38 file** pada working tree (`+1805` insertions, `-575` deletions pada 25 file termodifikasi). |
| **Git Stash** | Kosong (`0` entri) | Tidak ada perubahan tersembunyi di stash. |
| **Konflik Merge / Status Index** | Tidak ada merge conflict; tidak ada perubahan yang sudah di-stage | Namun terdapat **risiko operasional tinggi**: seluruh perubahan Fase 1–4 masih uncommitted di `main` (rawan hilang jika terjadi reset/checkout paksa, atau rawan langsung ter-deploy ke produksi jika tidak sengaja di-push ke `main`). |
| **Line Ending (CRLF vs LF)** | Peringatan `LF will be replaced by CRLF` pada 25 file | Tidak terdapat file `.gitattributes` untuk menstandarkan LF lintas OS (Windows vs Linux build runner Vercel). |

### Daftar File Baru (13 File Untracked) & Dimodifikasi (25 File) Sejak Commit `c1a7d12`

- **File Dimodifikasi (25):** `.env.example`, `api/auth/[action].js`, `api/laporan.js`, `api/lib/auth.js`, `api/lib/cookies.js`, `api/lib/mailer.js`, `api/lib/rateLimit.js`, `api/riwayat.js`, `db/migrations/001_auth_enhancement.sql`, `db/migrations/001_auth_enhancement_rollback.sql`, `db/schema.sql`, `index.html`, `src/components/ChatSidebar.vue`, `src/lib/akun.js`, `src/pages/ChatPage.vue`, `src/pages/LoginPage.vue`, `src/pages/RegisterPage.vue`, `src/pages/ResetPasswordPage.vue`, `src/pages/VerifyEmailPage.vue`, `src/router/index.js`, `tests/auth.test.js`, `tests/forgot-password.test.js`, `tests/integration/email-real.integration.mjs`, `vercel.json`, `vite.config.js`.
- **File Baru / Untracked (13):** `api/lib/devProxy.js`, `src/lib/routeGuard.js`, `src/lib/urlToken.js`, `tests/auth-phase1.test.js`, `tests/auth-phase2.test.js`, `tests/auth-phase4.test.js`, `tests/email-phase3.test.js`, `docs/audit/AUTHENTICATION_AUDIT.md`, `docs/audit/PHASE_1_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_2_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_3_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_3_EMAIL_LOCAL_TEST_REPORT.md`, `docs/audit/PHASE_4_IMPLEMENTATION_REPORT.md`. *(Ditambah laporan ini `docs/audit/PHASE_5A_STAGING_READINESS_REPORT.md`).*
- **File Terhapus:** `0` file.

---

## 2. Status Keamanan File dan Environment

| Pemeriksaan Keamanan | Status | Bukti Aktual |
|---|---|---|
| **Pelacakan `.env` / `.env.local` di Git saat ini** | **AMAN** | `git ls-files` tidak mengandung `.env`, `.env.local`, `.vercel`, atau file kunci privat. `git status --ignored --short` menampilkan `!! .env.local`, `!! .vercel/`, `!! dist/`, `!! node_modules/`. |
| **Riwayat Git untuk kebocoran `.env*`** | **AMAN** | `git log --all --stat -- .env .env.local .env.staging .env.production` menghasilkan output kosong (belum pernah ter-commit sepanjang sejarah repositori). |
| **Scan pola rahasia di source code & file untracked** | **AMAN** | `git grep` & `Select-String` untuk pola API key (`xkeysib-`, `re_...`, `AIzaSy...`, `sk-or-v1-...`, `nvapi-...`, `postgresql://postgres...`) pada seluruh file tracked dan untracked tidak menemukan rahasia nyata (hanya 1 string uji dummy `'xkeysib-mock-key'` pada `tests/forgot-password.test.js:537`). |
| **Pemeriksaan `.env.example`** | **AMAN (Perlu Kelengkapan Dokumentasi)** | `.env.example` (baris `1-91`) hanya berisi placeholder dan bebas rahasia. Namun 4 variabel opsional yang dibaca kode belum tercantum di `.env.example`: `TRUST_PROXY` (`api/lib/auth.js:202`), `COOKIE_SAMESITE` (`api/lib/cookies.js:10`), `OPENROUTER_SITE_URL`/`OPENROUTER_SITE_NAME` (`api/lib/llmRouter.js:482-483`), dan `FARAIDH_TIMEOUT_MS` (`api/lib/faraidh.js:56`). |
| **Celah Aturan `.gitignore` untuk File Staging** | **PERLU PERBAIKAN (Medium)** | `.gitignore:16-18` hanya mencantumkan `.env`, `.env.local`, dan `.env.*.local`. Hasil `git check-ignore -v` membuktikan **`.env.staging` dan `.env.production` TIDAK diabaikan oleh `.gitignore`**! Jika file `.env.staging` dibuat di mesin lokal, `git add` akan melacaknya. |
| **Paparan Rahasia ke Bundle Frontend (`VITE_*`)** | **AMAN** | `git grep "import.meta.env" src/` mengembalikan 0 kecocokan. Seluruh rahasia hanya dibaca di backend serverless (`api/`) via `process.env`. |

---

## 3. Status Perubahan Fase 1–4

Seluruh implementasi Fase 1 sampai Fase 4 terverifikasi **masih utuh dan tersedia lengkap** di working tree:

| Fase | Target Temuan | Bukti Keberadaan Kode & Test | Status di Working Tree |
|---|---|---|---|
| **Fase 1** | `H-01` s.d. `H-04` | `api/auth/[action].js` (`FOR UPDATE` verify & refresh + `WHERE lower(email) = $1`), `db/migrations/001_auth_enhancement.sql:10-55` (idempotent backfill + conditional unique index), `db/schema.sql:18`, `tests/auth-phase1.test.js` (6/6 PASS). | **UTUH (Uncommitted)** |
| **Fase 2** | `M-01` s.d. `M-10` | `api/lib/rateLimit.js:134-178` (atomic upsert + fail-closed `503`), `api/lib/auth.js:135-185, 200-224` (`verifikasiSesiAktif`, anti-spoof IP), `api/riwayat.js:12`, `api/laporan.js:5`, `src/lib/routeGuard.js`, `src/router/index.js`, `src/lib/akun.js` (cross-tab sync, anti double-refresh, preservasi `migrasi_chat`), `src/pages/ChatPage.vue` (`galatRiwayat`), `tests/auth-phase2.test.js` (11/11 PASS). | **UTUH (Uncommitted)** |
| **Fase 3** | `C-01` (Email Resend/Brevo) | `api/lib/mailer.js` (single provider eksplisit, validasi URL & sender produksi, sanitasi log), `index.html:8`, `vercel.json:6-13` (`Referrer-Policy: no-referrer`), `tests/email-phase3.test.js` (6/6 PASS), `tests/integration/email-real.integration.mjs` (teruji lokal ke `delivered@resend.dev`). | **UTUH (Uncommitted)** |
| **Fase 4** | `L-01` s.d. `L-07` | `src/lib/urlToken.js` (`fetchJsonDenganTimeout`, `bersihkanTokenDariRoute`), `api/lib/auth.js:16-123` (`JWT_ISSUER`, `JWT_AUDIENCE`, dynamic TTL), `api/lib/cookies.js:9-65` (`SameSite=Strict`, `VERCEL` HTTPS check), `api/lib/devProxy.js` + `vite.config.js:119` (`req.socket`), `src/components/ChatSidebar.vue:17, 33`, `tests/auth-phase4.test.js` (7/7 PASS). | **UTUH (Uncommitted)** |

---

## 4. Hasil Audit Migrasi Database

Audit dilakukan menyeluruh terhadap `db/schema.sql` (113 baris), `db/migrations/001_auth_enhancement.sql` (101 baris), `db/migrations/001_auth_enhancement_rollback.sql` (36 baris), `db/migrations/002_rls_and_indexes.sql` (88 baris), `api/lib/db.js` (44 baris), dan seluruh query SQL di `api/auth/[action].js`, `api/lib/auth.js`, `api/lib/rateLimit.js`, `api/riwayat.js`, dan `api/laporan.js`.

### 4.1 Pemeriksaan Tabel, Foreign Key, Constraint, & Indeks

| Objek Database | Bukti Skema | Kesesuaian dengan Kode API Terbaru | Catatan Audit |
|---|---|---|---|
| **D1 `users`** | `db/schema.sql:5-19`, `001_auth_enhancement.sql:10-55` | **SESUAI 100%.** Semua kolom yang dipakai API (`id`, `email`, `password_hash`, `nama`, `role`, `status`, `email_verified_at`, `password_changed_at`, `created_at`, `updated_at`) tersedia. | Tidak ada `CHECK` constraint eksplisit pada `users.status` (validasi nilai `'pending_verification'`, `'active'`, `'suspended'` dijaga di aplikasi). |
| **Unique Index `lower(email)`** | `db/schema.sql:18` (`idx_users_email_lower` UNIQUE); `001_auth_enhancement.sql:37, 50-51` (`idx_users_email_lower` biasa + `idx_users_email_lower_unique` UNIQUE) | **SESUAI 100%** dengan 4 query `WHERE lower(email) = $1` (`api/auth/[action].js:154, 202, 434, 564, 952`). | **Catatan Minor Redundansi:** Jika jalur upgrade (`001` setelah skema lama) atau `schema.sql` lalu `001` dijalankan, akan terbentuk 2 indeks pada ekspresi identik `(lower(email))`. Tidak menyebabkan error, hanya overhead penulisan kecil. |
| **D6 `auth_sessions`** | `db/schema.sql:67-84, 113`, `001_auth_enhancement.sql:59-76`, `002_rls_and_indexes.sql:45-47` | **SESUAI 100%** dengan `handleLogin`, `handleRefresh` (`FOR UPDATE OF s`), `handleLogout`, `handleResetPassword`, dan `verifikasiSesiAktif()` (`api/lib/auth.js:142-149`). | FK `user_id REFERENCES users(id) ON DELETE CASCADE` dan self-FK `replaced_by_id REFERENCES auth_sessions(id) ON DELETE SET NULL` valid dan aman terhadap delete cascade. |
| **D7 `auth_tokens`** | `db/schema.sql:87-99, 112`, `001_auth_enhancement.sql:79-91`, `002_rls_and_indexes.sql:41-43` | **SESUAI 100%** dengan `handleRegister`, `handleVerifyEmail` (`FOR UPDATE`), `handleResendVerification`, `handleForgotPassword`, `handleValidateResetToken` (`JOIN users`), `handleResetPassword`. | Memiliki `CHECK (purpose IN ('email_verification', 'password_reset'))`, `token_hash UNIQUE NOT NULL`, FK `ON DELETE CASCADE`, dan partial index `idx_auth_tokens_active_lookup`. |
| **D8 `auth_rate_limits`** | `db/schema.sql:102-109`, `001_auth_enhancement.sql:94-101` | **SESUAI 100%** dengan `api/lib/rateLimit.js:103, 135-177, 187, 214`. | PK `key TEXT` mendukung `ON CONFLICT (key) DO UPDATE`. **Wajib uji live Postgres** untuk query `make_interval(secs => GREATEST($3, $4))` & `WHEN $4 > 0` pada `api/lib/rateLimit.js:135-177` (belum pernah menyentuh engine PostgreSQL nyata). |
| **D2–D5 (`sessions`, `consultations`, `reports`, `prompts`)** | `db/schema.sql:22-64, 110-111`, `002_rls_and_indexes.sql:35-39` | **SESUAI 100%** dengan `api/riwayat.js` (`sessions`) dan `api/laporan.js` (`reports`). | FK memakai `ON DELETE SET NULL`, sehingga fungsi retensi `DELETE FROM sessions` tidak melanggar FK `consultations.session_id`. |
| **Row Level Security (RLS)** | `002_rls_and_indexes.sql:25-32` | **SESUAI** bila koneksi `pg` memakai role `postgres` (table owner / bypass RLS). | **Perhatian Kritis Staging:** `db/schema.sql` **tidak mengaktifkan RLS** dan **tidak membuat `bersihkan_data_kedaluwarsa()`**, sehingga `002_rls_and_indexes.sql` **wajib** ikut dijalankan pada staging! Selain itu, bila `DATABASE_URL` staging memakai role non-owner tanpa `BYPASSRLS`, seluruh query `/api/*` akan gagal/mengembalikan 0 baris. |

### 4.2 Audit Keamanan & Urutan Eksekusi Migrasi

| Kriteria Audit | Hasil | Penjelasan & Bukti |
|---|---|---|
| **Aman pada database kosong?** | **YA, JIKA mengikuti urutan yang benar** | **`001_auth_enhancement.sql` TIDAK boleh dijalankan langsung pada DB kosong** karena baris `22` menjalankan `ALTER TABLE users` (akan gagal `relation "users" does not exist`). Untuk DB staging kosong, urutan wajib adalah: **(1) `db/schema.sql`** → **(2) `db/migrations/002_rls_and_indexes.sql`**. |
| **Aman dijalankan ulang (Idempotent)?** | **YA** | • `db/schema.sql`: seluruh `CREATE TABLE` dan `CREATE [UNIQUE] INDEX` memakai `IF NOT EXISTS`.<br>• `001_auth_enhancement.sql:10-35`: blok `DO $$` mengecek `information_schema.columns` untuk `email_verified_at`; backfill legacy hanya berjalan satu kali pada upgrade DB lama dan **tidak pernah** mengubah akun `pending_verification` atau `suspended` saat dijalankan ulang.<br>• `002_rls_and_indexes.sql`: `ALTER TABLE IF EXISTS ... ENABLE ROW LEVEL SECURITY`, `CREATE INDEX IF NOT EXISTS`, dan `CREATE OR REPLACE FUNCTION` aman dijalankan ulang. |
| **Urutan eksekusi benar?** | **YA (2 jalur jelas)** | • **DB Staging Kosong (Baru):** `db/schema.sql` → `db/migrations/002_rls_and_indexes.sql`.<br>• **DB Eksisting Legacy (Upgrade dari D1–D5 lama):** `db/migrations/001_auth_enhancement.sql` → `db/migrations/002_rls_and_indexes.sql`.<br>• **Jangan jalankan `001_auth_enhancement_rollback.sql`** kecuali saat rollback terencana (bersifat destruktif: `DROP TABLE auth_sessions/auth_tokens/auth_rate_limits` & `DROP COLUMN` pada `users`). |
| **Tidak menghapus data tanpa alasan?** | **YA** | `schema.sql`, `001_auth_enhancement.sql`, dan `002_rls_and_indexes.sql` tidak mengeksekusi `DELETE` atau `DROP` data saat dijalankan. Fungsi `bersihkan_data_kedaluwarsa()` (`002_rls_and_indexes.sql:51-88`) hanya didefinisikan, tidak dipanggil otomatis saat migrasi. |
| **Tidak berkonflik dengan skema bawaan Supabase?** | **YA** | Seluruh 8 tabel dibuat di schema `public` (tidak menyentuh `auth.users`, `storage.*`, `realtime.*`, atau `extensions.*`). Fungsi `gen_random_uuid()` tersedia native di PostgreSQL 13+ / Supabase. Catatan minor: `bersihkan_data_kedaluwarsa()` belum menyertakan `SET search_path = public` (berpotensi memunculkan warning minor di Supabase Security Advisor). |
| **Kompatibilitas transaksi & PgBouncer (`api/lib/db.js`)** | **KOMPATIBEL (Wajib Smoke Test Live)** | `api/lib/db.js:14-43` menggunakan `Pool({ max: 5, ssl: { rejectUnauthorized: false } })`, query unnamed (aman untuk Supabase Transaction Pooler port `6543`), dan `client = pool.connect()` untuk `BEGIN`/`COMMIT`/`ROLLBACK` sehingga `SELECT ... FOR UPDATE` (`handleVerifyEmail`, `handleRefresh`, `handleResendVerification`) tetap berada dalam 1 koneksi transaksi. |

---

## 5. Status Kesiapan Database Staging

- **Status Desain & Skrip SQL:** **SIAP** untuk diinisialisasi pada instance database staging baru dengan urutan **`db/schema.sql` → `db/migrations/002_rls_and_indexes.sql`**.
- **Status Infrastruktur & Verifikasi Live:** **BELUM TERVERIFIKASI (`NOT TESTED`)** — belum ada instance Supabase Staging yang terhubung dan belum ada eksekusi SQL aktual terhadap PostgreSQL nyata.
- **Informasi yang Diperlukan untuk Menyiapkan Database Staging (Tanpa Meminta Kredensial Produksi):**
  1. Proyek Supabase baru yang **terpisah 100%** dari Supabase Production (mis. `warismu-staging`).
  2. Connection string **Transaction Pooler (port `6543`)** milik proyek staging tersebut dengan role `postgres` (agar bypass RLS untuk `/api/*`), disimpan **hanya** di Vercel Staging Environment Variables (bukan di Git).
  3. Verifikasi manual pasca-eksekusi SQL di Supabase Staging SQL Editor:
     - Pastikan 8 tabel (`users`, `sessions`, `consultations`, `reports`, `prompts`, `auth_sessions`, `auth_tokens`, `auth_rate_limits`) terbuat di schema `public`.
     - Pastikan `relrowsecurity = true` pada seluruh 8 tabel (`pg_class`) dan tidak ada policy publik pada `pg_policies`.
     - Pastikan `idx_users_email_lower` bertipe `UNIQUE` (`pg_indexes`).
     - Uji live query `cekRateLimit()` (`make_interval`), transaksi `handleRegister` → `handleVerifyEmail` → `handleLogin` → `handleRefresh` (2 paralel) → `handleResetPassword` → `handleLogout`.

---

## 6. Kebutuhan Environment Staging

### 6.1 Variabel Environment Backend (Vercel Staging) & Frontend

- **Frontend (`src/`):** **0 variabel `VITE_*` diperlukan.** Semua request memakai path relatif same-origin (`/api/auth/*`, `/api/chat`, `/api/riwayat`, `/api/laporan`).
- **Backend (`api/`):** Semua variabel berikut harus dikonfigurasi terpisah di **Vercel Environment Variables khusus Staging/Preview** (jangan pernah menyalin kredensial produksi):

| Kategori | Variabel | Wajib / Opsional | Kebutuhan & Aturan Khusus Staging |
|---|---|---|---|
| **Database** | `DATABASE_URL` | **Wajib** | Connection string **Supabase Staging** (port `6543` pooler, role `postgres`), **terpisah dari produksi**. |
| **Autentikasi & JWT** | `JWT_SECRET` | **Wajib** | String acak kriptografis **>= 32–64 byte** (`apakahJwtSecretKuat()`, `api/lib/auth.js:20, 52-54`), **wajib berbeda dari production**. |
| | `JWT_ACCESS_EXPIRES_IN` | Opsional (`15m`) | Dapat diset `15m` (atau sementara `1m` saat uji expired JWT di staging). |
| | `REFRESH_TOKEN_TTL_DAYS` | Opsional (`7`) | Default `7` hari (`api/lib/auth.js:19, 46-50`). |
| | `EMAIL_VERIFY_TTL_HOURS` | Opsional (`24`) | Default `24` jam (`api/lib/mailer.js:75-78`). |
| | `PASSWORD_RESET_TTL_MINUTES` | Opsional (`30`) | Default `30` menit (`api/lib/mailer.js:70-73`). |
| **URL & Cookie** | `APP_BASE_URL` | **Wajib** | URL **HTTPS staging yang stabil** (tanpa trailing slash), mis. `https://warismu-staging.vercel.app` atau `https://staging.<domain>`. **Wajib cocok dengan domain tempat tester membuka aplikasi** agar cookie `SameSite=Strict` dan `cekSameOrigin()` sinkron. |
| | `COOKIE_SAMESITE` | Opsional (`Strict`) | Default `Strict` (`api/lib/cookies.js:9-13`). Pertahankan `Strict` di staging untuk memverifikasi perilaku nyata di browser HTTPS. |
| **Email Transaksional** | `EMAIL_PROVIDER` | **Wajib** | `resend` atau `brevo` (lihat temuan kritis `apakahProduksi()` pada Bagian 6.2 & 8). |
| | `RESEND_API_KEY` / `BREVO_API_KEY` | **Wajib** | API key khusus staging/testing untuk provider yang dipilih. |
| | `EMAIL_FROM_NAME` | Opsional (`WarisMu`) | Mis. `WarisMu Staging` agar mudah dibedakan dari produksi di inbox. |
| | `EMAIL_FROM_ADDRESS` | **Wajib** | **Dilarang `@*.vercel.app`** (`mailer.js:187`). Pada Vercel Staging, **`onboarding@resend.dev` dan webmail Resend juga diblokir** oleh `apakahProduksi()` (`mailer.js:61, 196-213`). |
| | `EMAIL_TIMEOUT_MS` | Opsional (`8000`) | Default `8000` ms. |
| **AI / LLM (Chat)** | `GEMINI_API_KEY` *(+ cadangan: `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`)* | Opsional *(minimal 1 agar tidak jatuh ke Mock)* | Disarankan memakai API key/kuota terpisah atau terbatas untuk staging; `OPENROUTER_SITE_URL` opsional diset ke URL staging (`api/lib/llmRouter.js:482`). |

### 6.2 Konfigurasi Khusus Staging: Resend, CORS/Cookie, Vercel, & Data Dummy

1. **Perilaku Resend pada Vercel Staging (`api/lib/mailer.js:60-62, 196-213`):**
   - `apakahProduksi()` mengembalikan `true` setiap kali `NODE_ENV === 'production' || Boolean(process.env.VERCEL)`.
   - Di Vercel Preview/Staging, `VERCEL=1` dan `NODE_ENV=production` **selalu aktif**. Oleh karena itu, **`EMAIL_PROVIDER=resend` + `EMAIL_FROM_ADDRESS=onboarding@resend.dev` AKAN DITOLAK (`503` / `INVALID_EMAIL_SENDER_PRODUCTION`)** pada deployment Vercel Staging.
   - Pilihan konfigurasi email yang bekerja di Vercel Staging:
     - **Opsi 1 (Terbaik, setara produksi):** Resend dengan domain/subdomain sendiri terverifikasi DNS (`noreply@staging.<domain>`).
     - **Opsi 2 (Tanpa beli domain & tanpa ubah kode):** `EMAIL_PROVIDER=brevo` + *Verified Single Sender* di Brevo (`api/lib/mailer.js:205` tidak memblokir webmail untuk Brevo).
     - **Opsi 3 (Hanya bila ingin `onboarding@resend.dev` di Vercel Staging):** Memerlukan penyesuaian kode terkontrol berbasis `process.env.VERCEL_ENV === 'production'` (di luar audit read-only ini), tetap memblokir `onboarding@resend.dev` di `production`, dan hanya dapat mengirim ke alamat email pemilik akun Resend & `delivered@resend.dev`.
2. **CORS & Cookie (`api/lib/cookies.js`, `api/auth/[action].js:60-88`, `src/lib/akun.js`):**
   - Tidak ada header `Access-Control-Allow-Origin` karena seluruh arsitektur adalah **Same-Origin** (frontend + `/api/*` di satu origin Vercel).
   - Cookie `warismu_rt` menggunakan `HttpOnly; SameSite=Strict; Path=/api/auth; Secure` (otomatis `Secure` di Vercel berkat `apakahHttps()` pada `api/lib/cookies.js:37`).
   - Pastikan **Vercel Deployment Protection** (SSO lock pada Preview) tidak memblokir tester/webhook bila memakai preview URL, atau gunakan proyek Vercel Staging terpisah dengan domain stabil.
3. **Konfigurasi Vercel (`vercel.json` & Struktur `api/`):**
   - `vercel.json:4`: `api/chat.js` dikonfigurasi `maxDuration: 60` (kompatibel Vercel Hobby modern & Pro).
   - `vercel.json:6-13`: Header `Referrer-Policy: no-referrer` sudah aktif global.
   - `vercel.json:14`: Rewrite SPA `/((?!api/).*) -> /index.html` sudah tepat (rute `/api/*` tidak tertimpa).
   - **PERINGATAN KRITIS VERCEL HOBBY PLAN (`api/` berisi 15 file `.js`):** Saat ini terdapat **15 file `.js`** di bawah `api/` (6 endpoint + 9 helper di `api/lib/` tanpa awalan underscore `_`). Lihat Bagian 8 (Blocker #1) untuk analisis lengkap.
4. **Kebutuhan Data Dummy Staging:**
   - Akun uji #1: Akun baru untuk alur lengkap Register → Verify Email → Login → Refresh → Simpan Riwayat Chat → Laporkan Jawaban → Forgot Password → Reset Password → Logout.
   - Akun uji #2: Akun `pending_verification` untuk uji blokir login `403 EMAIL_NOT_VERIFIED` & `resend-verification`.
   - Akun uji #3: Akun `suspended` (diubah via SQL Editor Staging) untuk uji blokir login/verify/reset `403` & pencabutan instan Access Token (`M-03`).
   - Akun uji #4: Akun dengan variasi kapitalisasi email (mis. `Uji.Staging@Domain.com`) untuk uji case-insensitivity (`H-03`).
   - Data kasus Faraid dummy (harta & ahli waris fiktif) untuk uji simpan/migrasi riwayat chat.
5. **Risiko Fatal Jika Staging Tidak Dipisahkan dari Production:**
   - Pengujian rate limit, brute-force, reset password, dan akun dummy akan **mencemari tabel `users`, `auth_sessions`, `auth_tokens`, `auth_rate_limits`** milik pengguna produksi serta mengunci IP tester/pengguna nyata.
   - Kesalahan migrasi atau rollback (`001_auth_enhancement_rollback.sql`) pada DB produksi akan **memutus seluruh sesi login pengguna nyata dan menghapus kolom verifikasi**.
   - Berbagi `JWT_SECRET` antara staging dan produksi memungkinkan token yang diterbitkan di staging dipakai mengakses endpoint produksi (cross-environment token replay).
   - Berbagi kuota/reputasi sender email produksi dengan pengujian bounce/spam staging dapat menurunkan deliverability domain utama.

---

## 7. Hasil Automated Test dan Build (Verifikasi Lokal Tahap 4)

Kedua perintah dijalankan ulang pada kondisi repositori saat ini (tanpa mengubah kode apa pun) dan dibandingkan terhadap baseline Fase 4:

| Perintah | Baseline Fase 4 | Hasil Verifikasi Tahap 5A | Status |
|---|---|---|---|
| `npm --prefix warismu test` | `77/77 PASS` (0 fail, 0 skipped) | **`77/77 PASS`, 0 FAIL, 0 SKIPPED** (`4790.26 ms`, exit code `0`) | **PASS (Konsisten)** |
| `npm --prefix warismu run build` | PASS (`60 modules transformed`) | **PASS** (`vite v8.3.4`, `60 modules transformed`, `2.37 s`, exit code `0`) | **PASS (Konsisten)** |

### Rincian Output Build Lokal
- `dist/index.html`: `1.37 kB` (gzip `0.71 kB`)
- `dist/assets/index-BXqGb59m.css`: `122.53 kB` (gzip `30.72 kB`)
- `dist/assets/index-wEFb8Ftz.js`: `323.20 kB` (gzip `94.63 kB`)

### Rincian Suite Automated Test (77/77 PASS)
- `tests/ai-chat.test.js` (`6/6`), `tests/auth-phase1.test.js` (`6/6`), `tests/auth-phase2.test.js` (`11/11`), `tests/auth-phase4.test.js` (`7/7`), `tests/auth.test.js` (`10/10`), `tests/email-phase3.test.js` (`6/6`), `tests/faraid.golden.test.js` (`26/26`), `tests/forgot-password.test.js` (`5/5`).

---

## 8. Risiko dan Blocker

| No | Tingkat | Kategori | Temuan & Bukti File/Baris | Dampak pada Staging |
|---:|---|---|---|---|
| **1** | **High / Potensial Blocker Deploy** | Vercel Hobby Limit | Folder `api/` saat ini berisi **15 file `.js`**: 6 endpoint (`api/chat.js`, `api/laporan.js`, `api/riwayat.js`, `api/auth/login.js`, `api/auth/register.js`, `api/auth/[action].js`) + **9 file helper di `api/lib/`** (`auth.js`, `cookies.js`, `db.js`, `devProxy.js`, `faraidh.js`, `faraidhLokal.js`, `llmRouter.js`, `mailer.js`, `rateLimit.js`) **tanpa awalan `_`**. Komentar `api/auth/[action].js:12-13` menyebut batas 12 fungsi Vercel Hobby Plan. | Pada Vercel Hobby Plan (maks. 12 Serverless Functions), setiap file `.js` di bawah `api/` tanpa awalan `_` dapat dihitung sebagai fungsi terpisah (`15 > 12`) dan menyebabkan **deployment staging gagal**. |
| **2** | **High / Kondisi Wajib** | Email Staging di Vercel | `api/lib/mailer.js:60-62` (`apakahProduksi()`) bernilai `true` saat `VERCEL` atau `NODE_ENV=production` aktif (termasuk Vercel Preview/Staging). Baris `196-213` memblokir `onboarding@resend.dev` dan webmail gratis pada Resend. | Pengujian email dengan Resend `onboarding@resend.dev` akan selalu gagal `503` di Vercel Staging, kecuali staging memakai domain terverifikasi Resend, memakai Brevo Verified Single Sender, atau ada penyesuaian terkontrol berbasis `VERCEL_ENV`. |
| **3** | **High / Risiko Operasional** | Git & Branching | Seluruh 38 file perubahan Fase 1–4 belum di-commit dan berada langsung di branch `main` (`git status --short --branch`). Tidak ada branch `staging`. | Risiko tinggi perubahan tidak sengaja ter-push langsung ke produksi (`main`) sebelum diuji di staging, atau hilang jika terjadi operasi Git yang keliru. |
| **4** | **Medium** | Keamanan `.gitignore` | `.gitignore:16-18` hanya mengabaikan `.env`, `.env.local`, dan `.env.*.local` — **tidak mengabaikan `.env.staging` atau `.env.production`** (dibuktikan dengan `git check-ignore -v`). | Risiko tidak sengaja meng-commit rahasia staging jika file `.env.staging` dibuat di mesin lokal. |
| **5** | **Medium** | SQL Live PostgreSQL & RLS | Query atomik `auth_rate_limits` dengan `make_interval(secs => ...)` (`api/lib/rateLimit.js:135-177`) dan `FOR UPDATE OF s` (`api/auth/[action].js:701`) belum pernah dijalankan pada engine PostgreSQL/Supavisor nyata; `002_rls_and_indexes.sql` wajib dijalankan agar RLS aktif dan `DATABASE_URL` wajib role bypass-RLS (`postgres`). | Potensi error tipe parameter SQL, kendala PgBouncer, atau `503 RATE_LIMIT_UNAVAILABLE` bila tabel/role belum tepat saat pertama kali dijalankan di staging. |
| **6** | **Medium** | Origin Staging & Cookie `SameSite=Strict` | `api/lib/cookies.js:10, 37, 46` menerapkan `SameSite=Strict; Secure; HttpOnly; Path=/api/auth`. Jika `APP_BASE_URL` tidak sama persis dengan domain HTTPS tempat pengguna membuka staging (mis. preview URL acak vs alias tetap), tautan email akan mendarat di origin berbeda. | Sesi cookie tidak terbawa atau pengujian end-to-end terpecah antar domain preview. |
| **7** | **Low** | Kebersihan Konfigurasi & Skema | (a) `.env.example` belum mendokumentasikan `TRUST_PROXY` & `COOKIE_SAMESITE`; (b) `001_auth_enhancement.sql:37, 50` membuat indeks duplikat `(lower(email))` pada jalur upgrade; (c) `bersihkan_data_kedaluwarsa()` (`002_rls_and_indexes.sql:51`) tanpa `SET search_path = public`; (d) `api/lib/db.js:16` masih memakai `ssl: { rejectUnauthorized: false }`; (e) tidak ada `.gitattributes` (peringatan LF→CRLF); (f) `vercel.json` belum memasang header hardening tambahan (`X-Content-Type-Options`, `X-Frame-Options`). | Tidak menghambat staging, namun layak dirapikan sebelum rilis produksi. |

---

## 9. Daftar Tindakan yang Harus Dilakukan Sebelum Staging

Lakukan secara berurutan sebelum men-deploy dan menjalankan pengujian staging (Tahap 5B):

1. **Amankan Perubahan Fase 1–4 ke Branch `staging` (JANGAN Push ke `main`):**
   - Tambahkan `.env.*` + `!.env.example` ke `.gitignore` agar `.env.staging` / `.env.production` tidak pernah terlacak.
   - Buat branch baru `staging` dari working tree saat ini (`git checkout -b staging`), tinjau ulang seluruh diff, lalu commit secara rapi ke branch `staging` (pertahankan `main` pada `c1a7d12` sampai staging lulus penuh).
2. **Selesaikan Risiko Batas 12 Serverless Functions Vercel (`api/lib/` → `api/_lib/` atau `/lib/`):**
   - Jika target deployment menggunakan **Vercel Hobby Plan**, pindahkan modul helper `api/lib/*` ke luar `api/` (mis. `server/lib/` atau `lib/`) atau rename menjadi `api/_lib/` (awalan underscore diabaikan Vercel) sehingga jumlah Serverless Functions aktif turun menjadi **<= 6 fungsi** (jauh di bawah batas 12 fungsi), lalu jalankan ulang `npm test` & `npm run build`.
3. **Tentukan Strategi Email Staging & Konfigurasi Provider:**
   - Pilih salah satu: (a) verifikasi domain/subdomain sendiri di **Resend** untuk staging, **atau** (b) gunakan **Brevo** dengan *Verified Single Sender* di staging, **atau** (c) lakukan penyesuaian terarah pada `apakahProduksi()` agar sadar `VERCEL_ENV === 'preview'` bila tetap ingin menguji `onboarding@resend.dev` di Vercel Preview (sambil menjaga pemblokiran ketat pada `VERCEL_ENV === 'production'`).
4. **Siapkan Proyek Supabase Staging Terpisah & Jalankan Skema SQL:**
   - Buat proyek Supabase baru khusus staging (terpisah total dari produksi).
   - Jalankan di Supabase Staging SQL Editor sesuai urutan wajib untuk DB kosong:
     1. `db/schema.sql`
     2. `db/migrations/002_rls_and_indexes.sql`
   - Verifikasi 8 tabel, RLS aktif tanpa policy publik, dan unique index `idx_users_email_lower`.
5. **Siapkan Proyek/Environment Vercel Staging Terpisah dengan Domain HTTPS Stabil:**
   - Hubungkan ke branch `staging` (atau proyek Vercel terpisah `warismu-staging`) dengan URL HTTPS stabil.
   - Isi seluruh Environment Variables staging terpisah (`DATABASE_URL` staging port `6543`, `JWT_SECRET` acak baru `>= 32` byte berbeda dari produksi, `APP_BASE_URL` HTTPS staging, konfigurasi email staging, dan API key LLM).
6. **Siapkan Rencana Smoke Test & E2E Staging Nyata:**
   - Uji langsung di browser HTTPS staging + Supabase Staging: Register → Terima Email → Verify Email (cek URL scrubbing `?token=`) → Login → Refresh (`F5` & cek cookie `HttpOnly; Secure; SameSite=Strict`) → Chat + Simpan Riwayat + Laporan → Multi-tab Logout → Forgot Password → Reset Password (cek pencabutan sesi instan) → Rate Limiting 429 pada tabel `auth_rate_limits` nyata.

---

## 10. Kesimpulan

**Status Kesiapan Staging: `READY WITH CONDITIONS`**

- **Alasan tidak `BLOCKED`:** Kode aplikasi WarisMu setelah Fase 1–4 berada dalam kondisi sangat solid — seluruh **77/77 automated test lulus**, **production build Vite lulus bersih**, tidak ada kebocoran rahasia di Git/kode, skema dan migrasi database selaras 100% dengan seluruh query API terbaru serta aman/idempotent bila dijalankan dengan urutan yang benar.
- **Alasan belum `READY FOR STAGING` langsung tanpa syarat:** Terdapat **kondisi prasyarat kritikal** yang harus dipenuhi sebelum deployment staging dapat berhasil dan aman:
  1. Memisahkan & meng-commit 38 file uncommitted dari `main` ke branch `staging` (dan menutup celah `.gitignore` untuk `.env.staging`).
  2. Menangani struktur `api/lib/` (15 file `.js` di dalam `api/`) agar tidak melanggar batas **12 Serverless Functions** pada Vercel Hobby Plan.
  3. Menentukan strategi email staging terkait `apakahProduksi()` (`api/lib/mailer.js:61`) yang saat ini memblokir `onboarding@resend.dev` di seluruh deployment Vercel (termasuk Preview/Staging).
  4. Menyediakan instance Supabase Staging terpisah (`db/schema.sql` → `002_rls_and_indexes.sql`), `JWT_SECRET` terpisah, dan domain HTTPS staging stabil yang identik dengan `APP_BASE_URL`.

# Laporan Fase 6 — Comprehensive Production Readiness Audit WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Target Production:** `https://warismu.vercel.app/#/` (Branch `main`)
- **Target Staging Diaudit:** `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app` (Branch `staging`, commit `423830f`)
- **Tanggal Audit:** 1 Desember 2026
- **Sifat Audit:** **100% READ-ONLY** *(Tidak ada modifikasi kode sumber, tidak ada migrasi/akses ke Supabase Production, tidak ada perubahan Vercel Production, tidak ada deployment baru, tidak ada push ke `main`, tidak ada pengiriman email, dan tidak ada nilai rahasia yang dicetak).*
- **Keputusan Akhir Production Readiness:** **`NOT READY`**

> [!CAUTION]
> **Keputusan Jujur Berbasis Bukti (`NOT READY`):** Meskipun fondasi autentikasi inti (Fase 1–4), mesin Faraid deterministik terpadu (26/26 golden tests), relokasi Serverless Functions (Fase 5B), dan validasi Supabase/Vercel Staging (Fase 5C–5D) sudah sangat solid (**82/82 automated tests PASS**, email verifikasi & reset password Staging **USER-CONFIRMED PASS**), WarisMu **BELUM SIAP** untuk deployment Production hari ini karena masih terdapat **4 temuan/blocker High** (publik `POST /api/chat` tanpa rate limit & batas panjang input, scope & tipe env Production lama di Vercel, status verifikasi domain/sender Resend Production yang belum terverifikasi dan akan langsung ditolak oleh guard Production baru, serta status aktual skema/migrasi/RLS Supabase Production yang belum terverifikasi) ditambah **7 temuan Medium** (termasuk ketiadaan CSP/security headers, eksposur `catatanServer` & `?key=` Gemini, ketiadaan pool/query timeout DB, ketiadaan penjadwalan retensi & prosedur backup/monitoring, serta uji browser desktop/mobile/console yang masih `NOT TESTED`).

---

## 1. Executive Summary

Audit kesiapan produksi (Fase 6) dilakukan secara komprehensif dan read-only terhadap seluruh repositori `warismu/`, skema dan migrasi SQL, konfigurasi Vercel, integrasi Resend & Gemini AI, pemindaian bundle `dist/`, audit dependensi npm, serta metadata deployment & environment variable Vercel (tanpa membaca/mencetak nilai rahasia).

### Tabel Ringkasan Kesiapan per Area

| Area | Status | Bukti | Catatan |
|---|---|---|---|
| **Authentication** | **PASS (Staging & Unit) / NOT VERIFIED (Prod)** | `api/auth/[action].js`, `lib/auth.js`, `lib/cookies.js`, 82/82 unit tests, live Staging E2E (`dpl_GRSpXJ8...`, `dpl_33zrhj3...`), & manual email Staging `USER-CONFIRMED`. | Dual-token (JWT HS256 15m di memori + Cookie `HttpOnly; Secure; SameSite=Strict` 7d), atomic `FOR UPDATE` transactions, 3-lapis login brute-force, `verifikasiSesiAktif()` M-03 sudah solid. Catatan minor: `apakahJwtSecretKuat()` belum dieksekusi di runtime (`F6-L01`), cek `expires_at` reset belum diulang dalam `UPDATE` (`F6-L04`). |
| **Authorization** | **PASS (API) / PARTIAL (Browser UI)** | `api/riwayat.js:77-136`, `api/laporan.js:22-30`, `lib/auth.js:135-185`, `src/lib/routeGuard.js`, unit test `WB-AUTH-08`, `P2-04`, `P2-09`. | Seluruh query riwayat & laporan terikat ketat ke `user_id = pengguna.id` dan memverifikasi sesi aktif di DB (`verifikasiSesiAktif`). Tidak ada fitur admin aktif (aman dari eskalasi role). Route guard UI `beforeEach` belum diuji di browser interaktif (`F6-M07`). |
| **API Security** | **NOT READY (Blocker High)** | `api/chat.js:322-330, 477`, `api/riwayat.js:37`, `vercel.json:6-13`, `lib/llmRouter.js:223-244, 305`. | Auth endpoints kuat, namun `POST /api/chat` publik **tanpa rate limit & batas panjang input** (`F6-H01`), `vercel.json` **tanpa CSP / `X-Frame-Options` / `X-Content-Type-Options`** (`F6-M01`), error internal/upstream terekspos di `catatanServer` (`F6-M02`), dan `/api/riwayat` + `/api/laporan` tanpa rate limit & tanpa batas skema objek `hasil` (`F6-M04`). |
| **Database** | **PASS (Staging) / NOT VERIFIED (Prod)** | `db/schema.sql`, `db/migrations/001` & `002`, `lib/db.js:14-19`, `PHASE_5C_SUPABASE_STAGING_REPORT.md`. | 8 tabel, 8 PK, 8 FK, 25 indeks, & atomic rate limiter PostgreSQL 17.12 lulus di Staging. Namun kondisi skema/migrasi/duplikat email legacy di **Supabase Production belum terverifikasi** (`F6-H04`), `lib/db.js` belum punya timeout & `pool.on('error')` serta memakai `rejectUnauthorized: false` (`F6-M03`). |
| **Supabase RLS** | **PASS (Staging) / NOT VERIFIED (Prod)** | `db/migrations/002_rls_and_indexes.sql:25-32`, `PHASE_5C_SUPABASE_STAGING_REPORT.md` (8/8 tabel RLS aktif, 0 policy publik). | Desain RLS default-deny untuk PostgREST + akses backend via `postgres` (`rolbypassrls: true`) sudah terverifikasi di `warismu-staging`. Status RLS aktual pada **Supabase Production belum terverifikasi** (`F6-H04`). |
| **Vercel** | **NOT READY (Blocker High)** | `npx vercel env ls`, `npx vercel inspect` (`dpl_7ybVMth...`, `dpl_89Maz3j...`, `dpl_33zrhj3...`), `vercel.json`. | Relokasi 9 helper ke `lib/` membuat Staging build `Ready` (6 fungsi `<= 12` Hobby limit), sementara Production masih menjalankan build 5 hari lalu (10 fungsi termasuk `api/lib/*`) & 5 build Production terakhir gagal `Error`. Tiga env Production lama (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`) masih `Config` & berscope `Preview, Production` (`F6-H02`). |
| **Resend** | **PASS (Staging) / NOT VERIFIED (Prod Blocker)** | `lib/mailer.js:66-287, 475-505`, `tests/staging-readiness.test.js` (`S5B-03`, `S5D-01`, `S5D-02`), `PHASE_5D_VERCEL_STAGING_REPORT.md`. | Resend tetap satu-satunya provider. Guard `VERCEL_ENV` memblokir mutlak `onboarding@resend.dev` di Production & mengunci Preview ke `thopanrahman@gmail.com` (`PASS` + email Staging `USER-CONFIRMED`). Namun nilai `EMAIL_FROM_ADDRESS` & verifikasi domain DNS Resend di **Production belum terverifikasi** (`F6-H03`); default fallback kode masih `'brevo'` (`F6-L02`). |
| **Gemini AI** | **PARTIAL (Blocker High pada Abuse)** | `api/chat.js`, `lib/llmRouter.js`, `lib/faraidh.js`, `lib/faraidhLokal.js`, `tests/ai-chat.test.js` (6/6), `tests/faraid.golden.test.js` (26/26). | **Isolasi kalkulasi Faraid deterministik 100% terverifikasi** (AI tidak menghitung waris). Namun `/api/chat` publik tanpa rate limit & cap input (`F6-H01`), `GEMINI_API_KEY` dikirim via `?key=` query string & tanpa `maxOutputTokens` (`F6-M02`), pagu 2×60s > `maxDuration: 60s`, hanya Gemini yg terpasang di Vercel tanpa fallback LLM lain (`F6-M05`). |
| **Privacy** | **PARTIAL** | `lib/mailer.js:42-49`, `lib/rateLimit.js:200-223`, `db/schema.sql:24-50`, `src/lib/akun.js`, `dist/` scan (0 secret). | 0 secret di bundle frontend, 0 kebocoran token/API key di log mailer & auth, `Referrer-Policy: no-referrer` + URL token scrubbing aktif. Namun log error rate limit mencetak raw `key` (email/IP), belum ada halaman Kebijakan Privasi atau fitur hapus akun, FK `sessions`/`reports` memakai `ON DELETE SET NULL` (`F6-L03`), dan retensi 12 bulan belum terjadwal (`F6-M06`). |
| **Backup & Recovery** | **NOT VERIFIED / NOT READY** | `db/migrations/001_auth_enhancement_rollback.sql`, audit seluruh `docs/`. | Tidak ada bukti konfigurasi backup otomatis/PITR Supabase Production, tidak ada bukti uji restore, dan tidak ada dokumen prosedur DR/rollback Production menyeluruh (`F6-M06`). |
| **Testing** | **PARTIAL** | `npm test` (**82/82 PASS**), `npm run build` (**PASS**), `npm audit --omit=dev` (**0 vuln**), `PHASE_5C`/`5D` reports. | Automated tests (82/82), Staging DB concurrency, Staging API E2E, dan manual email Staging (`USER-CONFIRMED`) lulus; tetapi **uji browser desktop, browser mobile, & console browser masih `NOT TESTED`** (`F6-M07`), serta belum ada verifikasi Production. |
| **Monitoring** | **NOT READY** | Audit seluruh `api/`, `lib/`, `src/`, `vercel.json`, `docs/`. | Tidak ada health check endpoint, uptime monitoring, alerting error/5xx, pelacakan kuota/biaya Gemini & Resend, structured observability, maupun runbook incident response (`F6-M06`). |

### Distribusi Temuan Berdasarkan Severity
- **CRITICAL:** `0` *(Confirmed code vulnerability)*
- **HIGH:** `4` (`F6-H01`, `F6-H02`, `F6-H03`, `F6-H04` — 2 *Confirmed Finding* + 2 *Not Verified Pre-Deploy Blocker*)
- **MEDIUM:** `7` (`F6-M01` s.d. `F6-M07` — 6 *Confirmed Finding* + 1 *Not Verified*)
- **LOW:** `5` (`F6-L01` s.d. `F6-L05` — 5 *Confirmed Finding*)
- **Informational:** Tercatat secara terpisah pada Bagian 13.5 (mis. tabel D3/D5 belum dipakai & gap SRS `FR-16`).

---

## 2. Ruang Lingkup Audit

Audit mencakup pemeriksaan menyeluruh secara **read-only** pada:
1. **Repositori & Git:** Struktur direktori `warismu/`, status working tree, riwayat branch `staging` vs `main`, `.gitignore`, `.env.example`, `package.json`, `package-lock.json`, `vite.config.js`, `vercel.json`, `index.html`, dan laporan Fase 1–5.
2. **Backend Serverless (`api/` & `lib/`):** Seluruh 6 endpoint (`api/chat.js`, `api/riwayat.js`, `api/laporan.js`, `api/auth/[action].js`, `api/auth/login.js`, `api/auth/register.js`) dan seluruh 9 helper (`lib/auth.js`, `lib/cookies.js`, `lib/db.js`, `lib/devProxy.js`, `lib/faraidh.js`, `lib/faraidhLokal.js`, `lib/llmRouter.js`, `lib/mailer.js`, `lib/rateLimit.js`).
3. **Frontend SPA (`src/` & `dist/`):** Router & route guards, manajemen token/sesi (`src/lib/akun.js`, `urlToken.js`, `routeGuard.js`), halaman autentikasi & chat, proteksi XSS, serta pemindaian hasil build produksi `dist/`.
4. **Database Design (`db/`):** `schema.sql`, `001_auth_enhancement.sql`, `001_auth_enhancement_rollback.sql`, `002_rls_and_indexes.sql`, dan bukti validasi Staging (`PHASE_5C_SUPABASE_STAGING_REPORT.md`).
5. **Infrastruktur Metadata (Read-Only):** `npx vercel env ls` (nama/tipe/scope saja, tanpa nilai secret) dan `npx vercel inspect` terhadap deployment Preview & Production.
6. **Keamanan Dependensi & Pengujian:** `npm test`, `npm run build`, `npm audit`, dan `npm audit --omit=dev`.

**Di Luar Ruang Lingkup (Dilarang oleh Aturan Keamanan Mutlak):** Koneksi/query ke Supabase Production, pembacaan nilai rahasia Production, modifikasi kode/konfigurasi, migrasi, deployment, dan pengiriman email nyata.

---

## 3. Commit dan Branch yang Diaudit

| Item Git | Nilai Aktual Terverifikasi |
|---|---|
| **Direktori Kerja** | `D:\Kuliah\SEMESTER 5\PROJECT\warismu` |
| **Branch Aktif Diaudit** | `staging` (tracking `origin/staging`) |
| **Commit `HEAD` (`staging`)** | **`423830f`** — `feat(email): bedakan VERCEL_ENV preview vs production dan batasi penerima test sender Resend` |
| **Commit Sebelumnya (`staging`)** | **`664aa96`** — `feat(auth,staging): hardening autentikasi fase 1-4, relokasi lib fase 5b, dan fix cast postgresql fase 5c` |
| **Branch `main` (Production)** | **`c1a7d12`** (`[origin/main] push 81%`) — **100% UTUH, 0 perubahan, 0 push ke `main`** |
| **Selisih `main..staging`** | `54 files changed, 8533 insertions(+), 1017 deletions(-)` |
| **Working Tree Lokal (Sebelum Laporan Fase 6)** | Hanya 1 berkas untracked dokumentasi: `docs/audit/PHASE_5D_VERCEL_STAGING_REPORT.md` (baru diperbarui dengan konfirmasi manual email pengguna); **0 perubahan kode sumber belum dikomit**. |

---

## 4. Baseline Pengujian & Verifikasi Laporan Fase 1–5 (Tahap 0)

### 4.1 Inventarisasi Laporan Audit Sebelumnya
Seluruh laporan Fase 1–5 ditemukan dan diperiksa langsung dari repositori:
- `docs/audit/AUTHENTICATION_AUDIT.md` (audit awal autentikasi)
- `docs/audit/WARISMU_READINESS_AUDIT.md` (readiness awal 87,8% & penyatuan mesin Faraid)
- `docs/audit/PHASE_1_IMPLEMENTATION_REPORT.md` (`H-01` s.d. `H-04` selesai)
- `docs/audit/PHASE_2_IMPLEMENTATION_REPORT.md` (`M-01` s.d. `M-10` selesai)
- `docs/audit/PHASE_3_IMPLEMENTATION_REPORT.md` & `PHASE_3_EMAIL_LOCAL_TEST_REPORT.md` (`C-01` integrasi email nyata + uji lokal Resend)
- `docs/audit/PHASE_4_IMPLEMENTATION_REPORT.md` (`L-01` s.d. `L-07` selesai)
- `docs/audit/PHASE_5A_STAGING_READINESS_REPORT.md` & `PHASE_5B_STAGING_BLOCKER_REPORT.md` (relokasi 9 helper `api/lib/` → `lib/`, hardening `.gitignore` & `.env.example`)
- `docs/audit/PHASE_5C_SUPABASE_STAGING_REPORT.md` (`READY` — PostgreSQL 17.12, 8 tabel, RLS, fix cast `42883`, 10-way parallel rate limit)
- `docs/audit/PHASE_5D_VERCEL_STAGING_REPORT.md` (`PARTIAL — BELUM READY`, telah diperbarui pada sesi ini untuk mencatat hasil manual email pengguna sebagai `PASS (USER-CONFIRMED)`)

### 4.2 Pemeriksaan Status Fase 5D (Jujur & Terverifikasi)
- **Email verifikasi & reset password telah diuji?** **YA — `PASS (USER-CONFIRMED)`** (penerimaan email verifikasi, klik link verifikasi, penerimaan email reset password, klik link reset, penggantian password, dan login password baru dikonfirmasi secara manual oleh pengguna; sisi API dispatch & guard allowlist/blokir terverifikasi oleh agent pada `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`).
- **Browser desktop sudah diuji?** **`NOT TESTED`**.
- **Browser mobile sudah diuji?** **`NOT TESTED`**.
- **Console browser bersih?** **`NOT TESTED`**.
- **Laporan Fase 5D sudah diperbarui?** **YA** (`docs/audit/PHASE_5D_VERCEL_STAGING_REPORT.md`), dengan status keseluruhan tetap **`PARTIAL — BELUM READY`** (tidak menaikkan item `NOT TESTED` menjadi `PASS`).

### 4.3 Hasil Eksekusi Baseline Terbaru (Read-Only, Commit `423830f`)
- **`npm --prefix warismu test`:** **82/82 PASS**, `0 fail`, `0 skipped`, `0 cancelled` (`4792.55 ms`, exit code `0`).
- **`npm --prefix warismu run build`:** **PASS** (`vite v8.3.4`, `60 modules transformed`, `1.80 s`, `dist/index.html` `1.37 kB`, `index-BXqGb59m.css` `122.53 kB`, `index-wEFb8Ftz.js` `323.20 kB`, exit code `0`).
- **`npm --prefix warismu audit --omit=dev --json`:** **0 vulnerabilities** pada seluruh 56 production dependencies.
- **`npm --prefix warismu audit --json`:** **1 `moderate` vulnerability** pada devDependency transitif `postcss-selector-parser < 6.1.5` (GHSA-rj75-hqrm-r3gf, build-time only, `fixAvailable: true`).

---

## 5. Hasil Audit Arsitektur & Kode Aplikasi (Tahap 1)

### 5.1 Struktur Frontend & Backend
- **Backend Serverless (`api/`):** Tepat **6** file endpoint valid (`api/chat.js`, `api/riwayat.js`, `api/laporan.js`, `api/auth/[action].js`, `api/auth/login.js`, `api/auth/register.js`) — seluruhnya mengekspor `default function` dan aman di bawah batas 12 fungsi Vercel Hobby Plan.
- **Helper (`lib/`):** Tepat **9** modul di root `lib/` di luar `api/`, sehingga tidak mungkin terekspos sebagai endpoint publik. `lib/faraidhLokal.js` berfungsi sebagai *Single Source of Truth* murni (tanpa dependensi Node/DB/secret) yang digunakan bersama oleh backend (`lib/faraidh.js`) dan frontend (`src/lib/faraidhCalculator.js`).
- **Pemisahan Client/Server & Pemindaian Bundle `dist/`:**
  - Pemindaian regex terhadap seluruh `src/**/*.{vue,js}` dan hasil build `dist/assets/*.js` + `dist/index.html` membuktikan **0 secret, 0 `VITE_*` credential, 0 string koneksi DB, dan 0 API key** terbawa ke bundle frontend.
  - Plugin dev `apiLokalDev()` pada `vite.config.js:90-150` memiliki `apply: 'serve'` sehingga tidak memengaruhi `vite build` maupun runtime Vercel.
- **Endpoint Debug / Test Berbahaya:** Tidak ditemukan endpoint debug/test publik di `api/`. Sentinel `USE_MEMORY_RATE_LIMIT` pada `lib/rateLimit.js:28-32` diblokir mutlak saat `NODE_ENV === 'production' || Boolean(process.env.VERCEL)`.

### 5.2 Celah Arsitektur & Error Handling yang Ditemukan
1. **Kebocoran pesan internal/upstream pada respons API:**
   - `api/chat.js:296, 356, 379, 470, 477` menyertakan field `catatanServer` ke respons HTTP 200 publik (berisi potongan body error HTTP LLM atau `INTERNAL: ${galat?.message}`) → **`F6-M02`**.
   - `api/auth/[action].js:1274`, `api/riwayat.js:140`, dan `api/laporan.js:18` menyebutkan nama variabel env internal `(DATABASE_URL / JWT_SECRET)` dalam pesan HTTP 500 → **`F6-L02`**.
2. **Validasi input & payload tidak seragam di luar `/api/auth/*`:**
   - `api/chat.js:325-330` tidak membatasi panjang `pesan` dan tidak membatasi panjang string di dalam `riwayat` → **`F6-H01`**.
   - `api/riwayat.js:37` menerima objek `p.hasil` secara mentah tanpa validasi skema/batas ukuran byte → **`F6-M04`**.
3. **Runtime Node.js tidak dipin:** `package.json` tidak mendefinisikan field `"engines"` (`node`) → **`F6-L05`**.

---

## 6. Hasil Security Audit (Tahap 2)

### 6.1 Autentikasi (`PASS` pada Kode & Staging, Minor Hygiene)
- **Register (`api/auth/[action].js:107-248`):** Rate limit IP (`5/15m`), validasi nama/email/password (`8-72` char huruf+angka) & `confirmPassword` wajib, transaksi atomik (`users` + `auth_tokens`), invalidasi token bila kirim email gagal, pencarian case-insensitive `lower(email)`. *(Catatan `F6-L03`: respons `409` membedakan `EMAIL_NOT_VERIFIED` vs `EMAIL_TAKEN` sebagai trade-off UX).*
- **Verify Email (`253-384`):** Rate limit IP (`10/15m`), format hex 64 karakter, `SELECT ... FOR UPDATE`, klaim kondisional `used_at IS NULL RETURNING id`, blokir `suspended` dengan rollback (`H-01`), TTL dinamis 24 jam.
- **Login (`517-647`):** Anti-timing `DUMMY_BCRYPT_HASH` (`cost 10`), proteksi brute-force **3 lapis** (`login:<ip>:<email>` 5/15m, `login:ip:<ip>` 20/15m, `login:email:<email>` 15/15m — `M-02`), blokir `pending_verification` & `suspended`, JWT HS256 `iss`/`aud` + `sid` + `Set-Cookie` refresh token.
- **Refresh & Logout (`652-896`):** `cekSameOrigin(req)`, rate limit IP (`30/15m` & `20/15m`), rotasi atomik `FOR UPDATE OF s` (`H-02`), deteksi *token reuse* yang mencabut seluruh `family_id`, serta pencabutan `sid` Bearer token pada logout (`M-03`).
- **Forgot / Validate / Reset Password (`901-1265`):** Anti-enumerasi `200`, rate limit email (cooldown 60s, 3/15m) & IP (5/15m), konsistensi kelayakan akun `status = 'active' AND email_verified_at IS NOT NULL` (`M-05`), pencabutan seluruh `auth_sessions` secara atomik tanpa auto-login. *(Catatan `F6-L04`: `UPDATE auth_tokens` pada line 1190 belum menyertakan `AND expires_at >= now()`).*
- **Kelemahan minor `F6-L01`:** `apakahJwtSecretKuat()` (`>= 32` karakter) di `lib/auth.js:52-54` tidak ditegakkan di `konfigurasiKurang()`.

### 6.2 Authorization & IDOR (`PASS`)
- `/api/riwayat` (`GET`, `GET?id=`, `POST`, `DELETE`) dan `/api/laporan` (`POST`) semuanya mewajibkan `await verifikasiSesiAktif(req, queryFn)` (`M-03`, langsung menolak token yang sudah logout/reset/rotasi/suspended).
- Seluruh query `SELECT`/`UPDATE`/`DELETE` pada `sessions` menyertakan filter `AND user_id = $2` (atau `WHERE user_id = $1`) dengan validasi `UUID_RE` pada parameter `id` — **0 celah IDOR lintas akun**.
- Tidak ada endpoint admin/hak istimewa khusus pada backend.

### 6.3 API Security (`NOT READY` karena `F6-H01`, `F6-M02`, `F6-M04`)
- **SQL Injection:** **PASS** — 100% query memakai parameterized bindings (`$1..$n`), tidak ada string concatenation SQL dari input pengguna.
- **XSS:** **PASS** — Pemindaian seluruh `src/` membuktikan **0** penggunaan `v-html`, `innerHTML`, `outerHTML`, `document.write`, atau `eval()`. Seluruh output (termasuk balasan AI dan nama pengguna) di-render melalui Vue text interpolation (`{{ ... }}`); template email HTML (`lib/mailer.js:33-40`) men-escape seluruh input lewat `escapeHtml()`.
- **CSRF & CORS:** **PASS** (dengan catatan minor `F6-L04`) — Tidak ada wildcard CORS (`Access-Control-Allow-Origin: *`), seluruh mutasi memakai `POST`/`DELETE` JSON, cookie refresh memakai `SameSite=Strict; Path=/api/auth`, dan `refresh`/`logout` memvalidasi `cekSameOrigin(req)`.
- **Rate Limiting & Abuse Protection:** **FAIL pada Non-Auth Endpoints** — Endpoint autentikasi terlindungi penuh oleh sliding-window SQL atomik (`lib/rateLimit.js`), tetapi **`POST /api/chat` publik tidak memiliki rate limiting & batas ukuran input sama sekali (`F6-H01`)**, dan `/api/riwayat` serta `/api/laporan` juga tidak memiliki rate limiting (`F6-M04`).
- **Request Size Limits:** Mengandalkan batas default body Vercel (~4.5 MB), belum ada batas ukuran payload khusus aplikasi pada `/api/chat` dan `/api/riwayat` (`F6-H01`, `F6-M04`).

### 6.4 Browser Security (`PARTIAL` — Kurang Security Headers)
- **Cookies:** `HttpOnly; SameSite=Strict; Path=/api/auth; Secure` (terverifikasi live HTTPS di Preview).
- **Penyimpanan Token & URL Token:** Access Token hanya di memori modul (`src/lib/akun.js:12`, membersihkan legacy `warismu_token` di `localStorage`); `Referrer-Policy: no-referrer` aktif di `index.html:8` & `vercel.json:10`; token URL langsung dihapus via `bersihkanTokenDariRoute()` (`src/lib/urlToken.js`) dan dikosongkan dari state memori setelah sukses.
- **Celah (`F6-M01`):** Belum ada header `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, dan `Permissions-Policy` pada `vercel.json`.

### 6.5 Secret Management (`NOT READY` — `F6-H02`)
- 0 secret di Git, 0 secret di `dist/`, `.gitignore` mengabaikan `.env`, `.env.*` (kecuali `!.env.example`), `.vercel`, dan `*.pem`.
- Namun di Vercel Project Settings, `DATABASE_URL`, `JWT_SECRET`, dan `GEMINI_API_KEY` Production (`45d ago`) masih bertipe `Config` (bukan `Secret`) dan berscope `Preview, Production` (`F6-H02`).

---

## 7. Hasil Audit Supabase Production Readiness (Tahap 3)

### 7.1 Audit Desain Skema & Migrasi (`db/schema.sql`, `001`, `002`)
- **8 Tabel Lengkap:** `users` (D1), `sessions` (D2), `consultations` (D3 — reserved/belum ditulis kode), `reports` (D4), `prompts` (D5 — reserved/belum dipakai kode), `auth_sessions` (D6), `auth_tokens` (D7), `auth_rate_limits` (D8).
- **Integritas Struktur (Terverifikasi Live di Staging `warismu-staging` PostgreSQL 17.12):** 8 Primary Key, 8 Foreign Key, 5 unique constraint + unique expression index `idx_users_email_lower`, CHECK `auth_tokens_purpose_check`, 25 indeks (termasuk partial index `idx_auth_tokens_active_lookup` & `idx_auth_sessions_active_user`), RLS aktif 8/8 tabel tanpa policy publik, dan perbaikan explicit cast `make_interval` (`lib/rateLimit.js:136-180`) lulus 10-way parallel concurrency test.
- **Migrasi Idempotent (`001` & `002`):** Backfill akun legacy pada `001_auth_enhancement.sql:10-35` aman dijalankan berulang (`H-04`). Namun pembuatan `idx_users_email_lower_unique` (`lines 42-55`) akan dilewati jika ada duplikat email beda kapitalisasi di database lama (perlu audit read-only Production sebelum migrasi).

### 7.2 Kesenjangan & Risiko Kritis Supabase Production
1. **Kondisi Aktual Supabase Production = `NOT VERIFIED` (`F6-H04`):** Audit tidak dapat (dan dilarang) memeriksa Supabase Production. Belum ada bukti apakah Production sudah menjalankan migrasi `001` (versi pasca `H-03`/`H-04`) dan `002` (RLS aktif di 8/8 tabel), apakah ada duplikat email berbeda kapitalisasi, dan role/permission koneksi aktualnya.
2. **Konfigurasi Pool & TLS (`F6-M03`):** `lib/db.js:14-18` memakai `max: 5` (tepat untuk pooler port `6543`), tetapi **tanpa `connectionTimeoutMillis`, `idleTimeoutMillis`, `query_timeout`/`statement_timeout`, tanpa `pool.on('error')`**, dan memakai `ssl: { rejectUnauthorized: false }`.
3. **Cleanup Data Tidak Terjadwal (`F6-M06`):** Fungsi `bersihkan_data_kedaluwarsa()` (`002_rls_and_indexes.sql:51-88`) belum dipanggil oleh `pg_cron` maupun Vercel Cron.
4. **Backup & Recovery (`F6-M06`):** Status backup harian / PITR pada tier Supabase Production dan bukti uji restore berstatus **`NOT VERIFIED`**.
5. **Minor Schema Hygiene (`F6-L05`, `F6-L03`):** Kolom `users.status` & `users.role` belum memiliki `CHECK` constraint; FK `sessions.user_id` & `reports.user_id` memakai `ON DELETE SET NULL` (meninggalkan data yatim bila akun dihapus).

---

## 8. Hasil Audit Vercel Production Readiness (Tahap 4)

### 8.1 Bukti Metadata Vercel (Read-Only)
- **Build & Routing:** `vite build` → `dist/`, SPA rewrite `/((?!api/).*) -> /index.html` (`vercel.json:14`), `api/chat.js` `maxDuration: 60` (`vercel.json:4`).
- **Deployment Production Saat Ini (`npx vercel inspect`):**
  - Production aktif (`https://warismu.vercel.app`) masih melayani **`dpl_7ybVMthWeuyEWix3TsstpMwTpQGv`** (25 Nov 2026 — **sebelum seluruh hardening Fase 1–5**, masih mengekspos `λ api/lib/auth` dll. sebagai Serverless Functions!).
  - **5 deployment Production terakhir** (termasuk **`dpl_89Maz3jcaFYTWydU3meS9ne9GYwL`**, 30 Nov 2026) berstatus **`● Error`** karena branch `main` belum memiliki relokasi `api/lib/*` → `lib/*` (melebihi batas 12 fungsi Hobby Plan).
  - Sebaliknya, deployment Preview branch `staging` (**`dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`**) berstatus **`● Ready`** (build `9s`) dengan tepat **6 Serverless Functions**.
- **Pemisahan Environment Variables (`npx vercel env ls` — Tanpa Nilai Secret):**

| Variabel | Scope `Preview (staging)` | Scope `Production` | Risiko Audit |
|---|---|---|---|
| `DATABASE_URL` | `Secret` (`Preview (staging)`) | `Config` (**`Preview, Production`**, `45d ago`) | **HIGH (`F6-H02`):** Non-secret & bocor ke branch Preview selain `staging`. |
| `JWT_SECRET` | `Secret` (`Preview (staging)`) | `Config` (**`Preview, Production`**, `45d ago`) | **HIGH (`F6-H02`):** Non-secret, bocor ke Preview lain, & panjang `>= 32` `NOT VERIFIED`. |
| `GEMINI_API_KEY` | Mewarisi `Preview, Production` | `Config` (**`Preview, Production`**, `45d ago`) | **HIGH (`F6-H02`):** Non-secret & kuota berbagi antara Preview & Production. |
| `APP_BASE_URL` | `Config` (`https://warismu-git-staging-...`) | `Secret` (`Production`, `10h ago`, Hidden) | **`NOT VERIFIED`:** Nilai aktual Production belum dapat dikonfirmasi (wajib `https://warismu.vercel.app` tanpa `/#/`). |
| `EMAIL_PROVIDER` | `Config` (`resend`) | `Secret` (`Production`, `2d ago`, Hidden) | **`NOT VERIFIED`:** Wajib bernilai `resend`. |
| `EMAIL_FROM_NAME` | `Config` (`WarisMu`) | `Secret` (`Production`, `10h ago`, Hidden) | **`NOT VERIFIED`**. |
| `EMAIL_FROM_ADDRESS` | `Config` (`onboarding@resend.dev`) | `Secret` (`Production`, `10h ago`, Hidden) | **HIGH BLOCKER (`F6-H03`):** Wajib domain kustom terverifikasi DNS di Resend; bila masih `onboarding@resend.dev`/`@gmail.com` akan langsung ditolak `503` oleh kode `staging`. |
| `RESEND_API_KEY` | `Secret` (`Preview (staging)`) | `Secret` (`Production`, `2d ago`, Hidden) | Terisolasi ke Production; validitas terhadap domain terverifikasi `NOT VERIFIED`. |
| `COOKIE_SAMESITE` / `TRUST_PROXY` / TTL | `Config` (`Preview (staging)`) | Tidak diset eksplisit (memakai default kode) | Aman (default kode `Strict`, `15m`, `7d`, `VERCEL=1`), namun disarankan diset eksplisit. |
| Fallback LLM (`DEEPSEEK`/`OPENROUTER`/`NVIDIA`/`OPENAI`) | Tidak ada di Vercel | Tidak ada di Vercel | **MEDIUM (`F6-M05`):** Hanya Gemini aktif di Vercel. |

- **Deployment Protection & Rollback:** Preview dilindungi Vercel SSO (baik untuk keamanan staging); Production publik pada `https://warismu.vercel.app`. Strategi rollback aplikasi (Vercel Instant Rollback) belum didokumentasikan bersama implikasi kompatibilitas skema DB (`F6-M06`).

---

## 9. Hasil Audit Resend Email Readiness (Tahap 5A)

- **Provider Tunggal:** WarisMu menetapkan **Resend** sebagai satu-satunya provider email (`EMAIL_PROVIDER=resend`). Tidak ada migrasi ke provider lain.
- **Guard Lingkungan (`lib/mailer.js:66-103, 189-287, 475-505`):**
  - **Production (`VERCEL_ENV === 'production'`, non-preview `NODE_ENV=production`, atau fail-safe):** Menolak `onboarding@resend.dev` / `*.resend.dev` tanpa pengecualian (`INVALID_EMAIL_SENDER_PRODUCTION`), menolak webmail gratis (`INVALID_EMAIL_SENDER_DOMAIN`), menolak `*.vercel.app` sebagai sender, dan memaksa `APP_BASE_URL` HTTPS non-localhost. Terbukti oleh unit test `S5B-03`, `S5D-02`, `E3-04`, `L4-06`.
  - **Preview (`VERCEL_ENV === 'preview'`):** Mengizinkan `onboarding@resend.dev` **hanya** ke `thopanrahman@gmail.com` (memblokir penerima lain sebelum memanggil Resend API dengan `EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW`, terbukti live di `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv` & `S5D-01`).
- **Token, Sanitasi Log, & Failure Handling (`PASS`):** TTL verifikasi 24 jam, reset 30 menit, token 256-bit disimpan hash SHA-256, token otomatis diinvalidasi jika kirim email gagal, tanpa console fallback/retry ganda, dan `sanitasiPesanLog()` (`lib/mailer.js:42-49`) meredaksi Bearer/API key/token.
- **Blocker & Temuan Terbuka:**
  1. **`F6-H03` (HIGH — `NOT VERIFIED`):** Verifikasi domain DNS (SPF/DKIM/DMARC) di akun Resend dan nilai aktual `EMAIL_FROM_ADDRESS` Production belum terkonfirmasi.
  2. **`F6-L02` (LOW):** `pilihProviderEmail()` (`lib/mailer.js:121`) masih memiliki default `'brevo'` bila `EMAIL_PROVIDER` tidak diset, tidak selaras dengan kebijakan Resend-only.

---

## 10. Hasil Audit Gemini AI & Mesin Faraid Readiness (Tahap 5B)

### 10.1 Pemisahan Kalkulasi Deterministik vs Chatbot (`PASS` — Terverifikasi Penuh)
- **Terbukti di Kode (`api/chat.js:10-12, 415-426`, `lib/faraidh.js:15, 76-109`, `src/lib/faraidhCalculator.js:8`):**
  - Gemini AI hanya dipakai untuk (1) ekstraksi teks cerita ke JSON ahli waris & harta (`ekstrakData`), (2) menyusun narasi penjelasan dalil (`jelaskanHasil`), dan (3) menjawab pertanyaan edukasi fikih (`jawabQnA`).
  - **Seluruh perhitungan bagian waris dan nominal Rupiah dijalankan secara deterministik oleh `lib/faraidhLokal.js` (`hitungFaraidDetail`)**, dan objek `hasil` pada respons `/api/chat` dibentuk langsung dari keluaran mesin deterministik (`petakanHasil`), tidak pernah dari angka LLM.
  - Terverifikasi oleh **26/26 Golden Tests (`TC-01` s.d. `TC-26`)** dan **6/6 AI/Hybrid Guardrail Tests (`AI-01` s.d. `AI-06`)**.

### 10.2 Temuan Keamanan & Operasional Gemini AI
1. **`F6-H01` (HIGH):** `POST /api/chat` publik tanpa rate limiting, tanpa batas karakter `pesan`, tanpa batas karakter elemen `riwayat`, dan payload Gemini tanpa `maxOutputTokens` (`lib/llmRouter.js:313`) → rentan abuse biaya/kuota API & DoS.
2. **`F6-M02` (MEDIUM):** `GEMINI_API_KEY` ditaruh di URL query string `?key=` (`lib/llmRouter.js:305`) alih-alih header `x-goog-api-key`; error upstream & internal terekspos ke `catatanServer` publik dan dicatat tanpa redaksi.
3. **`F6-M05` (MEDIUM):** Pagu total `60s` berlaku per pemanggilan `panggilLLM()`, sehingga alur hybrid (2 pemanggilan) dapat mencapai `120s > maxDuration: 60s`; hanya `GEMINI_API_KEY` yang tersedia di Vercel (bila Gemini gangguan langsung jatuh ke `mockResponse`); `ChatPage.vue:258` tanpa timeout `AbortController`.
4. **`F6-L04` (LOW — Prompt Injection / Off-Topic Abuse):** Input pengguna disisipkan langsung ke percakapan tanpa delimiter anti-injection eksplisit, dan `PROMPT_QNA` (`lib/llmRouter.js:176-190`) tidak memuat instruksi penolakan eksplisit untuk permintaan non-waris (meskipun dampak ke angka Faraid terisolasi oleh mesin deterministik, penyalahgunaan chatbot umum tetap mungkin terjadi).

---

## 11. Hasil Audit Privacy, Data Governance, & Operational Readiness (Tahap 6)

- **Data Pribadi yang Diproses:** `users` (`nama`, `email`, `password_hash` bcrypt cost 10), `auth_sessions` (`ip_address`, `user_agent`), `auth_tokens` (`created_ip`, `token_hash`), `sessions` (transkrip konsultasi keluarga/harta dalam `data_json`), dan `reports` (cuplikan jawaban dilaporkan).
- **Isolasi Akses:** Data riwayat & laporan terisolasi ketat per `user_id` di API (`PASS`), dan terlindungi RLS di Staging (`PASS`), namun RLS Production masih `NOT VERIFIED` (`F6-H04`).
- **Logging & Redaksi:** `lib/mailer.js` bersih dari rahasia; namun `lib/rateLimit.js:200-223` mencetak raw `key` (berisi email/IP) saat error DB (`F6-L03`), dan `lib/llmRouter.js:320, 552` mencetak 300 karakter raw response body upstream (`F6-M02`).
- **Retensi & Penghapusan Data:**
  - Pengguna bisa menghapus riwayat chat (`DELETE /api/riwayat`), **tetapi belum ada fitur penghapusan akun sendiri, ekspor data, maupun halaman Kebijakan Privasi** (`F6-L03`).
  - FK `sessions.user_id` & `reports.user_id` memakai `ON DELETE SET NULL` (bila akun dihapus secara manual di DB, riwayat konsultasi pribadi tetap tersimpan tanpa pemilik).
  - Retensi 12 bulan (`bersihkan_data_kedaluwarsa()`) **belum terjadwal otomatis** (`F6-M06`).
- **Backup, Recovery, Monitoring, Audit Trail, & Incident Response (`NOT READY` — `F6-M06`):**
  - Belum ada bukti backup otomatis / PITR / uji restore Supabase Production.
  - Belum ada endpoint `/api/health`, uptime monitor, error alerting (Sentry/Log Drain), dashboard pemantauan biaya LLM/email, maupun dokumen Incident Response & Production Rollback Runbook.

---

## 12. Hasil Testing & Regression Matrix (Tahap 7)

Distingsi tegas antara 5 tingkat verifikasi (tidak ada generalisasi dari unit test ke Production):

| Kategori Pengujian | Cakupan Aktual | Status | Bukti |
|---|---|---|---|
| **1. Automated Unit & Mock Integration Tests** | 82 kasus di 9 berkas `tests/*.test.js` (Faraid 26, Auth Fase 1–4, Email Fase 3, AI Fallback 6, Staging Readiness & Opsi B `S5B-01`..`S5D-02`) + `vite build` + `npm audit --omit=dev` (0 prod vuln) + scan bundle `dist/` (0 secret). | **PASS** *(1 moderate build-time devDep)* | Eksekusi langsung sesi ini (`82/82 PASS`, `4792.55 ms`, build `1.80 s`, `0` prod vuln). |
| **2. Staging Integration Test (Live DB & API)** | Supabase `warismu-staging` PostgreSQL 17.12 (migrasi, RLS, 10-way parallel atomic rate limit); Vercel Preview `dpl_GRSpXJ8...` & `dpl_33zrhj3...` (Auth API, JWT staging, cookie `SameSite=Strict; Secure; HttpOnly`, isolasi DB, Gemini live, 429 rate limit, Resend API dispatch & guard allowlist/blokir). | **PASS** | `PHASE_5C_SUPABASE_STAGING_REPORT.md` & `PHASE_5D_VERCEL_STAGING_REPORT.md`. |
| **3. User-Confirmed Manual Test (Staging)** | Alur email Staging lengkap oleh pengguna pada `thopanrahman@gmail.com`: terima email verifikasi, klik link verifikasi, terima email reset password, klik link reset, ganti password, & login password baru. | **PASS (`USER-CONFIRMED`)** | Konfirmasi manual pengguna tercatat pada `PHASE_5D_VERCEL_STAGING_REPORT.md` *(bukan verifikasi independen AI agent)*. |
| **4. Production Verification** | Verifikasi skema/RLS Supabase Production, nilai `EMAIL_FROM_ADDRESS`/`APP_BASE_URL`/`JWT_SECRET` Production, domain DNS Resend Production, backup/restore Production, & smoke test pasca-deploy Production. | **NOT VERIFIED** | Dilarang mengakses/mengubah Production pada Fase 6; hanya metadata read-only `vercel env ls` & `vercel inspect` yang diperiksa. |
| **5. Not Tested** | Pengujian browser interaktif **desktop**, browser **mobile**, **console browser**, navigasi SPA visual, Kalkulator UI, refresh `F5` cookie jar, sinkronisasi multi-tab browser nyata, simulasi offline, serta uji beban/load test. | **NOT TESTED** | Tercatat eksplisit di `PHASE_5D_VERCEL_STAGING_REPORT.md` (Skenario 1, 5, 6, 8, 13, 14). |

---

## 13. Daftar Temuan Berdasarkan Severity (Tahap 8)

### 13.1 CRITICAL
*(Tidak ada Confirmed Finding berkategori CRITICAL pada kode branch `staging` commit `423830f`. Namun 4 blocker HIGH di bawah ini wajib diselesaikan sebelum deployment Production karena sebagian dapat langsung menghentikan layanan atau membocorkan/mencemari lingkungan Production bila diabaikan).*

### 13.2 HIGH

#### `F6-H01` — `POST /api/chat` Publik Tanpa Rate Limiting, Batas Panjang Pesan, & Batas Ukuran Riwayat
- **Severity:** `HIGH` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** API Security / AI Cost & Abuse Protection
- **File / Konfigurasi Terkait:** `api/chat.js:322-330`, `lib/llmRouter.js:223-244, 310-314`, `src/pages/ChatPage.vue:602-610, 662-670`
- **Bukti:** `api/chat.js` tidak mengimpor/memanggil `cekRateLimit()`, tidak memeriksa panjang maksimal `teksPesan` (baris 326), dan `susunPercakapan()` (baris 224-230) tidak memotong panjang tiap item `riwayat` (10 item bisa sangat besar). Pada Gemini (`lib/llmRouter.js:313`), `generationConfig` tidak menyetel `maxOutputTokens`. Di frontend, `<textarea>` chat tidak memiliki atribut `maxlength`.
- **Dampak:** Penyerang anonim dapat melakukan banjir request ke `POST /api/chat` (masing-masing memicu hingga 2 panggilan LLM) untuk menghabiskan kuota `GEMINI_API_KEY`, menyebabkan DoS fitur chat bagi seluruh pengguna, atau memicu lonjakan biaya API tak terkendali.
- **Kemungkinan Eksploitasi / Kegagalan:** **Tinggi** (endpoint publik tanpa login dan dapat dipanggil langsung via script HTTP).
- **Rekomendasi:** Pasang rate limiter IP berbasis `cekRateLimit()` pada `api/chat.js` (mis. 15–20 req/15 menit untuk tamu, sedikit lebih longgar untuk akun terautentikasi), batasi `teksPesan` (mis. maks 2.000 karakter) dan tiap entri `riwayat` (mis. maks 1.500 karakter, total payload maks 16 KB), serta tambahkan `maxOutputTokens` (mis. `1536`–`2048`) pada payload Gemini dan `maxlength` di `ChatPage.vue`.
- **Membutuhkan Perubahan Production?** Ya (implementasi kode sebelum deploy ke Production).
- **Cara Verifikasi:** Unit test + uji live Staging: kirim >N request cepat ke `/api/chat` (pastikan HTTP `429`), kirim payload > batas karakter (pastikan HTTP `400`), dan verifikasi `generationConfig.maxOutputTokens` terkirim.

#### `F6-H02` — Kredensial Production (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`) di Vercel Bertipe `Config` & Berscope `Preview, Production`
- **Severity:** `HIGH` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Secret Management & Environment Isolation (Vercel)
- **File / Konfigurasi Terkait:** Vercel Project Settings (`npx vercel env ls --cwd warismu`, entri `45d ago`)
- **Bukti:** `npx vercel env ls` memperlihatkan `DATABASE_URL`, `JWT_SECRET`, dan `GEMINI_API_KEY` (`45d ago`) berstatus `type: Config` (bukan `Secret`/Sensitive) dan `environments: Preview, Production`.
- **Dampak:** Setiap branch Preview baru selain `staging` akan diam-diam terhubung ke **Supabase Production** dan memakai **`JWT_SECRET` Production**; selain itu nilai rahasia tidak ditandai sebagai Sensitive Environment Variable di Vercel, dan kuota `GEMINI_API_KEY` terbagi antara Staging dan Production.
- **Kemungkinan Eksploitasi / Kegagalan:** **Tinggi** saat kolaborasi/PR branch baru dibuat di GitHub.
- **Rekomendasi:** Di Vercel Dashboard, ubah cakupan `DATABASE_URL`, `JWT_SECRET`, dan `GEMINI_API_KEY` Production menjadi **`Production` saja** (hapus centang `Preview`), migrasikan ketiganya ke tipe **Sensitive (`Secret`)**, dan buat `GEMINI_API_KEY` terpisah khusus `Preview (staging)`.
- **Membutuhkan Perubahan Production?** Ya (konfigurasi Vercel Project Settings).
- **Cara Verifikasi:** Jalankan `npx vercel env ls` dan pastikan seluruh kredensial Production hanya berscope `Production` dan bertipe `Secret`.

#### `F6-H03` — Status Domain Terverifikasi Resend & Nilai `EMAIL_FROM_ADDRESS` / `APP_BASE_URL` Production Belum Terverifikasi (Potensi Break 503 Pasca-Deploy)
- **Severity:** `HIGH` | **Klasifikasi:** `Not Verified` *(Pre-Deploy Blocker)* | **Kategori:** Email Service Readiness (Resend)
- **File / Konfigurasi Terkait:** `lib/mailer.js:236-252`, Vercel Production env (`EMAIL_FROM_ADDRESS`, `APP_BASE_URL`, `EMAIL_PROVIDER`, `RESEND_API_KEY` — semua `Hidden`)
- **Bukti:** Kode `staging` (`423830f`) memblokir mutlak `onboarding@resend.dev`, `*.resend.dev`, `*.vercel.app`, dan domain webmail gratis (`@gmail.com`) ketika `VERCEL_ENV === 'production'`. Karena nilai env Production berstatus `Hidden` dan status verifikasi domain DNS (SPF/DKIM/DMARC) di akun Resend tidak dapat dibaca pada audit ini, tidak ada bukti bahwa Production siap memenuhi guard baru tersebut.
- **Dampak:** Jika `EMAIL_FROM_ADDRESS` Production masih berisi `onboarding@resend.dev` atau `@gmail.com`, deploy `staging` → `main` akan langsung membuat `/api/auth/forgot-password` dan `/api/auth/resend-verification` membalas **`503 EMAIL_SERVICE_UNAVAILABLE`** serta registrasi gagal mengirim email verifikasi.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sangat Tinggi** jika domain kustom belum diverifikasi di Resend.
- **Rekomendasi:** Verifikasi domain sendiri (SPF + DKIM + DMARC) di Resend Dashboard, pastikan di Vercel Production: `EMAIL_PROVIDER=resend`, `EMAIL_FROM_ADDRESS=noreply@<domain-terverifikasi>`, `EMAIL_FROM_NAME=WarisMu`, `APP_BASE_URL=https://warismu.vercel.app` (atau domain kustom HTTPS tanpa `/#/`), dan `RESEND_API_KEY` valid untuk domain tersebut.
- **Membutuhkan Perubahan Production?** Ya (verifikasi DNS Resend + konfigurasi env Production sebelum deploy).
- **Cara Verifikasi:** Cek status `Verified` pada Resend Domains Dashboard, cek metadata/nilai env Production oleh pemilik proyek di Vercel Dashboard, dan uji 1 siklus email ke akun uji internal setelah deploy.

#### `F6-H04` — Skema Aktual, Migrasi `001`/`002`, Duplikat Email Legacy, & Status RLS Supabase Production Belum Terverifikasi
- **Severity:** `HIGH` | **Klasifikasi:** `Not Verified` *(Pre-Deploy Blocker)* | **Kategori:** Database & Supabase RLS Readiness
- **File / Konfigurasi Terkait:** `db/schema.sql`, `db/migrations/001_auth_enhancement.sql`, `db/migrations/002_rls_and_indexes.sql`, `vercel inspect dpl_7ybVMthWeuyEWix3TsstpMwTpQGv`
- **Bukti:** Production saat ini masih melayani build 25 Nov 2026 (`dpl_7ybVMth...`) sebelum Fase 1–5. Audit dilarang mengakses Supabase Production, sehingga belum ada bukti apakah tabel `auth_sessions`, `auth_tokens`, `auth_rate_limits`, kolom baru `users`, unique index `lower(email)`, dan **RLS pada 8/8 tabel** sudah diterapkan di Production, atau apakah terdapat duplikat email berbeda kapitalisasi pada data legacy.
- **Dampak:** (1) Deploy `staging` ke Production sebelum migrasi `001` & `002` diterapkan akan menyebabkan kegagalan total (`500`/`503`) pada seluruh autentikasi, `/api/riwayat`, dan `/api/laporan`; (2) bila RLS belum aktif di Production, seluruh tabel rentan diakses melalui Supabase PostgREST bila anon key diketahui.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sangat Tinggi** bila deployment kode mendahului migrasi DB.
- **Rekomendasi:** Sebelum merge `staging` → `main`: (1) ambil snapshot/backup penuh Supabase Production; (2) jalankan audit SQL read-only di Supabase Production untuk mengecek tabel/kolom eksisting, status RLS (`pg_class.relrowsecurity`), dan potensi duplikat `lower(email)`; (3) terapkan `001_auth_enhancement.sql` lalu `002_rls_and_indexes.sql` pada jendela pemeliharaan dan verifikasi 8 tabel + 8/8 RLS aktif + 0 policy publik.
- **Membutuhkan Perubahan Production?** Ya (migrasi terencana Supabase Production sebelum deploy kode).
- **Cara Verifikasi:** Query katalog PostgreSQL (`information_schema`, `pg_class.relrowsecurity`, `pg_policies`, `pg_indexes`) pada Supabase Production setelah migrasi selesai.

---

### 13.3 MEDIUM

#### `F6-M01` — Tidak Ada Header Keamanan HTTP (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Permissions-Policy`)
- **Severity:** `MEDIUM` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Browser Security
- **File / Konfigurasi Terkait:** `vercel.json:6-13`, `index.html:14-20`
- **Bukti:** `vercel.json` hanya menyetel `Referrer-Policy: no-referrer`. Tidak ada `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, atau `Permissions-Policy`.
- **Dampak:** Tidak ada pertahanan clickjacking pada halaman login/reset password, tidak ada proteksi MIME-sniffing, dan tidak ada pembatasan sumber skrip/gaya (`script-src`, `frame-ancestors`, `connect-src`) sebagai lapisan defense-in-depth terhadap XSS.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sedang** (clickjacking mudah dibuat melalui `<iframe>` eksternal).
- **Rekomendasi:** Tambahkan header `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, dan `Content-Security-Policy` (mengizinkan `'self'`, Google Fonts `https://fonts.googleapis.com` & `https://fonts.gstatic.com`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`) pada `vercel.json`.
- **Membutuhkan Perubahan Production?** Ya (kode `vercel.json` sebelum deploy).
- **Cara Verifikasi:** Uji di Preview Staging via `curl -I` dan cek Browser Console untuk memastikan 0 CSP violation pada font/ikon/SPA.

#### `F6-M02` — `GEMINI_API_KEY` Dikirim di URL Query String (`?key=`) & Detail Error Upstream/Internal Terekspos di `catatanServer` dan Log Tanpa Sanitasi
- **Severity:** `MEDIUM` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Secret Management & Error Handling
- **File / Konfigurasi Terkait:** `lib/llmRouter.js:304-306, 320, 325, 552, 559, 666, 715`; `api/chat.js:296, 356, 379, 470, 477`
- **Bukti:** Baris 305 `alamat.searchParams.set('key', kunci)` menempelkan `GEMINI_API_KEY` ke URL. Baris 320 & 552 mencetak `badan.slice(0, 300)` mentah ke `console.error`, dan `api/chat.js` meneruskan `error`/`galat.message` mentah ke klien publik pada field JSON `catatanServer`.
- **Dampak:** Potensi kebocoran `GEMINI_API_KEY` jika pesan exception jaringan `fetch()` menyertakan URL request ke log atau ke klien publik `catatanServer`; selain itu `catatanServer` membocorkan detail error internal & struktur provider LLM ke publik.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sedang** (terpicu otomatis saat gangguan jaringan/upstream LLM).
- **Rekomendasi:** Pindahkan `GEMINI_API_KEY` dari query string `?key=` ke header HTTP `x-goog-api-key`; hapus field `catatanServer` dari respons publik di lingkungan Production (hanya kembalikan kode generik); terapkan sanitasi log (redaksi key/URL/token) pada `lib/llmRouter.js` & `api/chat.js`.
- **Membutuhkan Perubahan Production?** Ya (perbaikan kode sebelum deploy).
- **Cara Verifikasi:** Unit test pada `tests/ai-chat.test.js` memverifikasi header `x-goog-api-key` (tanpa `?key=` di URL) dan memastikan `catatanServer` tidak mengandung raw error/key di Production.

#### `F6-M03` — `lib/db.js` Tanpa Timeout Koneksi/Query, Tanpa `pool.on('error')`, dan Menonaktifkan Verifikasi Sertifikat TLS (`rejectUnauthorized: false`)
- **Severity:** `MEDIUM` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Database Reliability & Transport Security
- **File / Konfigurasi Terkait:** `lib/db.js:14-19`
- **Bukti:** `new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 5 })` tanpa `connectionTimeoutMillis`, `idleTimeoutMillis`, `statement_timeout`/`query_timeout`, tanpa handler `pool.on('error', ...)`, dan dengan `rejectUnauthorized: false`.
- **Dampak:** Saat Supabase mengalami latensi tinggi atau putus koneksi idle, serverless function dapat hang hingga hard-timeout Vercel atau crash akibat unhandled `'error'` event pada `pg.Pool`; koneksi DB tidak memvalidasi rantai sertifikat TLS server.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sedang** (risiko operasional nyata saat lonjakan trafik atau pemeliharaan Supabase).
- **Rekomendasi:** Tambahkan `connectionTimeoutMillis: 10_000`, `idleTimeoutMillis: 20_000`, `query_timeout: 15_000`, listener `pool.on('error', ...)`, serta gunakan CA certificate Supabase resmi (`ssl: { rejectUnauthorized: true, ca: ... }`) bila memungkinkan pada environment Vercel.
- **Membutuhkan Perubahan Production?** Ya (perbaikan kode sebelum deploy).
- **Cara Verifikasi:** Unit test + smoke test koneksi pooler port `6543` pada `warismu-staging`.

#### `F6-M04` — `/api/riwayat` & `/api/laporan` Tanpa Rate Limiting dan Field `hasil` JSONB pada `/api/riwayat` Tidak Divalidasi Struktur/Ukurannya
- **Severity:** `MEDIUM` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** API Security & Storage Abuse
- **File / Konfigurasi Terkait:** `api/riwayat.js:37, 92-155`; `api/laporan.js:15-35`
- **Bukti:** `bersihkanPesan()` pada `api/riwayat.js:37` menyimpan `p.hasil` apa adanya bila bertipe `object` tanpa batas kedalaman/ukuran byte/whitelist field (`judul`, `bagian`, `catatan`). Tidak ada `cekRateLimit()` pada `POST /api/riwayat` (memungkinkan pembuatan baris `sessions` tak terbatas) maupun `POST /api/laporan` (spam tabel `reports`).
- **Dampak:** Akun terautentikasi (atau penyerang yang mendaftar 1 akun) dapat memenuhi kuota penyimpanan Supabase (500 MB Free Tier) dengan mengirim JSON besar di `hasil` atau membanjiri baris `sessions`/`reports`.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sedang** (butuh akun terverifikasi, namun mudah diotomatisasi).
- **Rekomendasi:** Sanitasi & batasi skema `p.hasil` secara ketat (whitelist `judul`, `bagian[]` maks 30 item, `catatan`), batasi ukuran total `data_json` (mis. maks 128 KB), serta tambahkan `cekRateLimit()` per `user_id` pada `/api/riwayat` dan `/api/laporan`.
- **Membutuhkan Perubahan Production?** Ya (perbaikan kode sebelum deploy).
- **Cara Verifikasi:** Unit test payload `hasil` oversized/malformed + uji 429 rate limit pada `/api/riwayat` dan `/api/laporan`.

#### `F6-M05` — Ketidakselarasan Pagu Timeout Hybrid Chat (2×60s > `maxDuration: 60s`), Single LLM Provider di Vercel, & Ketiadaan Timeout Frontend `ChatPage.vue`
- **Severity:** `MEDIUM` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Availability & AI Resilience
- **File / Konfigurasi Terkait:** `vercel.json:4`, `lib/llmRouter.js:85, 625`, `api/chat.js:374, 429`, `src/pages/ChatPage.vue:258-266`, `npx vercel env ls`
- **Bukti:** `api/chat.js` menjalankan 2 panggilan `panggilLLM()` berurutan (`ekstrakData` + `jelaskanHasil`), masing-masing berpagu `LLM_TOTAL_TIMEOUT_MS = 60_000` (total worst-case 120s), sementara `vercel.json` membatasi fungsi pada `maxDuration: 60`. Di Vercel hanya `GEMINI_API_KEY` yang diset (0 provider cadangan aktif), dan `ChatPage.vue:258` tidak memasang `AbortController` timeout pada `fetch('/api/chat')`.
- **Dampak:** Saat Gemini lambat/gangguan, serverless function dapat diputus paksa Vercel (HTTP 504 tanpa fallback ramah) atau fallback langsung ke `mockResponse`, dan UI chat klien dapat tertahan pada indikator mengetik.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sedang** (umum terjadi saat *high demand* model Gemini).
- **Rekomendasi:** Bagikan satu *deadline* total (mis. `<= 50_000 ms` total untuk 1 request `/api/chat`: mis. maks 25s ekstraksi + 25s narasi), tambahkan minimal 1 kunci provider fallback (mis. `OPENROUTER_API_KEY`) di Vercel Production, dan pasang `AbortController` timeout (~55s) pada `ChatPage.vue:258`.
- **Membutuhkan Perubahan Production?** Ya (perbaikan kode + opsional env fallback LLM Production).
- **Cara Verifikasi:** Unit test skenario slow-LLM hybrid + uji timeout frontend.

#### `F6-M06` — Ketiadaan Jadwal Otomatis Retensi Data, Bukti Backup/Recovery, Monitoring/Alerting, & Runbook Operasional
- **Severity:** `MEDIUM` | **Klasifikasi:** `Confirmed Finding` & `Not Verified` | **Kategori:** Operational Readiness, Backup & Monitoring
- **File / Konfigurasi Terkait:** `db/migrations/002_rls_and_indexes.sql:49-88`, `vercel.json`, `docs/`
- **Bukti:** (1) `bersihkan_data_kedaluwarsa()` belum dijadwalkan di `pg_cron` atau Vercel Cron; (2) tidak ada bukti status backup/PITR atau uji restore Supabase Production; (3) tidak ada health endpoint, uptime check, log drain/error alerting, atau monitor kuota Gemini/Resend; (4) tidak ada runbook Incident Response, key rotation, dan prosedur rollback Production lengkap.
- **Dampak:** Pertumbuhan tabel `auth_rate_limits`/`auth_tokens`/`auth_sessions` tanpa batas, ketidakmampuan mendeteksi outage Production secara proaktif, serta waktu pemulihan (MTTR) tinggi dan risiko kehilangan data jika terjadi insiden.
- **Kemungkinan Eksploitasi / Kegagalan:** **Tinggi** dalam jangka operasional menengah (mingguan–bulanan).
- **Rekomendasi:** Jadwalkan `SELECT bersihkan_data_kedaluwarsa();` (harian via `pg_cron` Supabase atau endpoint cron terproteksi secret di Vercel), dokumentasikan & verifikasi jadwal backup + uji restore ke proyek Staging, aktifkan uptime monitoring + alert error Vercel/Resend/Gemini, dan buat runbook operasional/rollback ringkas di `docs/maintenance/`.
- **Membutuhkan Perubahan Production?** Ya (aktivasi `pg_cron` / backup verification / monitoring eksternal).
- **Cara Verifikasi:** Bukti jadwal cron berjalan di Staging/Production, tangkapan hasil uji restore di proyek non-Production, dan simulasi alert uptime.

#### `F6-M07` — Pengujian Browser Interaktif Desktop, Mobile, & Console Browser Staging Masih `NOT TESTED`
- **Severity:** `MEDIUM` | **Klasifikasi:** `Not Verified` | **Kategori:** Quality Assurance & Browser Compatibility
- **File / Konfigurasi Terkait:** `docs/audit/PHASE_5D_VERCEL_STAGING_REPORT.md` (Skenario 1, 5, 6, 8, 13, 14)
- **Bukti:** Pengujian Staging sebelumnya memakai `npx vercel curl` dan konfirmasi manual email pengguna; belum ada pemeriksaan menyeluruh di browser desktop dan mobile nyata terhadap Console Error, layout responsif, Kalkulator UI, navigasi SPA, persistensi cookie `SameSite=Strict` saat refresh `F5`, dan sinkronisasi logout lintas-tab.
- **Dampak:** Bug visual mobile, error runtime JS browser spesifik, atau regresi interaksi cookie/multi-tab dapat lolos ke pengguna Production.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sedang**.
- **Rekomendasi:** Lakukan checklist uji manual terstruktur pada browser desktop (Chrome/Edge) & viewport mobile di URL Preview Staging (`https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`), lalu dokumentasikan hasilnya di `PHASE_5D_VERCEL_STAGING_REPORT.md`.
- **Membutuhkan Perubahan Production?** Tidak (verifikasi dilakukan di Preview Staging).
- **Cara Verifikasi:** Daftar centang browser desktop, mobile, DevTools Console (0 error), refresh `F5`, dan multi-tab logout di Staging.

---

### 13.4 LOW

#### `F6-L01` — `apakahJwtSecretKuat()` (`>= 32` Karakter) Tidak Ditegakkan pada Runtime
- **Severity:** `LOW` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Authentication / Secret Management
- **File / Konfigurasi Terkait:** `lib/auth.js:52-54, 232-234`
- **Bukti:** `apakahJwtSecretKuat()` sudah didefinisikan dan diuji di `L4-04`, tetapi `konfigurasiKurang()` hanya memeriksa `!process.env.JWT_SECRET || !process.env.DATABASE_URL`. Panjang `JWT_SECRET` Production saat ini juga `NOT VERIFIED`.
- **Dampak:** Jika `JWT_SECRET` Production terlalu pendek (<32 karakter), server tetap menandatangani JWT HS256 tanpa penolakan atau peringatan.
- **Kemungkinan Eksploitasi / Kegagalan:** **Rendah–Sedang** (bergantung pada entropi aktual `JWT_SECRET` Production).
- **Rekomendasi:** Pastikan `JWT_SECRET` Production memiliki panjang `>= 32` byte acak kriptografis (64 hex), dan tegakkan `apakahJwtSecretKuat()` pada `konfigurasiKurang()` di lingkungan Production.
- **Membutuhkan Perubahan Production?** Ya (verifikasi/rotasi secret bila <32 karakter + update kode).
- **Cara Verifikasi:** Unit test `konfigurasiKurang()` menolak `JWT_SECRET` < 32 karakter pada Production.

#### `F6-L02` — Default `EMAIL_PROVIDER` Masih `'brevo'` & Pesan HTTP 500 Menyebut Nama Env Internal
- **Severity:** `LOW` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Configuration Hygiene & Error Handling
- **File / Konfigurasi Terkait:** `lib/mailer.js:120-123`; `api/auth/[action].js:1274`; `api/riwayat.js:140`; `api/laporan.js:18`
- **Bukti:** `pilihProviderEmail()` fallback ke `'brevo'` saat `EMAIL_PROVIDER` tidak diset, bertentangan dengan kebijakan Resend sebagai satu-satunya email provider. Selain itu, HTTP 500 menampilkan teks `(DATABASE_URL / JWT_SECRET)`.
- **Dampak:** Salah konfigurasi jika `EMAIL_PROVIDER` terhapus di Production; sedikit kebocoran nama variabel env internal pada respons error 500.
- **Kemungkinan Eksploitasi / Kegagalan:** **Rendah**.
- **Rekomendasi:** Ubah default `pilihProviderEmail()` menjadi `'resend'` (atau wajib eksplisit) dan ganti pesan 500 menjadi generik `'Konfigurasi layanan server belum lengkap.'`.
- **Membutuhkan Perubahan Production?** Tidak mendesak (perbaikan kode di fase remediasi).
- **Cara Verifikasi:** Unit test `pilihProviderEmail()` dan respons 500 tanpa menyebut nama variabel env.

#### `F6-L03` — Pencatatan Raw `key` (Email/IP) pada Error Rate Limiter, Ketiadaan Fitur Hapus Akun / Kebijakan Privasi, & `ON DELETE SET NULL` pada Riwayat
- **Severity:** `LOW` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Privacy & Data Governance
- **File / Konfigurasi Terkait:** `lib/rateLimit.js:200-204, 219-223`; `db/schema.sql:24, 36, 50`; `api/auth/[action].js:158-171`
- **Bukti:** Saat DB rate limit error, `key` (`login:email:<email>` / IP) dicetak langsung ke `console.error`. Belum ada halaman Kebijakan Privasi dan fitur hapus akun; FK `sessions.user_id` & `reports.user_id` memakai `ON DELETE SET NULL`. Selain itu `handleRegister` membedakan `409 EMAIL_NOT_VERIFIED` vs `409 EMAIL_TAKEN` (minor account enumeration trade-off).
- **Dampak:** PII ringan (email/IP) dapat muncul di log saat DB bermasalah; keterbatasan pemenuhan hak penghapusan data pengguna (UU PDP).
- **Kemungkinan Eksploitasi / Kegagalan:** **Rendah**.
- **Rekomendasi:** Hash/masking bagian email & IP pada log error `lib/rateLimit.js`, tambahkan ringkasan Kebijakan Privasi (termasuk pemberitahuan bahwa teks konsultasi dikirim ke API LLM pihak ketiga), dan rencanakan fitur hapus akun beserta penghapusan cascade data terkait.
- **Membutuhkan Perubahan Production?** Opsional (peningkatan privasi pasca-blocker utama).
- **Cara Verifikasi:** Uji log error rate limit tidak mengandung alamat email plaintext.

#### `F6-L04` — Minor Defense-in-Depth: Cek `expires_at` dalam `UPDATE` Reset Password, `cekSameOrigin` Tanpa Header, & Scope Guard `PROMPT_QNA`
- **Severity:** `LOW` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Auth & AI Defense-in-Depth
- **File / Konfigurasi Terkait:** `api/auth/[action].js:64-65, 1174-1195`; `lib/llmRouter.js:176-190`
- **Bukti:** `handleResetPassword` memeriksa `expires_at` sebelum `bcrypt.hash()` (~100ms) tanpa mengulang `AND expires_at >= now()` di dalam query `UPDATE auth_tokens`; `cekSameOrigin` meloloskan request bila baik `Origin` maupun `Referer` kosong (termitigasi oleh `SameSite=Strict`); `PROMPT_QNA` belum memuat larangan tegas atas topik di luar hukum waris Islam.
- **Dampak:** Celah teoritis ~100ms tepat pada detik kedaluwarsa token reset; potensi penyalahgunaan Q&A untuk topik umum di luar domain WarisMu.
- **Kemungkinan Eksploitasi / Kegagalan:** **Rendah**.
- **Rekomendasi:** Tambahkan `AND expires_at >= now()` pada `UPDATE` klaim token di `handleResetPassword` (dan `handleVerifyEmail`), wajibkan header `Origin` di Production bila cookie `warismu_rt` ada pada `/refresh` & `/logout`, serta tambahkan guardrail ruang lingkup topik waris Islam pada `PROMPT_QNA`.
- **Membutuhkan Perubahan Production?** Tidak mendesak (perbaikan kode di fase remediasi).
- **Cara Verifikasi:** Unit test auth & uji prompt off-topic pada Q&A.

#### `F6-L05` — 1 Kerentanan `Moderate` pada DevDependency Build-Time, Node.js `engines` Belum Di-pin, Schema CHECK Minor, & Drift `README.md`
- **Severity:** `LOW` | **Klasifikasi:** `Confirmed Finding` | **Kategori:** Supply Chain, Build & Documentation Hygiene
- **File / Konfigurasi Terkait:** `package.json`, `package-lock.json`, `db/schema.sql:10-11`, `README.md:5, 27-35, 51-59, 102`
- **Bukti:** `npm audit` menemukan 1 `moderate` (GHSA-rj75-hqrm-r3gf, `postcss-selector-parser < 6.1.5` di devDependencies; **0** pada prod dependencies); `package.json` belum memiliki `"engines"`; `users.status` & `users.role` belum punya `CHECK` constraint; `README.md` masih memuat referensi lama (`api/lib/*`, `SameSite=Lax`, Brevo, 42 tests).
- **Dampak:** Risiko minimal pada runtime Production (karena `postcss-selector-parser` hanya berjalan saat build), namun memperbesar potensi drift lingkungan build dan kebingungan tim.
- **Kemungkinan Eksploitasi / Kegagalan:** **Sangat Rendah**.
- **Rekomendasi:** Jalankan `npm audit fix` (uji `npm test` & `npm run build`), pin `"engines": { "node": "20.x" }` (atau `22.x` sesuai Vercel Project Settings), dan sinkronkan `README.md` dengan arsitektur aktual.
- **Membutuhkan Perubahan Production?** Tidak.
- **Cara Verifikasi:** `npm audit` menunjukkan 0 vulnerabilities & `README.md` akurat.

### 13.5 Informational (Non-Security / Architectural Notes)
- **Tabel `consultations` (D3) & `prompts` (D5):** Tersedia pada `db/schema.sql` dan terlindungi RLS di Staging, namun belum ditulis/dibaca oleh kode API aktif (gap SRS lama yang sudah didokumentasikan sejak `WARISMU_READINESS_AUDIT.md`).
- **Formulir Kontak (`src/components/ContactForm.vue:76`):** Tidak memanggil backend, melainkan menyusun tautan `mailto:warismu@gmail.com` — pastikan alamat email dukungan yang tampil sesuai dengan email resmi Production yang dipantau.

---

## 14. Daftar Item yang Belum Terverifikasi (`NOT VERIFIED` / `NOT TESTED`)

| No | Item Belum Terverifikasi | Alasan Jujur |
|---:|---|---|
| 1 | Skema aktual, status migrasi `001`/`002`, dan status RLS pada **Supabase Production** | Dilarang mengakses atau menjalankan query terhadap Supabase Production pada Fase 6. |
| 2 | Keberadaan data duplikat email berbeda kapitalisasi pada tabel `users` **Supabase Production** | Dilarang mengakses Supabase Production. |
| 3 | Status verifikasi DNS domain kustom (SPF/DKIM/DMARC) di akun **Resend Production** | Di luar akses CLI; memerlukan pengecekan Resend Dashboard. |
| 4 | Nilai aktual `EMAIL_FROM_ADDRESS`, `EMAIL_PROVIDER`, `APP_BASE_URL`, dan panjang `JWT_SECRET` pada **Vercel Production** | Nilai bertipe `Hidden`/secret dan dilarang dibaca/dicetak. |
| 5 | Status backup otomatis, PITR, dan keberhasilan uji restore **Supabase Production** | Tidak ada bukti konfigurasi maupun log uji restore di repositori. |
| 6 | Uji browser interaktif **desktop**, **mobile**, **console browser**, `F5` cookie jar, dan multi-tab sync pada Preview Staging | Belum dijalankan oleh pengguna maupun otomatisasi browser (Preview diproteksi SSO). |
| 7 | Performa di bawah beban (*load test*) & latency aktual Supabase Production + Vercel region `iad1` | Belum dilakukan uji beban; seluruh uji Staging berskala fungsional & 10-way concurrency. |

---

## 15. Risiko yang Masih Terbuka

1. **Risiko Gangguan Langsung Pasca-Deploy (High):** Menggabungkan `staging` ke `main` tanpa terlebih dahulu memigrasikan Supabase Production (`001` & `002`) dan memverifikasi domain Resend + `EMAIL_FROM_ADDRESS` Production akan langsung menyebabkan error `500`/`503` pada fitur autentikasi & email Production.
2. **Risiko Penyalahgunaan Biaya & Kuota AI (High):** Publik `POST /api/chat` tanpa rate limit & cap panjang input membuka risiko pengurasan kuota `GEMINI_API_KEY` oleh bot/penyerang begitu Production dipublikasikan.
3. **Risiko Pencemaran Data Production dari Branch Preview Lain (High):** Kredensial Production (`DATABASE_URL`, `JWT_SECRET`) masih berscope `Preview, Production` di Vercel sehingga branch selain `staging` dapat menyentuh DB Production.
4. **Risiko Operasional Jangka Menengah (Medium):** Tanpa cron pembersihan `bersihkan_data_kedaluwarsa()`, tanpa timeout pool/query DB, tanpa backup teruji, dan tanpa monitoring/alerting, kegagalan layanan atau pembengkakan DB dapat terjadi tanpa peringatan dini.

---

## 16. Rekomendasi Perbaikan Berdasarkan Prioritas

### Prioritas P0 — Wajib Sebelum Deployment Production (Fase Remediasi Pra-Production)
1. **Proteksi `/api/chat` (`F6-H01`) & `/api/riwayat`/`/api/laporan` (`F6-M04`):** Tambahkan rate limiter IP/akun, batas panjang `pesan` & `riwayat`, `maxOutputTokens` Gemini, validasi skema/ukuran `hasil` JSONB, serta `AbortController` timeout di `ChatPage.vue`.
2. **Perketat Keamanan Error, Gemini Key, Header HTTP, & Pool DB (`F6-M01`, `F6-M02`, `F6-M03`, `F6-M05`):**
   - Pindahkan `GEMINI_API_KEY` ke header `x-goog-api-key`, hapus `catatanServer` dari respons Production, dan sanitasi log LLM.
   - Tambahkan `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, dan `Permissions-Policy` di `vercel.json`.
   - Tambahkan `connectionTimeoutMillis`, `idleTimeoutMillis`, `query_timeout`, & `pool.on('error')` pada `lib/db.js`.
   - Selaraskan total deadline hybrid chat `<= 50s` agar selalu di bawah `maxDuration: 60s`.
3. **Isolasi Env Vercel & Verifikasi Domain Resend Production (`F6-H02`, `F6-H03`):**
   - Hapus centang `Preview` pada `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY` Production dan ubah ke tipe **Sensitive (`Secret`)**; pisahkan `GEMINI_API_KEY` Staging.
   - Verifikasi domain kustom SPF/DKIM/DMARC di Resend dan set `EMAIL_FROM_ADDRESS=noreply@<domain>`, `EMAIL_PROVIDER=resend`, `APP_BASE_URL=https://warismu.vercel.app`.
4. **Audit Read-Only, Backup, & Migrasi Terencana Supabase Production (`F6-H04`):**
   - Backup Supabase Production → audit read-only skema/RLS/duplikat email → terapkan `001_auth_enhancement.sql` & `002_rls_and_indexes.sql` → verifikasi 8 tabel & 8/8 RLS aktif.

### Prioritas P1 — Wajib untuk Stabilitas Operasional & Penutupan Fase 5D
5. **Selesaikan Uji Browser Desktop, Mobile, & Console pada Staging (`F6-M07`):** Tutup sisa item `NOT TESTED` di `PHASE_5D_VERCEL_STAGING_REPORT.md` sebelum menandai Fase 5D `READY`.
6. **Operasional Dasar (`F6-M06`):** Jadwalkan `bersihkan_data_kedaluwarsa()` harian (`pg_cron`), verifikasi backup/uji restore ke proyek Staging, siapkan minimal 1 LLM fallback (`OPENROUTER_API_KEY`), aktifkan uptime monitoring + alert, dan tulis runbook rollback & incident response ringkas.

### Prioritas P2 — Hygiene & Peningkatan Pasca-Rilis Awal
7. **Hardening Minor & Dokumentasi (`F6-L01` s.d. `F6-L05`):** Tegakkan `apakahJwtSecretKuat()` pada `konfigurasiKurang()`, ubah default `EMAIL_PROVIDER` ke `'resend'`, sembunyikan nama env di error 500, masking PII pada log error `rateLimit.js`, tambah `AND expires_at >= now()` pada `UPDATE` reset password, tambah halaman Kebijakan Privasi & fitur hapus akun, jalankan `npm audit fix`, pin `"engines"` di `package.json`, dan perbarui `README.md`.

---

## 17. Syarat Konkret Sebelum Deployment Production (Go/No-Go Checklist)

Deployment `staging` → `main` (Production) **HANYA BOLEH DILAKUKAN** setelah seluruh syarat berikut berstatus **VERIFIED PASS**:

- [ ] **S-01 (`F6-H01`):** `POST /api/chat` memiliki rate limiting, batas panjang pesan & riwayat, serta `maxOutputTokens` Gemini (terverifikasi unit test + live Staging).
- [ ] **S-02 (`F6-M01`, `F6-M02`, `F6-M03`, `F6-M04`):** Security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`) aktif, `GEMINI_API_KEY` via header `x-goog-api-key`, `catatanServer` tidak bocor di Production, timeout & `pool.on('error')` DB terpasang, serta validasi ukuran `hasil` & rate limit `/api/riwayat` + `/api/laporan` aktif.
- [ ] **S-03 (`F6-H02`):** Seluruh env sensitif Production di Vercel (`DATABASE_URL`, `JWT_SECRET >= 32 char`, `GEMINI_API_KEY`) berscope **`Production` saja** dan bertipe **`Secret`**.
- [ ] **S-04 (`F6-H03`):** Domain kustom WarisMu berstatus **`Verified`** (SPF/DKIM/DMARC) di Resend, dan env Production menyetel `EMAIL_PROVIDER=resend`, `EMAIL_FROM_ADDRESS=noreply@<domain-terverifikasi>`, `APP_BASE_URL=https://warismu.vercel.app` (tanpa `/#/`).
- [ ] **S-05 (`F6-H04`):** Backup Supabase Production tersedia, audit read-only bebas duplikat email legacy selesai, dan migrasi `001` + `002` berhasil diterapkan serta terverifikasi (8 tabel + 8/8 RLS aktif + 0 policy publik).
- [ ] **S-06 (`F6-M07`):** Pengujian browser desktop, browser mobile, DevTools console (0 error), refresh `F5`, dan multi-tab logout di Preview Staging lulus dan didokumentasikan.
- [ ] **S-07 (`F6-M06`):** Penjadwalan `bersihkan_data_kedaluwarsa()`, prosedur rollback aplikasi/DB, dan monitoring dasar telah disiapkan.
- [ ] **S-08 (Regression):** Seluruh automated tests (`npm test`), `npm run build`, dan smoke test Staging pasca-remediasi lulus **100% PASS**.

---

## 18. Keputusan Akhir Production Readiness

### Keputusan: **`NOT READY`**

**Justifikasi Berbasis Bukti:**
1. **Kekuatan Terverifikasi:** Arsitektur inti autentikasi Dual-Token (Fase 1–4), mesin Faraid deterministik terpadu (26/26 golden tests), pemisahan Serverless Functions 6 endpoint (Fase 5B), isolasi & pengujian PostgreSQL Staging (Fase 5C), serta integrasi email Resend Preview yang terkonfirmasi manual oleh pengguna (Fase 5D) berada dalam kondisi teknis yang kuat (**82/82 PASS**, `0` kerentanan pada production dependencies, `0` secret di bundle `dist/`).
2. **Alasan `NOT READY`:** Masih terdapat **4 blocker High** (`F6-H01` s.d. `F6-H04`) yang dapat secara langsung menyebabkan penyalahgunaan kuota/biaya AI pada endpoint publik, kebocoran scope env Production ke branch Preview lain, atau kegagalan total fitur autentikasi/email Production (`500`/`503`) sesaat setelah deployment apabila belum ditangani dan diverifikasi; disertai **7 temuan Medium** (`F6-M01` s.d. `F6-M07`) termasuk ketiadaan security headers (CSP/clickjacking), celah paparan error/`?key=` LLM, ketiadaan DB timeout, ketiadaan penjadwalan retensi/backup/monitoring, dan belum tuntasnya verifikasi browser desktop/mobile.
3. **Langkah Berikutnya yang Direkomendasikan:** Jalankan **Fase 6B (Remediasi Pre-Production pada branch `staging`)** untuk menyelesaikan seluruh perbaikan kode P0 (`F6-H01`, `F6-M01` s.d. `F6-M05`, plus `F6-L01`/`F6-L02`), diikuti verifikasi manual browser desktop/mobile Staging (`F6-M07`), lalu verifikasi operasional Production secara terkontrol (`F6-H02`, `F6-H03`, `F6-H04`, `F6-M06`) sebelum melaksanakan Fase 7 (Production Release).

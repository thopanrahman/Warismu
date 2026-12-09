# Laporan Fase 5D — Vercel Staging Deployment & End-to-End Validation WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Fase:** Fase 5D — Vercel Preview Deployment & E2E Validation (Tahap A–F + Perbaikan Opsi B Email Preview)
- **Acuan Sebelumnya:** `docs/audit/PHASE_5C_SUPABASE_STAGING_REPORT.md` (`READY`)
- **Tanggal Pembaruan:** 1 Desember 2026
- **Status Akhir Fase 5D:** **`PARTIAL — EMAIL USER-CONFIRMED PASS; BROWSER DESKTOP/MOBILE & CONSOLE NOT TESTED (BELUM READY)`** *(Seluruh Deployment Preview terbaru `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`, isolasi Supabase `warismu-staging`, isolasi `JWT_SECRET`, HTTPS cookie `SameSite=Strict; Secure; HttpOnly`, API Auth/Faraid/AI Chat/Riwayat/Rate Limit, serta guard Opsi B Resend Preview vs Production telah **PASS** secara teknis; seluruh alur email verifikasi, klik tautan verifikasi, email reset password, klik tautan reset, ganti password, dan login password baru kini tercatat **PASS (USER-CONFIRMED)** berdasarkan konfirmasi pengujian manual pengguna — bukan verifikasi independen AI agent. Namun pemeriksaan browser interaktif desktop, browser mobile, console browser, navigasi UI lengkap, dan sinkronisasi multi-tab masih berstatus **`NOT TESTED`**, sehingga Fase 5D **belum dapat diklaim `READY`**).*

> [!IMPORTANT]
> **Kebijakan Provider Email & Keamanan Mutlak (Opsi B Terverifikasi):**
> 1. WarisMu **WAJIB menggunakan Resend sebagai satu-satunya email provider** (`EMAIL_PROVIDER=resend`, `RESEND_API_KEY`; tidak ada migrasi ke Brevo atau provider lain).
> 2. **Isolasi Production Mutlak:** Branch `main` tetap utuh pada commit `c1a7d12`, konfigurasi Environment Variables `Production` Vercel tidak diubah/dihapus, tidak ada deployment Production, dan Supabase Production tidak tersentuh.
> 3. **Guard Production Tetap Ketat:** `lib/mailer.js` membedakan lingkungan berdasarkan `VERCEL_ENV` (`production` vs `preview`). Lingkungan Production (`VERCEL_ENV === 'production'`, `NODE_ENV === 'production'` non-preview, `VERCEL=1` tanpa `VERCEL_ENV`, maupun `VERCEL_ENV` tak dikenal) **WAJIB menolak `onboarding@resend.dev` tanpa pengecualian**.
> 4. **Pembatasan Ketat Preview (`VERCEL_ENV === 'preview'`):** Test sender `onboarding@resend.dev` hanya diizinkan pada `VERCEL_ENV === 'preview'` dan **dibatasi ketat hanya ke penerima terdaftar `thopanrahman@gmail.com`** — alamat lain diblokir sebelum memanggil API Resend (`EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW`).
> 5. **Zero Secret Leakage:** Tidak ada API key, password, `JWT_SECRET`, `DATABASE_URL`, atau raw token yang dicetak ke log maupun laporan ini.

---

## 1. Ringkasan Status per Tahap

| Tahap | Deskripsi | Status | Ringkasan Bukti Aktual |
|---|---|---|---|
| **Tahap A** | Pemeriksaan Git, automated test, build, & commit branch `staging` | **PASS** | Commit baseline **`664aa96`** dan commit Opsi B **`423830f`** pada branch `staging`; `main` utuh di `c1a7d12`; 0 file rahasia/build masuk commit; **82/82 test & build `PASS`**. |
| **Tahap B** | Audit konfigurasi Vercel, akun CLI, & struktur Serverless Functions | **PASS** | Akun CLI `thopanrahman-2111`, proyek `thopanrahman-2111s-projects/warismu`; tepat **6** Serverless Functions di `api/` (`<= 12` Hobby limit); 9 helper di root `lib/`; `vercel.json` valid. |
| **Tahap C** | Konfigurasi override Environment Variables khusus `Preview (branch: staging)` | **PASS (11 Variabel Staging + Resend Terpasang)** | 11 override khusus `Preview (staging)` terverifikasi via `npx vercel env ls` (`DATABASE_URL`, `JWT_SECRET`, `APP_BASE_URL`, `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS`, `TRUST_PROXY`, `COOKIE_SAMESITE`, `EMAIL_PROVIDER=resend`, `EMAIL_FROM_NAME=WarisMu`, `EMAIL_FROM_ADDRESS=onboarding@resend.dev`, `RESEND_API_KEY`) tanpa mengubah 1 pun entri `Production`. |
| **Tahap D** | Push branch `staging` & Deployment Preview (termasuk Redeploy Opsi B) | **PASS** | Branch `staging` di-push ke `origin/staging` (`664aa96..423830f`, `main` utuh); deployment Preview terbaru **`dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`** berstatus **`● Ready`** (build `9s`) pada alias stabil HTTPS `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`; 6 fungsi terbuild bersih. |
| **Tahap E** | End-to-End Testing (14 Skenario) & Pengujian Email Resend 4 Tahap (Opsi B) | **PARTIAL** *(Seluruh HTTP/API + Resend API Dispatch + Allowlist Guard `PASS`; Alur Email Verifikasi & Reset Password `PASS (USER-CONFIRMED)`; Browser Desktop/Mobile & Console `NOT TESTED`)* | Seluruh skenario HTTP/API live (isolasi `warismu-staging`, JWT staging, cookie `SameSite=Strict; Secure; HttpOnly`, real Gemini LLM, 429 rate limit) **PASS**. Pada `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`: API Resend menerima `register` (`201`, `emailSent: true`) & `resend-verification` (`200`) ke `thopanrahman@gmail.com`, penerima sembarang diblokir (`EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW`), dan pengguna telah mengonfirmasi secara manual (**USER-CONFIRMED**) bahwa email verifikasi diterima & link verifikasi berhasil, email reset password diterima & link reset berhasil, penggantian password berhasil, serta login dengan password baru berhasil. Uji browser desktop, mobile, dan console browser tetap **`NOT TESTED`**. |
| **Tahap F** | Audit Akhir (Automated Test, Build, Runtime Logs, & Keamanan) | **PASS** *(Lokal & Runtime Server `PASS`; Console Browser `NOT TESTED`)* | `npm test` **82/82 PASS** (`4925.47 ms`), `npm run build` **PASS** (`2.03 s`), Vercel runtime logs bersih (hanya 2 log `[Mailer Recipient Blocked]` sesuai skenario uji blokir, 0 unhandled error, 0 bocor rahasia), `main` utuh di `c1a7d12`. |

---

## 2. Commit Hash Branch `staging` & Status Git (`PASS`)

- **Branch Aktif:** `staging` (tracking `origin/staging`)
- **Riwayat Commit pada Branch `staging`:**
  1. **`664aa96`** — `feat(auth,staging): hardening autentikasi fase 1-4, relokasi lib fase 5b, dan fix cast postgresql fase 5c`
  2. **`423830f`** — `feat(email): bedakan VERCEL_ENV preview vs production dan batasi penerima test sender Resend` *(mengubah terbatas `lib/mailer.js` dan `tests/staging-readiness.test.js`)*
- **Status Branch `main`:** Tetap utuh di **`c1a7d12`** (`[origin/main] push 81%`) — **0 perubahan, 0 push ke `main`**.
- **Verifikasi Bebas Rahasia di Commit:** `.env.local`, `.env.staging.local`, `.vercel/`, `dist/`, dan `node_modules/` terabaikan `.gitignore` dan tidak masuk commit.

---

## 3. URL Preview Vercel & Bukti Deployment (`PASS`)

| Item Deployment | Nilai Aktual |
|---|---|
| **Deployment ID Terbaru (Opsi B — Commit `423830f`)** | **`dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`** *(sebelumnya `dpl_3LPxGhKqTaHuPt7hyxZvv2dpX5Rt` & `dpl_GRSpXJ8YxpBWvLrP5rXfjnRypik7`)* |
| **Target Environment** | `preview` (Git Branch: `staging`) |
| **Status Build & Deployment** | **`● Ready`** (build `9s`, post-build `12s`) |
| **URL Alias Stabil Branch `staging` (HTTPS)** | `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app` |
| **URL Deployment Unik Terbaru (HTTPS)** | `https://warismu-hww1pco29-thopanrahman-2111s-projects.vercel.app` |
| **Serverless Functions Terdeteksi** | Tepat **6 fungsi** (`api/auth/[action]`, `api/auth/login`, `api/auth/register`, `api/chat`, `api/laporan`, `api/riwayat`) — `<= 12` batas Vercel Hobby Plan. |
| **Proteksi Akses Preview** | **Vercel Deployment Protection (SSO)** aktif secara default pada URL Preview (pengujian otomatis dijalankan melalui `npx vercel curl`). |

### Pemeriksaan Log Runtime Vercel (`dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`)
Hasil `npx vercel logs --deployment dpl_33zrhj3ckWLH6GDcpoycuagJxrqv --since 20m --limit 40 --json`:
- **Tepat 2 entri log error** yang seluruhnya berasal dari pengujian sengaja terhadap penerima non-allowlist (`e2e.blocked.<id>@example.test`):
  1. `POST /api/auth/register` (`environment: "preview"`, `branch: "staging"`): **`[Mailer Recipient Blocked] { provider: 'resend', code: 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW' }`**
  2. `POST /api/auth/resend-verification` (`environment: "preview"`, `branch: "staging"`): **`[Mailer Recipient Blocked] { provider: 'resend', code: 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW' }`**
- **Untuk 3 permintaan terhadap `thopanrahman@gmail.com`** (`register`, `resend-verification`, `forgot-password`):
  - **0** `[Mailer Config Error]`
  - **0** `[Mailer Error]`
  - **0** `[Mailer Exception]`
  - **0** unhandled exception, **0** error SQL/PostgreSQL, dan **0** kebocoran API key, password, alamat email sensitif, atau raw token.

---

## 4. Status Environment Variables Vercel Preview (Tanpa Nilai Rahasia)

Hasil verifikasi live `npx vercel env ls --cwd warismu`:

| Variabel | Target `Preview (staging)` | Target `Production` (Tidak Diubah) | Catatan Audit |
|---|---|---|---|
| `DATABASE_URL` | **TERSEDIA** *(Secret)* | Utuh (`45d ago`, tidak diubah) | Override khusus branch `staging` mengarah ke pooler `warismu-staging` (`6543`, role `postgres`). |
| `JWT_SECRET` | **TERSEDIA** *(Secret)* | Utuh (`45d ago`, tidak diubah) | Override khusus branch `staging`, berbeda dari Production (`>= 32` karakter). |
| `APP_BASE_URL` | **TERSEDIA** *(Config)* | Utuh (`9h ago`, tidak diubah) | `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app` (HTTPS valid; tidak salah diblokir oleh guard `*.vercel.app` karena guard tersebut hanya berlaku untuk `EMAIL_FROM_ADDRESS`). |
| `JWT_ACCESS_EXPIRES_IN` | **TERSEDIA** *(Config)* | Default kode | `15m` (terverifikasi pada live JWT `exp - iat === 900`). |
| `REFRESH_TOKEN_TTL_DAYS` | **TERSEDIA** *(Config)* | Default kode | `7` (terverifikasi pada live cookie `Max-Age=604800`). |
| `COOKIE_SAMESITE` | **TERSEDIA** *(Config)* | Default kode | `Strict` (terverifikasi pada live cookie `SameSite=Strict`). |
| `TRUST_PROXY` | **TERSEDIA** *(Config)* | Default kode | `0` (`VERCEL=1` aktif otomatis pada edge Vercel). |
| `EMAIL_PROVIDER` | **TERSEDIA** *(Config: `resend`)* | Utuh (`1d ago`, tidak diubah) | Satu-satunya provider resmi WarisMu (**Resend**). |
| `EMAIL_FROM_NAME` | **TERSEDIA** *(Config: `WarisMu`)* | Utuh (`9h ago`, tidak diubah) | Identitas pengirim aplikasi WarisMu. |
| `EMAIL_FROM_ADDRESS` | **TERSEDIA** *(Config: `onboarding@resend.dev`)* | Utuh (`9h ago`, tidak diubah) | Diizinkan khusus pada `VERCEL_ENV === 'preview'` dengan pembatasan ketat penerima ke `thopanrahman@gmail.com`; tetap **ditolak mutlak pada Production**. |
| `RESEND_API_KEY` | **TERSEDIA** *(Secret, dari kredensial Resend pengguna)* | Utuh (`1d ago`, tidak diubah) | Tersimpan sebagai Secret pada `Preview (staging)`; tidak pernah dicetak. |
| `GEMINI_API_KEY` | **TERSEDIA** *(mewarisi `Preview, Production` `45d ago`)* | Utuh (`45d ago`) | Aktif di Preview (terbukti real Gemini menjawab `/api/chat`). |

---

## 5. Bukti Target Supabase Staging (`PASS` — Terbukti Live!)

Isolasi target database dan secret antara Vercel Preview dan Supabase `warismu-staging` **terbukti secara matematis pada runtime live**:

1. **Bukti Penulisan Database Staging (Baseline & Opsi B):**
   - Permintaan `POST /api/auth/register` ke Vercel Preview (`dpl_GRSpXJ8YxpBWvLrP5rXfjnRypik7` dan `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`) langsung menulis user dan token ke koneksi **`warismu-staging`**.
   - Untuk user dummy yang diblokir (`e2e.blocked.<id>@example.test`), token verifikasi otomatis diinvalidasi (`used_at IS NOT NULL`, `aktif: 0`), lalu baris user dummy dan rate limit dummy langsung dihapus.
   - Untuk akun penguji **`thopanrahman@gmail.com`**, akun tersimpan pada `warismu-staging` dengan `status = 'pending_verification'`, `email_verified_at = NULL`, 2 baris `auth_tokens` (`purpose = 'email_verification'`, token ke-1 `used_at IS NOT NULL` pasca `resend-verification`, token ke-2 masih aktif `used_at IS NULL`) — **sengaja dipertahankan** agar pengguna dapat mengklik tautan verifikasi di Gmail.
2. **Bukti `JWT_SECRET` Staging:** `accessToken` JWT yang diterbitkan oleh `POST /api/auth/login` pada Vercel Preview lolos verifikasi HS256 menggunakan **`JWT_SECRET` dari `warismu/.env.staging.local`** (berbeda via SHA-256 dari `.env.local`), dengan klaim `iss = 'warismu'`, `aud = 'warismu-web'`, dan `exp - iat = 900`.
3. **Bukti Rate Limiter pada PostgreSQL Staging:** 6 percobaan gagal `POST /api/auth/login` ke Vercel Preview menghasilkan `[401, 401, 401, 401, 401, 429]` (`RATE_LIMITED`, `retryAfterSeconds: 870`) tanpa error SQL `42883`.

---

## 6. Hasil End-to-End Testing per Fitur (14 Skenario)

| No | Skenario E2E | Status | Bukti Pengujian Aktual / Batasan Jujur |
|---:|---|---|---|
| **1** | Halaman awal dan navigasi | **PARTIAL** *(HTTP & Aset `PASS`; Navigasi Browser Interaktif `NOT TESTED`)* | `GET /` = `200`, HTML `WarisMu`, `Referrer-Policy: no-referrer`, `<meta name="referrer" content="no-referrer">`, HSTS, JS bundle `200`, CSS bundle `200`, SPA rewrite `/kalkulator` = `200`. Klik navigasi Vue Router di browser interaktif belum dijalankan karena SSO Preview. |
| **2** | Registrasi akun & pengiriman email verifikasi | **PASS** *(API, DB Staging, & Resend API Dispatch `PASS`; Penerimaan Inbox `PASS — USER-CONFIRMED`)* | Pada `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`: `POST /api/auth/register` untuk `thopanrahman@gmail.com` = **`201` (`emailSent: true`, `requiresVerification: true`)**, 1 token aktif tersimpan di `warismu-staging`. Untuk penerima non-allowlist (`e2e.blocked.*@example.test`) = `201` (**`emailSent: false`**), token langsung diinvalidasi (`aktif: 0`). Pengguna mengonfirmasi secara manual (**USER-CONFIRMED**) email verifikasi diterima di inbox. |
| **3** | Verifikasi email & resend-verification | **PASS** *(API `PASS`; Klik Link Verifikasi dari Inbox `PASS — USER-CONFIRMED`)* | Live `POST /api/auth/resend-verification` untuk `thopanrahman@gmail.com` = **`200`** (`cooldownSeconds: 60`), membatalkan token ke-1 & menerbitkan token ke-2 aktif (`total: 2, aktif: 1`); untuk penerima non-allowlist = **`503`** (`EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW`, token langsung dibatalkan). Endpoint `POST /api/auth/verify-email` lulus `PASS` (`200`, reuse `400 TOKEN_ALREADY_USED`, login pra-verifikasi `403 EMAIL_NOT_VERIFIED`). Pengguna mengonfirmasi secara manual (**USER-CONFIRMED**) link verifikasi berhasil digunakan untuk mengaktifkan akun staging. |
| **4** | Login | **PASS** *(API `PASS`; Login Password Baru `PASS — USER-CONFIRMED`)* | `POST /api/auth/login` (email uppercase `H-03`) = `200`; JWT diverifikasi dengan `JWT_SECRET` staging (`iss: 'warismu'`, `aud: 'warismu-web'`, `exp - iat: 900`, `expiresIn: 900`); `Set-Cookie` memuat **`HttpOnly; SameSite=Strict; Path=/api/auth; Max-Age=604800; Secure`**. Pengguna mengonfirmasi secara manual (**USER-CONFIRMED**) login dengan password baru pasca reset berhasil di Preview Staging. |
| **5** | Refresh token & persistensi sesi | **PASS** *(API & Cookie HTTPS)* | `POST /api/auth/refresh` lintas-origin ditolak `403 INVALID_ORIGIN`; same-origin Preview dengan cookie `warismu_rt` = `200`, rotasi cookie baru, Access Token lama langsung `401` (`M-03`), Access Token baru `200`. *(Persistensi `F5` di browser interaktif: `NOT TESTED`).* |
| **6** | Logout & pencabutan sesi | **PASS** *(API)* | `POST /api/auth/logout` = `200`, cookie dihapus (`Max-Age=0`), Access Token langsung `401` pada `/api/riwayat`, Refresh Token lama `401 SESSION_REVOKED`. *(Multi-tab browser nyata: `NOT TESTED`).* |
| **7** | Reset password (`forgot-password`, validate, reset) | **PASS** *(API `PASS`; Alur Email Reset & Ganti Password `PASS — USER-CONFIRMED`)* | Pada `dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`: `POST /api/auth/forgot-password` membalas **`200`** (guard M-05 menahan token sebelum akun diverifikasi). Endpoint `validate-reset-token` (`200`) & `reset-password` (`200`, reuse `400`, sesi lama `401`, sandi lama `401`, sandi baru `200`) lulus `PASS`. Pengguna mengonfirmasi secara manual (**USER-CONFIRMED**, bukan verifikasi independen AI agent) bahwa setelah aktivasi akun: email reset password diterima, link reset berhasil digunakan, penggantian password berhasil, dan login menggunakan password baru berhasil. |
| **8** | Proteksi halaman & endpoint | **PARTIAL** *(Endpoint API `PASS`; Route Guard Browser `NOT TESTED`)* | Tanpa Bearer token: `GET /api/riwayat` = `401`, `POST /api/laporan` = `401`. Route guard `beforeEach` teruji di unit test `P2-09`, belum diuji di browser interaktif Preview. |
| **9** | Perhitungan Faraid dengan beberapa skenario | **PASS** *(Hybrid Live + 26/26 Golden Unit)* | Live `POST /api/chat` kasus keluarga inti (1 istri, 1 ibu, 2 anak laki-laki, 1 anak perempuan, Rp 240 jt) = `200`, `mode: 'hybrid'`, `hasHasil: true`, `bagianCount: 4`, `dipakaiMock: false`, menyertakan `disclaimer`. Seluruh 26 skenario golden (`TC-01`–`TC-26`) lulus di `npm test`. *(UI KalkulatorPage di browser interaktif: `NOT TESTED`).* |
| **10** | AI Chat | **PASS** | Live `POST /api/chat` di Vercel Preview memakai **Gemini nyata (`gemini-3.5-flash-lite`, `dipakaiMock: false`)** untuk alur Hybrid Faraid (`200`) maupun Q&A Fikih (`200`, `mode: 'qna'`). |
| **11** | Riwayat konsultasi & laporan | **PASS** | Terautentikasi di Preview: `POST /api/riwayat` = `201` (tersimpan di `warismu-staging`), `GET /api/riwayat` = `200` (`listCount: 1`), `POST /api/laporan` = `201` (tersimpan di `warismu-staging`). |
| **12** | Rate limiting | **PASS** | Live HTTP pada Preview `POST /api/auth/login` 6x salah sandi menghasilkan **`[401, 401, 401, 401, 401, 429]`** (`RATE_LIMITED`, `retryAfterSeconds: 870`) langsung di PostgreSQL `warismu-staging`. |
| **13** | Respons error & kondisi jaringan | **PARTIAL** *(HTTP Error `PASS`; Simulasi Offline Browser `NOT TESTED`)* | Live Preview: `GET /api/auth/login` = `405`, input tidak valid = `400`, aksi tak dikenal = `404`, pengiriman email non-allowlist pada `resend-verification` = `503`. Simulasi offline browser interaktif belum dijalankan. |
| **14** | Tampilan responsif desktop & mobile | **NOT TESTED** | Belum dijalankan di browser interaktif (desktop & viewport mobile) pada URL Preview karena proteksi SSO Vercel Preview. |

---

## 7. Hasil Pengujian Email Resend Opsi B (Pemisahan 4 Tahap Verifikasi)

### 7.1 Ringkasan Perubahan Terbatas `lib/mailer.js` (Commit `423830f`)
1. **Pembedaan Lingkungan via `VERCEL_ENV`:**
   - `apakahPreviewVercel()` memeriksa `VERCEL_ENV === 'preview'`.
   - `apakahProduksi()` memeriksa `VERCEL_ENV`: `'production'` → `true`; `'preview'` / `'development'` → `false`; nilai `VERCEL_ENV` tak dikenal → fail-safe `true`; bila `VERCEL_ENV` kosong → fallback `NODE_ENV === 'production' || Boolean(VERCEL)`.
   - `wajibUrlHttpsPublik()` bernilai `apakahProduksi() || apakahPreviewVercel()` sehingga **Preview dan Production sama-sama mewajibkan HTTPS, menolak `localhost`, dan tetap mengizinkan `APP_BASE_URL` domain `*.vercel.app`**.
2. **Proteksi Sender & Penerima:**
   - **Production:** **WAJIB menolak `onboarding@resend.dev` tanpa pengecualian** (`INVALID_EMAIL_SENDER_PRODUCTION`) bahkan jika penerima `thopanrahman@gmail.com`, serta menolak domain webmail gratis & `*.vercel.app`.
   - **Preview (`VERCEL_ENV === 'preview'`):** Mengizinkan `onboarding@resend.dev` hanya untuk `EMAIL_PROVIDER=resend` (tetap menolak `*.resend.dev` lainnya, webmail gratis, dan sender `*.vercel.app`), **dan membatasi penerima secara ketat hanya ke `thopanrahman@gmail.com`**. Penerima lain diblokir **sebelum memanggil API Resend** dengan kode `EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW` dan log tersanitasi `[Mailer Recipient Blocked]`.
   - **Local development:** Tetap kompatibel penuh dengan pengujian lokal sebelumnya.

### 7.2 Status 4 Tahap Verifikasi Email pada Vercel Preview (`dpl_33zrhj3ckWLH6GDcpoycuagJxrqv`)

| Tahap Verifikasi Email (Vercel Preview `staging` — Resend) | Status | Bukti & Penjelasan Jujur |
|---|---|---|
| **0. Guard Pemblokiran Penerima Sembarang di Preview** | **PASS** | Live `POST /api/auth/register` (`emailSent: false`, token diinvalidasi) & `POST /api/auth/resend-verification` (`503`, token diinvalidasi) untuk `e2e.blocked.*@example.test`; runtime log Vercel mencatat `[Mailer Recipient Blocked] { provider: 'resend', code: 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW' }` dengan 0 panggilan ke Resend API. Unit test `S5D-01` & `S5D-02` `PASS`. |
| **1. API Resend menerima permintaan dari Vercel Preview (`thopanrahman@gmail.com`)** | **PASS** | Live `POST /api/auth/register` = `201` (`emailSent: true`, 1 token verifikasi aktif di `warismu-staging`) dan `POST /api/auth/resend-verification` = `200` (token #1 dibatalkan, token #2 aktif di `warismu-staging`); 0 `[Mailer Error]` / `[Mailer Config Error]` / `[Mailer Exception]` pada runtime logs Vercel. |
| **2. Email diterima untuk dikirim oleh Resend (HTTP 2xx)** | **PASS (Diterima API Resend)** | Kedua pengiriman verifikasi (`register` & `resend-verification`) ke `thopanrahman@gmail.com` mengembalikan respons sukses dari `https://api.resend.com/emails` (status `emailSent: true` dan `200`). *(Status delivery SMTP akhir ke Gmail dikonfirmasi pada Tahap 3).* |
| **3. Email benar-benar diterima di inbox Gmail (`thopanrahman@gmail.com`)** | **PASS (USER-CONFIRMED)** | Berdasarkan konfirmasi pengujian manual pengguna *(bukan verifikasi independen AI agent)*: email verifikasi dan email reset password dari `WarisMu <onboarding@resend.dev>` berhasil diterima di inbox `thopanrahman@gmail.com`. |
| **4. Link verifikasi & reset password dari email benar-benar berfungsi** | **PASS (USER-CONFIRMED)** | Berdasarkan konfirmasi pengujian manual pengguna *(bukan verifikasi independen AI agent)*: link verifikasi email berhasil digunakan, link reset password berhasil digunakan, penggantian password berhasil, dan login menggunakan password baru berhasil pada Vercel Preview Staging. |

---

## 8. Hasil Automated Test & Production Build Akhir (`PASS`)

Dijalankan pada branch `staging` pasca implementasi Opsi B (commit `423830f`):

| Pemeriksaan | Perintah | Status | Hasil Aktual |
|---|---|---|---|
| **Automated Test Suite** | `npm --prefix warismu test` | **PASS** | **82/82 PASS**, `0 fail`, `0 skipped` (`4925.47 ms`, exit code `0`) — mencakup seluruh regresi Fase 1–5B + unit test baru Opsi B **`S5B-03`**, **`S5D-01`**, dan **`S5D-02`** (Preview allowlist vs blokir, Production tolak `onboarding@resend.dev` tanpa pengecualian, fail-safe `VERCEL_ENV`, & local dev). |
| **Production Build** | `npm --prefix warismu run build` | **PASS** | `vite v8.3.4`, `60 modules transformed`, `2.03 s` (`dist/index.html` `1.37 kB`, `index-BXqGb59m.css` `122.53 kB`, `index-wEFb8Ftz.js` `323.20 kB`, exit code `0`). |

---

## 9. Temuan Keamanan, Catatan Operasional, dan Batasan Pengujian

### Catatan Keamanan & Operasional
1. **`[TERATASI — OPSI B PREVIEW]` Resend Preview Kini Berfungsi Aman Tanpa Melemahkan Production:** `lib/mailer.js` kini membedakan `VERCEL_ENV === 'preview'` vs `production`, mengunci `onboarding@resend.dev` di Preview hanya ke `thopanrahman@gmail.com`, dan tetap memblokir `onboarding@resend.dev` secara mutlak di Production. **Catatan untuk Fase 6 (Production):** Production tetap **WAJIB** menggunakan domain terverifikasi DNS di Resend (`EMAIL_FROM_ADDRESS=noreply@<domain-anda>`) — `onboarding@resend.dev` akan selalu ditolak di Production.
2. **`[PENGAMATAN KEAMANAN — PENTING]` Entri Lama `DATABASE_URL` & `JWT_SECRET` (45d ago) Masih Berlabel `Preview, Production`:** Branch `staging` sudah 100% aman berkat override spesifik `Preview (staging)` yang terbukti menang dan mengarah ke `warismu-staging`. Namun jika di masa depan dibuat branch Preview **selain `staging`**, disarankan menghapus centang `Preview` pada entri Production lama melalui Vercel Dashboard.
3. **`[CATATAN LLM]` `GEMINI_API_KEY` Masih Berbagi Kuota `Preview, Production`:** Berjalan normal (`dipakaiMock: false`); opsional dapat dipisahkan ke override khusus `Preview (staging)`.
4. **`[CATATAN PROTEKSI PREVIEW]` Vercel Deployment Protection (SSO) Aktif pada Preview:** Penguji manual wajib login akun Vercel pada browser yang sama saat membuka tautan verifikasi/reset password dari Gmail agar tidak tertahan halaman SSO Vercel.

### Batasan Pengujian Saat Ini
- **Browser Interaktif (Console Browser, Visual UI, Responsif Desktop & Mobile, Navigasi SPA, Kalkulator UI, Multi-Tab Sync, Refresh `F5` Cookie Jar, Simulasi Offline):** Tetap berstatus **`NOT TESTED`** — belum diuji secara menyeluruh di browser desktop dan mobile pada URL Preview.
- **Konfirmasi Email Inbox & Klik Tautan (Tahap 3 & 4 Email):** Berstatus **`PASS (USER-CONFIRMED)`** berdasarkan konfirmasi manual pengguna (bukan verifikasi independen AI agent).

---

## 10. Daftar Pekerjaan Tersisa Sebelum Fase 5D `READY` & Fase 6 (Production Release)

1. **Verifikasi Browser Interaktif Preview (Wajib Sebelum Fase 5D Diklaim `READY`):**
   - Buka `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app` di browser **desktop** dan **mobile** nyata untuk memverifikasi:
     - Tidak ada error pada **Browser Console** maupun failed network request tak terduga.
     - Navigasi SPA, proteksi route guard `beforeEach`, Kalkulator Faraid UI, AI Chat UI, dan Riwayat UI berfungsi mulus.
     - Persistensi sesi setelah refresh `F5` (`SameSite=Strict`), sinkronisasi logout lintas-tab, dan penanganan simulasi offline.
     - Tata letak responsif desktop & mobile bebas overflow/broken layout.
2. **Audit Menyeluruh Production Readiness (Fase 6) & Persiapan Release:**
   - Selesaikan audit Fase 6 (`docs/audit/PHASE_6_PRODUCTION_READINESS_AUDIT.md`) dan seluruh remediasi blocker yang ditemukan.
   - Hapus centang `Preview` pada entri `DATABASE_URL` dan `JWT_SECRET` lama (45d ago) di Vercel Dashboard agar branch Preview selain `staging` tidak berisiko mewarisi kredensial Production.
   - Siapkan domain terverifikasi SPF/DKIM/DMARC di Resend untuk Production, audit data legacy Supabase Production (read-only), terapkan migrasi Production (`001` → `002`), baru lakukan merge terkontrol `staging` → `main` setelah seluruh syarat terpenuhi.

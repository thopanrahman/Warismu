# Audit Total Sistem Login dan Autentikasi WarisMu

- **Proyek:** WarisMu — Aplikasi Perhitungan Hukum Waris Islam (Faraid) & Chatbot Konsultasi AI
- **Repositori:** `https://github.com/thopanrahman/Warismu`
- **Basis Commit Audit:** `c1a7d12` (`push 81%`, working tree bersih sebelum laporan ini dibuat)
- **Tanggal Audit:** 30 November 2026
- **Sifat Audit:** **100% Read-Only (Investigasi & Verifikasi)** — tidak ada modifikasi kode aplikasi, skema/data Supabase, konfigurasi Brevo/Resend, Environment Variables Vercel, deployment, maupun `git push`.

> [!IMPORTANT]
> Laporan ini disusun berdasarkan pembacaan langsung seluruh source code aktual, skrip migrasi SQL, konfigurasi build/serverless, dan hasil eksekusi aktual `npm test` serta `npm run build` — **bukan** dari asumsi dokumentasi lama (`docs/maintenance/AUTH_AUDIT.md` merupakan audit pra-implementasi Dual-Token).

---

## Ringkasan Eksekutif & Cakupan File Aktual

Sistem autentikasi WarisMu telah berevolusi dari JWT tunggal 7 hari di `localStorage` menjadi arsitektur **Dual-Token (Access Token JWT 15 menit di memori JS + Refresh Token opaque 7 hari di Cookie `HttpOnly` dengan rotasi & deteksi reuse)**, dilengkapi verifikasi email wajib, alur lupa & reset password dengan pre-validasi token, serta rate limiting berbasis PostgreSQL (`auth_rate_limits`) dengan fallback in-memory.

### Ringkasan Temuan

| Tingkat Risiko | Jumlah | Sorotan Utama |
|---|---:|---|
| **Critical** | **1** | Kredensial provider email (`BREVO_API_KEY` / `RESEND_API_KEY`) belum dikonfigurasi di `.env.local` (dan belum diverifikasi di Vercel) sementara *Console Fallback* sudah ditiadakan → alur verifikasi email & reset password nyata terblokir (`503 EMAIL_SERVICE_UNAVAILABLE` / `emailSent: false`). |
| **High** | **4** | (1) `verify-email` tidak atomik & rentan TOCTOU; (2) rotasi refresh token rentan race condition multi-tab; (3) query user memakai `WHERE email = $1` sehingga indeks `idx_users_email_lower` tidak terpakai & rentan akun lama huruf kapital; (4) `001_auth_enhancement.sql` tidak benar-benar idempotent (re-run akan memverifikasi paksa semua akun pending). |
| **Medium** | **10** | Race condition & silent in-memory fallback di `rateLimit.js`; risiko spoofing `X-Forwarded-For`; login tanpa rate limit per-IP/per-email global; Access Token stateless tetap aktif hingga 15 menit pasca logout/reset; `register`/`resend-verification` tidak atomik & inkonsistensi status akun; celah automated test (JWT expired, Refresh Token expired, SQL rate limit tidak diuji); absennya `router.beforeEach` & sinkronisasi multi-tab; double-refresh di `panggilApi()`; hilangnya data `migrasi_chat` saat gagal; `galatRiwayat` tak ditampilkan di UI. |
| **Low** | **7** | Missing timeout pada `verify-email` & `resend-verification`; token tersisa di address bar/history; inkonsistensi logout `Navbar` vs `ChatSidebar`; konstanta `expiresIn: 900` / `"24 jam"` hardcoded & klaim JWT minim; minor enumerasi `409` pada register & `SameSite=Lax`; default sender `warismu@gmail.com` & `ssl.rejectUnauthorized: false`; dev proxy Vite tanpa `req.socket` & tanpa status log env email. |

### Struktur File Aktual yang Diaudit

| Lapisan | File Aktual | Peran |
|---|---|---|
| **Frontend State** | `src/lib/akun.js` (205 baris), `src/main.js` (11 baris) | Penyimpanan Access Token di memori, `localStorage` profil, single-flight silent refresh, interceptor `panggilApi()`, `keluarAkun()`, `migrasiSesiTamu()` |
| **Frontend Routing** | `src/router/index.js` (65 baris) | Vue Router Hash Mode (`createWebHashHistory`), definisi 12 rute termasuk 5 rute auth |
| **Frontend Auth UI** | `src/pages/LoginPage.vue` (258), `RegisterPage.vue` (372), `VerifyEmailPage.vue` (219), `ForgotPasswordPage.vue` (168), `ResetPasswordPage.vue` (345) | Form registrasi, login, verifikasi email, lupa password, pre-validasi & reset password |
| **Frontend Konsumen** | `src/components/Navbar.vue` (219), `src/components/ChatSidebar.vue` (260), `src/pages/ChatPage.vue` (636) | Sinkronisasi status akun, tombol logout, pemanggilan `/api/riwayat` & `/api/laporan`, penyiapan `migrasi_chat` |
| **Backend Auth API** | `api/auth/[action].js` (1.077), `api/auth/login.js` (6), `api/auth/register.js` (6) | Router terpadu 9 endpoint `POST /api/auth/*` + wrapper delegasi |
| **Backend Helpers** | `api/lib/auth.js` (101), `api/lib/cookies.js` (55), `api/lib/db.js` (44), `api/lib/rateLimit.js` (141), `api/lib/mailer.js` (320) | JWT HS256, SHA-256 token hash, normalisasi/validasi, Cookie `warismu_rt`, `pg.Pool` + transaksi, rate limiter, mailer Brevo/Resend |
| **Backend Terproteksi** | `api/riwayat.js` (154), `api/laporan.js` (34) | Endpoint wajib `Authorization: Bearer <JWT>` untuk riwayat chat & laporan jawaban AI |
| **Database & Migrasi** | `db/schema.sql` (113), `db/migrations/001_auth_enhancement.sql` (65), `001_auth_enhancement_rollback.sql` (35), `002_rls_and_indexes.sql` (88) | DDL D1–D8, perluasan `users`, tabel `auth_sessions`, `auth_tokens`, `auth_rate_limits`, RLS ketat & fungsi retensi |
| **Build & Konfigurasi** | `package.json`, `vite.config.js` (147), `vercel.json` (7), `.env.example` (88), `.env.local` (56 — nilai rahasia tidak dicetak) | Dependensi, dev API middleware `apiLokalDev()`, rewrite SPA Vercel, variabel lingkungan |
| **Pengujian** | `tests/auth.test.js` (1.013), `tests/forgot-password.test.js` (616), `tests/integration/email-real.integration.mjs` (64) | Suite otomatis (`node --test`) berbasis simulator DB in-memory + skrip uji email nyata manual |

---

## 1. Arsitektur Autentikasi Aktual

### 1.1 Stack & Dependensi Terverifikasi (`package.json`)
- **Frontend:** Vue `^3.5.42`, Vue Router `^4.6.4` (**Hash Mode** via `createWebHashHistory`), Vite `^8.3.0` (runtime `v8.3.4`), Tailwind CSS `^3.4.19`.
- **Backend:** Vercel Serverless Functions (Node.js ES Modules, `"type": "module"`). Seluruh 9 aksi autentikasi digabung ke `api/auth/[action].js` (dengan 2 wrapper kompatibilitas `api/auth/login.js` dan `api/auth/register.js`) agar total fungsi serverless tetap di bawah batas 12 fungsi Vercel Hobby Plan.
- **Database:** Supabase PostgreSQL melalui `pg ^8.23.1` (`api/lib/db.js:4-20`, `max: 5`, `ssl: { rejectUnauthorized: false }`, koneksi pooler port `6543?pgbouncer=true`). Mendukung transaksi atomik `dalamTransaksi()` (`BEGIN` / `COMMIT` / `ROLLBACK`).
- **Kriptografi:**
  - Password hashing: `bcryptjs ^3.0.3` dengan **cost factor 10** (`api/auth/[action].js:166, 957`), batas input 8–72 karakter (mencegah bcrypt truncation/DoS), serta perbandingan dummy `DUMMY_BCRYPT_HASH` (`api/lib/auth.js:13`, `api/auth/[action].js:431`) untuk mitigasi timing side-channel.
  - Access Token: `jsonwebtoken ^9.0.3` algoritma terkunci **`HS256`**, default masa berlaku `15m` (`JWT_ACCESS_EXPIRES_IN`), payload `{ sub, uid, email, sid }` (`api/lib/auth.js:43-72`).
  - Refresh Token & Token Sekali Pakai: `crypto.randomBytes(32).toString('hex')` (256-bit / 64 karakter hex), **hanya hash SHA-256** (`hashToken()`) yang disimpan di database (`auth_sessions.token_hash` & `auth_tokens.token_hash`).
- **Pengiriman Email:** `api/lib/mailer.js` menggunakan `fetch` native (0 dependensi tambahan) ke **Brevo HTTP API** (`https://api.brevo.com/v3/smtp/email`) dan **Resend HTTP API** (`https://api.resend.com/emails`) dengan timeout 8 detik dan failover antar-provider nyata. **Tidak ada Console Fallback / dummy success** (`api/lib/mailer.js:6-9, 220-227`).
- **Mode Pengembangan Lokal:** Plugin Vite `apiLokalDev()` (`vite.config.js:26-142`) menyuntik `.env.local` ke `process.env` dan mengeksekusi handler `api/**/*.js` termasuk dynamic route `[action].js` langsung saat `npm run dev`.

### 1.2 Strategi Penyimpanan Token & Manajemen Sesi
1. **Access Token (JWT 15 menit):** Disimpan **eksklusif di variabel memori JS** (`let accessTokenMemori = ''`, `src/lib/akun.js:9`), tidak pernah ditulis ke `localStorage` atau `sessionStorage`. Sisa kunci lama `warismu_token` otomatis dihapus saat modul dimuat (`src/lib/akun.js:13-17`).
2. **Refresh Token (7 hari):** Dikirim oleh backend melalui header `Set-Cookie` bernama `warismu_rt` dengan atribut `HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=604800` (+ `Secure` saat `NODE_ENV === 'production'` atau `x-forwarded-proto` mengandung `https`, `api/lib/cookies.js:26-42`). Tidak dapat dibaca oleh JavaScript (mitigasi XSS).
3. **Penanda UI Lokal (`localStorage`):** `warismu_user` hanya menyimpan `{ id, nama, email }` untuk menampilkan status login dan memicu *silent refresh* saat tab dimuat ulang (`src/main.js:9` → `muatSesiAwal()`).
4. **Auto-Refresh Interceptor:** `panggilApi()` (`src/lib/akun.js:127-169`) memakai *single-flight promise* (`janjiRefreshAktif`) untuk mencegah request refresh paralel dalam 1 tab, serta mengulang panggilan API 1 kali jika menerima HTTP `401`.
5. **Proteksi CSRF:** `refresh` dan `logout` dilindungi oleh kombinasi Cookie `SameSite=Lax` + pemeriksaan header `Origin`/`Referer` terhadap `Host`/`APP_BASE_URL` melalui `cekSameOrigin()` (`api/auth/[action].js:54-82, 508, 647`).

### 1.3 Audit Ringkas 17 Komponen Autentikasi (Bagian B)

| No | Komponen (Bagian B) | Status Ringkas | Ringkasan Kondisi Aktual |
|---:|---|---|---|
| 1 | Registrasi akun | **Berfungsi sebagian** | Validasi & hashing berjalan, status awal `pending_verification`, tanpa auto-login; tetapi tidak atomik (user + token di luar transaksi), tidak cek kesiapan email sebelum insert, dan email nyata terblokir kredensial. |
| 2 | Validasi email & password | **Berfungsi sebagian** | Regex email (`<=254`) dan password (`8–72`, huruf+angka) konsisten di FE/BE; namun `confirmPassword` opsional pada API `register` (`[action].js:138`), berbeda dengan spesifikasi. |
| 3 | Normalisasi email & anti-duplikat | **Bermasalah** | `normalisasiEmail()` konsisten (`.trim().toLowerCase()`) dan ada catch error `23505`, tetapi 4 query `SELECT` memakai `WHERE email = $1` (case-sensitive) sehingga `idx_users_email_lower` tidak dipakai & indeksnya bukan `UNIQUE`. |
| 4 | Verifikasi email | **Bermasalah** | Alur validasi token, `TOKEN_EXPIRED` (410), & `TOKEN_ALREADY_USED` (400) berjalan di uji mock; namun `handleVerifyEmail` tidak atomik (2 query di luar transaksi, rentan TOCTOU) dan pengiriman email nyata terblokir env. |
| 5 | Login | **Berfungsi** | Dummy bcrypt, pesan 401 seragam, blokir 403 `EMAIL_NOT_VERIFIED` & `ACCOUNT_SUSPENDED`, buat `auth_sessions` + JWT + Cookie `HttpOnly`, reset rate limit gagal, dan migrasi sesi tamu di FE. |
| 6 | Pembuatan & validasi JWT | **Berfungsi sebagian** | HS256 terkunci, payload `{ sub, uid, email, sid }`, verifikasi di `api/riwayat.js` & `api/laporan.js`; namun stateless penuh (masih berlaku hingga 15 menit pasca logout/reset/suspend), tanpa cek entropi `JWT_SECRET`, tanpa `iss`/`aud`, dan `expiresIn: 900` hardcoded di response JSON. |
| 7 | Refresh token & rotasi | **Bermasalah** | Rotasi dalam `withTransaction` + deteksi reuse satu `family_id` bekerja pada uji serial; tetapi `UPDATE` rotasi tidak punya syarat `AND revoked_at IS NULL RETURNING id` sehingga rawan race condition multi-tab. |
| 8 | Logout & pencabutan sesi | **Berfungsi sebagian** | Mencabut baris `auth_sessions` berdasarkan cookie `warismu_rt`, menghapus cookie (`Max-Age=0`), membersihkan state lokal; tetapi Access Token tetap valid s.d. 15 menit, tidak sinkron antar-tab (`storage` event), dan UX `Navbar` vs `ChatSidebar` berbeda (`router.push` vs `location.reload`). |
| 9 | Lupa password | **Bermasalah (eksternal)** | Logika backend sangat solid (anti-enumerasi 200, cek `cekEmailSiap()` sebelum query, transaksi token, invalidasi token bila kirim gagal, blokir akun belum terverifikasi); namun **terblokir total secara fungsional nyata** karena `BREVO_API_KEY`/`RESEND_API_KEY` belum diisi (`503`). |
| 10 | Pembuatan tautan reset password | **Berfungsi** | `urlDasarAplikasi()` memaksa `https:` untuk non-localhost pada production, menghasilkan `${base}/#/reset-password?token=...` tanpa mencatat raw token ke log. |
| 11 | Validasi token reset password | **Berfungsi sebagian** | Endpoint `POST /api/auth/validate-reset-token` memvalidasi hash tanpa menandai terpakai; tetapi tidak men-JOIN `users` sehingga akun `suspended` masih dikembalikan `valid: true`. |
| 12 | Perubahan password | **Berfungsi sebagian** | Transaksi atomik di `handleResetPassword` (klaim kondisional token + update bcrypt hash + `password_changed_at` + hapus cookie, tanpa auto-login); namun jika `ACCOUNT_NOT_ELIGIBLE`, transaksi tetap commit sehingga token hangus, serta ada inkonsistensi syarat akun vs `forgot-password`. |
| 13 | Pencabutan sesi lama pasca reset | **Berfungsi sebagian** | Seluruh `auth_sessions` aktif milik `user_id` dicabut atomik (`revoke_reason = 'password_reset'`) dan cookie lokal dibersihkan; tetapi Access Token JWT yang masih hidup di perangkat lain tetap diterima `/api/riwayat` & `/api/laporan` maksimal 15 menit. |
| 14 | Rate limiting & anti brute force | **Bermasalah** | Konfigurasi rate limit hadir di semua 9 endpoint, tetapi implementasi DB tidak atomik (SELECT→UPDATE race), fallback diam-diam ke in-memory `Map` saat DB error, `ipDariPermintaan()` rentan spoofing `X-Forwarded-For`, dan login tidak punya limit per-IP/per-email global. |
| 15 | Penanganan error & respons API | **Berfungsi sebagian** | Kode error JSON terstruktur (`VALIDATION_ERROR`, `RATE_LIMITED`, `TOKEN_EXPIRED`, dll.) tanpa bocor stack trace; namun di FE `galatRiwayat` (`ChatPage.vue`) tidak dirender dan `verify-email`/`resend-verification` tanpa timeout. |
| 16 | Penyimpanan token di frontend | **Berfungsi sebagian** | Access Token di memori JS, Refresh Token di Cookie `HttpOnly`, cleanup `warismu_token`; namun `panggilApi()` melakukan double-refresh saat sesi awal expired, `ChatPage.vue` tidak mendengarkan `warismu:auth-changed`, dan token URL tidak di-scrub dari history. |
| 17 | Proteksi halaman butuh autentikasi | **Belum diimplementasikan (Guard FE)** | Endpoint API privat (`/api/riwayat`, `/api/laporan`) terproteksi 401 di backend dan halaman utama memang publik (Mode Tamu FR-20); namun `src/router/index.js` sama sekali tidak memiliki `router.beforeEach` (tidak ada redirect `guestOnly` bagi user yang sudah login maupun fondasi `requiresAuth`). |

---

## 2. Diagram Alur Registrasi Hingga Logout

### 2.1 Siklus Registrasi, Verifikasi Email, Login, Akses API, Refresh Rotasi, & Logout

```mermaid
sequenceDiagram
    actor U as Pengguna (Browser)
    participant FE as Vue SPA (akun.js & Pages)
    participant API as /api/auth/[action].js
    participant DB as Supabase PostgreSQL
    participant Mail as Mailer (Brevo / Resend)
    participant Biz as /api/riwayat & /api/laporan

    Note over U,Mail: 1. Registrasi & Verifikasi Email
    U->>FE: Isi form /#/daftar
    FE->>API: POST /api/auth/register
    API->>DB: Cek rate limit + cek email + INSERT users (pending_verification)
    API->>DB: INSERT auth_tokens (SHA-256 hash, 24 jam)
    API->>Mail: Kirim tautan /#/verifikasi-email?token=RAW
    Mail-->>API: ok / gagal (503/emailSent:false bila API key kosong)
    API-->>FE: 201 { requiresVerification: true, emailSent }
    U->>FE: Buka tautan /#/verifikasi-email?token=RAW
    FE->>API: POST /api/auth/verify-email { token }
    API->>DB: Validasi hash, used_at IS NULL, expires_at > now()
    API->>DB: UPDATE auth_tokens (used_at) & UPDATE users (status='active')
    API-->>FE: 200 OK -> Arahkan ke /#/masuk?verified=1

    Note over U,Biz: 2. Login Dual-Token & Migrasi Sesi Tamu
    U->>FE: Isi email & password di /#/masuk
    FE->>API: POST /api/auth/login
    API->>DB: Cek rate limit + SELECT user + bcrypt.compare
    API->>DB: Reset rate limit + INSERT auth_sessions (family_id, SHA-256 RT, 7h)
    API-->>FE: 200 { accessToken (JWT 15m), user } + Set-Cookie: warismu_rt (HttpOnly)
    FE->>FE: Simpan accessToken di RAM, user di localStorage
    FE->>Biz: POST /api/riwayat (jika ada migrasi_chat di sessionStorage)
    FE->>U: Redirect ke /#/chat

    Note over U,Biz: 3. Akses Terproteksi & Silent Refresh Rotasi
    FE->>Biz: GET /api/riwayat (Authorization: Bearer JWT)
    alt JWT Valid
        Biz-->>FE: 200 { daftar }
    else JWT Kosong / 401 Kedaluwarsa
        Biz-->>FE: 401 Unauthorized
        FE->>API: POST /api/auth/refresh (Cookie: warismu_rt + Origin)
        API->>API: cekSameOrigin() + rate limit IP
        API->>DB: SELECT auth_sessions JOIN users WHERE token_hash
        alt Token Sudah Pernah Dirotasi (revoked_at != NULL)
            API->>DB: Cabut seluruh family_id (revoke_reason='reuse_detected')
            API-->>FE: 401 TOKEN_REUSE_DETECTED + hapus Cookie
            FE->>FE: bersihkanSesiLokal()
        else Token Aktif & Valid
            API->>DB: TX: INSERT sesi baru (family sama) + UPDATE sesi lama (rotation)
            API-->>FE: 200 { accessToken baru } + Set-Cookie: warismu_rt baru
            FE->>Biz: Retry 1x GET /api/riwayat (Bearer JWT baru)
            Biz-->>FE: 200 { daftar }
        end
    end

    Note over U,DB: 4. Logout & Pencabutan Sesi
    U->>FE: Klik Keluar (Navbar / ChatSidebar)
    FE->>FE: bersihkanSesiLokal() (hapus RAM & localStorage)
    FE->>API: POST /api/auth/logout (Cookie: warismu_rt + Origin)
    API->>DB: UPDATE auth_sessions SET revoked_at=now(), revoke_reason='logout'
    API-->>FE: 200 OK + Set-Cookie: warismu_rt=; Max-Age=0
```

### 2.2 Siklus Lupa Password & Reset Password

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant FE as ForgotPassword / ResetPasswordPage
    participant API as /api/auth/[action].js
    participant DB as Supabase PostgreSQL
    participant Mail as Mailer (Brevo / Resend)

    U->>FE: Masukkan email di /#/lupa-password
    FE->>API: POST /api/auth/forgot-password { email }
    API->>DB: Cek rate limit email (60d cooldown, 3/15m) & IP (5/15m)
    API->>API: cekEmailSiap() -> jika kosong balas 503 (anti-enumerasi)
    API->>DB: SELECT user (jika tak ada / belum aktif -> 200 generik)
    API->>DB: TX: Invalidasi token reset lama + INSERT token baru (SHA-256, 30m)
    API->>Mail: Kirim tautan /#/reset-password?token=RAW (HTTPS di prod)
    alt Pengiriman Email Gagal
        API->>DB: Invalidasi token yang baru dibuat
        API-->>FE: 503 EMAIL_SERVICE_UNAVAILABLE
    else Pengiriman Email Sukses
        API-->>FE: 200 { ok: true, message generik }
    end

    U->>FE: Klik tautan /#/reset-password?token=RAW
    FE->>API: POST /api/auth/validate-reset-token { token }
    API->>DB: Validasi hash, belum dipakai, belum kedaluwarsa (tanpa consume)
    API-->>FE: 200 { valid: true } -> Tampilkan form password baru

    U->>FE: Submit password baru & konfirmasi
    FE->>API: POST /api/auth/reset-password { token, password, confirmPassword }
    API->>DB: TX Atomik: Klaim token (WHERE used_at IS NULL) + Update bcrypt hash + Cabut SEMUA auth_sessions user
    API-->>FE: 200 OK + Set-Cookie: warismu_rt=; Max-Age=0 (TANPA auto-login)
    FE->>FE: bersihkanSesiLokal() -> Redirect /#/masuk?reset=1
```

---

## 3. Daftar Endpoint dan Fungsinya

### 3.1 Endpoint Autentikasi (`/api/auth/*`)

Semua endpoint autentikasi hanya menerima metode `POST` (`405 Method Not Allowed` untuk metode lain) dan membalas `500` bila `DATABASE_URL` atau `JWT_SECRET` kosong (`api/auth/[action].js:1032-1040`).

| No | Method & URL | Handler Aktual & Baris | Autentikasi | Rate Limit | Fungsi Utama & Kode Status |
|---:|---|---|---|---|---|
| 1 | `POST /api/auth/register` | `api/auth/register.js:4-6` → `api/auth/[action].js:99-212` | Publik | 5 req / 15 menit per IP | Membuat akun `pending_verification`, menyimpan hash token verifikasi (24 jam), mengirim email verifikasi. Status: `201`, `400`, `409` (`EMAIL_TAKEN` / `EMAIL_NOT_VERIFIED`), `429`, `500`. |
| 2 | `POST /api/auth/verify-email` | `api/auth/[action].js:217-289` | Publik (Token 64-hex) | 10 req / 15 menit per IP | Memverifikasi token sekali pakai, menandai `used_at`, mengaktifkan `users.status = 'active'` & `email_verified_at`. Status: `200`, `400` (`INVALID_TOKEN` / `TOKEN_ALREADY_USED`), `410` (`TOKEN_EXPIRED`), `429`, `500`. |
| 3 | `POST /api/auth/resend-verification` | `api/auth/[action].js:294-392` | Publik | Email: 3/15m + cooldown 60d; IP: 5/15m | Membatalkan token verifikasi lama dan mengirim ulang tautan verifikasi baru dengan respons anti-enumerasi (`200` generik). Status: `200`, `400`, `429`, `503` (`EMAIL_SERVICE_UNAVAILABLE`), `500`. |
| 4 | `POST /api/auth/login` | `api/auth/login.js:4-6` → `api/auth/[action].js:397-502` | Publik | 5 gagal / 15 menit per `ip:email` | Memverifikasi kredensial (dengan dummy bcrypt), memeriksa status verifikasi/suspend, membuat `auth_sessions`, menerbitkan JWT 15m + Cookie `warismu_rt` (7h). Status: `200`, `400`, `401`, `403` (`EMAIL_NOT_VERIFIED` / `ACCOUNT_SUSPENDED`), `429`, `500`. |
| 5 | `POST /api/auth/refresh` | `api/auth/[action].js:507-641` | Cookie `warismu_rt` + Same-Origin | 30 req / 15 menit per IP | Memperbarui Access Token JWT dan merotasi Refresh Token secara atomik. Bila token sudah pernah dirotasi/dicabut, memicu pencabutan satu `family_id` (`TOKEN_REUSE_DETECTED`). Status: `200`, `401`, `403` (`INVALID_ORIGIN`), `429`, `500`. |
| 6 | `POST /api/auth/logout` | `api/auth/[action].js:646-685` | Cookie `warismu_rt` + Same-Origin | 20 req / 15 menit per IP | Mencabut sesi perangkat di `auth_sessions` (`revoke_reason = 'logout'`) dan menghapus cookie `warismu_rt` (`Max-Age=0`). Status: `200`, `403` (`INVALID_ORIGIN`), `429`, `500`. |
| 7 | `POST /api/auth/forgot-password` | `api/auth/[action].js:690-809` | Publik | Email: 3/15m + cooldown 60d; IP: 5/15m | Memeriksa kesiapan provider email terlebih dahulu, lalu membuat token reset password (30 menit) dalam transaksi hanya untuk akun aktif & terverifikasi, mengirim email reset, dan menginvalidasi token bila kirim gagal. Status: `200` (anti-enumerasi), `400`, `429`, `503`, `500`. |
| 8 | `POST /api/auth/validate-reset-token` | `api/auth/[action].js:814-882` | Publik (Token 64-hex) | 15 req / 15 menit per IP | Pre-validasi token reset password saat pengguna membuka halaman `/#/reset-password?token=...` tanpa menandai token terpakai. Status: `200` (`valid: true`), `400`, `410`, `429`, `500`. |
| 9 | `POST /api/auth/reset-password` | `api/auth/[action].js:887-1029` | Publik (Token 64-hex) | 5 req / 15 menit per IP | Transaksi atomik: klaim kondisional token reset, simpan bcrypt hash password baru + `password_changed_at`, cabut seluruh `auth_sessions` aktif milik user, hapus cookie tanpa auto-login. Status: `200`, `400`, `403` (`ACCOUNT_NOT_ELIGIBLE`), `410`, `429`, `500`. |

### 3.2 Endpoint Bisnis Terkait Autentikasi & Rute Frontend

| Endpoint / Rute | File Aktual | Proteksi Aktual | Fungsi |
|---|---|---|---|
| `GET / POST / DELETE /api/riwayat` | `api/riwayat.js:65-154` | **Wajib** `Authorization: Bearer <JWT>` (`401` jika gagal); isolasi `WHERE user_id = $2` | Membaca, menyimpan, menutup (`selesai: true`), dan menghapus riwayat konsultasi milik akun pada tabel `sessions`. |
| `POST /api/laporan` | `api/laporan.js:7-34` | **Wajib** `Authorization: Bearer <JWT>` (`401` jika gagal) | Menyimpan laporan ketidaksesuaian jawaban AI ke tabel `reports` (UC-14). |
| `POST /api/chat` | `api/chat.js` | **Publik** (disengaja untuk Mode Tamu FR-20) | Konsultasi Faraid AI (dapat digunakan tamu maupun pengguna login). |
| `/#/daftar`, `/#/masuk`, `/#/verifikasi-email`, `/#/lupa-password`, `/#/reset-password` | `src/router/index.js:30-49` | **Tanpa route guard** (`router.beforeEach` belum ada) | Antarmuka halaman autentikasi Vue SPA. |

---

## 4. Struktur Tabel Autentikasi

Sumber definisi aktual: `db/schema.sql`, `db/migrations/001_auth_enhancement.sql`, dan `db/migrations/002_rls_and_indexes.sql`.

### 4.1 Tabel `users` (D1) — `db/schema.sql:5-19`
Menyimpan identitas akun dan status verifikasi.

| Kolom | Tipe & Constraint | Keterangan |
|---|---|---|
| `id` | `UUID PRIMARY KEY DEFAULT gen_random_uuid()` | Pengenal unik pengguna |
| `email` | `TEXT UNIQUE NOT NULL` | Email unik (constraint case-sensitive!) |
| `password_hash` | `TEXT NOT NULL` | Hash `bcryptjs` (cost 10) |
| `nama` | `TEXT NOT NULL` | Nama lengkap (2–100 karakter di aplikasi) |
| `role` | `TEXT NOT NULL DEFAULT 'user'` | Peran pengguna |
| `status` | `TEXT NOT NULL DEFAULT 'pending_verification'` | Nilai terpakai: `pending_verification`, `active`, `suspended` |
| `email_verified_at` | `TIMESTAMPTZ` | Timestamp verifikasi email (`NULL` bila belum diverifikasi) |
| `password_changed_at` | `TIMESTAMPTZ` | Timestamp perubahan password terakhir |
| `created_at`, `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | Metadata waktu |

- **Indeks:** `idx_users_email_lower ON users (lower(email))` *(non-unique)*, `idx_users_status ON users (status)`.
- **RLS (`002_rls_and_indexes.sql:25`):** `ENABLE ROW LEVEL SECURITY` tanpa policy publik (blokir akses PostgREST `anon`/`authenticated`; backend `pg` memakai role `postgres` yang mem-bypass RLS).

### 4.2 Tabel `auth_sessions` (D6) — `db/schema.sql:67-84`
Menyimpan sesi perangkat login aktif/historis serta rantai rotasi Refresh Token. *(Terpisah dari tabel `sessions` D2 yang digunakan khusus untuk riwayat konsultasi chat.)*

| Kolom | Tipe & Constraint | Keterangan |
|---|---|---|
| `id` | `UUID PRIMARY KEY DEFAULT gen_random_uuid()` | ID sesi perangkat (dikirim sebagai klaim `sid` JWT) |
| `user_id` | `UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Pemilik sesi |
| `family_id` | `UUID NOT NULL DEFAULT gen_random_uuid()` | Pengelompok rantai rotasi untuk deteksi token reuse |
| `token_hash` | `TEXT UNIQUE NOT NULL` | Hash SHA-256 Refresh Token (raw token tidak disimpan) |
| `user_agent`, `ip_address` | `TEXT` | Metadata perangkat & IP |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | Masa berlaku sesi (default +7 hari) |
| `revoked_at` | `TIMESTAMPTZ` | Waktu pencabutan (`NULL` jika masih aktif) |
| `revoke_reason` | `TEXT` | Nilai terpakai: `rotation`, `logout`, `password_reset`, `reuse_detected`, `expired` |
| `replaced_by_id` | `UUID REFERENCES auth_sessions(id) ON DELETE SET NULL` | Penunjuk ke sesi pengganti saat rotasi |
| `created_at`, `last_used_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | Audit waktu pembuatan & pemakaian |

- **Indeks:** `idx_auth_sessions_user_id`, `idx_auth_sessions_family_id`, `idx_auth_sessions_expires_at`, dan partial index `idx_auth_sessions_active_user ON auth_sessions (user_id) WHERE revoked_at IS NULL`.
- **RLS (`002_rls_and_indexes.sql:30`):** Diaktifkan tanpa policy publik.

### 4.3 Tabel `auth_tokens` (D7) — `db/schema.sql:87-99`
Menyimpan token sekali pakai untuk verifikasi email dan reset password.

| Kolom | Tipe & Constraint | Keterangan |
|---|---|---|
| `id` | `UUID PRIMARY KEY DEFAULT gen_random_uuid()` | ID baris token |
| `user_id` | `UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Pemilik token |
| `purpose` | `TEXT NOT NULL CHECK (purpose IN ('email_verification', 'password_reset'))` | Pembatas tujuan token agar tidak saling tertukar |
| `token_hash` | `TEXT UNIQUE NOT NULL` | Hash SHA-256 token 256-bit |
| `expires_at` | `TIMESTAMPTZ NOT NULL` | Verifikasi: +24 jam; Reset password: +30 menit |
| `used_at` | `TIMESTAMPTZ` | Waktu pemakaian/invalidasi (`NULL` jika masih aktif) |
| `created_ip` | `TEXT` | IP peminta token |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | Waktu penerbitan |

- **Indeks:** `idx_auth_tokens_user_purpose`, `idx_auth_tokens_expires_at`, dan partial index `idx_auth_tokens_active_lookup ON auth_tokens (token_hash, purpose) WHERE used_at IS NULL`.
- **RLS (`002_rls_and_indexes.sql:31`):** Diaktifkan tanpa policy publik.

### 4.4 Tabel `auth_rate_limits` (D8) — `db/schema.sql:102-109`
Menyimpan status *sliding-window* rate limiter untuk serverless Vercel.

| Kolom | Tipe & Constraint | Keterangan |
|---|---|---|
| `key` | `TEXT PRIMARY KEY` | Format mis. `login:<ip>:<email>`, `forgot:email:<email>`, `register:ip:<ip>` |
| `count` | `INT NOT NULL DEFAULT 1` | Jumlah percobaan dalam jendela waktu aktif |
| `window_start` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | Awal jendela 15 menit |
| `locked_until` | `TIMESTAMPTZ` | Batas blokir/cooldown (mis. 60 detik atau akhir jendela) |

- **Indeks:** `idx_auth_rate_limits_window ON auth_rate_limits (window_start)`.
- **RLS (`002_rls_and_indexes.sql:32`):** Diaktifkan tanpa policy publik.
- **Retensi Otomatis (`002_rls_and_indexes.sql:51-88`):** Tersedia fungsi SQL `bersihkan_data_kedaluwarsa()` untuk membersihkan token >7h, sesi >30h, rate limit >1h, dan riwayat chat >12 bulan (belum dapat diverifikasi apakah sudah dijadwalkan di `pg_cron` Supabase).

---

## 5. Hasil Pengujian Aktual

### 5.1 Eksekusi Perintah Wajib (`npm test` & `npm run build`)

1. **`npm --prefix warismu test`** (`node --test tests/*.test.js`) — **LULUS (Exit Code 0)**
   - **Total:** `47/47 pass`, `0 fail`, `0 skipped`, durasi `3727.55 ms`.
   - Rincian per berkas uji:
     - `tests/auth.test.js`: **10 test case PASS** (`WB-AUTH-01`, `02`, `03`, `06`, `05b`, `Siklus Penuh BB-AUTH-01..21`, `WB-AUTH-05`, `05c`, `BB-AUTH-20/WB-AUTH-08/09`, `WB-AUTH-07`).
     - `tests/forgot-password.test.js`: **5 test case PASS** (`FP-01` s/d `FP-15`).
     - `tests/faraid.golden.test.js`: **26 test case PASS** (mesin faraid).
     - `tests/ai-chat.test.js`: **6 test case PASS** (multi-LLM fallback & hybrid chat).
   - **Batasan Penting Lingkungan Uji:** Seluruh 15 test autentikasi menggunakan **simulator database in-memory** dan **mock mailer/fetch**, serta secara eksplisit memaksa `auth_rate_limits` jatuh ke fallback memori (`tests/auth.test.js:41-43`, `tests/forgot-password.test.js:45`).

2. **`npm --prefix warismu run build`** (`vite build`) — **LULUS (Exit Code 0)**
   - Vite `v8.3.4`, `58 modules transformed`, selesai dalam `18.86 s` tanpa error kompilasi Vue/CSS/JS.
   - Output utama: `dist/index.html` (`1.32 kB`), `dist/assets/index-DBJrpz5a.css` (`122.43 kB`, gzip `30.71 kB`), `dist/assets/index-Dgv0gsIM.js` (`317.26 kB`, gzip `92.79 kB`).

### 5.2 Pemetaan 11 Skenario Uji Wajib (Otomatis vs Pembacaan Kode vs Belum Diuji)

| No | Skenario Uji (Bagian D) | Status Verifikasi | Bukti Pengujian Otomatis / Catatan Jujur |
|---:|---|---|---|
| 1 | Login dengan kredensial benar | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:534-545` (`BB-AUTH-10`), `tests/forgot-password.test.js:430-434` (`FP-09`). *Uji end-to-end ke Supabase nyata & browser belum dijalankan.* |
| 2 | Login dengan password salah | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:521-532` (`BB-AUTH-09`, cek pesan 401 identik) & `:666-681` (5x gagal → `429 RATE_LIMITED`), `tests/forgot-password.test.js:424-428` (`FP-10`). |
| 3 | Login dengan email belum diverifikasi | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:446-454` (`BB-AUTH-08`: HTTP `403 EMAIL_NOT_VERIFIED`, tanpa `Set-Cookie`). |
| 4 | Registrasi dengan email duplikat | **Teruji otomatis sebagian (Mock DB)** | `tests/auth.test.js:506-519` (`BB-AUTH-02`: email duplikat aktif uppercase → `409 EMAIL_TAKEN`). *Cabang `409 EMAIL_NOT_VERIFIED` (`[action].js:152-159`) dan race error Postgres `23505` (`:177-182`) hanya diperiksa lewat pembacaan kode.* |
| 5 | Verifikasi email | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:456-504` (`BB-AUTH-05` sukses, `BB-AUTH-06` expired 410, `BB-AUTH-07` reuse 400, plus `resend-verification` & cooldown 429). *Pengiriman email nyata via Brevo/Resend belum teruji (API key kosong).* |
| 6 | Token kedaluwarsa | **Teruji otomatis SEBAGIAN (Ada Celah Kritis pada Test)** | - **Token verifikasi kedaluwarsa:** Teruji (`tests/auth.test.js:456-466`).<br>- **Token reset kedaluwarsa:** Teruji (`tests/auth.test.js:683-710`, `tests/forgot-password.test.js:342-355`).<br>- **JWT Access Token kedaluwarsa (`exp < now`):** **TIDAK ADA ASSERTION OTOMATIS!** Judul `WB-AUTH-06` (`tests/auth.test.js:359`) menyebut *"dan token kedaluwarsa"*, tetapi isi test (`:359-376`) hanya menguji token valid & `HS384`. Hanya diverifikasi via pembacaan `jwt.verify()` (`api/lib/auth.js:61`).<br>- **Refresh Token kedaluwarsa (`SESSION_EXPIRED`):** **TIDAK ADA TEST OTOMATIS!** Cabang `api/auth/[action].js:576-594` hanya diperiksa via pembacaan kode. |
| 7 | Refresh token | **Teruji otomatis (Mock DB & Mock Fetch)** | `tests/auth.test.js:547-573` (rotasi `BB-AUTH-16` & deteksi reuse `BB-AUTH-17`), `:717-784` (rollback transaksi `WB-AUTH-05`), `:786-799` (CSRF origin `WB-AUTH-05c`), `:948-1013` (interceptor `panggilApi()` `WB-AUTH-07`). *Race condition 2 request refresh paralel tidak diuji.* |
| 8 | Logout | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:575-592` (`BB-AUTH-18`: cabut RT, hapus cookie `Max-Age=0`, refresh ulang jadi 401) & `:800-808` (CSRF origin). *Fungsi `keluarAkun()` di `src/lib/akun.js:63-75` & tombol UI `Navbar`/`ChatSidebar` hanya diperiksa via pembacaan kode.* |
| 9 | Reset password | **Teruji otomatis (Mock DB & Mock Mailer)** | `tests/auth.test.js:594-664` (`BB-AUTH-11..15, 19`) dan `tests/forgot-password.test.js:283-616` (`FP-01..15`, termasuk pre-validasi token, anti-enumerasi, invalidasi sesi lintas perangkat, rollback atomik, & penolakan 503 tanpa Console Fallback). *UI `ForgotPasswordPage.vue` & `ResetPasswordPage.vue` hanya diperiksa via pembacaan kode.* |
| 10 | Penggunaan ulang token reset | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:633-642` (`BB-AUTH-14`), `tests/forgot-password.test.js:364-373` (`FP-07`, baik pada `validate-reset-token` maupun `reset-password` → `400 TOKEN_ALREADY_USED`). |
| 11 | Akses endpoint tanpa autentikasi | **Teruji otomatis (Mock DB)** | `tests/auth.test.js:881-888` (`BB-AUTH-20`: `/api/riwayat` tanpa header, `/api/riwayat` dengan token palsu, dan `/api/laporan` tanpa header → semua `401`) serta `:910-936` (isolasi data antar user `WB-AUTH-08`). |

> [!NOTE]
> **Pengujian yang sama sekali tidak tersedia secara otomatis:** (1) Uji unit/komponen untuk seluruh 5 halaman auth Vue + `ChatPage`/`Navbar`/`ChatSidebar`; (2) Uji jalur SQL PostgreSQL pada `api/lib/rateLimit.js:58-120`; (3) Uji integrasi nyata terhadap database Supabase PostgreSQL; (4) Uji pengiriman email nyata via `tests/integration/email-real.integration.mjs` (terblokir kredensial).

---

## 6. Daftar Masalah Berdasarkan Tingkat Risiko

### 6.1 Pengelompokan Status Fitur Autentikasi (Bagian E)

| Kategori Status | Fitur / Komponen | Keterangan Ringkas |
|---|---|---|
| **Berfungsi** | • Login akun terverifikasi (`POST /api/auth/login` + `LoginPage.vue`)<br>• Pembuatan tautan reset & verifikasi ber-HTTPS (`urlDasarAplikasi`)<br>• Hashing password `bcryptjs` cost 10 + dummy bcrypt anti-timing<br>• Proteksi API privat (`/api/riwayat`, `/api/laporan`) & isolasi `user_id`<br>• Proteksi CSRF Same-Origin pada `refresh` & `logout` | Implementasi inti sesuai desain, diverifikasi melalui kode dan uji otomatis (mock DB). |
| **Berfungsi sebagian** | • Registrasi akun (`register` + `RegisterPage.vue`)<br>• Validasi email & password (`confirmPassword` opsional di API register)<br>• Pembuatan & validasi JWT (stateless 15m, tanpa `iss`/`aud`, `expiresIn: 900` hardcoded)<br>• Logout & pencabutan sesi (Refresh Token dicabut, JWT tetap hidup s.d. 15m, tak sinkron antar-tab)<br>• Validasi token reset (`validate-reset-token` tak cek status akun)<br>• Perubahan password & pencabutan sesi lama (RT dicabut, JWT lama hidup s.d. 15m)<br>• Penanganan error & respons API (`galatRiwayat` tak dirender, sebagian fetch tanpa timeout)<br>• Penyimpanan token di frontend (RAM + Cookie bagus, tetapi `panggilApi()` double-refresh & `migrasiSesiTamu()` buang data saat gagal) | Alur happy-path bekerja, tetapi terdapat celah edge-case, atomisitas, konsistensi, atau UX yang perlu diperbaiki. |
| **Belum diimplementasikan** | • Route Guard Vue Router (`router.beforeEach` untuk `guestOnly` & fondasi `requiresAuth`)<br>• Sinkronisasi logout/login lintas-tab (`window.addEventListener('storage', ...)`)<br>• Pencabutan/invalidasi instan Access Token (atau pemeriksaan `password_changed_at`/`revoked_at`)<br>• Global per-IP & per-email rate limit untuk endpoint login<br>• Pengujian otomatis untuk JWT expired, Refresh Token expired, SQL `auth_rate_limits`, & komponen UI auth | Belum ada implementasi dalam kode saat ini. |
| **Bermasalah** | • **Pengiriman email verifikasi & lupa password nyata** (Critical: API key kosong → `503` / `emailSent: false`)<br>• **Normalisasi & pencarian email SQL** (High: `WHERE email = $1` mengabaikan `idx_users_email_lower` & indeks non-unique)<br>• **Verifikasi email `handleVerifyEmail`** (High: 2 UPDATE non-atomik & TOCTOU)<br>• **Rotasi Refresh Token `handleRefresh`** (High: rawan race condition multi-tab karena `UPDATE` tanpa `AND revoked_at IS NULL RETURNING id`)<br>• **Migrasi `001_auth_enhancement.sql`** (High: tidak idempotent, re-run mengaktifkan akun pending)<br>• **Rate limiter DB `rateLimit.js`** (Medium: non-atomik SELECT→UPDATE, silent fallback ke memori, spoofing `X-Forwarded-For`) | Terdapat cacat fungsional nyata, kerentanan race condition, atau potensi kerusakan data bila tidak diperbaiki. |
| **Belum dapat diverifikasi** | • Penerapan aktual migrasi `001_auth_enhancement.sql` & `002_rls_and_indexes.sql` di database Supabase produksi<br>• Penjadwalan fungsi `bersihkan_data_kedaluwarsa()` di Supabase `pg_cron`<br>• Isi & kebenaran Environment Variables di Vercel Dashboard (`DATABASE_URL`, `JWT_SECRET`, `BREVO_API_KEY`/`RESEND_API_KEY`, `APP_BASE_URL`)<br>• Verifikasi domain/sender SPF/DKIM pada akun Brevo/Resend<br>• Pengiriman email nyata ke inbox (`Gmail`/`Outlook`) & perilaku cookie `Secure; HttpOnly` pada domain HTTPS Vercel produksi | Berada di luar akses audit read-only lokal dan/atau membutuhkan kredensial eksternal. |

---

### 6.2 Tabel Rinci Masalah (Format 6 Kolom — Urut Critical → Low)

| ID & Fitur | Kondisi Implementasi Saat Ini | Masalah yang Ditemukan | Bukti (File & Baris Kode) | Tingkat Risiko | Rekomendasi Perbaikan |
|---|---|---|---|---|---|
| **C-01**<br>Verifikasi Email & Lupa Password (Pengiriman Email Nyata) | `api/lib/mailer.js` mendukung Brevo & Resend HTTP API dan secara sengaja menghapus Console Fallback. `.env.local` mengomentari `BREVO_API_KEY` dan tidak memiliki `RESEND_API_KEY`. | Tanpa API key email nyata, `POST /api/auth/forgot-password` & `POST /api/auth/resend-verification` selalu gagal dengan `503 EMAIL_SERVICE_UNAVAILABLE`, dan `POST /api/auth/register` membuat akun `pending_verification` dengan `emailSent: false` yang tidak dapat diverifikasi oleh pengguna. | `warismu/.env.local:56`<br>`api/lib/mailer.js:46-50, 220-227`<br>`api/auth/[action].js:206, 330-336, 728-735` | **Critical** | Konfigurasikan `BREVO_API_KEY` (atau `RESEND_API_KEY`) beserta `EMAIL_FROM_ADDRESS` terverifikasi di `.env.local` dan Vercel Environment Variables, lalu uji dengan `node tests/integration/email-real.integration.mjs <email>`. |
| **H-01**<br>Verifikasi Email (`verify-email`) | `handleVerifyEmail` membaca token dari `auth_tokens`, memvalidasi `used_at` & `expires_at`, lalu menjalankan 2 query `UPDATE` terpisah. | Dua operasi `UPDATE auth_tokens` dan `UPDATE users` dijalankan **di luar `withTransaction`** dan tanpa klaim kondisional (`WHERE id = $1 AND used_at IS NULL RETURNING id`). Rentan TOCTOU pada klik ganda paralel dan berisiko meninggalkan state parsial (token terpakai namun user tetap `pending_verification`) bila query kedua gagal. | `api/auth/[action].js:241-283` | **High** | Bungkus klaim token dan aktivasi user dalam `withTransaction` memakai pola klaim atomik seperti `handleResetPassword` (`UPDATE auth_tokens SET used_at = now() WHERE id = $1 AND purpose = 'email_verification' AND used_at IS NULL RETURNING id`), dan jangan mengaktifkan akun `status = 'suspended'`. |
| **H-02**<br>Rotasi Refresh Token (`refresh`) | `handleRefresh` membaca baris `auth_sessions` dengan `queryFn` di luar transaksi, lalu di dalam `withTransaction` melakukan `INSERT` sesi baru dan `UPDATE auth_sessions SET revoked_at = now() ... WHERE id = $1`. | `SELECT` awal di luar transaksi dan `UPDATE` tanpa syarat `AND revoked_at IS NULL RETURNING id`. Bila 2 tab browser melakukan silent refresh bersamaan setelah `F5`, keduanya dapat membaca `revoked_at IS NULL`, sama-sama menerbitkan sesi anak aktif (fork family), atau memicu false-positive `TOKEN_REUSE_DETECTED` yang mengeluarkan pengguna secara tak terduga. | `api/auth/[action].js:539-556, 602-621` | **High** | Pindahkan pembacaan sesi ke dalam `withTransaction` menggunakan `SELECT ... FOR UPDATE`, dan tambahkan `AND revoked_at IS NULL RETURNING id` pada `UPDATE` rotasi sesi lama (rollback jika `rowCount === 0`). |
| **H-03**<br>Normalisasi Email & Pencegahan Duplikat | `normalisasiEmail()` menormalisasi input ke lowercase; skema membuat `email TEXT UNIQUE NOT NULL` dan indeks biasa `idx_users_email_lower ON users (lower(email))`. | Empat query utama (`register`, `resend-verification`, `login`, `forgot-password`) memakai `WHERE email = $1` (case-sensitive), sehingga indeks `idx_users_email_lower` **tidak pernah digunakan** oleh PostgreSQL. Selain itu, indeks tersebut tidak `UNIQUE`; jika ada data akun lama di Supabase dengan huruf kapital, login/reset gagal menemukan akun dan pendaftaran ulang berpotensi menduplikasi akun. | `api/auth/[action].js:146, 339, 425, 741`<br>`db/schema.sql:7, 18`<br>`db/migrations/001_auth_enhancement.sql:18` | **High** | Ubah 4 query menjadi `WHERE lower(email) = $1`. Pada fase migrasi aman (setelah audit data duplikat case-insensitive di Supabase), normalisasi email eksisting ke lowercase dan ganti `idx_users_email_lower` menjadi `UNIQUE INDEX`. |
| **H-04**<br>Skrip Migrasi DB (`001_auth_enhancement.sql`) | Header skrip menyatakan *"Aman dijalankan berulang (Idempotent)"*, lalu mengeksekusi `UPDATE users SET status = 'active', email_verified_at = COALESCE(email_verified_at, created_at, now()) WHERE email_verified_at IS NULL`. | **Tidak idempotent!** Jika administrator menjalankan ulang migrasi ini di produksi setelah pengguna baru mendaftar, seluruh akun baru yang masih `pending_verification` (dan akun `suspended` tanpa `email_verified_at`) akan **otomatis terverifikasi dan aktif** tanpa pernah mengklik tautan email! | `db/migrations/001_auth_enhancement.sql:3, 12-16` | **High** | Pisahkan backfill legacy dari migrasi idempotent atau beri pengaman eksplisit (mis. hanya jalankan backfill jika kolom `email_verified_at` baru ditambahkan pada eksekusi tersebut via blok `DO $$ ... IF NOT EXISTS (...) $$`). Jangan jalankan ulang skrip ini di produksi sebelum diperbaiki. |
| **M-01**<br>Rate Limiter Serverless & Identifikasi IP | `cekRateLimit()` melakukan `SELECT` lalu `UPDATE`/`INSERT` pada `auth_rate_limits`; jika ada error SQL apapun, jatuh ke `cekMemori()`. `ipDariPermintaan()` mengambil entri pertama `X-Forwarded-For`. | (1) `SELECT` → `UPDATE` tanpa transaksi/atomisitas memungkinkan request brute-force paralel menembus batas `maks`; (2) blok `catch` menelan semua error DB secara diam-diam tanpa log dan fallback ke `Map` lokal yang terisolasi per container Vercel; (3) mengambil elemen kiri `X-Forwarded-For` rawan IP spoofing untuk bypass rate limit pada proxy yang tidak menimpa header. | `api/lib/rateLimit.js:58-123`<br>`api/lib/auth.js:81-91` | **Medium** | Gunakan query atomik tunggal `INSERT INTO auth_rate_limits ... ON CONFLICT (key) DO UPDATE SET count = CASE WHEN ...` + log warning terstruktur saat DB fallback terjadi. Prioritaskan header `x-vercel-forwarded-for` / `x-real-ip` di atas `x-forwarded-for`. |
| **M-02**<br>Proteksi Brute Force Login | `handleLogin` hanya memeriksa 1 kunci rate limit gabungan `login:${ip}:${surel}` (maks 5 gagal / 15 menit). | Tidak melindungi dari **password spraying** (1 IP mencoba 1–4 password pada ribuan email berbeda) maupun **distributed brute force** (banyak IP menyerang 1 akun target). | `api/auth/[action].js:408-422` | **Medium** | Tambahkan rate limit berlapis pada `handleLogin`: per-IP global (mis. maks 20 gagal / 15 menit) dan per-email global dengan ambang lebih longgar (mis. maks 15 gagal / 15 menit) sebagai pelengkap `login:${ip}:${surel}`. |
| **M-03**<br>Invalidasi Instan Access Token JWT | `penggunaDariPermintaan()` memverifikasi tanda tangan HS256 & `exp` JWT (15m) secara stateless penuh pada `/api/riwayat` dan `/api/laporan`. | Setelah pengguna melakukan **logout**, **reset password**, atau akun di-**suspend**, Access Token JWT yang sudah terlanjur terbit tetap diterima oleh `/api/riwayat` dan `/api/laporan` hingga 15 menit ke depan (risiko eksposur riwayat konsultasi jika token sempat terkompromi). | `api/lib/auth.js:58-79`<br>`api/riwayat.js:139-140`<br>`api/laporan.js:17-18` | **Medium** | Evaluasi trade-off performa vs keamanan: untuk penutupan penuh jendela 15m pasca reset/logout/suspend, periksa `auth_sessions.revoked_at IS NULL` (memanfaatkan klaim `sid` yang sudah ada di JWT) atau bandingkan `iat` dengan `users.password_changed_at` pada endpoint sensitif, atau kurangi TTL Access Token (mis. 5–10 menit). |
| **M-04**<br>Atomisitas & Konsistensi `register` & `resend-verification` | `register`: `INSERT users` + `INSERT auth_tokens` terpisah di luar transaksi, tidak cek `cekEmailSiap()`, token tidak diinvalidasi bila email gagal, `confirmPassword` hanya dicek jika `!== undefined`. `resend-verification`: 2 query di luar transaksi, tidak cek `user.status === 'suspended'`, token baru tidak dibatalkan bila email gagal. | Berbeda dengan `handleForgotPassword` yang sudah rapi: (1) kegagalan parsial dapat membuat akun tanpa token; (2) token verifikasi yang gagal dikirim tetap aktif menggantung di DB; (3) klien API dapat mendaftar tanpa `confirmPassword` (menyimpang dari `AUTH_API_SPECIFICATION.md:37`); (4) akun `suspended` yang belum verifikasi masih dikirimi email verifikasi. | `api/auth/[action].js:138, 169-211, 351-385`<br>`docs/architecture/AUTH_API_SPECIFICATION.md:37` | **Medium** | Samakan standar atomisitas dengan `handleForgotPassword`: bungkus penulisan user+token / invalidasi+insert dalam `withTransaction`, wajibkan `typeof confirmPassword === 'string'` pada `register`, tolak diam-diam `user.status === 'suspended'` di `resend-verification`, dan invalidasi token bila `mailerVerifikasi` gagal. |
| **M-05**<br>Inkonsistensi Status Akun pada `forgot-password`, `validate-reset-token`, & `reset-password` | `forgot-password` mengecek `status === 'active' \|\| (email_verified_at && status !== 'suspended')`; `validate-reset-token` hanya query `auth_tokens` tanpa JOIN `users`; `reset-password` mensyaratkan `status = 'active' AND email_verified_at IS NOT NULL`, dan saat gagal mereturn `{ ok: false }` (tetap COMMIT). | (1) Akun yang di-suspend setelah meminta link reset masih dianggap `valid: true` oleh `validate-reset-token` sehingga form password baru muncul lalu gagal 403 saat submit; (2) perbedaan operator `\|\|` vs `AND` pada data tak standar; (3) return normal dari `withTransaction` saat `ACCOUNT_NOT_ELIGIBLE` tetap mengeksekusi `COMMIT` (token hangus tanpa rollback). | `api/auth/[action].js:750-752, 842-881, 961-1006` | **Medium** | Selaraskan kriteria akun layak reset (`status = 'active' AND email_verified_at IS NOT NULL`) di `forgot-password`, `validate-reset-token` (JOIN `users`), dan `reset-password`. Lemparkan error khusus di dalam transaksi agar rollback konsisten saat akun tidak layak. |
| **M-06**<br>Celah Cakupan Pengujian Otomatis Autentikasi | `tests/auth.test.js` & `tests/forgot-password.test.js` menguji 15 skenario dengan mock DB & in-memory rate limit. | (1) `WB-AUTH-06` (`auth.test.js:359`) mengklaim menguji JWT kedaluwarsa, tetapi **tidak memiliki tes JWT `exp < now`**; (2) `SESSION_EXPIRED` (Refresh Token expired di `[action].js:576-594`) tidak diuji; (3) seluruh jalur SQL `auth_rate_limits` di `rateLimit.js:58-120` di-bypass oleh mock; (4) `409 EMAIL_NOT_VERIFIED` saat register & `403 ACCOUNT_SUSPENDED` saat login tidak diuji; (5) 0 automated test untuk komponen UI Vue. | `tests/auth.test.js:41-43, 359-376`<br>`tests/forgot-password.test.js:45`<br>`api/auth/[action].js:576-594` | **Medium** | Tambahkan test otomatis nyata untuk: JWT kedaluwarsa (`expiresIn: '-1s'`), Refresh Token kedaluwarsa (`SESSION_EXPIRED`), akun `suspended`, duplikat belum terverifikasi, unit test SQL path `rateLimit.js`, dan minimal smoke test komponen auth frontend. |
| **M-07**<br>Proteksi Halaman & Sinkronisasi State Auth Frontend | `src/router/index.js` hanya memiliki `router.afterEach` (ubah title). `Navbar.vue` & `ChatSidebar.vue` mendengarkan `warismu:auth-changed`, sedangkan `ChatPage.vue` tidak. Tidak ada listener `window.storage`. | (1) Pengguna yang sudah login tetap dapat membuka `/#/masuk`, `/#/daftar`, dan `/#/lupa-password` (tanpa redirect `guestOnly`); (2) tidak ada infrastruktur `meta: { requiresAuth: true }` untuk halaman privat di masa depan; (3) bila pengguna logout di Tab A, Tab B tetap menampilkan status login usang hingga request gagal 401; (4) `ChatPage.vue` tidak bereaksi langsung bila `muatSesiAwal()` membersihkan sesi lokal. | `src/router/index.js:16-64`<br>`src/pages/ChatPage.vue:23-24, 317-334`<br>`src/components/Navbar.vue:60-67`<br>`src/components/ChatSidebar.vue:21-22` | **Medium** | Tambahkan `router.beforeEach` ringan untuk `meta: { guestOnly: true }` (redirect ke `/chat` bila sudah login) & `meta: { requiresAuth: true }`; daftarkan listener `warismu:auth-changed` di `ChatPage.vue` dan listener `window.addEventListener('storage')` di `akun.js` agar status akun sinkron lintas-tab. |
| **M-08**<br>Double-Refresh & Tanpa Timeout pada `panggilApi()` | Jika `accessTokenMemori` kosong dan `ambilPengguna()` ada, `panggilApi()` memanggil `await segarkanSesi()`, lalu tetap lanjut `fetch(jalur)` dan jika `401` memanggil `segarkanSesi()` lagi. | Saat cookie `warismu_rt` sudah kedaluwarsa/dicabut, `segarkanSesi()` pertama gagal (`null`) dan membersihkan `localStorage`, tetapi baris 143 tetap memanggil API tanpa header `Authorization` → `401` → memicu panggilan `POST /api/auth/refresh` **kedua** secara sia-sia. Juga tidak ada timeout `AbortController`. | `src/lib/akun.js:127-160` | **Medium** | Jika pra-refresh (`baris 128-130`) mengembalikan `null`, langsung kembalikan `{ ok: false, status: 401, data: { error: 'Sesi berakhir' } }` tanpa melanjutkan `fetch` dan tanpa refresh kedua. Jangan meneruskan properti internal `_sudahRefresh` ke objek opsi `fetch()`. |
| **M-09**<br>Kehilangan Data `migrasiSesiTamu()` Saat API Gagal | `migrasiSesiTamu()` mengirim `POST /api/riwayat`, tidak memeriksa `res.ok`, lalu di blok `finally` selalu memanggil `sessionStorage.removeItem('migrasi_chat')`. | Apabila `/api/riwayat` gagal (HTTP 500/timeout/offline) tepat setelah login, riwayat percakapan tamu langsung terhapus permanen dari `sessionStorage` tanpa pemberitahuan kepada pengguna. | `src/lib/akun.js:172-205` | **Medium** | Periksa `if (res.ok)` sebelum menghapus `migrasi_chat` dari `sessionStorage`, sehingga migrasi dapat dicoba ulang bila terjadi kegagalan sementara. |
| **M-10**<br>Error Riwayat/Laporan Tak Terlihat di `ChatPage.vue` | `galatRiwayat` diisi pesan error pada 4 titik (`muatRiwayatServer`, `simpanSesiSekarang`, `laporkan`, `hapusSemua`), tetapi variabel tersebut tidak direferensikan di `<template>`. | Kegagalan sinkronisasi riwayat atau pengiriman laporan jawaban AI ke server (selain 401) tidak pernah terlihat oleh pengguna. | `src/pages/ChatPage.vue:32, 73, 114, 284, 382` (template `:393-636`) | **Medium** | Tampilkan banner/toast notifikasi non-intrusif di `ChatPage.vue` saat `galatRiwayat` terisi (beserta tombol tutup/coba lagi). |
| **L-01**<br>Missing Timeout pada Fetch Verifikasi & Resend | `LoginPage`, `RegisterPage` (submit), `ForgotPasswordPage`, dan `ResetPasswordPage` memakai 10 detik `AbortController`, tetapi `VerifyEmailPage` (`verify-email`, `resend-verification`) serta `kirimUlangVerifikasi` di `LoginPage`/`RegisterPage` tidak memakainya. | Bila koneksi jaringan menggantung (*hung request*), indikator loading/tombol disabled tidak pernah pulih tanpa refresh halaman. | `src/pages/VerifyEmailPage.vue:45-50, 79-84`<br>`src/pages/LoginPage.vue:118-123`<br>`src/pages/RegisterPage.vue:133-138` | **Low** | Terapkan helper `fetch` dengan `AbortController` (timeout 10 detik) secara seragam di seluruh aksi autentikasi frontend. |
| **L-02**<br>Token Tersisa di URL Hash & History Browser | `VerifyEmailPage.vue` dan `ResetPasswordPage.vue` membaca `route.query.token` dari `/#/verifikasi-email?token=...` dan `/#/reset-password?token=...`. | Hash mode melindungi dari kebocoran header HTTP `Referer`, namun token mentah tetap tampil di address bar dan tersimpan di riwayat peramban perangkat bersama. | `src/pages/ResetPasswordPage.vue:10, 42-86`<br>`src/pages/VerifyEmailPage.vue:35-66` | **Low** | Salin token ke state lokal `ref` saat `onMounted`, lalu bersihkan query dari address bar via `router.replace({ path: route.path })` (terutama setelah validasi/penggunaan). |
| **L-03**<br>Inkonsistensi Logout UI & Server Logout | `Navbar.vue` memanggil `await keluarAkun()` lalu `router.push('/')`; `ChatSidebar.vue` memanggil `await keluarAkun()` lalu `location.reload()`. `handleLogout` backend hanya membaca cookie `warismu_rt`. | Pengalaman pengguna tidak seragam (`location.reload()` menyebabkan flash full reload). Di sisi backend, bila klien non-cookie mengirim Bearer token dengan klaim `sid`, sesi tidak dicabut jika cookie tidak ada. | `src/components/Navbar.vue:21-26`<br>`src/components/ChatSidebar.vue:28-31`<br>`api/auth/[action].js:668-678` | **Low** | Seragamkan `ChatSidebar.vue` menggunakan navigasi SPA (`router.push('/')`) + emit reset state ke `ChatPage.vue`. Opsional: izinkan `handleLogout` mencabut sesi via `sid` dari Bearer JWT valid sebagai pelengkap cookie. |
| **L-04**<br>Konstanta TTL Hardcoded & Hardening JWT | `TTL_REFRESH_HARI` dibaca sekali saat module load; `expiresIn: 900` hardcoded di respons JSON `login`/`refresh`; pesan expired verifikasi hardcode `"24 jam"`; `JWT_SECRET` hanya dicek truthy tanpa panjang minimum & tanpa klaim `iss`/`aud`. | Jika env `JWT_ACCESS_EXPIRES_IN` atau `EMAIL_VERIFY_TTL_HOURS` diubah, respons JSON/pesan error tidak lagi cocok dengan konfigurasi aktual. Secret lemah tidak terdeteksi sejak awal. | `api/auth/[action].js:40, 266, 495, 634`<br>`api/lib/auth.js:43-72, 99-101` | **Low** | Hitung `expiresIn` dari `jwt.decode(accessToken)` atau parser TTL, interpolasi `${ttlVerifikasiJam()} jam`, validasi panjang minimal `JWT_SECRET` (>= 32 karakter) di startup/warning, dan tambahkan klaim `iss: 'warismu'` / `aud: 'warismu-web'`. |
| **L-05**<br>Minor Account Enumeration di Register & `SameSite=Lax` | `POST /api/auth/register` membedakan `409 EMAIL_TAKEN` vs `409 EMAIL_NOT_VERIFIED` (termasuk mengembalikan field `email`). Cookie `warismu_rt` memakai `SameSite=Lax`. | Trade-off UX yang umum, namun pihak ketiga dapat memeriksa apakah sebuah alamat email sudah terdaftar/belum terverifikasi lewat `/register`. Untuk cookie khusus API `Path=/api/auth`, `SameSite=Strict` lebih ketat daripada `Lax` tanpa mengganggu navigasi halaman. | `api/auth/[action].js:152-164`<br>`api/lib/cookies.js:36, 48` | **Low** | Pertimbangkan memperketat `warismu_rt` ke `SameSite=Strict` (karena `/api/auth` tidak pernah diakses melalui navigasi top-level lintas situs). Untuk `register`, dokumentasikan keputusan UX vs privasi (atau gunakan respons generik bila privasi ketat diutamakan). |
| **L-06**<br>Default Sender Brevo & Konfigurasi SSL DB | `mailer.js:137` fallback ke `warismu@gmail.com` bila `EMAIL_FROM_ADDRESS` kosong; `db.js:16` memakai `ssl: { rejectUnauthorized: false }`. | Default `warismu@gmail.com` akan ditolak Brevo/SPF-DMARC bila bukan sender terverifikasi akun pemilik. `rejectUnauthorized: false` menonaktifkan verifikasi rantai sertifikat TLS (umum di Supabase pooler, namun idealnya memakai CA cert Supabase bila memungkinkan). | `api/lib/mailer.js:137`<br>`api/lib/db.js:16` | **Low** | Wajibkan `EMAIL_FROM_ADDRESS` diset eksplisit sesuai sender terverifikasi (tolak/peringatkan jika kosong). Catat penggunaan CA certificate Supabase sebagai opsi hardening lanjutan. |
| **L-07**<br>Keterbatasan Dev Proxy Lokal `vite.config.js` | `apiLokalDev()` meneruskan `{ method, url, headers, body }` tanpa `socket`, dan log startup hanya menampilkan status LLM, `DATABASE_URL`, `JWT_SECRET`. | Saat dev lokal, `ipDariPermintaan()` selalu jatuh ke `127.0.0.1`, dan pengembang tidak mendapat peringatan langsung saat `npm run dev` bila `BREVO_API_KEY`/`RESEND_API_KEY` kosong. | `vite.config.js:118, 129-139` | **Low** | Teruskan `socket: req.socket` pada pemanggilan handler dev lokal dan tambahkan indikator status `EMAIL_PROVIDER` / `BREVO_API_KEY` / `RESEND_API_KEY` pada log startup dev server. |

---

## 7. Rekomendasi Urutan Perbaikan

Untuk menjaga stabilitas login & registrasi yang sudah berjalan (serta mematuhi aturan keamanan pada Bagian F), berikut urutan eksekusi perbaikan yang paling aman dan terukur:

1. **Fase 0 — Konfigurasi Eksternal & Verifikasi Lingkungan (Blocker Kritis — `C-01`)**
   - Pastikan migrasi `001` & `002` sudah diterapkan dengan benar di Supabase (JANGAN jalankan ulang `001` pada DB yang sudah memiliki akun `pending_verification` sebelum `H-04` diperbaiki!).
   - Konfigurasikan `BREVO_API_KEY` atau `RESEND_API_KEY` + sender terverifikasi di `.env.local` dan Vercel, lalu verifikasi pengiriman email nyata lewat `tests/integration/email-real.integration.mjs`.
2. **Fase 1 — Integritas Database, Atomisitas Transaksi, & Anti-Race Condition (`H-01`, `H-02`, `H-03`, `H-04`)**
   - Perbaiki skrip `001_auth_enhancement.sql` agar benar-benar idempotent (`H-04`).
   - Ubah seluruh query pencarian email menjadi `WHERE lower(email) = $1` dan audit data eksisting sebelum menambahkan `UNIQUE INDEX` pada `lower(email)` (`H-03`).
   - Jadikan `handleVerifyEmail` atomik (`withTransaction` + klaim kondisional) (`H-01`).
   - Jadikan rotasi `handleRefresh` tahan race condition multi-tab (`SELECT ... FOR UPDATE` + `WHERE id = $1 AND revoked_at IS NULL RETURNING id`) (`H-02`).
3. **Fase 2 — Penguatan Keamanan Backend & Konsistensi API (`M-01`, `M-02`, `M-03`, `M-04`, `M-05`)**
   - Jadikan `api/lib/rateLimit.js` atomik (single SQL upsert), log error DB, dan perbaiki prioritas header IP (`M-01`).
   - Tambahkan rate limit login berlapis per-IP & per-email (`M-02`).
   - Selaraskan atomisitas `register` & `resend-verification`, wajibkan `confirmPassword` di `register`, dan selaraskan pemeriksaan status akun di `forgot-password`/`validate-reset-token`/`reset-password` (`M-04`, `M-05`).
   - Putuskan kebijakan pencabutan Access Token (`M-03`: cek `sid` di `auth_sessions` atau persingkat TTL Access Token).
4. **Fase 3 — Perbaikan Frontend Auth State, UX, & Route Guard (`M-07`, `M-08`, `M-09`, `M-10`, `L-01`, `L-02`, `L-03`)**
   - Perbaiki double-refresh di `panggilApi()` (`M-08`) dan preservasi `migrasi_chat` saat gagal (`M-09`).
   - Tambahkan `router.beforeEach` (`guestOnly` + `requiresAuth`), listener `warismu:auth-changed` di `ChatPage.vue`, listener `storage` lintas-tab (`M-07`), serta render `galatRiwayat` di `ChatPage.vue` (`M-10`).
   - Tambahkan timeout `AbortController` seragam (`L-01`), scrub token dari URL (`L-02`), dan seragamkan logout `ChatSidebar` (`L-03`).
5. **Fase 4 — Penutupan Celah Pengujian Otomatis & Hardening Minor (`M-06`, `L-04`, `L-05`, `L-06`, `L-07`)**
   - Tambahkan automated tests untuk JWT expired, Refresh Token expired, akun suspended, SQL rate limiter, dan komponen UI auth (`M-06`).
   - Selesaikan hardening minor JWT (`iss`/`aud`, `expiresIn` dinamis, `SameSite=Strict`, log dev Vite) (`L-04`–`L-07`).

---

## 8. Daftar Hal yang Membutuhkan Konfigurasi Eksternal

Hal-hal berikut **tidak** dapat diselesaikan hanya melalui perubahan kode dan **belum diubah** dalam tahap audit ini:

1. **Provider Email Transaksional (Brevo atau Resend):**
   - Membuat/mengambil API key nyata (`BREVO_API_KEY` atau `RESEND_API_KEY`).
   - Memverifikasi alamat pengirim (`EMAIL_FROM_ADDRESS`) atau autentikasi domain DNS (**SPF, DKIM, DMARC**) pada dashboard Brevo/Resend agar email tidak ditolak atau masuk folder spam.
2. **Variabel Lingkungan Lokal (`.env.local`) & Vercel Production (`Project → Settings → Environment Variables`):**
   - `DATABASE_URL` (Supabase connection pooler port `6543?pgbouncer=true`).
   - `JWT_SECRET` (string acak kriptografis minimal 32–64 byte, berbeda antara lokal dan produksi).
   - `APP_BASE_URL` (wajib `https://<domain-produksi-warismu>` pada Vercel Production agar tautan verifikasi/reset menggunakan HTTPS).
   - `EMAIL_PROVIDER` (`brevo` atau `resend`), `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, dan `BREVO_API_KEY` / `RESEND_API_KEY`.
   - Opsional (sudah memiliki nilai default): `JWT_ACCESS_EXPIRES_IN=15m`, `REFRESH_TOKEN_TTL_DAYS=7`, `EMAIL_VERIFY_TTL_HOURS=24`, `PASSWORD_RESET_TTL_MINUTES=30`.
3. **Verifikasi Skema & Pemeliharaan Supabase PostgreSQL (Manual via Supabase SQL Editor):**
   - Memastikan tabel `auth_sessions`, `auth_tokens`, `auth_rate_limits` serta kolom `users.status`, `users.email_verified_at`, `users.password_changed_at` sudah benar-benar ada di instance Supabase aktif.
   - Memastikan migrasi `002_rls_and_indexes.sql` (RLS seluruh tabel D1–D8 + partial indexes + fungsi `bersihkan_data_kedaluwarsa()`) sudah dijalankan.
   - Memeriksa apakah ada baris lama di tabel `users` yang email-nya mengandung huruf kapital sebelum menerapkan `UNIQUE INDEX` pada `lower(email)`.
   - Opsional: menjadwalkan `SELECT bersihkan_data_kedaluwarsa();` secara harian melalui Supabase `pg_cron`.
4. **Verifikasi Integrasi End-to-End Pasca Konfigurasi:**
   - Menjalankan `node tests/integration/email-real.integration.mjs <email-uji>` setelah API key email terisi.
   - Menguji siklus penuh (`Daftar` → `Cek Inbox & Klik Verifikasi` → `Login` → `F5 / Silent Refresh` → `Lupa Password` → `Reset Password` → `Cek sesi perangkat lain tertolak` → `Logout`) pada lingkungan HTTPS Vercel produksi untuk memverifikasi pengiriman cookie `HttpOnly; Secure; SameSite`.

# Laporan Live Preview Verification Fase 6B — WarisMu Staging

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Commit yang Diverifikasi:** **`8b6a8b5`** (`fix: harden production readiness phase 6b`) pada branch **`staging`**
- **Push Target:** `origin/staging` (`423830f..8b6a8b5`); branch **`main`** utuh di **`c1a7d12`**
- **Deployment Preview ID:** **`dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw`** (`target: preview`, status **`● Ready`**, build `9s`, tepat **6 Serverless Functions**)
- **URL Deployment Unik:** `https://warismu-drnt1x3tb-thopanrahman-2111s-projects.vercel.app`
- **URL Alias Stabil Staging:** `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`
- **Tanggal Verifikasi:** 1 Desember 2026 (`runId: b5d71ee3`)
- **Dokumen Terkait:** `docs/audit/PHASE_6B_REMEDIATION_REPORT.md`

> [!IMPORTANT]
> **Konfirmasi Keamanan Mutlak:** Seluruh pengujian live dijalankan **khusus** terhadap Vercel Preview (`staging`) via `npx vercel curl` dan database Staging terpisah (`warismu-staging` pooler port `6543`) menggunakan akun dummy `e2e.p6b.*@example.test`. Tidak ada akses/perubahan ke Supabase Production, Vercel Production env, deployment Production, maupun branch `main`; tidak ada email nyata dikirim; tidak ada secret/API key/token yang dicetak; dan seluruh data dummy telah dibersihkan (`dummyUsersRemaining: 0`, akun `thopanrahman@gmail.com` tetap `active` & utuh).

---

## 1. A — Verifikasi Security Headers (Live HTTP `GET /` & `GET /kalkulator`)

| Header / Pemeriksaan | Status | Nilai Aktual pada Preview (`dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw`) |
|---|---|---|
| Status HTTP `GET /` & `GET /kalkulator` | **PASS** | `200 OK` (kedua rute) |
| `Content-Security-Policy` | **PASS (HTTP)** | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` |
| `X-Content-Type-Options` | **PASS** | `nosniff` |
| `X-Frame-Options` | **PASS** | `DENY` |
| `Referrer-Policy` | **PASS** | `no-referrer` |
| `Permissions-Policy` | **PASS** | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| `Strict-Transport-Security` | **PASS** | `max-age=63072000; includeSubDomains; preload` |
| Pemeriksaan 0 CSP Violation pada Browser Console (Desktop/Mobile) | **NOT TESTED** | Memerlukan pengujian browser interaktif setelah login SSO Vercel Preview (tercatat sebagai sisa `F6-M07`). |

---

## 2. B & D — Verifikasi Live `POST /api/chat` & Gemini (`x-goog-api-key`)

| No | Skenario Pengujian | Status | Bukti Respons & Runtime Log Aktual |
|---:|---|---|---|
| 1 | Request valid Q&A Fikih (`"Apa itu aul dalam hukum waris Islam?"`) | **PASS (Live)** | HTTP `200`, `mode: "qna"`, `dipakaiMock: false`, `penyedia: "gemini"`, `hasCatatanServer: false`, `hasGeminiKeyLeak: false`. |
| 2 | Request valid Hybrid Faraid (Istri, Ibu, 2 Anak Lk, 1 Anak Pr, Rp 240 jt bersih) | **PASS (Live)** | HTTP `200`, `mode: "hybrid"`, `dipakaiMock: false`, `penyedia: "gemini"`, `bagianCount: 4`, `Istri: Rp 30.000.000`, `Ibu: Rp 40.000.000`, `hasCatatanServer: false`, `hasGeminiKeyLeak: false`. |
| 3 | Body terlalu besar (> 32 KB: 35.000 char) | **PASS (Live)** | HTTP **`413`**, `code: "PAYLOAD_TOO_LARGE"`. |
| 4 | Pesan terlalu panjang (> 2000 char: 2.100 char) | **PASS (Live)** | HTTP **`400`**, `code: "MESSAGE_TOO_LONG"`. |
| 5 | Peran riwayat tidak valid (`peran: "system"`) | **PASS (Live)** | HTTP **`400`**, `code: "INVALID_HISTORY_ITEM"`. |
| 6 | Rate limiting atomik DB (`20/15m` per IP) | **PASS (Live)** | Setelah 4 request terhitung + 16 panggilan tambahan, request ke-21 membalas HTTP **`429`**, `code: "RATE_LIMITED"`, `retryAfterSeconds: 793`. |
| 7 | Kegagalan database rate limiter (fail-closed `503`) | **PASS (Unit Test) / NOT TESTED (Live DB Outage)** | Lulus pada `R6B-01` (`503 RATE_LIMIT_UNAVAILABLE`, 0 in-memory fallback); tidak memutus Supabase Staging secara sengaja. |
| 8 | Gemini memakai header `x-goog-api-key` (bukan `?key=`) & bebas bocor di URL/response/log | **PASS (Live + Unit)** | Terbukti pada unit test `R6B-03` dan 3 panggilan sukses Gemini (`gemini-3.5-flash-lite`) pada runtime log `dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw` dengan 0 API key di URL, response, maupun log. |
| 9 | Timeout hybrid & error fallback LLM (`<= 48s`) | **PASS (Unit Test) / NOT TESTED (Forced Live Outage)** | Happy-path hybrid live selesai ~2–3 detik (`PASS`); skenario paksa timeout & fallback narasi terverifikasi pada `R6B-06`, `AI-02`–`AI-06`. |

---

## 3. C — Verifikasi Live `/api/riwayat` & `/api/laporan`

| No | Skenario Pengujian | Status | Bukti Aktual |
|---:|---|---|---|
| 1 | Akses tanpa autentikasi (`GET /api/riwayat`, `POST /api/laporan`) | **PASS (Live)** | Keduanya ditolak HTTP **`401`**. |
| 2 | `POST /api/riwayat` + sanitasi whitelist `hasil` (properti ekstra `junkProp` & `extraPayload`) | **PASS (Live + DB)** | HTTP **`201`**; inspeksi langsung baris `sessions.data_json` pada `warismu-staging` membuktikan `hasilSanitized: true` (seluruh properti ilegal dibuang). |
| 3 | Pagination `GET /api/riwayat?limit=1&offset=0` & `limit=1&offset=1` | **PASS (Live)** | Keduanya HTTP **`200`** dengan `daftar.length: 1` dan objek `pagination: { limit: 1, offset: 0|1, count: 1 }`. |
| 4 | Parameter pagination ilegal (`limit=999` & `offset=-1`) | **PASS (Live)** | Keduanya ditolak HTTP **`400`**, `code: "VALIDATION_ERROR"`. |
| 5 | Ukuran data riwayat melebihi batas (`> 128 KB`) | **PASS (Live)** | Ditolak HTTP **`413`**, `code: "PAYLOAD_TOO_LARGE"`. |
| 6 | Isolasi lintas pengguna (User B akses `GET /api/riwayat?id=<idUserA>`) | **PASS (Live)** | Ditolak HTTP **`404`** (anti-IDOR terkonfirmasi). |
| 7 | Validasi `POST /api/laporan` (`> 8 KB`, `alasan > 500`, `consultationId` bukan UUID) | **PASS (Live)** | Masing-masing ditolak HTTP **`413 PAYLOAD_TOO_LARGE`**, **`400 VALIDATION_ERROR`**, dan **`400 VALIDATION_ERROR`**. |
| 8 | Rate limiting `POST /api/laporan` (`10/15m` per akun) | **PASS (Live)** | 10 laporan valid User B sukses **`201`**, permintaan ke-11 ditolak HTTP **`429 RATE_LIMITED`** (`retryAfterSeconds: 850`). |

---

## 4. E — Verifikasi Live Regression Autentikasi, Faraid, & Chat

| Skenario Regression | Status | Bukti Aktual pada Preview (`dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw`) |
|---|---|---|
| Register dummy A & B (`POST /api/auth/register`) | **PASS (Live)** | HTTP `201`, `emailSent: false` (dummy diblokir guard Opsi B; 0 email nyata terkirim). |
| Verifikasi email & anti-reuse (`POST /api/auth/verify-email`) | **PASS (Live)** | Token valid → `200`; reuse token sama → `400 TOKEN_ALREADY_USED`. |
| Login & atribut cookie (`POST /api/auth/login`) | **PASS (Live)** | HTTP `200`; `Set-Cookie` memuat `HttpOnly; SameSite=Strict; Path=/api/auth; Secure`. |
| Refresh token rotation + M-03 revocation (`POST /api/auth/refresh`) | **PASS (Live)** | Rotasi → `200`; Access Token lama langsung `401` pada `/api/riwayat`; Access Token baru → `200`. |
| Forgot password anti-enumerasi (`POST /api/auth/forgot-password`) | **PASS (Live)** | Email tak terdaftar → `200` anti-enumerasi (0 email terkirim). |
| Validate reset token + Reset password + Login baru | **PASS (Live)** | `validate-reset-token` → `200 (valid: true)`; `reset-password` → `200`; sesi lama langsung `401`; login sandi lama → `401`; login sandi baru → `200`. |
| Logout + pencabutan AT & RT (`POST /api/auth/logout`) | **PASS (Live)** | `logout` → `200`; Access Token langsung `401`; Refresh Token lama → `401 SESSION_REVOKED`. |
| Riwayat konsultasi, Kalkulasi Faraid deterministik, & Chat AI | **PASS (Live)** | Seluruhnya lulus tanpa regresi (lihat Bagian 2 & 3). |

---

## 5. Pemeriksaan Vercel Runtime Logs & Kebersihan Database Staging

- **Runtime Logs (`npx vercel logs --deployment dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw --since 30m --limit 40 --json`):**
  - Total 7 entri log: **5 `info`** dari 3 panggilan sukses Gemini (`gemini-3.5-flash-lite`) pada `/api/chat` + **2 `error`** yang diharapkan (`[Mailer Recipient Blocked] { provider: 'resend', code: 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW' }`) saat pendaftaran 2 akun dummy.
  - **0** unhandled exception, **0** `[DB Pool Error]` / `[DB Connection Error]`, **0** `[RateLimit DB Error]`, dan **0** kebocoran API key, password, atau raw token.
- **Kebersihan Database `warismu-staging`:**
  - `dummyUsersRemaining`: **`0`** (seluruh data uji `e2e.p6b.*` dan rate-limit uji telah dibersihkan).
  - Akun penguji `thopanrahman@gmail.com`: **`status: "active", verified: true`** (tetap utuh, tidak diubah/dihapus).

---

## 6. Status TLS CA (`F6-M03`)

- **Pemeriksaan Metadata Env Preview (`npx vercel env ls --cwd warismu`):** Variabel **`DB_SSL_CA` TIDAK TERSEDIA** pada target `Preview (staging)`.
- **Status `F6-M03`:** Tetap **`PARTIAL`** *(jangan diklaim selesai sebelum Root CA resmi Supabase dipasang)*.
- **Langkah Menyelesaikan Strict TLS Tanpa Menurunkan Keamanan:**
  1. Unduh sertifikat Root CA resmi langsung dari **Supabase Dashboard** (Project `warismu-staging` untuk Staging; proyek Production secara terpisah untuk Production) pada menu *Project Settings → Database → SSL Configuration*.
  2. Tambahkan isi PEM sertifikat tersebut sebagai Sensitive Environment Variable (`Secret`) bernama **`DB_SSL_CA`** pada Vercel `Preview (staging)`, lalu redeploy Preview dan verifikasi koneksi pooler (`lib/db.js` otomatis menggunakan `{ rejectUnauthorized: true, ca }`).
  3. Ulangi secara terpisah dengan Root CA resmi Supabase Production saat fase Production Release.

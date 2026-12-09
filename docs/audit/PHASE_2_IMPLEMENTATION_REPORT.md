# Laporan Implementasi Fase 2 — Security Hardening Autentikasi WarisMu (M-01 s.d. M-10)

- **Proyek:** WarisMu — Aplikasi Perhitungan Hukum Waris Islam (Faraid) & Chatbot Konsultasi AI
- **Dokumen Rujukan:** `docs/audit/AUTHENTICATION_AUDIT.md`, `docs/audit/PHASE_1_IMPLEMENTATION_REPORT.md`
- **Basis Commit Repository:** `c1a7d12` (+ perubahan Fase 1 pada working tree yang tetap utuh)
- **Tanggal Implementasi:** 30 November 2026
- **Kategori Penilaian yang Digunakan:** `PASS` | `PARTIAL` | `BLOCKED` | `NOT TESTED`

---

## 1. Ringkasan Hasil Audit Ulang (Pra-Fase 2)

Sebelum mengubah satu baris kode pun, dilakukan pemeriksaan langsung terhadap `git status`, `git diff`, seluruh implementasi backend (`api/`), frontend (`src/`), migrasi database (`db/`), dan suite pengujian (`tests/`). Hasil audit ulang mengonfirmasi bahwa seluruh perbaikan Fase 1 (`H-01` s/d `H-04`) utuh, sementara pada temuan Medium `M-01` s/d `M-10`:

| Kode | Status Sebelum Fase 2 | Bukti Kode Aktual Pra-Fase 2 |
|---|---|---|
| **M-01** | **Belum diperbaiki** | `api/lib/rateLimit.js:58-123` (`SELECT`→`UPDATE` non-atomik + silent fallback ke `Map` saat error DB); `api/lib/auth.js:81-91` (`X-Forwarded-For` paling kiri diprioritaskan). |
| **M-02** | **Belum diperbaiki** | `api/auth/[action].js:468-481, 491, 501` — login hanya memakai 1 kunci `login:${ip}:${surel}` (maks 5/15m) tanpa limit IP global & akun global. |
| **M-03** | **Belum diperbaiki** | `api/lib/auth.js:58-79`, `api/riwayat.js:139-140`, `api/laporan.js:17-18` — verifikasi JWT sepenuhnya stateless (tetap diterima hingga 15 menit pasca logout/reset/suspend). |
| **M-04** | **Belum diperbaiki** | `api/auth/[action].js:138, 169-211, 353-451` — `register` non-atomik, `confirmPassword` opsional di API, token tak diinvalidasi saat email gagal; `resend-verification` non-atomik, tidak menolak `suspended`, token tak diinvalidasi saat email gagal. |
| **M-05** | **Belum diperbaiki** | `api/auth/[action].js:862-864, 954-994, 1095-1106` — `validate-reset-token` tidak men-JOIN `users`; ketidakkonsistenan `\|\|` vs `AND` antara `forgot-password` dan `reset-password`; `ACCOUNT_NOT_ELIGIBLE` tetap `COMMIT` transaksi. |
| **M-06** | **Sudah sebagian diperbaiki** | Fase 1 (`tests/auth-phase1.test.js`) sudah menutup `SESSION_EXPIRED` (Refresh Token expired), `409 EMAIL_NOT_VERIFIED`, dan `403 ACCOUNT_SUSPENDED` verify-email; namun JWT expired (`exp < now` di `WB-AUTH-06`), jalur SQL `auth_rate_limits`, DB error rate limit, dan komponen frontend belum teruji. |
| **M-07** | **Belum diperbaiki** | `src/router/index.js:16-64` tanpa `router.beforeEach`; `src/pages/ChatPage.vue:23-24, 317-334` tidak mendengarkan `warismu:auth-changed`; `src/lib/akun.js` tanpa sinkronisasi antar-tab; `src/components/ChatSidebar.vue:30` memakai `location.reload()`. |
| **M-08** | **Belum diperbaiki** | `src/lib/akun.js:127-160` — `panggilApi()` tetap mengirim request & melakukan refresh ke-2 bila pra-refresh awal gagal, belum ada timeout `AbortController`, dan meneruskan `_sudahRefresh` ke `fetch`. |
| **M-09** | **Belum diperbaiki** | `src/lib/akun.js:172-205` — `migrasiSesiTamu()` mengabaikan `!res.ok` dan menghapus `sessionStorage('migrasi_chat')` di blok `finally` meski gagal. |
| **M-10** | **Belum diperbaiki** | `src/pages/ChatPage.vue:32, 73, 114, 284, 382` — `galatRiwayat` diset tetapi tidak pernah dirender pada `<template>`. |

---

## 2. Tabel Status Temuan M-01 sampai M-10 (Sebelum & Sesudah)

| Kode | Area Temuan | Status Sebelum | Status Sesudah | Kategori Validasi | Ringkasan Hasil & Keterbatasan |
|---|---|---|---|---|---|
| **M-01** | Rate Limiter atomik, error DB, & keamanan IP proxy | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Simulasi SQL)*<br>**NOT TESTED** *(Supabase nyata)* | Single-query SQL atomik (`INSERT ... ON CONFLICT DO UPDATE ... WHERE`); fail-closed `503 RATE_LIMIT_UNAVAILABLE` + log (tidak diam-diam ke memori); prioritas `x-vercel-forwarded-for` & rightmost XFF hanya di belakang proxy terpercaya. |
| **M-02** | Proteksi brute-force login per IP & per akun | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Simulasi SQL)* | 3 lapis: `login:<ip>:<email>` (5/15m), `login:ip:<ip>` (20/15m, tidak di-reset oleh login sukses sendiri), & `login:email:<email>` (15/15m). |
| **M-03** | Pencabutan langsung Access Token pasca logout/reset/suspend | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Simulasi SQL)* | `verifikasiSesiAktif()` memeriksa `auth_sessions.revoked_at IS NULL`, `expires_at`, `users.status`, `email_verified_at`, & `password_changed_at` pada `/api/riwayat` & `/api/laporan`; `/api/auth/logout` juga mencabut `sid` Bearer token. |
| **M-04** | Atomisitas & konsistensi `register` & `resend-verification` | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Simulasi SQL)* | Transaksi atomik (`users` + `auth_tokens`), `confirmPassword` wajib bertipe string di backend, invalidasi token bila kirim email gagal, lock `FOR UPDATE` pada user di `resend-verification`, dan penolakan senyap akun `suspended`. |
| **M-05** | Status akun & rollback pada alur reset password | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Simulasi SQL)* | `validate-reset-token` JOIN `users` (tolak `403 ACCOUNT_NOT_ELIGIBLE`); kriteria akun layak diselaraskan (`status === 'active' && Boolean(email_verified_at)`); `reset-password` melakukan `ROLLBACK` penuh bila akun tidak layak. |
| **M-06** | Celah pengujian otomatis autentikasi | Sebagian diperbaiki | **Diperbaiki (Unit/Mock)** | **PARTIAL** *(64/64 unit PASS; E2E browser & Supabase live NOT TESTED)* | Menutup celah JWT kedaluwarsa (`WB-AUTH-06` & `P2-04`), jalur SQL `auth_rate_limits`, DB error rate limit, 3-lapis login, concurrent register/resend/refresh, route guard, cross-tab sync, concurrent `panggilApi`, gagal migrasi, & template `galatRiwayat`. *Pengujian browser E2E & PostgreSQL Supabase nyata belum dijalankan.* |
| **M-07** | Route guard `beforeEach` & sinkronisasi sesi antar-tab | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Build)*<br>**NOT TESTED** *(Multi-tab browser nyata)* | `src/lib/routeGuard.js` + `router.beforeEach` (`guestOnly` & `requiresAuth`, Mode Tamu tetap publik); `storage` event + `BroadcastChannel` di `akun.js`; `ChatPage.vue` mendengarkan `warismu:auth-changed`; `ChatSidebar.vue` logout SPA tanpa reload. |
| **M-08** | Anti double-refresh & single-flight paralel `panggilApi()` | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Mock Fetch)* | Pra-refresh gagal langsung kembalikan `401` (0 request API, 1x refresh); 3 request paralel berbagi tepat 1 `POST /api/auth/refresh`; timeout 15s `AbortController`; `_sudahRefresh` tidak bocor ke `fetch()`. |
| **M-09** | Penanganan gagal migrasi chat tamu tanpa kehilangan data | Belum diperbaiki | **Diperbaiki** | **PASS** *(Unit/Mock Fetch)* | `migrasiSesiTamu()` hanya menghapus `sessionStorage('migrasi_chat')` saat `res.ok === true`, mempertahankan data bila 500/offline, serta auto-retry + tombol `Coba Simpan Ulang` di `ChatPage.vue`. |
| **M-10** | Tampilan pesan kesalahan `galatRiwayat` di `ChatPage.vue` | Belum diperbaiki | **Diperbaiki** | **PASS** *(Static/Template Check & Build)*<br>**NOT TESTED** *(Visual browser nyata)* | Banner `galatRiwayat` dirender pada `<template>` (`role="alert"`, `data-testid="galat-riwayat"`) dengan tombol `Coba Simpan Ulang` / `Muat Ulang` dan tombol tutup. |

---

## 3. Daftar File yang Diubah & Ditambahkan pada Fase 2

*(Tidak ada migrasi SQL baru yang diperlukan karena seluruh validasi Fase 2 memakai kolom dan indeks yang sudah ada pada `db/schema.sql` dan migrasi `001`/`002`.)*

| No | File | Jenis | Ringkasan Perubahan Fase 2 |
|---:|---|---|---|
| 1 | `api/lib/rateLimit.js` | Diubah | Rewrite ke single-statement atomic upsert `INSERT ... ON CONFLICT (key) DO UPDATE ... WHERE ... RETURNING`; hapus silent fallback in-memory (ganti dengan `RateLimitUnavailableError` HTTP 503 + logging); izinkan sentinel test `USE_MEMORY_RATE_LIMIT` hanya di non-production/non-Vercel. |
| 2 | `api/lib/auth.js` | Diubah | Tambah `iat` pada `verifikasiAccessToken()`, tambah `verifikasiSesiAktif(req, queryFn)` untuk validasi sesi & akun aktif di DB (`M-03`), serta perbaiki prioritas `ipDariPermintaan(req)` anti-spoofing XFF (`M-01`). |
| 3 | `api/auth/[action].js` | Diubah | Rate limit login 3 lapis (`M-02`); tangkap `RateLimitUnavailableError` → HTTP 503 (`M-01`); `handleLogout` juga cabut `sid` Bearer (`M-03`); `handleRegister` & `handleResendVerification` atomik dalam `withTransaction` + `confirmPassword` wajib + blokir `suspended` + invalidasi token saat email gagal (`M-04`); `handleValidateResetToken` JOIN `users` + `handleResetPassword` rollback saat `ACCOUNT_NOT_ELIGIBLE` + keselarasan `handleForgotPassword` (`M-05`). |
| 4 | `api/riwayat.js` | Diubah | Beralih dari cek JWT stateless ke `await verifikasiSesiAktif(req, queryFn)` (`M-03`). |
| 5 | `api/laporan.js` | Diubah | Beralih dari cek JWT stateless ke `await verifikasiSesiAktif(req, queryFn)` (`M-03`). |
| 6 | `src/lib/akun.js` | Diubah | Tambah sinkronisasi sesi antar-tab (`storage` event + `BroadcastChannel`, `M-07`); `keluarAkun()` kirim header Bearer sebelum wipe state; `panggilApi()` bebas double-refresh + timeout 15s (`M-08`); `migrasiSesiTamu()` pertahankan `sessionStorage` saat gagal + `adaMigrasiChatTertunda()` (`M-09`). |
| 7 | `src/lib/routeGuard.js` | Ditambahkan | Helper murni `evaluasiPenjagaRute()` (`requiresAuth` & `guestOnly`) dan `ruteRedirectAman()` (anti open-redirect) agar dapat diuji langsung di Node.js (`M-07`). |
| 8 | `src/router/index.js` | Diubah | Pasang `router.beforeEach((to) => evaluasiPenjagaRute(to))` dan tambahkan `meta.guestOnly: true` pada `/daftar`, `/masuk`, `/lupa-password` (`M-07`). |
| 9 | `src/pages/LoginPage.vue` | Diubah | Hormati `route.query.redirect` yang tervalidasi melalui `ruteRedirectAman()` setelah login (`M-07`). |
| 10 | `src/pages/ResetPasswordPage.vue` | Diubah | Tambah judul khusus untuk kode error `ACCOUNT_NOT_ELIGIBLE` (`M-05`). |
| 11 | `src/components/ChatSidebar.vue` | Diubah | Ganti `location.reload()` pada logout menjadi navigasi SPA `router.push('/')` konsisten dengan `Navbar.vue` (`M-07`). |
| 12 | `src/pages/ChatPage.vue` | Diubah | Daftarkan listener `warismu:auth-changed` (`sinkronStatusAuth`), retry otomatis `cobaMigrasiTertunda()`, ganti `sesiHabis()` ke `bersihkanSesiLokal()`, dan tampilkan banner `galatRiwayat` di `<template>` (`M-07`, `M-09`, `M-10`). |
| 13 | `tests/auth-phase2.test.js` | Ditambahkan | Suite pengujian Fase 2 (`P2-01` s/d `P2-12`) mencakup seluruh 12 skenario wajib termasuk jalur SQL `auth_rate_limits`. |
| 14 | `tests/auth.test.js` | Diubah | Tambahkan assertion JWT kedaluwarsa pada `WB-AUTH-06` (`M-06`), serta selaraskan mock query untuk `auth_sessions`, `JOIN users`, dan `logout` via `sid`. |
| 15 | `tests/forgot-password.test.js` | Diubah | Selaraskan mock `JOIN users` di `validate-reset-token`, `SELECT users WHERE id = $1`, dan pulihkan `NODE_ENV` sebelum sub-test in-memory `FP-14c` (yang sempat gagal karena guard produksi `M-01` berhasil memblokir fallback memori di `NODE_ENV=production`!). |
| 16 | `tests/auth-phase1.test.js` | Diubah | Selaraskan mock query `JOIN users` dan `logout` via `sid` tanpa mengubah assertion Fase 1. |

---

## 4. Penjelasan Perubahan Teknis

1. **Rate Limiter Atomik & Fail-Closed (`M-01`):**
   - `cekRateLimit()` dengan `langsungTambah: true` kini mengeksekusi satu pernyataan `INSERT INTO auth_rate_limits (...) ON CONFLICT (key) DO UPDATE SET ... WHERE (locked_until IS NULL OR locked_until <= now()) AND (window_start + jendela <= now() OR count < $2) RETURNING count, window_start, locked_until`. Kunci baris bawaan PostgreSQL menjamin tepat maksimal `maks` permintaan paralel yang lolos.
   - Jika query SQL gagal karena error nyata (koneksi putus, tabel hilang, timeout), `cekRateLimit()` mencatat error terstruktur di `console.error` lalu melempar `RateLimitUnavailableError`, yang dikonversi oleh `api/auth/[action].js` menjadi **HTTP `503 RATE_LIMIT_UNAVAILABLE`** — bukan fallback diam-diam ke `Map` in-memory.
   - `ipDariPermintaan(req)` memprioritaskan `x-vercel-forwarded-for`, hanya mempercayai `x-real-ip`/`x-forwarded-for` di belakang proxy terpercaya (`VERCEL`/`TRUST_PROXY=1`) atau bila tidak ada socket langsung, serta mengambil elemen terakhir (paling kanan) dari rantai XFF untuk mencegah spoofing elemen paling kiri.
2. **Proteksi Brute-Force Login 3 Lapis (`M-02`):**
   - `handleLogin` memeriksa dan mencatat kegagalan pada 3 kunci: `login:<ip>:<email>` (5/15m), `login:ip:<ip>` (20/15m), dan `login:email:<email>` (15/15m).
   - Login berhasil mereset `login:<ip>:<email>` dan `login:email:<email>`, namun **sengaja tidak mereset `login:ip:<ip>`** agar penyerang tidak dapat membersihkan penghitung IP spraying memakai akun miliknya sendiri.
3. **Validasi Sesi Aktif pada Access Token (`M-03`):**
   - `verifikasiSesiAktif(req, queryFn)` memverifikasi tanda tangan HS256 & `exp` JWT terlebih dahulu, lalu melakukan primary-key lookup `auth_sessions JOIN users` menggunakan klaim `sid` yang sudah ada di JWT (plus cek `password_changed_at` terhadap `iat`).
   - Logout (`/api/auth/logout`), reset password (`/api/auth/reset-password`), rotasi token (`/api/auth/refresh`), dan penangguhan akun (`status = 'suspended'`) kini **seketika menggugurkan Access Token lama** pada `/api/riwayat` dan `/api/laporan` (jendela 0 detik, tidak lagi 15 menit).
   - `handleLogout` juga membaca klaim `sid` dari header `Authorization: Bearer` (jika ada) di samping cookie `warismu_rt`, dan `keluarAkun()` di frontend mengirimkan header tersebut sebelum mengosongkan memori.
4. **Atomisitas & Konsistensi Registrasi, Verifikasi, & Reset Password (`M-04`, `M-05`):**
   - `handleRegister` mewajibkan `typeof confirmPassword === 'string' && confirmPassword === sandi`, membungkus `INSERT users` + `INSERT auth_tokens` dalam `withTransaction`, serta menginvalidasi token bila pengiriman email gagal.
   - `handleResendVerification` memblokir akun `suspended` secara senyap (200 anti-enumerasi), membungkus `SELECT users ... FOR UPDATE` + pembatalan token lama + penyisipan token baru dalam `withTransaction`, dan menginvalidasi token baru bila pengiriman email gagal.
   - `handleForgotPassword`, `handleValidateResetToken` (kini `JOIN users`), dan `handleResetPassword` seragam mensyaratkan `status = 'active' AND email_verified_at IS NOT NULL`; jika kondisi gagal pada saat `reset-password`, transaksi melempar error terstruktur untuk menjalankan `ROLLBACK` penuh sebelum membalas `403 ACCOUNT_NOT_ELIGIBLE`.
5. **Frontend Auth Hardening (`M-07` s/d `M-10`):**
   - `router.beforeEach` terpasang melalui `src/lib/routeGuard.js` (`guestOnly` pada `/masuk`, `/daftar`, `/lupa-password`; fondasi `requiresAuth` + anti open-redirect; Mode Tamu pada `/chat` & `/kalkulator` tetap utuh).
   - `akun.js` menyinkronkan login/logout lintas-tab lewat `window.addEventListener('storage')` + `BroadcastChannel`, menghapus bug double-refresh di `panggilApi()` (+ timeout 15 detik), dan menjaga data `migrasi_chat` di `sessionStorage` saat API gagal hingga retry berhasil.
   - `ChatPage.vue` mendengarkan `warismu:auth-changed`, otomatis mencoba ulang migrasi tertunda, dan menampilkan banner `galatRiwayat` yang dapat ditindaklanjuti pengguna.

---

## 5. Pengujian yang Ditambahkan & Keterbatasan Jujur

### 5.1 Matriks 12 Skenario Wajib (`tests/auth-phase2.test.js`)

| No | Skenario Wajib Fase 2 | ID Uji | Status | Metode & Catatan Keterbatasan |
|---:|---|---|---|---|
| 1 | Rate limit login berdasarkan IP dan akun | `P2-03` | **PASS** | Simulator SQL `auth_rate_limits` nyata (IP+Akun 5x, IP global 20x + anti-reset oleh login sendiri, Akun global 15x lintas IP). |
| 2 | Permintaan login / rate limit berulang paralel | `P2-01`, `P2-03` | **PASS** | `Promise.all` 10 request paralel untuk `maks = 5` pada jalur SQL upsert + pengujian `ipDariPermintaan()` anti-spoofing XFF. |
| 3 | Kegagalan database rate limiter | `P2-02` | **PASS** | Simulasi `ECONNREFUSED` dan sentinel di `NODE_ENV=production` → `503 RATE_LIMIT_UNAVAILABLE`, tercatat di `console.error`, tidak fallback ke memori. |
| 4 | Validasi token access setelah logout / reset password | `P2-04`, `WB-AUTH-06` | **PASS** | Cek `/api/riwayat` & `/api/laporan` langsung `401` pasca logout (Bearer/cookie), reset password (2 perangkat), rotasi sesi, suspend, dan JWT kedaluwarsa (`exp < now`). |
| 5 | Registrasi dengan `confirmPassword` tidak cocok / kosong | `P2-05` | **PASS** | Mismatch & undefined → `400 VALIDATION_ERROR`; rollback atomik bila `INSERT auth_tokens` gagal; invalidasi token bila email gagal. |
| 6 | Reset token untuk akun yang tidak aktif | `P2-07` | **PASS** | Akun `suspended` / `email_verified_at = null` → `validate-reset-token` balas `403 ACCOUNT_NOT_ELIGIBLE`, `reset-password` balas `403` + `ROLLBACK` penuh. |
| 7 | Registrasi dan `resend-verification` bersamaan | `P2-06` | **PASS** | `Promise.all` 2 registrasi paralel → `201` + `409` (1 akun); `Promise.all` 2 resend paralel → `200` + `429` (maks 1 token aktif); akun `suspended` tidak dikirimi email. |
| 8 | Dua request refresh token bersamaan | `P2-08`, `P1-05` | **PASS** | `Promise.all` dengan async barrier pada jalur SQL rate limit Fase 2 → tepat 1 `200` & 1 `401 TOKEN_REUSE_DETECTED`, 0 sesi yatim. |
| 9 | Sinkronisasi sesi antar-tab & route guard | `P2-09` | **PASS** | Uji `evaluasiPenjagaRute()`, `ruteRedirectAman()`, `storage` event, `BroadcastChannel`, & `keluarAkun()` (kirim Bearer + wipe RAM & `localStorage`). |
| 10 | Beberapa request API paralel memerlukan refresh token | `P2-10` | **PASS** | 3 `panggilApi()` paralel (pasca F5 & pasca 401) → tepat **1x** `/api/auth/refresh`; pra-refresh gagal → 1x refresh, **0x** panggilan API (anti double-refresh). |
| 11 | Kegagalan migrasi chat | `P2-11` | **PASS** | HTTP 500 & error jaringan mempertahankan `sessionStorage('migrasi_chat')`; retry 201 menghapusnya dengan aman. |
| 12 | Tampilan pesan kesalahan riwayat chat | `P2-12` | **PASS** | Inspeksi kontrak template & script `ChatPage.vue`, `ChatSidebar.vue`, dan `src/router/index.js` + kompilasi `vite build`. *(Rendering visual browser nyata belum diuji.)* |

### 5.2 Pengujian Integrasi yang Belum Dilakukan (`NOT TESTED`)
- **Integrasi Supabase PostgreSQL Nyata:** Eksekusi aktual SQL `INSERT ... ON CONFLICT DO UPDATE ... WHERE` (`make_interval`) pada `auth_rate_limits`, `SELECT ... FOR UPDATE`, dan `verifikasiSesiAktif()` terhadap instance PostgreSQL Supabase nyata belum dijalankan karena aturan larangan menyentuh database produksi.
- **Integrasi Email Nyata (Brevo / Resend):** Tetap berstatus `BLOCKED` oleh `C-01` (API key belum dikonfigurasi, di luar cakupan Fase 2).
- **Uji E2E Browser Multi-Tab Nyata:** Pengujian visual banner `galatRiwayat`, perilaku cookie `HttpOnly; Secure` pada HTTPS Vercel, dan event `storage` / `BroadcastChannel` antar-tab pada browser nyata (Chrome/Firefox) belum dijalankan.

---

## 6. Hasil Seluruh Pengujian (`npm --prefix warismu test`)

- **Status Keseluruhan:** **`PASS` — 64/64 PASS, 0 FAIL, 0 SKIPPED** (`6848.65 ms`)
- Rincian per berkas:
  - `tests/ai-chat.test.js`: **6/6 PASS** (0 regresi Multi-LLM Fallback & Hybrid Chat)
  - `tests/auth-phase1.test.js`: **6/6 grup uji PASS** (0 regresi Fase 1 `H-01`–`H-04`)
  - `tests/auth-phase2.test.js`: **11/11 grup uji (12 skenario wajib) PASS**
  - `tests/auth.test.js`: **10/10 PASS** (0 regresi siklus penuh, termasuk assertion baru JWT kedaluwarsa di `WB-AUTH-06`)
  - `tests/faraid.golden.test.js`: **26/26 PASS** (0 regresi mesin perhitungan Faraid `TC-01`–`TC-26`)
  - `tests/forgot-password.test.js`: **5/5 PASS** (0 regresi `FP-01`–`FP-15`)

---

## 7. Hasil Build (`npm --prefix warismu run build`)

- **Status:** **`PASS` (Exit Code 0)**
- Detail: `vite v8.3.4`, `59 modules transformed`, selesai dalam `3.15 s` tanpa warning/error sintaks Vue, CSS, maupun JS.
  - `dist/index.html`: `1.32 kB` (gzip `0.69 kB`)
  - `dist/assets/index-BXqGb59m.css`: `122.53 kB` (gzip `30.72 kB`)
  - `dist/assets/index-BrFyMb4Y.js`: `321.86 kB` (gzip `94.17 kB`)

---

## 8. Temuan yang Belum Terselesaikan Beserta Alasannya

| Kode | Status | Alasan Belum Dikerjakan pada Fase 2 |
|---|---|---|
| **C-01** (Konfigurasi Brevo/Resend & Env) | **BLOCKED** (Eksternal) | Secara eksplisit dilarang mengubah konfigurasi provider email, `.env.local`, dan Vercel Environment Variables pada Fase 2. |
| **L-01 s/d L-07** (Hardening minor / Low) | **NOT TESTED / Ditunda ke Fase 3** | Di luar cakupan Fase 2 (`M-01` s/d `M-10`): timeout seragam di `VerifyEmailPage`/`resend`, scrub token dari URL hash, `expiresIn` dinamis & klaim JWT `iss`/`aud`, `SameSite=Strict`, validasi `EMAIL_FROM_ADDRESS`, dan `req.socket` di `vite.config.js`. |
| **Integrasi Supabase Live & Browser E2E** | **NOT TESTED** | Membutuhkan instance database staging/produksi Supabase serta environment browser E2E di luar aturan batasan Fase 2. |

---

## 9. Risiko yang Masih Tersisa

1. **Kompatibilitas Query Baru terhadap PostgreSQL Produksi:** Query baru pada `api/lib/rateLimit.js` (memakai `make_interval(secs => ...)`) dan `api/lib/auth.js` (`verifikasiSesiAktif` pada `auth_sessions`) memerlukan keberadaan tabel `auth_rate_limits` dan `auth_sessions` di Supabase. Jika migrasi `001_auth_enhancement.sql` belum pernah dijalankan di Supabase produksi, `cekRateLimit()` akan **fail-closed `503 RATE_LIMIT_UNAVAILABLE`** (aman secara keamanan, tetapi memblokir login sampai tabel `auth_rate_limits` dibuat).
2. **Beban Query Tambahan pada `/api/riwayat` & `/api/laporan`:** `verifikasiSesiAktif()` menambah 1 query primary-key lookup (`auth_sessions JOIN users`) per panggilan API terproteksi. Indeks PK `auth_sessions(id)` & `users(id)` sudah tersedia, sehingga latensi sangat kecil (< 2 ms lokal DB), namun tetap perlu dipantau di Supabase connection pooler saat beban tinggi.
3. **Kredensial Email Produksi (`C-01`):** Selama `BREVO_API_KEY`/`RESEND_API_KEY` belum diisi, registrasi nyata tetap `emailSent: false` dan reset password/resend membalas `503`.
4. **Hardening Minor (`L-01` s/d `L-07`):** Token verifikasi/reset masih tampil di address bar hash hingga navigasi, `VerifyEmailPage` & tombol resend belum memakai `AbortController` timeout, dan klaim `iss`/`aud` JWT belum diaktifkan.

---

## 10. Status Kesiapan Melanjutkan ke Fase 3 & Konfirmasi Batasan

- **Status Kesiapan ke Fase 3:** **SIAP (dengan catatan prasyarat verifikasi staging Supabase & kredensial email C-01).** Seluruh temuan Critical-High (`H-01`–`H-04` di Fase 1) dan Medium (`M-01`–`M-10` di Fase 2) telah diselesaikan di level kode dengan **64/64 unit test PASS**, **build PASS**, dan **0 regresi** pada Fase 1, Faraid, maupun AI Chat.
- **Konfirmasi Batasan Fase 2:**
  - Database produksi Supabase **TIDAK disentuh** dan tidak ada migrasi yang dijalankan ke produksi.
  - Konfigurasi eksternal (`.env.local`, Brevo, Resend, `api/lib/mailer.js`, Environment Variables Vercel) **TIDAK diubah**.
  - Fitur perhitungan Faraid dan AI Chat **TIDAK diubah**.
  - Tidak dilakukan deployment dan tidak dilakukan `git push`.

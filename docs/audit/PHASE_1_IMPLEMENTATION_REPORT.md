# Laporan Implementasi Fase 1 — Perbaikan Inti Autentikasi WarisMu

- **Proyek:** WarisMu — Aplikasi Perhitungan Hukum Waris Islam (Faraid) & Chatbot Konsultasi AI
- **Dokumen Rujukan:** `docs/audit/AUTHENTICATION_AUDIT.md`
- **Basis Commit Sebelum Perubahan:** `c1a7d12` (`push 81%`)
- **Tanggal Implementasi:** 30 November 2026
- **Lingkup Fase 1:** Perbaikan seluruh temuan **High (`H-01`, `H-02`, `H-03`, `H-04`)** dengan mempertahankan arsitektur Dual-Token (JWT HS256 + Cookie `HttpOnly` Refresh Token + `bcryptjs`) yang sudah ada.

---

## 1. Temuan yang Berhasil Diperbaiki

| Kode | Temuan Target | Status | Ringkasan Perbaikan |
|---|---|---|---|
| **H-01** | Race condition & non-atomisitas pada `handleVerifyEmail` | **Selesai** | Seluruh validasi token, klaim kondisional (`WHERE id = $1 AND purpose = 'email_verification' AND used_at IS NULL RETURNING id`), invalidasi token lain, dan aktivasi user (`WHERE id = $1 AND status <> 'suspended'`) dibungkus dalam satu transaksi `withTransaction` dengan `SELECT ... FOR UPDATE` serta rollback atomik bila aktivasi gagal/suspended. |
| **H-02** | Race condition multi-tab pada `handleRefresh` | **Selesai** | Pembacaan sesi (`SELECT ... FOR UPDATE OF s`), deteksi token reuse / sesi dicabut (`TOKEN_REUSE_DETECTED` vs `SESSION_REVOKED`), pengecekan kedaluwarsa (`SESSION_EXPIRED`), pembuatan sesi baru, dan pencabutan kondisional sesi lama (`WHERE id = $1 AND revoked_at IS NULL RETURNING id`) dijalankan atomik dalam satu `withTransaction`. Jika kalah race condition (`rowCount === 0`), transaksi di-`ROLLBACK` (0 sesi yatim) lalu seluruh `family_id` dicabut dengan `401 TOKEN_REUSE_DETECTED`. |
| **H-03** | Konsistensi pencarian email case-sensitive | **Selesai** | Keempat query pencarian user (`register`, `resend-verification`, `login`, `forgot-password`) diubah menjadi `WHERE lower(email) = $1` sehingga memanfaatkan indeks `idx_users_email_lower` dan kompatibel dengan data akun legacy huruf campuran. Output email di respons, JWT, dan parameter mailer dinormalisasi via `normalisasiEmail()`. Ditambahkan pula guard pembuatan `UNIQUE INDEX` (`idx_users_email_lower_unique`) di migrasi 001 serta `CREATE UNIQUE INDEX` di `db/schema.sql`. |
| **H-04** | Migrasi `001_auth_enhancement.sql` mengaktifkan akun `pending_verification` saat dijalankan ulang | **Selesai** | Backfill akun legacy dibungkus dalam blok `DO $$` yang memeriksa keberadaan kolom `email_verified_at` pada `information_schema.columns` terlebih dahulu (`v_butuh_backfill_legacy`). Backfill hanya berjalan satu kali pada upgrade DB legacy dan dibatasi `WHERE email_verified_at IS NULL AND status = 'pending_verification'`. Eksekusi ulang migrasi tidak pernah mengubah akun `pending_verification` atau `suspended`. |

---

## 2. File yang Diubah & Ditambahkan

| No | File | Jenis Perubahan | Ringkasan Perubahan |
|---:|---|---|---|
| 1 | `api/auth/[action].js` | Diubah | Implementasi atomik & anti-race condition pada `handleVerifyEmail` (`H-01`) dan `handleRefresh` (`H-02`), serta penyelarasan seluruh query pencarian email ke `WHERE lower(email) = $1` dan normalisasi email respons/JWT/mailer (`H-03`). |
| 2 | `db/migrations/001_auth_enhancement.sql` | Diubah | Pengamanan backfill legacy berbasis `information_schema.columns` agar benar-benar idempotent (`H-04`), plus pembuatan `UNIQUE INDEX` `idx_users_email_lower_unique` yang aman terhadap data eksisting (`H-03`). |
| 3 | `db/migrations/001_auth_enhancement_rollback.sql` | Diubah | Menambahkan `DROP INDEX IF EXISTS idx_users_email_lower_unique;` agar skrip rollback tetap simetris. |
| 4 | `db/schema.sql` | Diubah | Mengubah `idx_users_email_lower` menjadi `CREATE UNIQUE INDEX IF NOT EXISTS` untuk menjamin keunikan case-insensitive sejak instalasi baru (`H-03`). |
| 5 | `tests/auth-phase1.test.js` | Ditambahkan | Suite pengujian khusus Fase 1 (`P1-01` s/d `P1-09`) mencakup 9 skenario wajib termasuk uji race condition paralel nyata (`Promise.all` dengan async barrier & simulasi `FOR UPDATE` row-lock) dan simulasi eksekusi ulang migrasi 001. |
| 6 | `tests/auth.test.js` | Diubah | Menyelaraskan simulator SQL in-memory terhadap query `WHERE lower(email) = $1`, `UPDATE users ... status <> 'suspended'`, conditional `UPDATE auth_sessions ... AND revoked_at IS NULL`, dan `SELECT` di dalam `withTransaction` pada `WB-AUTH-05`. |
| 7 | `tests/forgot-password.test.js` | Diubah | Menyelaraskan simulator SQL in-memory terhadap query `WHERE lower(email) = $1` dan `UPDATE users` non-suspended. |

---

## 3. Penjelasan Teknis Perubahan

### 3.1 Perbaikan `H-01`: `handleVerifyEmail` (`api/auth/[action].js`)
- Sebelumnya, `handleVerifyEmail` membaca `auth_tokens` di luar transaksi dan mengeksekusi dua `UPDATE` terpisah tanpa klaim kondisional `WHERE id = $1 AND used_at IS NULL RETURNING id`.
- Setelah perbaikan:
  1. Seluruh operasi berjalan di dalam `withTransaction(async (txQuery) => ...)`.
  2. Pembacaan token memakai `SELECT ... FROM auth_tokens WHERE token_hash = $1 AND purpose = 'email_verification' FOR UPDATE` untuk mengunci baris token di PostgreSQL.
  3. Klaim token dijalankan secara kondisional: `UPDATE auth_tokens SET used_at = now() WHERE id = $1 AND purpose = 'email_verification' AND used_at IS NULL RETURNING id`. Jika `rowCount === 0`, permintaan langsung ditolak dengan `400 TOKEN_ALREADY_USED`.
  4. Aktivasi user memakai `UPDATE users SET status = 'active', email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1 AND status <> 'suspended' RETURNING id`. Jika akun berstatus `suspended`, error terstruktur dilempar di dalam transaksi sehingga `withTransaction` mengeksekusi `ROLLBACK` dan mengembalikan `403 ACCOUNT_SUSPENDED`.
  5. Pesan kedaluwarsa sekarang dinamis mengikuti `${ttlVerifikasiJam()} jam`.

### 3.2 Perbaikan `H-02`: `handleRefresh` (`api/auth/[action].js`)
- Sebelumnya, `SELECT auth_sessions` berada di luar transaksi dan `UPDATE` rotasi memakai `WHERE id = $1` tanpa syarat `AND revoked_at IS NULL RETURNING id`, sehingga dua permintaan paralel dapat menerbitkan dua refresh token aktif sekaligus.
- Setelah perbaikan:
  1. Pembacaan sesi dipindahkan ke dalam `withTransaction` menggunakan `SELECT ... FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 FOR UPDATE OF s` (mengunci hanya baris `auth_sessions`, bukan tabel `users`).
  2. Jika `sesi.revoked_at` sudah terisi, seluruh sesi aktif dalam `family_id` yang sama dicabut dengan `revoke_reason = 'reuse_detected'`, cookie dihapus (`Max-Age=0`), dan respons membedakan `401 TOKEN_REUSE_DETECTED` (bila sebelumnya `rotation` / `reuse_detected`) dari `401 SESSION_REVOKED` (bila sebelumnya dicabut lewat `logout` / `password_reset` / `expired`).
  3. Jika token valid & aktif, sesi baru disisipkan (`INSERT INTO auth_sessions ... RETURNING id`) lalu sesi lama dicabut secara kondisional (`WHERE id = $1 AND revoked_at IS NULL RETURNING id`).
  4. Bila `rotasi.rowCount === 0` (kalah dalam race condition paralel), transaksi melempar `CONCURRENT_REFRESH_CONFLICT` sehingga `dalamTransaksi` melakukan **`ROLLBACK`** (menghapus baris sesi baru yang baru disisipkan agar 0 sesi yatim), kemudian di luar transaksi mencabut sisa sesi aktif pada `family_id`, menghapus cookie, dan membalas `401 TOKEN_REUSE_DETECTED`.

### 3.3 Perbaikan `H-03`: Konsistensi Email Case-Insensitive (`api/auth/[action].js`, `db/schema.sql`, `db/migrations/001_auth_enhancement.sql`)
- Seluruh 4 query pencarian akun pada `handleRegister`, `handleResendVerification`, `handleLogin`, dan `handleForgotPassword` diubah dari `WHERE email = $1` menjadi `WHERE lower(email) = $1`.
- Email yang dikembalikan pada respons login/refresh, dimasukkan ke klaim JWT, dan diteruskan ke fungsi mailer selalu dinormalisasi melalui `normalisasiEmail(user.email) || surel`.
- `db/schema.sql` menggunakan `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (lower(email))` untuk instalasi baru.
- `db/migrations/001_auth_enhancement.sql` menambahkan blok `DO $$` yang membuat `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower_unique ON users (lower(email))` secara kondisional apabila tidak ada duplikat legacy berbeda kapitalisasi (dan mencetak `RAISE NOTICE` tanpa menghapus data atau menggagalkan migrasi apabila duplikat ditemukan).

### 3.4 Perbaikan `H-04`: Idempotensi Migrasi (`db/migrations/001_auth_enhancement.sql`)
- Backfill akun legacy kini didahului pemeriksaan `information_schema.columns` untuk mengecek apakah kolom `email_verified_at` pada `users` sudah ada sebelum `ALTER TABLE`.
- Jika kolom belum ada (`v_butuh_backfill_legacy = TRUE`), `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` berjalan lalu `UPDATE users SET status = 'active', email_verified_at = COALESCE(email_verified_at, created_at, now()) WHERE email_verified_at IS NULL AND status = 'pending_verification'` dieksekusi tepat satu kali.
- Jika migrasi dijalankan ulang di kemudian hari (`email_verified_at` sudah ada → `v_butuh_backfill_legacy = FALSE`), blok `UPDATE users` dilewati sepenuhnya sehingga akun `pending_verification` dan `suspended` tetap utuh.

---

## 4. Hasil Seluruh Pengujian & Pemeriksaan Regresi

### 4.1 Eksekusi `npm --prefix warismu test`
- **Status:** **LULUS — 53/53 PASS, 0 FAIL, 0 SKIPPED** (`2734.66 ms`)
- Rincian per berkas uji:
  - `tests/auth-phase1.test.js`: **6/6 grup uji PASS** (mencakup seluruh 9 skenario wajib Fase 1).
  - `tests/auth.test.js`: **10/10 PASS** (regresi penuh Dual-Token, login, registrasi, rotasi, CSRF, `/api/riwayat`, `/api/laporan`, `panggilApi()`).
  - `tests/forgot-password.test.js`: **5/5 PASS** (regresi penuh `FP-01` s/d `FP-15`).
  - `tests/faraid.golden.test.js`: **26/26 PASS** (regresi penuh mesin perhitungan Faraid `TC-01` s/d `TC-26`).
  - `tests/ai-chat.test.js`: **6/6 PASS** (regresi penuh Multi-LLM Fallback & Hybrid Chat `AI-01` s/d `AI-06`).

### 4.2 Matriks 9 Pengujian Wajib Fase 1

| No | Skenario Wajib | ID Uji & Berkas | Metode Uji | Hasil |
|---:|---|---|---|---|
| 1 | Verifikasi email dengan token valid | `P1-01` (`tests/auth-phase1.test.js`) | Transaksi valid, rollback saat `UPDATE users` gagal, & blokir `403` akun `suspended` | **PASS** |
| 2 | Token verifikasi yang sudah digunakan | `P1-02` (`tests/auth-phase1.test.js`) | Pemakaian ulang token → `400 TOKEN_ALREADY_USED` & `UPDATE users` tidak berjalan lagi | **PASS** |
| 3 | Dua permintaan verifikasi bersamaan | `P1-03` (`tests/auth-phase1.test.js`) | **Paralel nyata `Promise.all`**: Mode A (async barrier setelah `SELECT` sebelum conditional `UPDATE`) & Mode B (simulasi `FOR UPDATE` row-lock) → tepat 1 `200`, 1 `400 TOKEN_ALREADY_USED`, `UPDATE users === 1` | **PASS** |
| 4 | Refresh token valid | `P1-04` (`tests/auth-phase1.test.js`) | Rotasi atomik menerbitkan `accessToken` + cookie `warismu_rt` baru, sesi lama `rotation` dengan `replaced_by_id` menunjuk sesi baru | **PASS** |
| 5 | Dua permintaan refresh bersamaan menggunakan token yang sama | `P1-05` (`tests/auth-phase1.test.js`) | **Paralel nyata `Promise.all`**: Mode A (async barrier → conditional `UPDATE` + `ROLLBACK` transaksi kalah) & Mode B (simulasi `FOR UPDATE OF s` row-lock) → tepat 1 `200`, 1 `401 TOKEN_REUSE_DETECTED`, total `auth_sessions === 2` (0 sesi yatim) | **PASS** |
| 6 | Refresh token yang sudah dicabut | `P1-06` (`tests/auth-phase1.test.js`) | Diuji untuk 4 kondisi: `logout` (`401 SESSION_REVOKED`), `password_reset` (`401 SESSION_REVOKED`), `rotation` (`401 TOKEN_REUSE_DETECTED` + cabut anak), & `expired` (`401 SESSION_EXPIRED`) | **PASS** |
| 7 | Login dengan variasi huruf besar dan kecil pada email | `P1-07` (`tests/auth-phase1.test.js`) | Akun normal & akun legacy DB huruf campuran (`Legacy.Waris@Gmail.COM`) login dengan berbagai kapitalisasi/spasi → `200 OK` dengan email ternormalisasi di response & JWT | **PASS** |
| 8 | Registrasi dengan email duplikat berbeda kapitalisasi | `P1-08` (`tests/auth-phase1.test.js`) | Duplikat terhadap akun aktif (`409 EMAIL_TAKEN`), akun legacy huruf campuran (`409 EMAIL_TAKEN`), & akun `pending_verification` (`409 EMAIL_NOT_VERIFIED`) | **PASS** |
| 9 | Migrasi dijalankan berulang tanpa mengubah status akun pending | `P1-09` (`tests/auth-phase1.test.js`) | Inspeksi SQL aktual (`001_auth_enhancement.sql`, rollback, `schema.sql`) + simulasi 3x eksekusi berturut-turut: Run #1 mem-backfill akun legacy, Run #2 & #3 menjaga akun `pending_verification` & `suspended` tetap utuh | **PASS** |

### 4.3 Eksekusi `npm --prefix warismu run build`
- **Status:** **LULUS (Exit Code 0)**
- Output: `vite v8.3.4`, `58 modules transformed`, selesai dalam `3.18 s` (`dist/assets/index-Dgv0gsIM.js` `317.26 kB` / gzip `92.79 kB`, `dist/assets/index-DBJrpz5a.css` `122.43 kB` / gzip `30.71 kB`).

---

## 5. Temuan yang Belum Selesai (Di Luar Cakupan Fase 1)

Sesuai rencana bertahap pada `docs/audit/AUTHENTICATION_AUDIT.md`, temuan berikut **sengaja belum dikerjakan** pada Fase 1:

- **Critical (`C-01` — Pekerjaan Eksternal Terpisah):** Konfigurasi kredensial provider email nyata (`BREVO_API_KEY` atau `RESEND_API_KEY`) dan verifikasi sender pada `.env.local` serta Vercel Environment Variables.
- **Medium — Fase 2 (Keamanan Backend):**
  - `M-01`: Atomisitas `api/lib/rateLimit.js` (single SQL upsert), logging fallback error DB, dan prioritas header IP `x-vercel-forwarded-for`/`x-real-ip`.
  - `M-02`: Rate limit login berlapis per-IP global & per-email global.
  - `M-03`: Kebijakan invalidasi Access Token JWT (jendela 15 menit pasca logout/reset/suspend).
  - `M-04`: Atomisitas `register` & `resend-verification`, mewajibkan `confirmPassword` di API `register`, & blokir `suspended` di `resend-verification`.
  - `M-05`: Penyelarasan pemeriksaan status akun pada `validate-reset-token`, `forgot-password`, & `reset-password` (termasuk rollback bila `ACCOUNT_NOT_ELIGIBLE`).
- **Medium — Fase 3 (Frontend Auth State, UX, & Route Guard):**
  - `M-07`: `router.beforeEach` (`guestOnly` & `requiresAuth`), listener `warismu:auth-changed` di `ChatPage.vue`, & sinkronisasi lintas-tab via event `storage`.
  - `M-08`: Penghilangan double-refresh & penambahan timeout di `panggilApi()`.
  - `M-09`: Preservasi `sessionStorage('migrasi_chat')` bila migrasi gagal.
  - `M-10`: Render pesan `galatRiwayat` di `ChatPage.vue`.
- **Medium & Low — Fase 4 (Cakupan Uji & Hardening Minor):**
  - `M-06`: Pengujian otomatis JWT kedaluwarsa (`exp < now`), jalur SQL `auth_rate_limits`, & komponen UI Vue.
  - `L-01` s/d `L-07`: Timeout `VerifyEmailPage`/`resend`, scrub token URL hash, seragamkan logout `ChatSidebar`, `expiresIn` dinamis & klaim JWT `iss`/`aud`, `SameSite=Strict`, validasi `EMAIL_FROM_ADDRESS`, dan dev proxy Vite `req.socket`.

---

## 6. Risiko yang Masih Tersisa

1. **Verifikasi pada Engine PostgreSQL Nyata:** Pengujian race condition `P1-03` dan `P1-05` serta uji migrasi `P1-09` dijalankan melalui simulator konkurensi in-memory (dengan barrier paralel, per-tx rollback, dan per-row mutex), bukan terhadap instance PostgreSQL Supabase langsung karena aturan dilarang menyentuh database produksi. Sebelum migrasi `001` terbaru dijalankan di staging/produksi, tetap disarankan uji sekali pada database staging/branch Supabase.
2. **Alur Email Nyata Masih Terblokir (`C-01`):** Selama `BREVO_API_KEY`/`RESEND_API_KEY` belum dikonfigurasi, pendaftaran nyata akan mengembalikan `emailSent: false` dan `forgot-password` / `resend-verification` membalas `503`.
3. **Skenario Multi-Tab Browser Real-Time (`H-02` vs UX):** Dengan rotasi single-use ketat (RFC 9700), jika dua tab browser mengirim `POST /api/auth/refresh` tepat bersamaan, tab kedua ditolak (`401 TOKEN_REUSE_DETECTED`) dan mencabut `family_id` demi keamanan (zero fork, zero orphan session). Hal ini aman secara kriptografis, tetapi pada Fase 3 disarankan menambahkan sinkronisasi lintas-tab (`BroadcastChannel` / `storage` event) di frontend agar tab kedua tidak memicu refresh ganda saat tab pertama sudah melakukannya.
4. **Celah Fase 2–4 Belum Ditutup:** Rate limit DB non-atomik (`M-01`), login tanpa limit per-IP global (`M-02`), jendela 15 menit stateless Access Token (`M-03`), dan isu frontend (`M-07` s/d `M-10`) masih aktif sampai Fase 2–4 dikerjakan.

---

## 7. Konfirmasi Batasan Keamanan & Eksternal

Dikonfirmasi secara eksplisit bahwa selama seluruh proses Fase 1:
- **Database produksi Supabase TIDAK disentuh** (tidak ada koneksi, query, perubahan data, atau eksekusi migrasi ke produksi).
- **Konfigurasi eksternal TIDAK diubah** (`.env.local`, Brevo, Resend, `api/lib/mailer.js`, dan Environment Variables Vercel tidak diubah).
- **Arsitektur autentikasi inti dipertahankan** (JWT HS256, `bcryptjs`, Cookie `HttpOnly`, tidak ada sistem autentikasi kedua).
- **Tidak dilakukan deployment dan tidak dilakukan `git push`.**

# Laporan Fase 6B — Remediasi Keamanan dan Kualitas Kode WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Fase:** Fase 6B — Remediasi Keamanan dan Kualitas Kode (Branch `staging`)
- **Acuan Audit:** `docs/audit/PHASE_6_PRODUCTION_READINESS_AUDIT.md`
- **Tanggal:** 1 Desember 2026
- **Branch Kerja:** `staging` (commit remediasi **`8b6a8b5`** + hardening strict TLS `F6-M03` **`5180e4d`**, di-push ke `origin/staging`)
- **Deployment Preview Terbaru:** **`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`** (`● Ready`, `12s`, dengan Secret `DB_SSL_CA` aktif) — `https://warismu-96sktfk0j-thopanrahman-2111s-projects.vercel.app` (alias stabil `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`)
- **Status Branch `main` & Production:** **100% UTUH / TIDAK DISENTUH** (`main` tetap di `c1a7d12`, 0 perubahan env Vercel Production, 0 akses/migrasi Supabase Production, 0 deployment Production, 0 push ke `main`).
- **Status Akhir Fase 6B:** **`SELESAI (8/8 TEMUAN FASE 6B FIXED & TERVERIFIKASI LIVE PREVIEW STAGING, TERMASUK F6-M03 STRICT TLS PASS; BROWSER CONSOLE CSP DESKTOP/MOBILE F6-M07 MASIH NOT TESTED)`**

---

## 1. Ringkasan Eksekutif

Fase 6B menyelesaikan seluruh target remediasi keamanan dan kualitas kode pada branch `staging` berdasarkan hasil audit Fase 6 (`F6-H01`, `F6-M01`, `F6-M02`, `F6-M03`, `F6-M04`, `F6-M05`, `F6-L01`, dan `F6-L02`) tanpa menyentuh Production maupun mengubah kebijakan **Resend** sebagai satu-satunya email provider serta **mesin Faraid deterministik (`lib/faraidhLokal.js`)** sebagai satu-satunya sumber perhitungan waris.

| ID Temuan | Severity | Topik Remediasi | Status Fase 6B | Bukti Utama |
|---|---|---|---|---|
| **F6-H01** | **HIGH** | Hardening `POST /api/chat` (rate limit DB atomik, batas payload/pesan/riwayat, `maxOutputTokens`) | **FIXED** *(Live Preview Verified)* | `api/chat.js`, `lib/llmRouter.js`, `src/pages/ChatPage.vue`, `R6B-01`, live Preview (`200`, `413`, `400`, `429`) |
| **F6-M01** | **MEDIUM** | Security Headers pada `vercel.json` (CSP, `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`) | **FIXED** *(Live HTTP Header Verified; Browser CSP Console `NOT TESTED`)* | `vercel.json`, `R6B-02`, live `GET /` & `/kalkulator` mengembalikan seluruh 5 header + HSTS |
| **F6-M02** | **MEDIUM** | Header `x-goog-api-key` Gemini, zero `catatanServer` di Production, & redaksi log (termasuk perbaikan pola `re_`) | **FIXED** *(Live Preview & Logs Verified)* | `lib/llmRouter.js`, `api/chat.js`, `lib/mailer.js`, `R6B-03`, live Preview 3 panggilan Gemini sukses + 0 `catatanServer` + 0 API key di respons/logs |
| **F6-M03** | **MEDIUM** | Hardening `lib/db.js` (connection/idle/query timeout, `pool.on('error')`, sanitasi log, strict TLS `rejectUnauthorized: true` + `DB_SSL_CA` Root CA resmi Supabase) | **FIXED (Staging Strict TLS PASS)** *(Live Preview `dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj` Verified; Prod CA dipasang terpisah saat Production Release — lihat `docs/audit/PHASE_6B_TLS_STAGING_REPORT.md`)* | `lib/db.js`, `.gitignore`, commit `5180e4d`, `R6B-04` (`89/89` PASS), Root CA `Supabase Root 2021 CA` match 100%, Secret `DB_SSL_CA` di `Preview (staging)`, live Preview & local `TLSv1.3 authorized: true` PASS |
| **F6-M04** | **MEDIUM** | Validasi, sanitasi whitelist `hasil`, batas ukuran JSONB, pagination, & rate limit DB atomik `/api/riwayat` & `/api/laporan` | **FIXED** *(Live Preview Verified)* | `api/riwayat.js`, `api/laporan.js`, `R6B-05`, live Preview (`401`, `201` hasil ter-sanitasi, pagination `200`, `400`, `413`, IDOR `404`, `10×201 + 429`) |
| **F6-M05** | **MEDIUM** | Penyelarasan deadline hybrid AI `<= 48s` (`<= 50s`), timeout per-provider, & timeout/anti-duplikat `ChatPage.vue` (`52s`) | **FIXED** *(Unit & Live Happy-Path Verified; Forced Upstream Timeout Unit-Only)* | `api/chat.js`, `lib/llmRouter.js`, `src/pages/ChatPage.vue`, `R6B-06`, `TC-01..26`, live Hybrid Gemini deterministik PASS |
| **F6-L01** | **LOW** | Penegakan panjang minimal `JWT_SECRET >= 32` karakter di `konfigurasiKurang()` | **FIXED** *(Kode & Live Staging Verified; Secret Prod `NOT VERIFIED`)* | `lib/auth.js`, `R6B-07`, `L4-04`, live auth Staging berjalan normal dengan secret `>= 32` |
| **F6-L02** | **LOW** | Default `pilihProviderEmail()` ke `'resend'` & pesan HTTP 500 generik tanpa nama env internal | **FIXED** | `lib/mailer.js`, `api/auth/[action].js`, `api/riwayat.js`, `api/laporan.js`, `vite.config.js`, `R6B-07` PASS |

**Hasil Pengujian Akhir:** **89/89 PASS** (`0 fail`, `0 skipped`), `npm run build` **PASS** (`1.99s`), `npm audit --omit=dev` **0 vulnerabilities**, syntax check **15/15 berkas `api/` & `lib/` PASS**, scan bundle `dist/` **0 secret bocor**.

---

## 2. Branch, Commit, dan Deployment Preview

- **Branch Aktif:** `staging` (`tracking origin/staging`)
- **Commit Basis Sebelum Perubahan Fase 6B:** **`423830f`**
- **Commit Remediasi Fase 6B (di-push ke `origin/staging`):**
  - **`8b6a8b5`** — `fix: harden production readiness phase 6b` (`14 files changed, 1545 insertions(+), 129 deletions(-)`; `423830f..8b6a8b5  staging -> staging`)
  - **`5180e4d`** — `fix: harden strict tls ca handling for database pool` (`3 files changed, 92 insertions(+), 7 deletions(-)`; `8b6a8b5..5180e4d  staging -> staging`)
- **Deployment Preview Vercel (`staging`):**
  - **Deployment Awal Fase 6B:** **`dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw`** (`● Ready`, `9s`, `https://warismu-drnt1x3tb-thopanrahman-2111s-projects.vercel.app`)
  - **Deployment Terbaru dengan Strict TLS `DB_SSL_CA` (`F6-M03`):** **`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`** (`● Ready`, `target: preview`, build `12s`, post-build `11s`, tepat **6 Serverless Functions**)
  - **URL Deployment Unik Terbaru:** `https://warismu-96sktfk0j-thopanrahman-2111s-projects.vercel.app`
  - **URL Alias Stabil Staging:** `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`
- **Branch `main`:** Tetap utuh pada commit **`c1a7d12`** (`[origin/main] push 81%`) — tidak disentuh, tidak di-merge, tidak di-push.
- **Laporan Fase 5D & Fase 6:** Tetap utuh tanpa ditimpa/dihapus.

---

## 2B. Ringkasan Hasil Live Preview Verification (`dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw`)

*(Rincian lengkap setiap request, header aktual, dan log runtime tersedia pada dokumen pendamping `docs/audit/PHASE_6B_LIVE_VERIFICATION_REPORT.md`.)*

| Kategori Live Verification | Status Aktual | Bukti Aktual pada `dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw` |
|---|---|---|
| **A. Security Headers (`GET /`, `/kalkulator`)** | **PASS (HTTP Headers)** / **NOT TESTED (Browser Console CSP)** | `200 OK`; seluruh 5 header aktif (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`) + HSTS (`max-age=63072000`). Pemeriksaan 0 CSP violation di browser interaktif menunggu uji manual desktop/mobile. |
| **B. API Chat (`POST /api/chat`)** | **PASS (Live + Unit Fail-Closed)** | Valid Q&A (`200`, Gemini, `dipakaiMock: false`) & Hybrid Faraid (`200`, Gemini, Istri Rp 30jt, Ibu Rp 40jt); body >32 KB → **`413 PAYLOAD_TOO_LARGE`**; pesan >2000 char → **`400 MESSAGE_TOO_LONG`**; peran `system` → **`400 INVALID_HISTORY_ITEM`**; rate limit atomik DB → **`429 RATE_LIMITED`** (`retryAfterSeconds: 793`); `0` `catatanServer` & `0` API key bocor. *(Simulasi DB outage fail-closed `503` terverifikasi di unit test `R6B-01`, tidak dipicu merusak DB Staging).* |
| **C. API Riwayat & Laporan** | **PASS (Live)** | Tanpa auth → **`401`**; `POST /api/riwayat` (`201`) membersihkan field ilegal pada `hasil` (terverifikasi langsung di DB `warismu-staging`); pagination `limit=1&offset=0` & `limit=1&offset=1` → **`200`** (`pagination` akurat); `limit=999` & `offset=-1` → **`400`**; >128 KB → **`413`**; lintas akun User B → **`404`** (anti-IDOR). `POST /api/laporan`: >8 KB → **`413`**, >500 char → **`400`**, UUID salah → **`400`**, rate limit **`10×201` + ke-11 `429 RATE_LIMITED`**. |
| **D. Gemini Live (`x-goog-api-key`)** | **PASS (Live Happy-Path & Logs; Timeout Unit-Only)** | 3 panggilan Gemini live (`gemini-3.5-flash-lite`) sukses di Vercel Runtime Logs via header `x-goog-api-key`; `0` API key pada URL, respons, maupun logs. *(Timeout/fallback paksa teruji di `R6B-06`/`AI-02..06`).* |
| **E. Regression Lengkap (Akun Dummy Staging)** | **PASS (Live)** | `register` (`201`, dummy aman diblokir Opsi B `emailSent: false`), `verify-email` (`200`, reuse `400 TOKEN_ALREADY_USED`), `login` (`200`, `HttpOnly; SameSite=Strict; Secure`), `refresh` (`200` rotasi + AT lama langsung `401`, AT baru `200`), `forgot-password` (`200` anti-enumerasi), `validate-reset-token` (`200`) & `reset-password` (`200`, sesi lama `401`, sandi lama `401`, sandi baru `200`), `logout` (`200`, AT `401` & RT `401 SESSION_REVOKED`), Faraid & Chat AI. |
| **F. TLS CA (`F6-M03`)** | **PASS (Staging — `dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`)** | Root CA resmi `Supabase Root 2021 CA` (`prod-ca-2021.crt`) cocok 100% SHA-256 fingerprint, dipasang sebagai Secret `DB_SSL_CA` pada `Preview (staging)`, di-redeploy ke `dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj` (`5180e4d`), lulus uji strict TLS lokal (`TLSv1.3`, `tlsAuthorized: true`, `SELECT 1`) & seluruh endpoint DB live Preview (`register`, `verify-email`, `login`, `riwayat`, `chat`, `logout`) dengan 0 error TLS di runtime logs. Lihat `docs/audit/PHASE_6B_TLS_STAGING_REPORT.md`. |
| **G. Runtime Logs & Kebersihan DB** | **PASS** | Runtime log `dpl_8pXpaBu4F5AmjP5iX2QnpSbyzBKw`: 3 info sukses Gemini, 2 expected `[Mailer Recipient Blocked]` untuk akun dummy, `0` unhandled error, `0` secret leak. DB `warismu-staging`: `0` dummy user tersisa, akun `thopanrahman@gmail.com` tetap `active` & utuh. |

---

## 3. Baseline Sebelum Perubahan (Tahap 0)

| Pemeriksaan Baseline | Hasil Aktual Sebelum Edit |
|---|---|
| `git status --short --branch` | `## staging...origin/staging` (0 file kode berubah; hanya 2 laporan audit untracked) |
| `npm --prefix warismu test` | **82/82 PASS**, `0 fail`, `0 skipped` (`6328.50 ms`) |
| `npm --prefix warismu run build` | **PASS** (`vite v8.3.4`, `60 modules transformed`, `1.92 s`) |
| Verifikasi 8 temuan target di kode aktual | Seluruh 8 temuan (`F6-H01`, `F6-M01`–`F6-M05`, `F6-L01`, `F6-L02`) terkonfirmasi **`OPEN`** (0 `ALREADY FIXED`) |

---

## 4. Temuan yang Diverifikasi Sebelum Remediasi

1. **F6-H01 (`OPEN`):** `api/chat.js:322-330` belum memiliki rate limiter, batas ukuran body, batas panjang pesan, maupun validasi peran/struktur riwayat; `lib/llmRouter.js:313` belum menyetel `maxOutputTokens` pada Gemini.
2. **F6-M01 (`OPEN`):** `vercel.json:6-13` hanya menyetel `Referrer-Policy: no-referrer` tanpa CSP, `X-Content-Type-Options`, `X-Frame-Options`, atau `Permissions-Policy`.
3. **F6-M02 (`OPEN`):** `lib/llmRouter.js:305` mengirim `GEMINI_API_KEY` lewat `?key=` query string, mencetak 300 karakter raw response body ke `console.error`, dan `api/chat.js` mengembalikan `catatanServer` berisi error mentah ke klien publik. *(Bonus temuan saat pengujian `R6B-03`: regex redaksi lama memakai `re-` alih-alih `re_` sehingga kunci Resend tidak terredaksi — ikut diperbaiki pada `lib/llmRouter.js` & `lib/mailer.js`).*
4. **F6-M03 (`OPEN`):** `lib/db.js:14-19` belum mengatur `connectionTimeoutMillis`, `idleTimeoutMillis`, `query_timeout`, `allowExitOnIdle`, maupun listener `pool.on('error')`, serta memakai `ssl: { rejectUnauthorized: false }`.
5. **F6-M04 (`OPEN`):** `api/riwayat.js` & `api/laporan.js` belum memiliki rate limiter, batas ukuran body/JSONB, validasi pagination, maupun sanitasi whitelist objek `hasil` (`api/riwayat.js:37`).
6. **F6-M05 (`OPEN`):** `lib/llmRouter.js:85` memakai pagu `60s` per panggilan (hybrid 2x = `120s > maxDuration: 60s`) dan `ChatPage.vue:258` tidak memiliki `AbortController` timeout maupun pengunci request ganda.
7. **F6-L01 (`OPEN`):** `lib/auth.js:232-234` (`konfigurasiKurang()`) belum menegakkan `apakahJwtSecretKuat()` (`>= 32` karakter).
8. **F6-L02 (`OPEN`):** `lib/mailer.js:121` masih default `'brevo'` saat `EMAIL_PROVIDER` kosong; pesan 500 pada `api/auth/[action].js`, `api/riwayat.js`, dan `api/laporan.js` mencantumkan `(DATABASE_URL / JWT_SECRET)`.

---

## 5. Implementasi Setiap Temuan

### 5.1 F6-H01 — Hardening `POST /api/chat` (`FIXED`)
- **Rate Limiting Atomik DB (`api/chat.js`):** Menggunakan `cekRateLimit()` dari `lib/rateLimit.js` dengan `tanya` (`lib/db.js`) — **tanpa in-memory fallback di lingkungan produksi/Vercel**:
  - `chat:ip:<ip>`: maks **20 permintaan / 15 menit**.
  - Bila pengguna terautentikasi (`penggunaDariPermintaan(req)`): tambahan `chat:user:<user_id>` maks **30 permintaan / 15 menit**.
  - Melebihi batas → HTTP **`429 RATE_LIMITED`** (`retryAfterSeconds`); kegagalan DB → fail-closed HTTP **`503 RATE_LIMIT_UNAVAILABLE`**.
- **Validasi Ukuran & Struktur Input (`api/chat.js`):**
  - Body wajib objek plain, ukuran serialisasi maksimal **32 KB** (`MAKS_UKURAN_BODY_CHAT_BYTE` → HTTP **`413 PAYLOAD_TOO_LARGE`**).
  - `pesan` wajib string non-kosong maksimal **2.000 karakter** (`400 MESSAGE_TOO_LONG`).
  - `riwayat` wajib array (maks **20** item diterima, diambil **10** terakhir ke LLM), tiap item divalidasi objek dengan peran valid (`user`, `bot`, `assistant`), `teks` bertipe string (`<= 8.000` karakter input, dipotong `<= 1.500` karakter ke LLM).
- **Pembatasan Output Gemini (`lib/llmRouter.js`):** Menambahkan `maxOutputTokens` (`GEMINI_MAX_OUTPUT_TOKENS`, default **`2048`**, maks `4096`) pada `generationConfig` Gemini dan pemotongan defensif pada `susunPercakapan()`.
- **Kompatibilitas Frontend (`src/pages/ChatPage.vue`):** `maxlength="2000"`, `ringkasRiwayat()` mengirim teks terpotong (`<= 1500`) & flag boolean `hasil` (bukan objek JSON besar), mengirim header `Authorization` bila login, dan menampilkan pesan ramah untuk HTTP `429`/`400`/`413`/`503`.

### 5.2 F6-M01 — Security Headers (`FIXED`)
- Menambahkan 5 header keamanan global pada `vercel.json` (`source: "/(.*)"`):
  - `Content-Security-Policy`: `"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
- Selaras penuh dengan Vite ES module build (tanpa `unsafe-eval`), Vue dynamic `:style` (`'unsafe-inline'` khusus `style-src`), Font Awesome lokal, dan Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`).

### 5.3 F6-M02 — Gemini API Security & Error/Log Redaction (`FIXED`)
- **Autentikasi Header Resmi (`lib/llmRouter.js`):** Menghapus `alamat.searchParams.set('key', kunci)`, memaksa `alamat.searchParams.delete('key')`, dan memindahkan kunci ke header **`x-goog-api-key: kunci`**.
- **Redaksi Log (`lib/llmRouter.js`, `lib/mailer.js`):** Menambahkan `sanitasiTeksLogLlm()` (meredaksi `Bearer`, `x-goog-api-key`, `?key=`, `AIzaSy...`, `re_...`, `xkeysib-...`, `sk-...`, `nvapi-...`, `postgresql://...`, dan 64-hex token) serta memperbaiki pola `re_` di `lib/mailer.js:45`. Error HTTP upstream tidak lagi mencetak raw body (`badan.slice(0, 300)`), melainkan hanya `{ provider, model, status }`.
- **Penghapusan Error Disclosure (`api/chat.js`, `lib/llmRouter.js`):** Pada lingkungan Production/Vercel (`apakahModeProduksiLlm()`), field `catatanServer` **tidak pernah disertakan** dalam respons publik (baik pada `mockResponse`, `mockQnAResponse`, `responsMockFaraid`, `penjelasanMock`, maupun `catch`).

### 5.4 F6-M03 — Database Connection Hardening & Strict TLS (`FIXED — Staging PASS`)
- **Implementasi pada `lib/db.js` (`8b6a8b5` + `5180e4d`):**
  - `buatOpsiPool()`: `max: 5` (clamped `1..10`), `connectionTimeoutMillis: 10_000`, `idleTimeoutMillis: 20_000`, `query_timeout: 15_000`, `allowExitOnIdle: true` (semua dapat disetel aman via env `DB_*`).
  - `pool.on('error', ...)` terpasang untuk mencegah crash proses akibat putusnya koneksi idle, dengan `sanitasiPesanDb()` agar `DATABASE_URL`/password tidak pernah tercetak.
  - Penanganan error koneksi pada `tanya()` & `dalamTransaksi()`, plus `tutupPool()`.
  - `konfigurasiSslDb()`, `normalisasiPemCa()`, & `bersihkanParamSslUrl()`: menegakkan verifikasi sertifikat TLS ketat (`rejectUnauthorized: true` + `ca`) melalui env **`DB_SSL_CA`** (PEM multiline, `\n` ter-escape, kutipan, maupun Base64 PEM; **fail-closed** bila korup), menghapus parameter `sslmode`/`ssl` di URL agar `pg` v8 tidak menimpa `ssl.ca`, serta menambahkan `*.crt`/`*.cer` ke `.gitignore`.
- **Hasil Verifikasi Strict TLS Staging (`docs/audit/PHASE_6B_TLS_STAGING_REPORT.md`):**
  - Root CA resmi Supabase (`prod-ca-2021.crt`) dari Supabase Dashboard `warismu-staging` tervalidasi 100% cocok dengan `CN=Supabase Root 2021 CA` (SHA-256 fingerprint `80:70:25:AD:...`, berlaku hingga `Apr 26 2031 GMT`).
  - Uji lokal strict TLS via `lib/db.js` pada `warismu-staging:6543`: **`PASS`** (`TLSv1.3`, `tlsAuthorized: true`, `tlsAuthorizationError: null`, `SELECT 1` & transaksi sukses untuk PEM multiline/`\n`/Base64; uji negatif tanpa CA gagal `SELF_SIGNED_CERT_IN_CHAIN` dan CA korup langsung fail-closed).
  - Secret **`DB_SSL_CA`** dipasang eksklusif pada Vercel **`Preview (staging)`** dan di-redeploy ke **`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`** (`https://warismu-96sktfk0j-thopanrahman-2111s-projects.vercel.app`); seluruh endpoint DB live (`register`, `verify-email`, `login`, `POST/GET/DELETE /api/riwayat`, `POST /api/chat`, `logout`) lulus dengan **0 error TLS** di Vercel Runtime Logs.

### 5.5 F6-M04 — Hardening `api/riwayat.js` & `api/laporan.js` (`FIXED`)
- **`api/riwayat.js`:**
  - Rate limiting atomik DB per `user_id` (`riwayat:read` 60/15m, `riwayat:write` 60/15m, `riwayat:delete` 10/15m) dengan `429` & fail-closed `503`.
  - Validasi ketat pagination query `limit` (`1..50`) & `offset` (`0..1000`), menolak nilai non-integer/negatif/berlebih (`400`), mengembalikan `{ daftar, pagination: { limit, offset, count } }`.
  - `bersihkanHasil()` melakukan whitelist properti (`judul <= 160`, `bagian[] <= 30` item `{ nama, porsi, nominal }`, `catatan <= 1500`), membatasi raw body `<= 256 KB` & `data_json <= 128 KB` (`413 PAYLOAD_TOO_LARGE`), serta memvalidasi `pesan` array `<= 200` (`400`).
  - Seluruh query tetap terikat pada `user_id = pengguna.id` dari `verifikasiSesiAktif()`.
- **`api/laporan.js`:**
  - Rate limiting atomik DB per `user_id` (`10/15m`) & per IP (`20/15m`) dengan `429` & fail-closed `503`.
  - Validasi body objek `<= 8 KB` (`413`), `alasan` bertipe string `<= 500` karakter (`400`), dan `consultationId` opsional berformat UUID valid (`400`).
  - Seluruh insert terikat pada `user_id = pengguna.id` dengan logging error tersanitasi.

### 5.6 F6-M05 — Penyelarasan Timeout Hybrid AI (`FIXED`)
- **Backend (`api/chat.js` & `lib/llmRouter.js`):**
  - Pagu deadline tunggal per request `/api/chat`: `BATAS_DEADLINE_CHAT_MS = 48_000` ms (dibatasi keras `<= 50_000` ms, selalu di bawah `maxDuration: 60s` Vercel).
  - Timeout per penyedia dirampingkan: default `12s`, DeepSeek `18s`, NVIDIA fail-fast `10s`, pagu total router `45s` (maks `50s`).
  - Hybrid Step 1 (`ekstrakData`) mendapat maks `min(25s, sisaWaktu())`; Step 2 (`hitungFaraid` deterministik `lib/faraidhLokal.js`) **100% utuh**; Step 3 (`jelaskanHasil`) mendapat maks `min(22s, sisaWaktu())` dan otomatis dilewati ke `narasiFallback()` jika sisa waktu `< 3s` (angka perhitungan faraid deterministik tetap dikembalikan akurat).
  - Loop router memeriksa `bolehLanjut()` sebelum setiap grup/penyedia sehingga fallback tidak pernah melampaui deadline.
- **Frontend (`src/pages/ChatPage.vue`):**
  - Timeout `AbortController` **`52_000` ms** (`BATAS_WAKTU_CHAT_MS`) dengan pesan timeout jelas (`PESAN_TIMEOUT_CHAT`), dibatalkan otomatis saat `onUnmounted()`.
  - Pengunci request ganda `kendaliChatAktif` + `sedangMengetik.value` mencegah klik berulang memicu request paralel tak terkendali.

### 5.7 F6-L01 & F6-L02 — Hygiene Auth & Mailer (`FIXED`)
- **`F6-L01` (`lib/auth.js:231-236`):** `konfigurasiKurang()` kini menegakkan `!apakahJwtSecretKuat(process.env.JWT_SECRET)` (`>= 32` karakter) bersama `!process.env.DATABASE_URL`.
- **`F6-L02` (`lib/mailer.js`, `api/auth/[action].js`, `api/riwayat.js`, `api/laporan.js`, `vite.config.js`):**
  - Default `pilihProviderEmail()` diubah dari `'brevo'` menjadi **`'resend'`** (selaras kebijakan Resend sebagai satu-satunya email provider WarisMu; dukungan eksplicit `EMAIL_PROVIDER=brevo` pada test lama tetap utuh tanpa regresi).
  - Pesan error HTTP 500 konfigurasi diseragamkan menjadi `'Konfigurasi layanan server belum lengkap.'` tanpa mencantumkan `(DATABASE_URL / JWT_SECRET)`.

---

## 6. File yang Diubah & Ditambahkan

| No | File | Jenis | Ringkasan Perubahan |
|---:|---|---|---|
| 1 | `api/chat.js` | Diubah | Rate limiter DB atomik (`F6-H01`), validasi payload 32 KB/pesan/riwayat, deadline hybrid `<= 48s` (`F6-M05`), sembunyikan `catatanServer` di Prod & redaksi log (`F6-M02`). |
| 2 | `api/riwayat.js` | Diubah | Rate limiter DB atomik, `bersihkanHasil()` whitelist, batas payload/JSONB 128 KB, validasi pagination `limit`/`offset` (`F6-M04`), pesan 500 generik (`F6-L02`). |
| 3 | `api/laporan.js` | Diubah | Rate limiter DB atomik (user & IP), validasi body 8 KB/`alasan`/UUID (`F6-M04`), pesan 500 generik (`F6-L02`). |
| 4 | `api/auth/[action].js` | Diubah | Pesan HTTP 500 konfigurasi generik tanpa nama env internal (`F6-L02`). |
| 5 | `lib/db.js` | Diubah | Pool/query/idle timeouts, `allowExitOnIdle`, `pool.on('error')`, `konfigurasiSslDb()` (`DB_SSL_CA`), `sanitasiPesanDb()`, & `tutupPool()` (`F6-M03`). |
| 6 | `lib/llmRouter.js` | Diubah | Header `x-goog-api-key` (`F6-M02`), `maxOutputTokens` Gemini (`F6-H01`), `sanitasiTeksLogLlm()` & hapus raw body log, pagu timeout terpadu `<= 50s` (`F6-M05`), hapus `catatanServer` di Prod. |
| 7 | `lib/auth.js` | Diubah | Penegakan `apakahJwtSecretKuat()` (`>= 32` karakter) pada `konfigurasiKurang()` (`F6-L01`). |
| 8 | `lib/mailer.js` | Diubah | Default `pilihProviderEmail()` ke `'resend'` (`F6-L02`) & perbaikan regex redaksi `re_` pada `sanitasiPesanLog()`. |
| 9 | `src/pages/ChatPage.vue` | Diubah | `AbortController` timeout 52s, pengunci `kendaliChatAktif`, `maxlength="2000"`, penanganan 429/400/413/503/timeout, & ringkas riwayat aman (`F6-H01`, `F6-M05`). |
| 10 | `vercel.json` | Diubah | Tambah `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Permissions-Policy` bersama `Referrer-Policy` (`F6-M01`). |
| 11 | `vite.config.js` | Diubah | Selaraskan default log startup dev `EMAIL_PROVIDER || 'resend'` (`F6-L02`). |
| 12 | `tests/ai-chat.test.js` | Diubah | Wiring mock `cekRateLimit` pada `AI-05` & `AI-06` tanpa mengubah satu pun assertion/expected result. |
| 13 | `tests/auth.test.js` | Diubah | Tambah sentinel `auth_rate_limits` pada mock `WB-AUTH-08` tanpa mengubah satu pun assertion/expected result. |
| 14 | `tests/remediation-phase6b.test.js` | **Ditambahkan** | 7 suite pengujian baru (`R6B-01` s.d. `R6B-07`) untuk seluruh item Fase 6B. |
| 15 | `docs/audit/PHASE_6B_REMEDIATION_REPORT.md` | **Ditambahkan** | Laporan remediasi Fase 6B ini. |

*(Verifikasi: 0 perubahan pada `.env*`, `db/`, `lib/faraidhLokal.js`, maupun `package.json`.)*

---

## 7. Hasil Pengujian Wajib

| No | Pemeriksaan | Hasil | Detail Bukti Aktual |
|---:|---|---|---|
| 1 | `npm --prefix warismu test` | **PASS (89/89)** | `tests 89, pass 89, fail 0, cancelled 0, skipped 0` (`4896.43 ms`, exit code `0`). |
| 2 | Regression Autentikasi (`auth`, `auth-phase1`, `auth-phase2`, `auth-phase4`, `forgot-password`) | **PASS** | Seluruh skenario H-01..H-04, M-01..M-10, L-01..L-07, & FP-01..FP-15 lulus tanpa regresi. |
| 3 | Regression Resend (`email-phase3`, `staging-readiness` `S5B-03`, `S5D-01`, `S5D-02`) | **PASS** | Guard Production/Preview Resend utuh 100% + default `pilihProviderEmail()` = `'resend'` (`R6B-07`). |
| 4 | Regression Kalkulasi Faraid (`faraid.golden.test.js`) | **PASS (26/26)** | `TC-01` s.d. `TC-26` deterministik `lib/faraidhLokal.js` lulus 100%. |
| 5 | Regression Gemini/Chat (`ai-chat.test.js` + `R6B-01`, `R6B-03`, `R6B-06`) | **PASS** | `AI-01..06` + rate limit, payload cap, `x-goog-api-key`, `maxOutputTokens`, deadline `<= 50s`, & zero `catatanServer` di Prod. |
| 6 | Regression Riwayat & Laporan (`WB-AUTH-08`, `P2-04`, `R6B-05`) | **PASS** | Validasi payload/pagination, sanitasi `hasil`, rate limit 429/503, & isolasi `user_id` lulus. |
| 7 | Syntax check seluruh `api/*.js`, `api/auth/*.js`, & `lib/*.js` (`node --check`) | **PASS (15/15)** | 6 endpoint + 9 helper lulus `node --check` tanpa galat sintaks (`SYNTAX_OK (15 files)`). |
| 8 | Uji Koneksi Read-Only `lib/db.js` pada Supabase Staging Pooler (`warismu-staging:6543`) | **PASS** | `SELECT 1` & `dalamTransaksi` sukses (`ok: true`, `role: postgres`, `max: 5`, `query_timeout: 15000`); pengujian strict TLS tanpa CA mengonfirmasi `SELF_SIGNED_CERT_IN_CHAIN`. |
| 9 | Pemindaian Bundle Produksi `dist/` terhadap Kebocoran Secret | **PASS (0 match)** | 0 kemunculan env secret, API key, `x-goog-api-key`, maupun connection string di `dist/assets/*.js` & `dist/index.html`. |

---

## 8. Hasil Build Produksi

- **Perintah:** `npm --prefix warismu run build`
- **Status:** **`PASS`** (`exit code 0`, `vite v8.3.4`, `60 modules transformed`, waktu **`1.99 s`**)
- **Artefak Utama:** `dist/index.html` (`1.37 kB`), `dist/assets/index-BXqGb59m.css` (`122.53 kB` / gzip `30.72 kB`), `dist/assets/index-D99L5-ec.js` (`324.05 kB` / gzip `94.98 kB`).

---

## 9. Hasil `npm audit --omit=dev`

- **Perintah:** `npm --prefix warismu audit --omit=dev --json`
- **Status:** **`PASS` (`0 vulnerabilities` dari 56 production dependencies)** — `critical: 0, high: 0, moderate: 0, low: 0, info: 0`.
- *(Catatan: 1 kerentanan `moderate` build-time pada devDependency `postcss-selector-parser < 6.1.5` tetap tercatat sebagai `F6-L05` di backlog non-P0).*

---

## 10. Temuan yang Berhasil Ditutup (`FIXED`)

- **`F6-H01`** — Hardening `POST /api/chat` (`FIXED`)
- **`F6-M01`** — Security headers di `vercel.json` (`FIXED` pada HTTP live; uji DevTools Console CSP masuk lingkup `F6-M07`)
- **`F6-M02`** — Gemini header `x-goog-api-key`, zero `catatanServer` di Production, & log redaction (`FIXED`)
- **`F6-M03`** — Database connection hardening & Strict TLS (`rejectUnauthorized: true` + `DB_SSL_CA` Root CA resmi Supabase) pada Staging (`FIXED — Staging PASS` di `dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`; `DB_SSL_CA` Production dipasang terpisah saat Production Release)
- **`F6-M04`** — Validasi, sanitasi `hasil`, batas ukuran, pagination, & rate limiting `/api/riwayat` + `/api/laporan` (`FIXED`)
- **`F6-M05`** — Penyelarasan timeout hybrid AI `<= 48s` (`<= 50s`) + `ChatPage.vue` `52s` & anti-duplikat (`FIXED`)
- **`F6-L01`** — Penegakan `JWT_SECRET >= 32` karakter pada `konfigurasiKurang()` (`FIXED`)
- **`F6-L02`** — Default `EMAIL_PROVIDER` ke `'resend'` & pesan HTTP 500 tanpa nama env internal (`FIXED`)

---

## 11. Temuan yang Masih Terbuka (`OPEN` / Di Luar Lingkup Fase 6B)

| ID | Status | Keterangan |
|---|---|---|
| **F6-H02** | **`OPEN` *(Dikecualikan Fase 6B)*** | Pemisahan scope `Preview, Production` → `Production` & konversi ke tipe `Secret` pada `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY` di Vercel Production (termasuk pemasangan `DB_SSL_CA` Production saat Production Release). |
| **F6-H03** | **`NOT VERIFIED` *(Dikecualikan Fase 6B)*** | Verifikasi DNS domain kustom (SPF/DKIM/DMARC) di Resend & pengecekan `EMAIL_FROM_ADDRESS`/`APP_BASE_URL` Production. |
| **F6-H04** | **`NOT VERIFIED` *(Dikecualikan Fase 6B)*** | Audit read-only, backup, & migrasi `001`/`002` + verifikasi RLS 8/8 tabel pada Supabase Production. |
| **F6-M06** | **`OPEN` *(Dikecualikan Fase 6B)*** | Penjadwalan `bersihkan_data_kedaluwarsa()`, verifikasi backup/restore, monitoring/alerting, & runbook rollback/insiden Production. |
| **F6-M07** | **`OPEN` (`NOT TESTED`)** | Pengujian browser interaktif desktop, mobile, DevTools Console (termasuk verifikasi 0 CSP violation), refresh `F5`, & multi-tab sync pada Preview Staging. |
| **F6-L03, F6-L04, F6-L05** | **`OPEN` *(Backlog P2)*** | Masking email/IP pada log error `rateLimit.js`, halaman Kebijakan Privasi & fitur hapus akun, `AND expires_at >= now()` di `UPDATE` reset password, `npm audit fix` devDep, `"engines"` di `package.json`, & sinkronisasi `README.md`. |

---

## 12. Risiko & Item yang Belum Dapat Diverifikasi

1. **Verifikasi CSP & Console Browser Interaktif Desktop/Mobile (`F6-M07`):** Header CSP sudah terverifikasi aktif secara live melalui HTTP (`GET /`, `GET /kalkulator`), namun pemeriksaan **0 CSP violation pada DevTools Console** di browser desktop & mobile nyata tetap **`NOT TESTED`** (karena Preview dilindungi Vercel SSO).
2. **Simulasi Kegagalan DB Rate Limiter (`503`) & Paksa Timeout Upstream Gemini pada Live Preview:** Keduanya telah teruji deterministik pada automated tests (`R6B-01`, `R6B-06`, `AI-02..06`), namun tidak disimulasikan dengan memutus database Staging atau API Google secara sengaja.
3. **Strict TLS CA Supabase Production (Pra-Release Production):** Strict TLS pada Staging (`F6-M03`) telah **`PASS`** di `dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj` (`docs/audit/PHASE_6B_TLS_STAGING_REPORT.md`). Saat fase Production Release nanti, ulangi pemasangan Secret **`DB_SSL_CA`** secara terpisah pada Vercel **`Production`** menggunakan Root CA resmi proyek Supabase Production.
4. **Seluruh Kondisi Aktual Lingkungan Production (`F6-H02`, `F6-H03`, `F6-H04`, `F6-M06`):** Tetap `NOT VERIFIED` sesuai batasan keamanan mutlak.

---

## 13. Rekomendasi Pekerjaan Berikutnya

1. **Tutup Uji Browser Interaktif Desktop & Mobile Preview (`F6-M07`):** Buka `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app` di browser desktop & mobile (setelah login SSO Vercel) untuk memverifikasi **0 CSP/console error**, navigasi SPA, Kalkulator UI, Chat UI, refresh `F5` cookie `SameSite=Strict`, dan logout lintas-tab — lalu finalisasi status Fase 5D menjadi `READY`.
2. **Eksekusi Prasyarat Operasional Production Sebelum Release (Fase 7):**
   - `F6-H02` & TLS Production: Pisahkan scope `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY` Production menjadi `Production` saja + tipe `Secret`, pisahkan `GEMINI_API_KEY` Staging, serta pasang Secret `DB_SSL_CA` Production menggunakan Root CA resmi Supabase Production.
   - `F6-H03`: Verifikasi domain kustom (SPF/DKIM/DMARC) di Resend & pastikan `EMAIL_FROM_ADDRESS` / `APP_BASE_URL` Production valid.
   - `F6-H04`: Backup Supabase Production, audit read-only skema/duplikat email legacy, terapkan migrasi `001` & `002`, verifikasi 8/8 tabel RLS aktif.
   - `F6-M06`: Jadwalkan `bersihkan_data_kedaluwarsa()`, verifikasi backup/restore, aktifkan monitoring/alerting, & dokumentasikan runbook rollback sebelum merge terkontrol `staging` → `main`.

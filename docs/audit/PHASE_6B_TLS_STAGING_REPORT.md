# Laporan Fase 6B — Penyelesaian Strict TLS Supabase Staging (`F6-M03`)

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Temuan Target:** **`F6-M03`** — Database Connection Hardening & Strict TLS (`rejectUnauthorized: true` + Root CA Resmi Supabase)
- **Tanggal:** 1 Desember 2026
- **Branch Kerja:** `staging`
  - Commit Fase 6B sebelumnya: **`8b6a8b5`** (`fix: harden production readiness phase 6b`)
  - Commit Hardening Strict TLS `F6-M03`: **`5180e4d`** (`fix: harden strict tls ca handling for database pool`, di-push ke `origin/staging` dari `8b6a8b5..5180e4d`)
- **Database Target:** Supabase Staging **`warismu-staging`** (Transaction Pooler port **`6543`**, host `*.pooler.supabase.com`)
- **Deployment Preview Aktif (`DB_SSL_CA` Terpasang):**
  - **Deployment ID:** **`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`** (`● Ready`, `target: preview`, `branch: staging`, build `12s`, post-build `11s`, tepat 6 Serverless Functions)
  - **URL Unik:** `https://warismu-96sktfk0j-thopanrahman-2111s-projects.vercel.app`
  - **Alias Stabil Staging:** `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`
- **Status Branch `main` & Production:** **100% UTUH / TIDAK DISENTUH** (`main` tetap di **`c1a7d12 [origin/main]`**, 0 akses/perubahan Supabase Production, 0 perubahan env Vercel Production, 0 deployment Production)
- **Status Akhir `F6-M03` (Staging):** **`PASS`** *(Seluruh kriteria kelulusan Tahap A–G terpenuhi dan terverifikasi secara lokal maupun live pada Vercel Preview `staging`; untuk fase Production Release mendatang, `DB_SSL_CA` tetap wajib dipasang secara terpisah dengan Root CA resmi proyek Supabase Production).*

---

## 1. Kondisi Awal `F6-M03`

1. Pada commit **`8b6a8b5`**, `lib/db.js` telah memiliki `connectionTimeoutMillis` (10s), `idleTimeoutMillis` (20s), `query_timeout` (15s), `allowExitOnIdle: true`, listener `pool.on('error')`, sanitasi log `sanitasiPesanDb()`, serta dukungan env `DB_SSL_CA`.
2. Pengujian empiris sebelumnya terhadap Supabase Staging Transaction Pooler (`warismu-staging`, port `6543`) dengan `DB_SSL_REJECT_UNAUTHORIZED=true` **tanpa `DB_SSL_CA`** menghasilkan galat **`SELF_SIGNED_CERT_IN_CHAIN`** karena rantai sertifikat pooler Supabase berakar pada CA internal Supabase (`Supabase Root 2021 CA`), bukan CA publik bawaan Node.js/OS.
3. Pemeriksaan metadata environment Vercel (`npx vercel env ls`) sebelum Tahap C mengonfirmasi bahwa `DB_SSL_CA` **belum terpasang** pada target `Preview` branch `staging`.
4. Strict TLS sebelumnya belum aktif di Preview sehingga `F6-M03` berstatus `PARTIAL`.

---

## 2. Audit Tahap A & Perbaikan Minimal Kode (`5180e4d`)

Audit terhadap `lib/db.js`, dependensi `pg` v8.23.1 (`node_modules/pg/lib/connection-parameters.js:59-61`), dan `.gitignore` menemukan 3 hal penting yang diperbaiki secara minimal sebelum pemasangan `DB_SSL_CA`:

| No | Temuan Audit Tahap A | Perbaikan Minimal |
|---:|---|---|
| 1 | **`pg` v8.23.1 menimpa `options.ssl` dari query URL:** `Object.assign({}, config, parse(config.connectionString))` dapat menimpa `{ rejectUnauthorized: true, ca }` bila URL memuat `?sslmode=...` / `?ssl=...`. | Menambahkan **`bersihkanParamSslUrl(url)`** pada `lib/db.js` yang membersihkan parameter `sslmode`, `ssl`, `sslrootcert`, `sslcert`, `sslkey` saat `ssl.rejectUnauthorized === true` sambil mempertahankan `pgbouncer=true`. |
| 2 | **Normalisasi & validasi fail-closed `DB_SSL_CA`:** Parser lama hanya melakukan `replace(/\\n/g, '\n')` tanpa menangani kutipan luar, CRLF, Base64 PEM, dan tanpa validasi blok X.509 PEM. | Menambahkan **`normalisasiPemCa()`** pada `lib/db.js` yang mendukung PEM multiline asli, PEM 1 baris (`\n` ter-escape), PEM dalam tanda kutip, maupun Base64-encoded PEM, serta **fail-closed** (`throw new Error('DB_SSL_CA tidak valid: wajib berisi sertifikat X.509 berformat PEM.')`) bila korup. |
| 3 | **Proteksi `.gitignore` untuk file sertifikat:** `.gitignore` sebelumnya hanya mengabaikan `*.pem`. | Menambahkan **`*.crt`** dan **`*.cer`** pada `.gitignore` (baris 22–23), diverifikasi aktif melalui `git check-ignore -v` dan `git status`. |

---

## 3. Sumber Resmi Root CA & Hasil Validasi Sertifikat (Tahap B)

- **Sumber Resmi:** Diunduh langsung oleh pemilik akun dari **Supabase Dashboard** proyek **`warismu-staging`** → **Project Settings** → **Database** → **SSL Configuration** → **Download certificate** (mengacu pada dokumentasi resmi `supabase.com/docs/guides/platform/ssl-enforcement` dan `supabase.com/docs/guides/database/connecting-to-postgres`).
- **Lokasi File Lokal (Terproteksi `.gitignore` `*.crt`, Tidak Masuk Git):** `warismu/prod-ca-2021.crt` (`1.367` byte, tepat `1` blok PEM X.509).

### 3.1 Validasi Kriptografis X.509 (`crypto.X509Certificate`) vs Rantai Server Live (`warismu-staging:6543`)

| Atribut Sertifikat | File Resmi Unduhan (`prod-ca-2021.crt`) | Root pada Rantai Server Live `warismu-staging:6543` (`TLSv1.3`) | Hasil Pencocokan |
|---|---|---|---|
| **Subject** | `C=US, ST=Delware, L=New Castle, O=Supabase Inc, CN=Supabase Root 2021 CA` | `C=US, ST=Delware, L=New Castle, O=Supabase Inc, CN=Supabase Root 2021 CA` | **MATCH 100%** |
| **Issuer** | `C=US, ST=Delware, L=New Castle, O=Supabase Inc, CN=Supabase Root 2021 CA` | `C=US, ST=Delware, L=New Castle, O=Supabase Inc, CN=Supabase Root 2021 CA` | **MATCH 100%** |
| **Serial Number** | `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6` | `6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6` | **MATCH 100%** |
| **SHA-256 Fingerprint** | `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA` | `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA` | **MATCH 100%** |
| **Masa Berlaku** | `Apr 28 10:56:53 2021 GMT` – `Apr 26 10:56:53 2031 GMT` | `Apr 28 10:56:53 2021 GMT` – `Apr 26 10:56:53 2031 GMT` | **VALID (`withinValidityWindow: true`)** |
| **Ekstensi CA & Tanda Tangan** | `isCa: true`, `selfSigned: true` (`verify(publicKey) === true`) | Root dari `Supabase Intermediate 2021 CA` → Leaf `*.pooler.supabase.com` | **VALID** |

---

## 4. Status Konfigurasi `DB_SSL_CA` di Vercel Preview & Redeploy (Tahap C–D)

1. **Commit & Push ke `origin/staging`:**
   - Commit **`5180e4d`** (`fix: harden strict tls ca handling for database pool`, `3 files changed, 92 insertions(+), 7 deletions(-)`) di-push eksklusif ke `origin/staging` (`8b6a8b5..5180e4d`). File `prod-ca-2021.crt` terabaikan penuh oleh `.gitignore` dan tidak pernah masuk staging area maupun commit Git.
2. **Pemasangan Secret `DB_SSL_CA`:**
   - Ditambahkan melalui `vercel env add DB_SSL_CA --environment preview --git-branch staging --sensitive --yes` pada proyek **`thopanrahman-2111s-projects/warismu`**.
   - Verifikasi metadata `npx vercel env ls --cwd warismu`:
     - **`DB_SSL_CA` | `Hidden` | `Secret` | `Preview (staging)`** — terkonfirmasi **HANYA pada `Preview (staging)`** dan **TIDAK ADA pada `Production`**.
     - Nilai PEM tidak pernah dicetak ke terminal maupun laporan.
3. **Redeploy Preview (`staging`):**
   - Dilakukan `vercel redeploy warismu-g4iczu6v6-thopanrahman-2111s-projects.vercel.app --environment preview` agar deployment baru mengambil commit **`5180e4d`** sekaligus Secret **`DB_SSL_CA`**.
   - **Deployment ID Baru:** **`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`** (`● Ready`, `target: preview`, build `12s`, post-build `11s`, tepat 6 Serverless Functions).
   - **URL Preview:** `https://warismu-96sktfk0j-thopanrahman-2111s-projects.vercel.app` (alias stabil `https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app`).

---

## 5. Konfirmasi `rejectUnauthorized: true` & Hasil Pengujian Koneksi PostgreSQL (Tahap E)

### 5.1 Pengujian Strict TLS Langsung ke `warismu-staging:6543` melalui `lib/db.js`

| Skenario Pengujian Strict TLS | Hasil | Bukti Aktual |
|---|---|---|
| Raw multiline PEM (`DB_SSL_CA`) + inspeksi TLS socket `pg` | **PASS** | `opsiRejectUnauthorized: true`, **`tlsAuthorized: true`**, **`tlsAuthorizationError: null`**, `tlsProtocol: "TLSv1.3"`, `SELECT 1` → `{ ok: 1, db_user: "postgres", db_name: "postgres" }`. |
| Helper `tanya()` & `dalamTransaksi()` dengan `DB_SSL_CA` | **PASS** | `tanya('SELECT 1')` → `{ ok: 1 }`; `dalamTransaksi` (`BEGIN`/`COMMIT`) → `{ tx_ok: 1 }`. |
| Format 1 baris escaped `\n` PEM di `DB_SSL_CA` | **PASS** | `opsiRejectUnauthorized: true`, `SELECT 1` → `{ ok: 1 }`. |
| Format Base64-encoded PEM di `DB_SSL_CA` | **PASS** | `opsiRejectUnauthorized: true`, `SELECT 1` → `{ ok: 1 }`. |
| **Uji Negatif 1 (Fail-Closed):** Tanpa `DB_SSL_CA` dengan `DB_SSL_REJECT_UNAUTHORIZED=true` | **PASS (Ditolak Tepat)** | Ditolak dengan **`SELF_SIGNED_CERT_IN_CHAIN`** — membuktikan tidak ada fallback diam-diam ke koneksi tanpa verifikasi. |
| **Uji Negatif 2 (Fail-Closed):** `DB_SSL_CA` korup/bukan PEM | **PASS (Ditolak Tepat)** | Langsung melempar error `DB_SSL_CA tidak valid: wajib berisi sertifikat X.509 berformat PEM.` sebelum membuka koneksi. |

### 5.2 Pengujian Live Endpoint Berbasis Database pada Vercel Preview (`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`)

*(Menggunakan akun dummy sekali pakai `tls-e2e-*@example.invalid`; seluruh data dummy dibersihkan setelah uji.)*

| No | Endpoint Live Preview (`dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj`) | HTTP Status | Hasil & Operasi Database |
|---:|---|---|---|
| 1 | `GET /` | **`200`** | **PASS** (halaman utama merespons normal). |
| 2 | `POST /api/auth/register` (akun dummy) | **`201`** | **PASS** (`requiresVerification: true`, `emailSent: false` sesuai guard Opsi B; insert `users` & `auth_tokens` via strict TLS berhasil). |
| 3 | `POST /api/auth/verify-email` | **`200`** | **PASS** (`ok: true`; aktivasi akun atomik via strict TLS berhasil). |
| 4 | `POST /api/auth/login` | **`200`** | **PASS** (`hasAccessToken: true`, `hasRefreshCookie: true`; baca `users` & tulis `auth_sessions` via strict TLS berhasil). |
| 5 | `POST /api/riwayat` | **`201`** | **PASS** (`hasId: true`; tulis tabel `consultations` via strict TLS berhasil). |
| 6 | `GET /api/riwayat?limit=5&offset=0` | **`200`** | **PASS** (`count: 1`, `foundSaved: true`; baca kembali data tersimpan via strict TLS berhasil). |
| 7 | `DELETE /api/riwayat?id=...` | **`200`** | **PASS** (hapus konsultasi uji via strict TLS berhasil). |
| 8 | `POST /api/chat` | **`200`** | **PASS** (`mode: qna`, `penyedia: gemini`, `hasCatatanServer: false`; rate limiter atomik DB `auth_rate_limits` via strict TLS berhasil). |
| 9 | `POST /api/auth/logout` | **`200`** | **PASS** (`ok: true`; pencabutan sesi di `auth_sessions` via strict TLS berhasil). |
| 10 | `GET /api/riwayat?limit=1&offset=0` pasca-logout | **`401`** | **PASS** (Access Token pasca-logout ditolak oleh validasi sesi DB). |

### 5.3 Pemeriksaan Runtime Logs Vercel Preview & Kebersihan Database Staging

- **Runtime Logs (`npx vercel logs --deployment dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj --since 20m --limit 50 --json`):**
  - Seluruh entri mengonfirmasi **`branch: "staging"`** dan **`environment: "preview"`** (memastikan Secret `DB_SSL_CA` pada `Preview (staging)` aktif di runtime).
  - Total 4 entri: 2 `info` sukses `/api/chat` (`Gemini gemini-3.5-flash-lite`) + 2 `error` yang diharapkan (`[Mailer Recipient Blocked] EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW` untuk akun dummy).
  - **0** `SELF_SIGNED_CERT_IN_CHAIN`, **0** `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, **0** `DB_SSL_CA tidak valid`, **0** `[DB Pool Error]`/`[DB Connect Error]`/`[DB Connection Error]`, **0** unhandled exception, dan **0** kebocoran PEM/secret/`DATABASE_URL`.
- **Kebersihan Database `warismu-staging`:**
  - `dummyUsersRemaining`: **`0`**.
  - Akun penguji utama `thopanrahman@gmail.com`: **`status: "active"`, `verified: true`** (utuh 100%, tidak diubah).

---

## 6. Hasil Regression Test, Build, dan Pemeriksaan Sintaks (Tahap F)

| No | Pemeriksaan | Hasil | Bukti Aktual |
|---:|---|---|---|
| 1 | `npm --prefix warismu test` | **PASS (89/89)** | `tests 89, pass 89, fail 0, cancelled 0, skipped 0` (`4874.41 ms`), termasuk suite `R6B-04` yang diperluas. |
| 2 | `npm --prefix warismu run build` | **PASS** | `vite v8.3.4`, `60 modules transformed`, `1.82 s`, exit code `0`. |
| 3 | `node --check warismu/lib/db.js` | **PASS** | Exit code `0`, 0 galat sintaks. |
| 4 | `node --check warismu/tests/remediation-phase6b.test.js` | **PASS** | Exit code `0`, 0 galat sintaks. |
| 5 | `git -C warismu check-ignore -v prod-ca-2021.crt` | **PASS** | Terabaikan oleh `.gitignore:22:*.crt`; 0 file sertifikat di Git. |

---

## 7. File Kode yang Berubah

| No | File | Commit / Status | Ringkasan Perubahan |
|---:|---|---|---|
| 1 | `lib/db.js` | **`5180e4d`** (`origin/staging`) | Tambah `normalisasiPemCa()` (PEM multiline/`\n`/quoted/Base64 + fail-closed) dan `bersihkanParamSslUrl()` agar `pg` v8 tidak menimpa `ssl.ca` & `rejectUnauthorized: true`. |
| 2 | `.gitignore` | **`5180e4d`** (`origin/staging`) | Tambah `*.crt` dan `*.cer` di bawah `*.pem` agar sertifikat CA tidak pernah masuk Git. |
| 3 | `tests/remediation-phase6b.test.js` | **`5180e4d`** (`origin/staging`) | Perluas suite `R6B-04` (normalisasi PEM, Base64 PEM, verifikasi `new pg.Client(...)` mempertahankan `rejectUnauthorized: true` & `ca`, dan fail-closed `assert.throws`). |
| 4 | `docs/audit/PHASE_6B_TLS_STAGING_REPORT.md` | Laporan | Dokumentasi final penyelesaian strict TLS `F6-M03` (dokumen ini). |
| 5 | `docs/audit/PHASE_6B_REMEDIATION_REPORT.md` | Laporan | Pembaruan status `F6-M03` menjadi `FIXED (Staging Strict TLS PASS)`. |

---

## 8. Konfirmasi Tidak Ada Perubahan Production & Status Akhir

- **Branch `main`:** Tetap utuh pada **`c1a7d12 [origin/main]`** (0 commit, 0 merge, 0 push).
- **Supabase Production:** **TIDAK DIAKSES / TIDAK DIUBAH**.
- **Vercel Production Env:** **TIDAK DIUBAH** (`DB_SSL_CA` hanya dipasang pada `Preview (staging)`).
- **Deployment Production:** **TIDAK DILAKUKAN**.
- **Status Akhir `F6-M03` (Staging):** **`PASS`** *(seluruh 6 kriteria kelulusan terpenuhi; catatan operasional Production: pasang `DB_SSL_CA` khusus Production menggunakan Root CA resmi proyek Supabase Production saat tahap Production Release).*

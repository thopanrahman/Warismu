# Laporan F6-H02 — Vercel Production Environment Isolation & Remediation (WarisMu)

- **ID Tugas:** `F6-H02`
- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Project Vercel:** `thopanrahman-2111s-projects/warismu` (`projectId`: `prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh`, `teamId`: `team_aWtGDB4nWr8ElQmODNhzjEE9`, plan: **`hobby`**)
- **Akun CLI Terautentikasi:** `thopanrahman-2111` (`Vercel CLI 68.2.0 (native)`)
- **Waktu Audit Metadata:** `2026-12-02T10:21:28Z` (`2026-12-02 18:21 WITA`) & verifikasi alias `2026-12-02T10:22:54Z`
- **Referensi Audit Sebelumnya:** `docs/audit/PHASE_6_H02_VERCEL_PRODUCTION_ENV_AUDIT.md` (1 Desember 2026)
- **Branch Lokal (Read-Only):** `staging` (`4e13be468dd65ca7ba9c04fb4e6412470be00807`, sinkron `origin/staging`), `main` (`c1a7d12bfa8c0cb5ce8b43f2373810affb4cf60e`, sinkron `origin/main`)
- **Kesimpulan Akhir F6-H02:** **`FAIL`** *(Remediasi dihentikan pada gerbang verifikasi prasyarat; 0 perubahan environment variable dilakukan)*

---

## 1. Ringkasan Status F6-H02

Proses remediasi isolasi environment Vercel Production (`F6-H02`) **dihentikan secara aman sebelum melakukan perubahan apa pun** karena **kedua prasyarat rahasia wajib belum terpenuhi** pada metadata Vercel per `2026-12-02T10:21:28Z`:

1. **`GEMINI_API_KEY`** khusus `Preview` dengan `gitBranch: staging` dan visibility `Sensitive` **belum tersedia**.
2. **`DB_SSL_CA`** khusus `Production` (Root CA PEM Supabase Production) dengan visibility `Sensitive` **belum tersedia**.

Sesuai aturan keselamatan F6-H02, tidak ada satu pun environment variable Vercel yang diubah (`0` mutasi), tidak ada nilai secret yang dibaca/didekripsi/dicetak (`decrypt=false`, `anyDecryptedTrue: false`), tidak ada perubahan pada branch `main`, tidak ada commit/push, tidak ada deployment Production, dan tidak ada akses ke Supabase Production.

---

## 2. Kondisi Prasyarat Wajib (Bagian 2)

Pemeriksaan dilakukan melalui `GET /v10/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh/env?decrypt=false` dengan penyaringan strict allowlist field metadata di memori (`id`, `key`, `type`, `visibility`, `target`, `gitBranch`, `securityIssues`, `decrypted`, `createdAt`, `updatedAt`, `comment`).

| Prasyarat | Spesifikasi Wajib | Kondisi Aktual (`2026-12-02T10:21:28Z`) | Status |
|---|---|---|---|
| **1. `GEMINI_API_KEY` (Staging)** | Target: `Preview` saja, `gitBranch: staging`, Visibility: `Sensitive` (`secret`) | Hanya terdapat **1 entri global** (`7iks0qzXMc0Y9cVs`) dengan `target: ["preview", "production"]`, `gitBranch: null`, `type: encrypted`, `visibility: config`, `securityIssues: ["readable-secret"]`. **Belum ada entri khusus `Preview (staging)`.** | **BELUM TERPENUHI (`FAIL`)** |
| **2. `DB_SSL_CA` (Production)** | Target: `Production` saja, berisi Supabase Production Root CA PEM, Visibility: `Sensitive` (`secret`) | Hanya terdapat **1 entri Staging** (`C7Jm8CslPsxf3tJ6`) dengan `target: ["preview"]`, `gitBranch: "staging"`, `type: sensitive`, `visibility: secret`. **Belum ada entri untuk `Production`.** | **BELUM TERPENUHI (`FAIL`)** |

### Alasan Remediasi Tidak Boleh Dipaksakan
- Menghapus target `preview` dari entri bersama `GEMINI_API_KEY` (`7iks0qzXMc0Y9cVs`) sebelum entri khusus `Preview (staging)` dibuat akan langsung memutus fitur chat AI di lingkungan Staging (`warismu-git-staging-...`).
- Sesuai gerbang keselamatan F6-H02, apabila salah satu prasyarat belum terpenuhi atau salah konfigurasi, seluruh remediasi wajib dihentikan tanpa mengubah environment variable apa pun.

### Langkah Manual yang Harus Dilakukan Melalui Vercel Dashboard

> **Keamanan:** Jangan pernah mengirim nilai API key, sertifikat privat, atau secret lainnya ke chat. Lakukan seluruh penambahan berikut langsung di Vercel Dashboard secara privat.

#### A. Menambahkan `GEMINI_API_KEY` Khusus Staging (`Preview`, branch `staging`)
1. Buka **Vercel Dashboard** → Team `thopanrahman-2111s-projects` → Project **`warismu`** → **Settings** → **Environment Variables**.
2. Klik **Add New**.
3. Isi field sebagai berikut:
   - **Key:** `GEMINI_API_KEY`
   - **Value:** *(masukkan Google AI Studio / Gemini API key khusus Staging yang terpisah dari Production)*
   - **Environments:** centang **Preview** saja *(pastikan Production dan Development TIDAK dicentang)*.
   - **Branch (di bawah Preview):** pilih / ketik **`staging`**.
   - **Sensitive:** aktifkan toggle **Sensitive** *(agar visibility menjadi `secret` / `sensitive`)*.
4. Klik **Save**.

#### B. Menambahkan `DB_SSL_CA` Khusus Production (Supabase Production Root CA PEM)
1. Buka **Supabase Dashboard** untuk proyek **Production** WarisMu → **Project Settings** → **Database** → bagian **SSL Configuration** → unduh sertifikat **Root CA (`.crt` / PEM)** resmi milik proyek Supabase Production *(bukan sertifikat proyek Staging)*.
2. Buka **Vercel Dashboard** → Project **`warismu`** → **Settings** → **Environment Variables** → klik **Add New**.
3. Isi field sebagai berikut:
   - **Key:** `DB_SSL_CA`
   - **Value:** *(tempelkan seluruh isi PEM Root CA Supabase Production mulai dari `-----BEGIN CERTIFICATE-----` hingga `-----END CERTIFICATE-----`)*
   - **Environments:** centang **Production** saja *(pastikan Preview dan Development TIDAK dicentang)*.
   - **Sensitive:** aktifkan toggle **Sensitive** *(agar visibility menjadi `secret` / `sensitive`)*.
4. Klik **Save**.

---

## 3. Hasil Audit Metadata Sebelum dan Sesudah Remediasi

Karena prasyarat belum terpenuhi dan remediasi dihentikan (`0` perubahan diterapkan), **kondisi metadata sebelum dan sesudah adalah identik**.

### Ringkasan Query Metadata
- **Endpoint:** `GET /v10/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh/env?decrypt=false`
- **Total Entri:** `20` (`hiddenProductionEnvCount: 0`, `pagination: null`)
- **Bukti Non-Dekripsi:** `anyDecryptedTrue: false` (`decrypted: false` pada seluruh 20/20 entri)

### Matriks 13 Variabel Fokus F6-H02 (Seluruh 20 Entri Aktual)

| Variabel | ID Entri | Target Environment | Branch Scope (`gitBranch`) | Type / Visibility | `securityIssues` | Diperbarui (UTC) | Status Audit Isolasi & Visibility |
|---|---|---|---|---|---|---|---|
| **`DATABASE_URL`** | `7L3dYdSaV0WW7G3J` | `preview`, `production` | `null` | `encrypted` / `config` | `readable-secret` | `2026-10-16T09:15:08Z` | **FAIL (HIGH):** Mewariskan DB Prod ke Preview non-`staging` + belum `Sensitive`. |
| **`DATABASE_URL`** | `F8dMu2zpByHn23g3` | `preview` | `staging` | `sensitive` / `secret` | `-` | `2026-11-30T14:20:19Z` | **PASS (Staging):** Terisolasi khusus `staging` & `Sensitive`. |
| **`JWT_SECRET`** | `9Q8CzIgQkvoPeiKN` | `preview`, `production` | `null` | `encrypted` / `config` | `readable-secret` | `2026-10-16T09:15:08Z` | **FAIL (HIGH):** Mewariskan JWT Prod ke Preview non-`staging` + belum `Sensitive`. |
| **`JWT_SECRET`** | `hgxlBDqcAdUsjNoF` | `preview` | `staging` | `sensitive` / `secret` | `-` | `2026-11-30T14:20:25Z` | **PASS (Staging):** Terisolasi khusus `staging` & `Sensitive`. |
| **`GEMINI_API_KEY`** | `7iks0qzXMc0Y9cVs` | `preview`, `production` | `null` | `encrypted` / `config` | `readable-secret` | `2026-10-16T09:15:08Z` | **FAIL (HIGH):** Entri tunggal dibagi Production + `staging` + semua Preview + belum `Sensitive`. |
| **`DB_SSL_CA`** | `C7Jm8CslPsxf3tJ6` | `preview` | `staging` | `sensitive` / `secret` | `-` | `2026-11-30T19:12:53Z` | **FAIL (Gap Prod):** Staging aman & terisolasi, tetapi **entri `Production` belum ada**. |
| **`EMAIL_PROVIDER`** | `nvgTkQyzrf2mxCVW` | `production` | `null` | `sensitive` / `secret` | `-` | `2026-11-30T06:23:33Z` | Scope terisolasi `production`; nilai aktual `NOT VERIFIED`. |
| **`EMAIL_PROVIDER`** | `VPQSs2qSOsNTzaSJ` | `preview` | `staging` | `encrypted` / `config` | `-` | `2026-11-30T15:30:22Z` | Scope terisolasi `preview (staging)`. |
| **`RESEND_API_KEY`** | `3437sv93ZlXcodOh` | `production` | `null` | `sensitive` / `secret` | `-` | `2026-11-30T06:24:42Z` | Scope terisolasi `production` & `Sensitive`; nilai aktual `NOT VERIFIED`. |
| **`RESEND_API_KEY`** | `IexyqDWjbZwiuw7v` | `preview` | `staging` | `sensitive` / `secret` | `-` | `2026-11-30T15:30:41Z` | Scope terisolasi `preview (staging)` & `Sensitive`. |
| **`EMAIL_FROM_ADDRESS`** | `SMlwoQo17GtpDhBD` | `production` | `null` | `sensitive` / `secret` | `-` | `2026-11-30T06:24:10Z` | Scope terisolasi `production`; nilai aktual `NOT VERIFIED` terhadap guard `lib/mailer.js`. |
| **`EMAIL_FROM_ADDRESS`** | `2YfambbHaYZn6vO1` | `preview` | `staging` | `encrypted` / `config` | `-` | `2026-11-30T15:30:34Z` | Scope terisolasi `preview (staging)`. |
| **`EMAIL_FROM_NAME`** | `a3cjo8a7TNTIfHyX` | `production` | `null` | `sensitive` / `secret` | `-` | `2026-11-30T06:21:04Z` | Scope terisolasi `production`; nilai aktual `NOT VERIFIED`. |
| **`EMAIL_FROM_NAME`** | `IwtGNtM6Fwy2Ksa9` | `preview` | `staging` | `encrypted` / `config` | `-` | `2026-11-30T15:30:29Z` | Scope terisolasi `preview (staging)`. |
| **`APP_BASE_URL`** | `4UkQ5UUpBceTHXZJ` | `production` | `null` | `sensitive` / `secret` | `-` | `2026-11-30T06:23:45Z` | Scope terisolasi `production`; nilai aktual `NOT VERIFIED`. |
| **`APP_BASE_URL`** | `n53kmpyTYlXL78eq` | `preview` | `staging` | `encrypted` / `config` | `-` | `2026-11-30T14:25:57Z` | Scope terisolasi `preview (staging)`. |
| **`JWT_ACCESS_EXPIRES_IN`** | `YMtZCaGFYeLxbjbC` | `preview` | `staging` | `encrypted` / `config` | `readable-secret` *(heuristik nama)* | `2026-11-30T14:20:30Z` | Staging saja; Production belum diset eksplisit (fallback kode `15m`). |
| **`REFRESH_TOKEN_TTL_DAYS`** | `3JGhS4LHF9ZQi0xJ` | `preview` | `staging` | `encrypted` / `config` | `readable-secret` *(heuristik nama)* | `2026-11-30T14:20:36Z` | Staging saja; Production belum diset eksplisit (fallback kode `7` hari). |
| **`TRUST_PROXY`** | `Oy3Yj6Vt0xvtY1BM` | `preview` | `staging` | `encrypted` / `config` | `-` | `2026-11-30T14:20:43Z` | Staging saja; di Vercel Production `process.env.VERCEL` otomatis truthy. |
| **`COOKIE_SAMESITE`** | `dJg9fjG47Ra8KwqL` | `preview` | `staging` | `encrypted` / `config` | `-` | `2026-11-30T14:20:48Z` | Staging saja; Production belum diset eksplisit (fallback kode `'Strict'`). |

---

## 4. Daftar Perubahan Metadata yang Berhasil

- **Jumlah perubahan diterapkan:** **`0`** (tidak ada perubahan yang dijalankan karena prasyarat Bagian 2 belum terpenuhi).
- **Perubahan yang tertunda menunggu 2 prasyarat manual selesai:**
  1. `DATABASE_URL` (`7L3dYdSaV0WW7G3J`) → hapus target `preview` (`target: ["production"]`) dan ubah visibility ke `sensitive` (`secret`) tanpa mengubah nilai.
  2. `JWT_SECRET` (`9Q8CzIgQkvoPeiKN`) → hapus target `preview` (`target: ["production"]`) dan ubah visibility ke `sensitive` (`secret`) tanpa mengubah nilai.
  3. `GEMINI_API_KEY` (`7iks0qzXMc0Y9cVs`) → hapus target `preview` (`target: ["production"]`) dan ubah visibility ke `sensitive` (`secret`) tanpa mengubah nilai.

---

## 5. Bukti Status Pemisahan Preview & Production serta Pemeriksaan Visibility

| Kriteria Verifikasi | Status Aktual | Bukti Metadata |
|---|---|---|
| Preview branch `staging` menggunakan entry khusus Staging | **FAIL (pada `GEMINI_API_KEY`)** | 12 variabel sudah memiliki override `preview (staging)`, namun `GEMINI_API_KEY` belum memiliki override `staging` sehingga `staging` tetap memakai entri Production `7iks0qzXMc0Y9cVs`. |
| Preview branch lain tidak mewarisi `DATABASE_URL` dan `JWT_SECRET` Production | **FAIL** | `7L3dYdSaV0WW7G3J` (`DATABASE_URL`) dan `9Q8CzIgQkvoPeiKN` (`JWT_SECRET`) masih `target: ["preview", "production"]` dengan `gitBranch: null`. |
| Production memiliki entry Production sendiri | **PARTIAL / NOT VERIFIED** | 5 variabel email/URL khusus `production` (`sensitive`), 3 core credentials masih campuran `["preview", "production"]`, `DB_SSL_CA` Production belum ada, nilai seluruh secret `NOT VERIFIED`. |
| `GEMINI_API_KEY` terpisah antara Staging dan Production | **FAIL** | Hanya 1 entri `7iks0qzXMc0Y9cVs` untuk `["preview", "production"]`. |
| `DB_SSL_CA` tersedia khusus Production & Staging punya CA sendiri | **FAIL (Production belum ada)** | `C7Jm8CslPsxf3tJ6` khusus `preview (staging)` tersedia dan terisolasi; entri `production` tidak ditemukan. |
| Core credentials memiliki visibility `Sensitive` | **FAIL (3/3 core Production masih `config`)** | `DATABASE_URL` (`7L3dYdSaV0WW7G3J`), `JWT_SECRET` (`9Q8CzIgQkvoPeiKN`), dan `GEMINI_API_KEY` (`7iks0qzXMc0Y9cVs`) masih `type: "encrypted"` / `visibility: "config"` dengan `securityIssues: ["readable-secret"]`. |

---

## 6. Status Keamanan Secret

- **Metode inspeksi:** Vercel REST API `/v10/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh/env?decrypt=false` melalui `Vercel CLI 68.2.0 (native)` + allowlist field metadata di memori.
- **`vercel env ls` tidak digunakan.**
- **`decrypted: false` pada 20/20 entri (`anyDecryptedTrue: false`).**
- **0 nilai secret / ciphertext / token** dibaca, didekripsi, dicetak ke terminal, disimpan di log, atau dicantumkan di laporan ini.

---

## 7. Temuan Blocker Deployment Production (Terpisah — Read-Only)

Audit read-only terhadap repositori Git (`git ls-tree -r --name-only main -- api/` & `staging`), metadata tim/project Vercel, riwayat deployment, dan alias domain mengonfirmasi blocker terpisah berikut:

| Aspek Pemeriksaan | Bukti Aktual (`2026-12-02`) |
|---|---|
| **Jumlah Serverless Functions pada branch `main` (`c1a7d12b`)** | **14 berkas `.js`** di bawah `api/`: 6 endpoint (`api/auth/[action].js`, `api/auth/login.js`, `api/auth/register.js`, `api/chat.js`, `api/laporan.js`, `api/riwayat.js`) + **8 helper di `api/lib/*`** (`auth.js`, `cookies.js`, `db.js`, `faraidh.js`, `faraidhLokal.js`, `llmRouter.js`, `mailer.js`, `rateLimit.js`). *(Sebagai pembanding, branch `staging` `4e13be46` hanya memiliki **6** berkas di `api/` karena helper sudah dipindahkan ke `lib/` root.)* |
| **Batas Paket Vercel Aktif** | Team `thopanrahman-2111s-projects` memakai paket **`hobby`** dengan batas maksimal **12 Serverless Functions per deployment**. |
| **Riwayat Deployment Production Gagal** | **5 deployment Production berturut-turut gagal (`ERROR`)** dengan `errorCode: exceeded_serverless_functions_per_deployment` (*"No more than 12 Serverless Functions can be added to a Deployment on the Hobby plan. Create a team (Pro plan) to deploy more."*): `dpl_89Maz3jcaFYTWydU3meS9ne9GYwL` (`2026-11-30T06:32:12Z`, `95d5f718`), `dpl_EJzFuNL7oW4qjKk78VPAhGR57H7w` (`2026-11-30T06:31:35Z`, `c1a7d12b`), `dpl_5EfjE6ixumCR78afH79BY1NotaRL` (`2026-11-30T06:27:32Z`, `c1a7d12b`), `dpl_7dV2GG4TDvCcxDPApWUtVnjpuXCi` (`2026-11-30T06:25:29Z`, `95d5f718`), dan `dpl_Bf7C8V76HbJPtBgNcpEu5A9S3S3Q` (`2026-11-29T02:42:38Z`, `95d5f718`). |
| **Deployment Production Aktif & Umurnya** | Alias `warismu.vercel.app` (serta `warismu-git-main-...` dan `warismu-thopanrahman-2111s-projects.vercel.app`) masih diarahkan ke **`dpl_7ybVMthWeuyEWix3TsstpMwTpQGv`** (`READY`, `main@19b9e2de`, dibuat `2026-11-25T09:47:02Z`, ready `2026-11-25T09:47:17Z`). Umur per `2026-12-02T10:21:28Z`: **7 hari, 0 jam, 34 menit**. *(Sebagai pembanding, Preview `staging` aktif melayani `dpl_9x9geqiWoSgkFj5r2QWUkcd52Q2q` dari `2026-12-01T14:31:50Z`, commit `4e13be46`.)* |
| **Tertinggal dari Konfigurasi Terbaru?** | **YA (Stale).** Deployment aktif `dpl_7ybVMth...` (`2026-11-25`) dibangun **sebelum** 5 variabel email/URL Production ditambahkan/diperbarui pada `2026-11-29..30` dan sebelum seluruh hardening keamanan serta relokasi `api/lib/*` → `lib/*` di `staging`. Perubahan env baru tidak berlaku di runtime Production sampai deployment Production baru berhasil. |

---

## 8. Daftar Pekerjaan yang Masih Membutuhkan Tindakan Manual / Persetujuan Terpisah

1. **Tindakan Manual Privat di Vercel Dashboard (Prasyarat F6-H02):**
   - Menambahkan `GEMINI_API_KEY` khusus `Preview`, `gitBranch: staging`, visibility `Sensitive`.
   - Menambahkan `DB_SSL_CA` khusus `Production` (Root CA PEM Supabase Production), visibility `Sensitive`.
   - Memverifikasi secara privat nilai `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS` (domain terverifikasi Resend, bukan `onboarding@resend.dev`/`*.vercel.app`/webmail gratis), `EMAIL_FROM_NAME`, `APP_BASE_URL`, host `DATABASE_URL` Production, dan panjang `JWT_SECRET` Production (`>= 32` karakter).
2. **Eksekusi Ulang Remediasi F6-H02 (setelah 2 prasyarat manual ditambahkan):**
   - Menjalankan PATCH metadata pada `7L3dYdSaV0WW7G3J` (`DATABASE_URL`), `9Q8CzIgQkvoPeiKN` (`JWT_SECRET`), dan `7iks0qzXMc0Y9cVs` (`GEMINI_API_KEY`) menjadi `target: ["production"]` dan `type: "sensitive"`, lalu re-audit `decrypt=false`.
3. **Persetujuan Terpisah untuk Blocker Deployment Production (Di Luar Scope F6-H02):**
   - Menyatukan/memindahkan helper `api/lib/*` → `lib/*` ke branch `main` (agar jumlah fungsi turun dari 14 menjadi 6, di bawah batas 12 Hobby) **atau** menaikkan paket Vercel ke Pro.
   - Menjalankan migrasi database Production yang relevan dan verifikasi kesiapan rilis sebelum membuat deployment Production baru.

---

## 9. Kesimpulan Akhir

**Status F6-H02: `FAIL`**

**Alasan:**
1. Kedua prasyarat wajib (`GEMINI_API_KEY` Preview `staging` Sensitive dan `DB_SSL_CA` Production Sensitive) belum tersedia di Vercel, sehingga remediasi dihentikan aman dengan `0` perubahan environment variable.
2. Seluruh temuan **HIGH** pada isolasi & visibility kredensial inti (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY` masih `["preview", "production"]` dengan `gitBranch: null` dan `visibility: config` / `readable-secret`) masih aktif.
3. Nilai aktual 5 variabel `sensitive` Production tetap `NOT VERIFIED`, dan runtime Production masih **BLOCKED / stale** (umur **7 hari 0 jam 34 menit**, 5 build terakhir gagal karena `main` memiliki 14 Serverless Functions melebihi batas 12 paket Hobby).

### Konfirmasi Kepatuhan Aturan Keselamatan
- Branch `main`: **tidak diubah**.
- `git commit` / `git push`: **tidak dilakukan**.
- Deployment Production: **tidak dibuat**.
- Supabase Production: **tidak disentuh**.
- Environment Variables Vercel: **0 perubahan dilakukan**.
- Nilai secret: **0 nilai dibaca, didekripsi, atau dicetak**.

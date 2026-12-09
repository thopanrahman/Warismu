# Laporan Audit F6-H02 — Konfigurasi Environment Variables Vercel Production WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Project Vercel:** `thopanrahman-2111s-projects/warismu` (Project ID: `prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh`, Team ID: `team_aWtGDB4nWr8ElQmODNhzjEE9`)
- **Tanggal Audit Awal:** 1 Desember 2026
- **Tanggal Re-Audit:** 1 Desember 2026, 14:28 WITA (`06:28 UTC`)
- **Branch Kerja Saat Audit:** `staging` (`5180e4dd8f264df0b944d483eae0670cc1e503f9`, tracking `origin/staging`)
- **Branch Production:** `main` (`c1a7d12bfa8c0cb5ce8b43f2373810affb4cf60e`, tracking `origin/main`)
- **Sifat Audit:** **READ-ONLY** *(hanya membaca metadata konfigurasi Vercel dan kode sumber; tanpa membaca/mencetak nilai rahasia, tanpa deployment, tanpa akses Supabase Production, tanpa ubah kode/branch, dan tanpa commit/push).* **Perubahan metadata yang disetujui belum diterapkan** karena prasyarat rahasia belum tersedia (lihat Pembaruan di bawah).
- **Status Akhir F6-H02:** **`FAIL` (belum diperbaiki)** — temuan pencampuran scope `Preview + Production`, tipe `config`/`readable-secret`, dan ketiadaan `DB_SSL_CA` Production masih utuh. Rencana remediasi sudah disetujui secara kondisional, tetapi **0 perubahan** diterapkan sampai pemilik akun menambahkan prasyarat rahasia secara privat. Setelah metadata diperbaiki pun, **runtime Production tetap tidak dapat dinyatakan PASS** karena deployment Production aktif masih stale dan `main` melampaui batas 12 Serverless Functions Hobby.

---

## 0. Pembaruan Audit 1 Desember 2026 (Re-Audit & Status Remediasi)

Re-audit metadata dilakukan ulang melalui Vercel REST API dengan `decrypt=false` dan penyaringan field metadata di memori. **Tidak ada nilai rahasia yang dibaca atau dicetak.**

### 0.1 Hasil Re-Audit Metadata

| Pemeriksaan | Hasil per 1 Desember 2026 |
|---|---|
| Jumlah entri Environment Variables | **20 entri** (tidak berubah) |
| `DATABASE_URL` | Entri `7L3dYdSaV0WW7G3J` masih `target: ["preview", "production"]`, `type: encrypted`, `gitBranch: null`. Override staging `F8dMu2zpByHn23g3` tetap `sensitive` / `staging`. |
| `JWT_SECRET` | Entri `9Q8CzIgQkvoPeiKN` masih `target: ["preview", "production"]`, `type: encrypted`, `gitBranch: null`. Override staging `hgxlBDqcAdUsjNoF` tetap `sensitive` / `staging`. |
| `GEMINI_API_KEY` | Masih **hanya 1 entri** `7iks0qzXMc0Y9cVs`, `target: ["preview", "production"]`, `type: encrypted`, `gitBranch: null`. **Belum ada override `Preview (staging)`.** |
| `DB_SSL_CA` | Masih **hanya 1 entri** `C7Jm8CslPsxf3tJ6`, `target: ["preview"]`, `gitBranch: "staging"`, `sensitive`. **Belum ada entri Production.** |
| Variabel email/URL Production | 5 entri `sensitive` / `production` tetap ada (`APP_BASE_URL`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`). Nilai aktual tetap `NOT VERIFIED`. |

**Kesimpulan:** seluruh temuan `F6-H02-01` s.d. `F6-H02-05` **belum berubah** dan belum ada remediasi yang diterapkan. Dry-run PATCH terakhir juga mengembalikan **`allReady: false`** — `DATABASE_URL` dan `JWT_SECRET` siap diisolasi, tetapi `GEMINI_API_KEY` belum memiliki override staging, sehingga PATCH bersama tidak dijalankan.

### 0.2 Bukti Deployment Production Masih Terblokir

| Deployment | Commit | Waktu | Status | Error |
|---|---|---|---|---|
| `dpl_89Maz3jcaFYTWydU3meS9ne9GYwL` | `95d5f718` (`main`) | 2026-11-30 06:32 UTC | **ERROR** | `exceeded_serverless_functions_per_deployment` |
| `dpl_EJzFuNL7oW4qjKk78VPAhGR57H7w` | `c1a7d12b` (`main`) | 2026-11-30 06:31 UTC | **ERROR** | `exceeded_serverless_functions_per_deployment` |
| `dpl_5EfjE6ixumCR78afH79BY1NotaRL` | `c1a7d12b` (`main`) | 2026-11-30 06:27 UTC | **ERROR** | `exceeded_serverless_functions_per_deployment` |
| `dpl_7dV2GG4TDvCcxDPApWUtVnjpuXCi` | `95d5f718` (`main`) | 2026-11-30 06:25 UTC | **ERROR** | `exceeded_serverless_functions_per_deployment` |
| `dpl_Bf7C8V76HbJPtBgNcpEu5A9S3S3Q` | `95d5f718` (`main`) | 2026-11-29 02:42 UTC | **ERROR** | `exceeded_serverless_functions_per_deployment` |

Pesan Vercel: **“No more than 12 Serverless Functions can be added to a Deployment on the Hobby plan.”**

**Akar masalah terverifikasi dari Git (read-only):**
- `main` memiliki **14 berkas `.js` di bawah `api/`** — 6 endpoint (`api/auth/[action].js`, `api/auth/login.js`, `api/auth/register.js`, `api/chat.js`, `api/laporan.js`, `api/riwayat.js`) + **8 helper di `api/lib/`** (`auth`, `cookies`, `db`, `faraidh`, `faraidhLokal`, `llmRouter`, `mailer`, `rateLimit`).
- `staging` memiliki **6 berkas `.js` di bawah `api/`** karena helper sudah direlokasi ke `lib/` di root proyek. Karena itu staging hanya menghasilkan **6 Serverless Functions** dan berhasil deploy.
- Selisih 14 vs batas 12 inilah yang menggagalkan seluruh deployment Production terbaru, bukan masalah environment variables.

### 0.3 Bukti Runtime Production Masih Stale

Pemeriksaan read-only terhadap `https://warismu.vercel.app` (tanpa login, tanpa mengubah apa pun):

- Deployment aktif: **`dpl_7ybVMthWeuyEWix3TsstpMwTpQGv`**, commit **`19b9e2d`**, dibuat **2026-11-25** — sebelum hardening header dan sebelum 5 variabel email/URL Production ditambahkan.
- Respons dokumen hanya memuat `Strict-Transport-Security` dan `Cache-Control`; **tidak ada** `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, atau `Permissions-Policy`.
- `Last-Modified: Wed, 25 Nov 2026`, `Age: 506081` — konsisten dengan deployment lama yang belum digantikan.

### 0.4 Rencana Remediasi yang Disetujui (Kondisional, Belum Diterapkan)

Pemilik proyek menyetujui perubahan **metadata** berikut, dengan syarat dua rahasia ditambahkan secara privat terlebih dahulu:

1. **Prasyarat wajib (belum terpenuhi):**
   - Tambahkan **`GEMINI_API_KEY`** khusus `Preview`, `gitBranch: staging`, tipe `Sensitive`.
   - Tambahkan **`DB_SSL_CA`** khusus `Production`, tipe `Sensitive`, berisi Root CA Supabase Production.
2. **Setelah prasyarat terpenuhi — PATCH metadata tanpa menyuplai ulang nilai rahasia:**

| Entri | ID | Perubahan |
|---|---|---|
| `DATABASE_URL` | `7L3dYdSaV0WW7G3J` | `target: ["production"]`, `type: "sensitive"` — nilai tidak diubah |
| `JWT_SECRET` | `9Q8CzIgQkvoPeiKN` | `target: ["production"]`, `type: "sensitive"` — nilai tidak diubah |
| `GEMINI_API_KEY` | `7iks0qzXMc0Y9cVs` | `target: ["production"]`, `type: "sensitive"` — nilai tidak diubah |

3. **Alasan penundaan:** menghapus target `preview` dari entri `GEMINI_API_KEY` bersama **sebelum** override staging ada akan membuat staging kehilangan kunci Gemini dan memutus fitur chat staging. Karena itu urutan prasyarat tidak boleh dibalik.
4. **Verifikasi setelah PATCH:** re-audit metadata `decrypt=false` untuk memastikan ketiga entri hanya `production`, bertipe `sensitive`, dan override staging tetap utuh. Perubahan runtime **baru** berlaku setelah deployment baru; existing deployment memakai snapshot env saat build.

### 0.5 Dampak terhadap Status Akhir

- **Metadata:** dapat naik menjadi **PARTIAL** setelah PATCH diterapkan (temuan 01–03 teratasi), tetapi nilai aktual `sensitive` tetap `NOT VERIFIED`.
- **Runtime Production:** tetap **BLOCKED** sampai (a) `main` menerima relokasi helper `api/lib/*` → `lib/*` (atau plan dinaikkan), dan (b) deployment Production baru dijalankan. Keduanya **di luar scope** F6-H02 dan memerlukan persetujuan terpisah.
- **Status saat ini:** **`FAIL`** — belum ada perubahan yang diterapkan.

---

## 1. Ringkasan Eksekutif

Audit read-only **F6-H02** dilakukan terhadap metadata Environment Variables dan pengaturan project Vercel **`thopanrahman-2111s-projects/warismu`** menggunakan autentikasi CLI resmi (`thopanrahman-2111`) serta endpoint metadata API Vercel dengan `decrypt=false` dan penyaringan field metadata di memori sehingga **tidak ada satu pun nilai variabel atau rahasia yang dibaca, dicetak, atau disimpan**.

### Ringkasan Hasil Utama
1. **Pencampuran Scope `Preview + Production` Masih Terjadi (`FAIL`):**
   - Tiga entri kredensial inti yang dibuat pada `2026-10-16` — **`DATABASE_URL`**, **`JWT_SECRET`**, dan **`GEMINI_API_KEY`** — masih bertarget **`["preview", "production"]`** dengan **`gitBranch: null`** (tanpa pembatasan branch Preview).
   - **`GEMINI_API_KEY`** hanya memiliki 1 entri global tersebut (tidak ada override untuk `Preview (staging)`), sehingga **Production, Staging (`staging`), dan Preview branch lainnya berbagi API key dan kuota yang sama**.
   - Untuk **`DATABASE_URL`** dan **`JWT_SECRET`**, branch **`staging`** sudah terlindungi oleh entri override khusus **`Preview (gitBranch: "staging")`** yang bertipe `sensitive` (`secret`). Namun, **branch Preview selain `staging`** tetap otomatis mewarisi `DATABASE_URL` dan `JWT_SECRET` Production dari entri lama.
2. **Tipe Penyimpanan Kredensial Belum `Sensitive` (`readable-secret`):**
   - Ketiga entri Production lama (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`) masih bertipe **`encrypted` (`visibility: "config"`)** dan secara eksplisit ditandai oleh Vercel dengan peringatan **`securityIssues: ["readable-secret"]`**, berbeda dengan entri `staging` dan 5 entri email/URL Production terbaru yang sudah bertipe `sensitive` (`visibility: "secret"`).
3. **`DB_SSL_CA` Staging Terisolasi Aman, Namun Production Belum Memiliki `DB_SSL_CA`:**
   - `DB_SSL_CA` hanya terpasang pada **`Preview (gitBranch: "staging")`** (`sensitive`/`secret`), sehingga dipastikan tidak salah diterapkan pada Production. Namun, karena `DB_SSL_CA` (dan `DB_SSL_REJECT_UNAUTHORIZED`) belum diset di Production, kode `lib/db.js` pada rilis mendatang akan jatuh ke mode `{ rejectUnauthorized: false }` jika `DB_SSL_CA` khusus Production tidak dipasang terlebih dahulu.
4. **Variabel Email Resend & `APP_BASE_URL` Production Terisolasi Scope, Nilai Aktual `NOT VERIFIED`:**
   - `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, dan `APP_BASE_URL` Production sudah terisolasi pada `target: ["production"]` dan bertipe `sensitive` (`secret`). Karena bersifat rahasia dan tidak boleh dibaca, nilai aktualnya berstatus **`NOT VERIFIED`** (khususnya kepatuhan `EMAIL_FROM_ADDRESS` Production terhadap guard `lib/mailer.js` yang menolak mutlak `onboarding@resend.dev`, `*.vercel.app`, dan webmail gratis, serta verifikasi DNS di Resend).
5. **Sinkronisasi Deployment Production:**
   - Production live (`https://warismu.vercel.app`) masih melayani **`dpl_7ybVMthWeuyEWix3TsstpMwTpQGv`** (`2026-11-25`, 10 Serverless Functions lama sebelum hardening Fase 1–6B dan sebelum 5 env email/URL Production dibuat pada `2026-11-29..30`). Lima deployment Production berikutnya (hingga `dpl_89Maz3jcaFYTWydU3meS9ne9GYwL` pada `2026-11-30`) berstatus **`● Error`**.

---

## 2. Identitas Project dan Bukti Akses

### 2.1 Identitas Repositori & Branch Lokal (Read-Only)

| Komponen | Nilai Terverifikasi | Bukti |
|---|---|---|
| **Direktori Proyek** | `D:\Kuliah\SEMESTER 5\PROJECT\warismu` | `warismu/.vercel/project.json`, `git -C warismu` |
| **Remote Repository** | `https://github.com/thopanrahman/Warismu.git` | `git -C warismu remote -v` |
| **Branch Kerja** | `staging` (`5180e4dd8f264df0b944d483eae0670cc1e503f9`, sinkron `origin/staging`) | `git -C warismu rev-parse staging origin/staging` |
| **Branch Production** | `main` (`c1a7d12bfa8c0cb5ce8b43f2373810affb4cf60e`, sinkron `origin/main`) | `git -C warismu rev-parse main origin/main` |
| **Working Tree Sebelum Laporan** | Bersih dari perubahan kode; hanya berisi berkas laporan audit di `docs/audit/` | `git -C warismu status -sb` |

### 2.2 Identitas Vercel & Bukti Akses Resmi

Seluruh pemeriksaan Vercel dilakukan melalui Vercel CLI resmi (`Vercel CLI 68.0.0 (native)`) tanpa melewati Vercel SSO maupun mengubah konfigurasi:

| Item Vercel | Nilai Terverifikasi | Perintah / Sumber Bukti |
|---|---|---|
| **Akun CLI Terautentikasi** | `thopanrahman-2111` | `vercel whoami --cwd warismu` & `vercel api /v2/user` |
| **Team / Scope** | `thopanrahman-2111s-projects` (`team_aWtGDB4nWr8ElQmODNhzjEE9`, plan `hobby`) | `vercel teams ls` & `warismu/.vercel/project.json` |
| **Project Name & ID** | `warismu` (`prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh`) | `vercel project ls`, `vercel api /v9/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh` |
| **Git Integration** | `github`: `thopanrahman/Warismu`, `productionBranch: "main"`, `gitForkProtection: true` | `vercel api /v9/projects/...` |
| **Runtime & Framework** | `framework: "vite"`, `nodeVersion: "24.x"`, `autoExposeSystemEnvs: true` | `vercel api /v9/projects/...` |
| **Deployment Protection** | `ssoProtection: { deploymentType: "all_except_custom_domains" }`, `passwordProtection: null` | `vercel api /v9/projects/...` |
| **Domain Terdaftar** | `warismu.vercel.app` (`verified: true`, `gitBranch: null`, `redirect: null`) — belum ada custom domain | `vercel api /v9/projects/.../domains` |
| **Custom Environments** | `[]` (tidak ada custom environment tambahan) | `vercel api /v9/projects/...` |
| **Production Live Aktif** | `dpl_7ybVMthWeuyEWix3TsstpMwTpQGv` (`● Ready`, `2026-11-25`, 10 fungsi, alias `warismu.vercel.app`) | `vercel inspect https://warismu.vercel.app` |
| **Production Build Terbaru** | `dpl_89Maz3jcaFYTWydU3meS9ne9GYwL` (`● Error`, `2026-11-30T06:32:12Z`, commit `95d5f71` di `main`) | `vercel inspect dpl_89Maz3jcaFYTWydU3meS9ne9GYwL` & `vercel ls` |
| **Preview `staging` Terbaru** | `dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj` (`● Ready`, `2026-11-30T19:20:05Z`, commit `5180e4d`, 6 fungsi) | `vercel inspect dpl_DfnjvJ5zL7zdQUd7w6vYC982m6gj` |
| **Total Entri Env Terbaca** | `20` entri (`hiddenProductionEnvCount: 0`, `pagination: null`, `decrypted: false` pada seluruh entri) | `vercel api /v10/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh/env` |

---

## 3. Matriks Environment Variables (Metadata Saja — Tanpa Nilai Rahasia)

Pemeriksaan `GET /v10/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh/env` dan verifikasi silang `GET /v9/projects/prj_FLYvZMZ2igEhBPsBaP37qDRfSTEh` mengonfirmasi tepat **20 entri** Environment Variables. Tidak terdapat satu pun entri dengan target `development` (`0`) dan tidak terdapat satu pun variabel `VITE_*` (`0`).

### 3.1 Variabel Fokus Audit Utama (Tahap B)

| Nama Variabel | ID Entri Vercel | Tersedia? | Target Scope | Pembatasan Preview Branch (`gitBranch`) | Tipe / Visibility | Peringatan Vercel (`securityIssues`) | Potensi Preview Pakai Kredensial Production / Duplikat |
|---|---|---|---|---|---|---|---|
| **`DATABASE_URL`** | `7L3dYdSaV0WW7G3J` | Ya *(Entri 1)* | `preview`, `production` | **TIDAK ADA (`null`)** | `encrypted` / `config` | **`readable-secret`** | **YA (Risiko Tinggi) + Tumpang Tindih:** Branch Preview selain `staging` mewarisi DB Production. |
| **`DATABASE_URL`** | `F8dMu2zpByHn23g3` | Ya *(Entri 2)* | `preview` | **Ada: `staging`** | `sensitive` / `secret` | `-` | Override khusus `staging`; tumpang tindih dengan entri `7L3dYdSaV0WW7G3J` untuk branch non-`staging`. |
| **`JWT_SECRET`** | `9Q8CzIgQkvoPeiKN` | Ya *(Entri 1)* | `preview`, `production` | **TIDAK ADA (`null`)** | `encrypted` / `config` | **`readable-secret`** | **YA (Risiko Tinggi) + Tumpang Tindih:** Branch Preview selain `staging` mewarisi `JWT_SECRET` Production. |
| **`JWT_SECRET`** | `hgxlBDqcAdUsjNoF` | Ya *(Entri 2)* | `preview` | **Ada: `staging`** | `sensitive` / `secret` | `-` | Override khusus `staging`; tumpang tindih dengan entri `9Q8CzIgQkvoPeiKN` untuk branch non-`staging`. |
| **`GEMINI_API_KEY`** | `7iks0qzXMc0Y9cVs` | Ya *(Tunggal)* | `preview`, `production` | **TIDAK ADA (`null`)** | `encrypted` / `config` | **`readable-secret`** | **YA (Tercampur Langsung):** Tidak ada override `staging`; Production, `staging`, dan semua Preview berbagi 1 kunci & kuota. |
| **`DB_SSL_CA`** | `C7Jm8CslPsxf3tJ6` | Ya *(Staging saja)* / **Tidak (Prod)** | `preview` | **Ada: `staging`** | `sensitive` / `secret` | `-` | **Aman dari kebocoran Staging → Prod**, namun **Production belum memiliki `DB_SSL_CA`**. |
| **`APP_BASE_URL`** | `4UkQ5UUpBceTHXZJ` | Ya *(Entri 1 — Prod)* | `production` | N/A (`null`) | `sensitive` / `secret` | `-` | Scope terpisah bersih; nilai aktual Production **`NOT VERIFIED`**. |
| **`APP_BASE_URL`** | `n53kmpyTYlXL78eq` | Ya *(Entri 2 — Staging)* | `preview` | **Ada: `staging`** | `encrypted` / `config` | `-` | Terpisah bersih ke branch `staging`. |
| **`EMAIL_PROVIDER`** | `nvgTkQyzrf2mxCVW` | Ya *(Entri 1 — Prod)* | `production` | N/A (`null`) | `sensitive` / `secret` | `-` | Scope terpisah bersih; nilai aktual Production **`NOT VERIFIED`** (wajib `resend`). |
| **`EMAIL_PROVIDER`** | `VPQSs2qSOsNTzaSJ` | Ya *(Entri 2 — Staging)* | `preview` | **Ada: `staging`** | `encrypted` / `config` | `-` | Terpisah bersih ke branch `staging`. |
| **`RESEND_API_KEY`** | `3437sv93ZlXcodOh` | Ya *(Entri 1 — Prod)* | `production` | N/A (`null`) | `sensitive` / `secret` | `-` | Scope terpisah bersih; Preview non-`staging` tidak mewarisi; validitas & keterpisahan kunci Prod **`NOT VERIFIED`**. |
| **`RESEND_API_KEY`** | `IexyqDWjbZwiuw7v` | Ya *(Entri 2 — Staging)* | `preview` | **Ada: `staging`** | `sensitive` / `secret` | `-` | Terpisah bersih ke branch `staging`. |
| **`EMAIL_FROM_ADDRESS`** | `SMlwoQo17GtpDhBD` | Ya *(Entri 1 — Prod)* | `production` | N/A (`null`) | `sensitive` / `secret` | `-` | Scope terpisah bersih; nilai aktual Production **`NOT VERIFIED`** (kritis terhadap guard `lib/mailer.js`). |
| **`EMAIL_FROM_ADDRESS`** | `2YfambbHaYZn6vO1` | Ya *(Entri 2 — Staging)* | `preview` | **Ada: `staging`** | `encrypted` / `config` | `-` | Terpisah bersih ke branch `staging`. |
| **`EMAIL_FROM_NAME`** | `a3cjo8a7TNTIfHyX` | Ya *(Entri 1 — Prod)* | `production` | N/A (`null`) | `sensitive` / `secret` | `-` | Scope terpisah bersih; nilai aktual Production **`NOT VERIFIED`**. |
| **`EMAIL_FROM_NAME`** | `IwtGNtM6Fwy2Ksa9` | Ya *(Entri 2 — Staging)* | `preview` | **Ada: `staging`** | `encrypted` / `config` | `-` | Terpisah bersih ke branch `staging`. |

### 3.2 Variabel Pendukung Lain yang Terpasang di Vercel (Entri 17–20)

| Nama Variabel | ID Entri Vercel | Target Scope | Pembatasan Preview Branch (`gitBranch`) | Tipe / Visibility | Peringatan Vercel (`securityIssues`) | Evaluasi Kebutuhan Aplikasi |
|---|---|---|---|---|---|---|
| **`JWT_ACCESS_EXPIRES_IN`** | `YMtZCaGFYeLxbjbC` | `preview` | **Ada: `staging`** | `encrypted` / `config` | `readable-secret` *(heuristik nama `JWT_`)* | Tidak diset di Production; kode `lib/auth.js:18,43` memakai default `15m`. |
| **`REFRESH_TOKEN_TTL_DAYS`** | `3JGhS4LHF9ZQi0xJ` | `preview` | **Ada: `staging`** | `encrypted` / `config` | `readable-secret` *(heuristik nama `TOKEN_`)* | Tidak diset di Production; kode `lib/auth.js:19,47` memakai default `7` hari. |
| **`TRUST_PROXY`** | `Oy3Yj6Vt0xvtY1BM` | `preview` | **Ada: `staging`** | `encrypted` / `config` | `-` | Tidak diset di Production; di Vercel `process.env.VERCEL` otomatis truthy (`lib/auth.js:202`). |
| **`COOKIE_SAMESITE`** | `dJg9fjG47Ra8KwqL` | `preview` | **Ada: `staging`** | `encrypted` / `config` | `-` | Tidak diset di Production; kode `lib/cookies.js:10-12` memakai default `'Strict'`. |

### 3.3 Variabel Aplikasi yang Tidak Terpasang di Vercel (Konsistensi Kode)

| Kelompok Variabel Referensi Kode | Status di Vercel (`Production` / `Preview`) | Perilaku Kode Sumber Terverifikasi |
|---|---|---|
| **`BREVO_API_KEY`** | Tidak tersedia (0 entri) | Sesuai kebijakan **Resend sebagai satu-satunya email provider** (`lib/mailer.js:115-118` default `'resend'`). |
| **`EMAIL_TIMEOUT_MS`**, **`EMAIL_VERIFY_TTL_HOURS`**, **`PASSWORD_RESET_TTL_MINUTES`** | Tidak tersedia | Menggunakan default aman di `lib/mailer.js:99-113` (`8000 ms`, `24 jam`, `30 menit`). |
| **`DB_SSL_REJECT_UNAUTHORIZED`**, **`DB_POOL_MAX`**, **`DB_CONNECTION_TIMEOUT_MS`**, **`DB_IDLE_TIMEOUT_MS`**, **`DB_QUERY_TIMEOUT_MS`** | Tidak tersedia | `lib/db.js:16-19, 88-132`: pool timeout memakai default aman (`max: 5`, `10s`, `20s`, `15s`), namun tanpa `DB_SSL_CA` atau `DB_SSL_REJECT_UNAUTHORIZED=true`, SSL jatuh ke `{ rejectUnauthorized: false }`. |
| **`DEEPSEEK_API_KEY`**, **`OPENROUTER_API_KEY`**, **`NVIDIA_API_KEY`**, **`OPENAI_API_KEY`**, **`LLM_PROVIDER_ORDER`**, **`GEMINI_MODEL`**, **`GEMINI_MODEL_CADANGAN`**, **`GEMINI_MAX_OUTPUT_TOKENS`**, **`CHAT_TOTAL_TIMEOUT_MS`** | Tidak tersedia | `lib/llmRouter.js` & `api/chat.js` hanya bergantung pada `GEMINI_API_KEY` (model `gemini-3.5-flash-lite`, `maxOutputTokens: 2048`, deadline `48s`); jika Gemini gagal/limit habis langsung ke `mockResponse` (perhitungan Faraid deterministik `lib/faraidhLokal.js` tetap utuh). |
| **`VITE_*`** | Tidak tersedia (0 entri) | Positif: tidak ada kredensial yang dapat tersuntik ke bundle frontend Vite. |
| **Target `development`** | Tidak tersedia (0 entri) | Wajar karena pengembangan lokal menggunakan berkas `.env.local` (diabaikan `.gitignore`). |

---

## 4. Hasil Verifikasi Pemisahan Production dan Preview (Tahap C & E)

| Pertanyaan Verifikasi Isolasi | Status | Bukti & Penjelasan Read-Only |
|---|---|---|
| **1. Apakah Production menggunakan konfigurasi Production?** | **PARTIAL / NOT VERIFIED** | Terdapat 5 entri khusus `target: ["production"]` (`EMAIL_*`, `APP_BASE_URL`) dan 3 entri `["preview", "production"]` (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`). Namun: (a) nilai aktual seluruh 8 variabel Production **`NOT VERIFIED`**; (b) `DB_SSL_CA` belum tersedia di Production; (c) deployment Production aktif `dpl_7ybVMth...` (`2026-11-25`) dibangun sebelum 5 env email/URL ditambahkan (`2026-11-29..30`). |
| **2. Apakah Preview branch `staging` menggunakan konfigurasi Staging?** | **PARTIAL (`FAIL` pada `GEMINI_API_KEY`)** | 12 variabel memiliki entri override khusus `target: ["preview"], gitBranch: "staging"` (`DATABASE_URL`, `JWT_SECRET`, `DB_SSL_CA`, `RESEND_API_KEY`, `EMAIL_*`, `APP_BASE_URL`, `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS`, `TRUST_PROXY`, `COOKIE_SAMESITE`). Namun **`GEMINI_API_KEY` tidak memiliki override `staging`**, sehingga `staging` memakai entri yang sama dengan Production. |
| **3. Apakah Preview branch lain tidak otomatis mendapatkan kredensial Production yang sensitif?** | **FAIL** | Entri `DATABASE_URL` (`7L3dYdSaV0WW7G3J`), `JWT_SECRET` (`9Q8CzIgQkvoPeiKN`), dan `GEMINI_API_KEY` (`7iks0qzXMc0Y9cVs`) memiliki **`target: ["preview", "production"]` dan `gitBranch: null`**. Setiap Preview branch baru selain `staging` otomatis mewarisi ketiga kredensial Production tersebut. (`gitForkProtection: true` dan `ssoProtection` membatasi akses fork luar/publik, tetapi tidak mengisolasi branch internal non-`staging`). |
| **4. Apakah `DB_SSL_CA` Staging tidak salah diterapkan pada Production?** | **PASS (Terisolasi)** | `DB_SSL_CA` (`C7Jm8CslPsxf3tJ6`) hanya terikat ke `target: ["preview"], gitBranch: "staging"`. Tidak ada entri `DB_SSL_CA` pada scope `production`. *(Namun Production wajib memasang `DB_SSL_CA` milik Supabase Production sendiri sebelum rilis).* |
| **5. Apakah JWT secret antar-environment tidak tercampur?** | **FAIL (Branch Non-`staging`) / NOT VERIFIED (Prod vs `staging`)** | Branch Preview selain `staging` mewarisi `JWT_SECRET` Production (`9Q8CzIgQkvoPeiKN`). Untuk `Production` vs `staging`, ada 2 ID berbeda (`9Q8CzIgQkvoPeiKN` vs `hgxlBDqcAdUsjNoF`), namun tanpa membaca nilai secret, ketidaksamaan nilai keduanya dan kepatuhan `>= 32` karakter di Production (`lib/auth.js:52-54, 234`) berstatus **`NOT VERIFIED`**. |
| **6. Apakah kredensial database Production dan Staging terpisah?** | **FAIL (Branch Non-`staging`) / NOT VERIFIED (Host/Nilai Prod)** | Branch Preview selain `staging` mewarisi `DATABASE_URL` Production (`7L3dYdSaV0WW7G3J`). Untuk `Production` vs `staging`, ada 2 ID berbeda (`7L3dYdSaV0WW7G3J` vs `F8dMu2zpByHn23g3`), tetapi host/string koneksi aktual Production `7L3dYdSaV0WW7G3J` **`NOT VERIFIED`** karena tidak dibaca pada audit read-only ini. |

---

## 5. Temuan Risiko dan Tingkat Keparahan (Tahap D)

Tidak ditemukan temuan `CRITICAL` pada metadata konfigurasi yang dapat diverifikasi langsung, namun terdapat **4 temuan `HIGH`** (3 terkonfirmasi + 1 `NOT VERIFIED` blocker rilis), **2 temuan `MEDIUM`**, **1 temuan `LOW`**, dan **1 catatan `INFORMATIONAL`**.

| ID Temuan | Severity | Variabel / Konfigurasi Terkait | Klasifikasi | Butuh Persetujuan Manual? |
|---|---|---|---|---|
| **`F6-H02-01`** | **HIGH** | `DATABASE_URL`, `JWT_SECRET` | Confirmed Finding | **Ya** |
| **`F6-H02-02`** | **HIGH** | `GEMINI_API_KEY` | Confirmed Finding | **Ya** |
| **`F6-H02-03`** | **HIGH** | `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY` (tipe `config`) | Confirmed Finding | **Ya** |
| **`F6-H02-04`** | **HIGH** | `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `APP_BASE_URL` | `NOT VERIFIED` (Pre-Release Blocker) | **Ya** |
| **`F6-H02-05`** | **MEDIUM** | `DB_SSL_CA` (Production) | Confirmed Gap | **Ya** |
| **`F6-H02-06`** | **MEDIUM** | Sinkronisasi Deployment Production (`dpl_7ybVMth...` vs `dpl_89Maz3j...`) | Confirmed Operational Finding | **Ya** |
| **`F6-H02-07`** | **LOW** | `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS`, `TRUST_PROXY`, `COOKIE_SAMESITE` | Confirmed Hygiene | **Ya** |
| **`F6-H02-08`** | **INFORMATIONAL** | `VITE_*`, `BREVO_API_KEY`, fallback LLM, `autoExposeSystemEnvs`, `ssoProtection`, `gitForkProtection` | Informational | Tidak (Opsional) |

### Rincian Setiap Temuan

#### `F6-H02-01` (`HIGH`) — `DATABASE_URL` dan `JWT_SECRET` Production Masih Mencakup `preview` Tanpa Pembatasan `gitBranch`
- **Variabel Terkait:** `DATABASE_URL`, `JWT_SECRET`.
- **Bukti Metadata:** Entri `7L3dYdSaV0WW7G3J` (`DATABASE_URL`) dan `9Q8CzIgQkvoPeiKN` (`JWT_SECRET`) memiliki `target: ["preview", "production"]`, `gitBranch: null`, `createdAt: 2026-10-16T09:15:08.476Z`. Entri terpisah `F8dMu2zpByHn23g3` dan `hgxlBDqcAdUsjNoF` hanya mencakup `target: ["preview"], gitBranch: "staging"`.
- **Dampak Keamanan & Operasional:** Branch Preview mana pun selain `staging` (misalnya branch PR, eksperimen fitur, atau hotfix) otomatis terkoneksi ke **Supabase Production** dan menandatangani/memverifikasi token dengan **`JWT_SECRET` Production**, sehingga pengujian Preview berisiko mencemari/menghapus data Production dan token antar-environment dapat diterima lintas lingkungan.
- **Rekomendasi Perbaikan:** Hapus target `preview` pada entri `7L3dYdSaV0WW7G3J` dan `9Q8CzIgQkvoPeiKN` di Vercel Project Settings agar hanya menargetkan **`production`**, tanpa mengubah entri override `staging`.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA** — setiap perubahan scope env Production memerlukan persetujuan manual pemilik akun.

#### `F6-H02-02` (`HIGH`) — `GEMINI_API_KEY` Tunggal Dibagi Bersama Antara `Production`, `staging`, dan Seluruh `Preview`
- **Variabel Terkait:** `GEMINI_API_KEY`.
- **Bukti Metadata:** Hanya ada 1 entri `7iks0qzXMc0Y9cVs` dengan `target: ["preview", "production"]` dan `gitBranch: null`. Tidak ada entri override untuk `Preview (gitBranch: "staging")`.
- **Dampak Keamanan & Operasional:** Production dan seluruh Preview berbagi kuota/rate limit/penagihan Google AI Studio yang sama. Pengujian beban atau penyalahgunaan di Preview (atau pada `/api/chat` Production lama sebelum rate limiter `F6-H01` dirilis) dapat menghabiskan kuota `GEMINI_API_KEY` dan menyebabkan fitur chat Production turun ke `mockResponse` (terlebih tidak ada fallback LLM lain di Vercel).
- **Rekomendasi Perbaikan:** Buat `GEMINI_API_KEY` terpisah berjenis `Sensitive` (`secret`) khusus `Preview (gitBranch: "staging")`, dan batasi entri Production `7iks0qzXMc0Y9cVs` hanya ke scope **`production`**.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA**.

#### `F6-H02-03` (`HIGH`) — Kredensial Production (`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`) Masih Bertipe `Config` (`readable-secret`)
- **Variabel Terkait:** `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`.
- **Bukti Metadata:** Entri `7L3dYdSaV0WW7G3J`, `9Q8CzIgQkvoPeiKN`, dan `7iks0qzXMc0Y9cVs` memiliki `type: "encrypted"`, `visibility: "config"`, serta ditandai Vercel **`securityIssues: ["readable-secret"]`**.
- **Dampak Keamanan & Operasional:** Nilai rahasia bertipe `config` masih dapat dibaca kembali dalam plaintext melalui Vercel Dashboard, CLI (`vercel env pull` / `vercel env ls --json`), atau API tanpa proteksi `sensitive`/`secret`, memperbesar risiko paparan kredensial jika akses akun atau token CLI terkompromi.
- **Rekomendasi Perbaikan:** Konversi ketiga kredensial Production tersebut ke tipe **Sensitive (`secret`)** setelah memverifikasi nilainya aman bersama pemilik proyek.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA**.

#### `F6-H02-04` (`HIGH` / `NOT VERIFIED`) — Nilai Konfigurasi Resend & `APP_BASE_URL` Production Tidak Dapat Diverifikasi Read-Only
- **Variabel Terkait:** `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `APP_BASE_URL`.
- **Bukti Metadata:** Kelima entri `production` (`nvgTkQyzrf2mxCVW`, `3437sv93ZlXcodOh`, `SMlwoQo17GtpDhBD`, `a3cjo8a7TNTIfHyX`, `4UkQ5UUpBceTHXZJ`) bertipe `sensitive` (`secret`), sehingga nilainya tersembunyi pada audit read-only. Selain itu, domain project Vercel hanya mencatat `warismu.vercel.app` (belum ada custom domain), sedangkan `lib/mailer.js:221-247` pada `VERCEL_ENV === 'production'` menolak mutlak `onboarding@resend.dev`, `*.resend.dev`, `*.vercel.app`, dan domain webmail gratis untuk `EMAIL_FROM_ADDRESS`, serta `lib/mailer.js:121-182, 536` menuntut `APP_BASE_URL` HTTPS valid tanpa `/#/` atau trailing slash.
- **Dampak Keamanan & Operasional:** Jika `EMAIL_FROM_ADDRESS` Production masih memakai `onboarding@resend.dev` atau domain belum terverifikasi DNS di Resend, atau `APP_BASE_URL` memuat `/#/`, maka segera setelah kode `staging` dirilis ke `main`, alur registrasi, verifikasi email, dan reset password Production akan gagal (`503` atau tautan email tidak valid).
- **Rekomendasi Perbaikan:** Pemilik akun perlu memeriksa langsung di Vercel Dashboard (secara privat) dan Resend Dashboard bahwa domain kustom pengirim berstatus `Verified` (SPF/DKIM/DMARC), `EMAIL_PROVIDER=resend`, `EMAIL_FROM_ADDRESS=noreply@<domain-terverifikasi>`, `EMAIL_FROM_NAME=WarisMu`, `APP_BASE_URL=https://warismu.vercel.app`, dan `RESEND_API_KEY` valid untuk domain Production tersebut.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA**.

#### `F6-H02-05` (`MEDIUM`) — `DB_SSL_CA` Belum Tersedia pada Scope `Production`
- **Variabel Terkait:** `DB_SSL_CA` (dan `DB_SSL_REJECT_UNAUTHORIZED`).
- **Bukti Metadata:** `DB_SSL_CA` (`C7Jm8CslPsxf3tJ6`) hanya ada pada `target: ["preview"], gitBranch: "staging"`. Tidak ada entri `DB_SSL_CA` untuk `production`.
- **Dampak Keamanan & Operasional:** Saat kode `lib/db.js:88-104` dari `staging` dirilis ke Production nanti, ketiadaan `DB_SSL_CA` akan membuat koneksi `pg.Pool` Production jatuh ke `{ rejectUnauthorized: false }` sehingga strict TLS validation terhadap pooler Supabase Production tidak aktif.
- **Rekomendasi Perbaikan:** Unduh sertifikat Root CA resmi dari **Supabase Dashboard proyek Production** (*Project Settings → Database → SSL Configuration*) dan pasang sebagai env var **`DB_SSL_CA`** bertipe `Sensitive` (`secret`) pada scope **`production`** saat jendela persiapan rilis Production.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA**.

#### `F6-H02-06` (`MEDIUM`) — Variabel Email & `APP_BASE_URL` Production (`2026-11-29..30`) Belum Aktif pada Deployment Production Live (`2026-11-25`)
- **Variabel/Konfigurasi Terkait:** Deployment Production `dpl_7ybVMthWeuyEWix3TsstpMwTpQGv` vs 5 build Production gagal hingga `dpl_89Maz3jcaFYTWydU3meS9ne9GYwL` (`● Error`).
- **Bukti Metadata:** `vercel inspect https://warismu.vercel.app` menunjukkan Production aktif `dpl_7ybVMthWeuyEWix3TsstpMwTpQGv` (commit `19b9e2d`, `2026-11-25`) — sebelum 5 env `production` ditambahkan/diperbarui pada `2026-11-29..30`. Lima build Production berikutnya (`dpl_Bf7C8V76...`, `dpl_7dV2GG4T...`, `dpl_5EfjE6ix...`, `dpl_EJzFuNL7...`, `dpl_89Maz3jc...`) semuanya `ERROR` dengan `errorCode: exceeded_serverless_functions_per_deployment`: batas Hobby **12 fungsi**, sedangkan `main` memiliki **14 berkas `.js` di `api/`** (6 endpoint + 8 helper `api/lib/*`). `staging` hanya 6 fungsi karena helper sudah direlokasi ke `lib/` root.
- **Dampak Keamanan & Operasional:** Konfigurasi env Production terbaru belum berjalan di runtime live Production saat ini. Namun deployment ulang ke `main` **tidak boleh** dilakukan sebelum prasyarat `F6-H02`, `F6-H03`, dan `F6-H04` tuntas.
- **Rekomendasi Perbaikan:** Tahan seluruh deployment Production sampai seluruh perbaikan env Production, domain Resend, dan migrasi DB Production disetujui.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA**.

#### `F6-H02-07` (`LOW`) — Paritas Pengaturan Runtime Auth/Cookie Tidak Diset Eksplisit di `Production` & Warning `readable-secret` pada TTL Config
- **Variabel Terkait:** `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS`, `TRUST_PROXY`, `COOKIE_SAMESITE`.
- **Bukti Metadata:** Keempatnya hanya ada pada `Preview (staging)` (bertipe `config`; 2 variabel TTL memicu peringatan `securityIssues: ["readable-secret"]` dari heuristik penamaan Vercel) dan tidak diset di `Production`.
- **Dampak Keamanan & Operasional:** Dampak langsung rendah karena kode telah menegakkan default aman (`15m`, `7`, `VERCEL=1`, `'Strict'`), namun kurang konsisten untuk audit konfigurasi antar-lingkungan.
- **Rekomendasi Perbaikan:** Set secara eksplisit `JWT_ACCESS_EXPIRES_IN=15m`, `REFRESH_TOKEN_TTL_DAYS=7`, `COOKIE_SAMESITE=Strict`, dan `TRUST_PROXY=0` pada scope `production` saat rilis Production.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** **YA** (bersama checklist rilis Production).

#### `F6-H02-08` (`INFORMATIONAL`) — Kebersihan `VITE_*`, Kebijakan Resend-Only, & Proteksi Platform Vercel
- **Konfigurasi Terkait:** `VITE_*`, `BREVO_API_KEY`, fallback LLM, `autoExposeSystemEnvs`, `ssoProtection`, `gitForkProtection`.
- **Bukti Metadata:** `0` variabel `VITE_*`, `0` `BREVO_API_KEY`, `0` fallback LLM non-Gemini, `autoExposeSystemEnvs: true`, `ssoProtection: { deploymentType: "all_except_custom_domains" }`, `gitForkProtection: true`.
- **Dampak & Rekomendasi:** Positif untuk keamanan frontend, Resend-only, dan perlindungan fork/Preview. Pertahankan kebijakan nol `VITE_*` rahasia.
- **Membutuhkan Persetujuan Manual Sebelum Tindakan?** Tidak.

---

## 6. Daftar Konfigurasi yang Belum Dapat Diverifikasi (`NOT VERIFIED`)

Sesuai batasan audit read-only dan larangan membaca/mencetak nilai rahasia maupun mengakses Supabase Production, item berikut berstatus **`NOT VERIFIED`**:

1. **Nilai Aktual & Target Koneksi `DATABASE_URL` Production (`7L3dYdSaV0WW7G3J`):** Host proyek Supabase Production, kesesuaian port Transaction Pooler (`6543` + `?pgbouncer=true`), serta bukti teknis bahwa string koneksi tersebut tidak menunjuk ke proyek `warismu-staging`.
2. **Kekuatan & Non-Kesamaan Nilai `JWT_SECRET` Production (`9Q8CzIgQkvoPeiKN`):** Apakah panjangnya memenuhi syarat `>= 32` karakter yang ditegakkan `apakahJwtSecretKuat()` (`lib/auth.js:52-54, 234`), serta verifikasi kriptografis bahwa nilainya berbeda dari entri `staging` (`hgxlBDqcAdUsjNoF`).
3. **Nilai Aktual 5 Variabel `sensitive` Production (`EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `APP_BASE_URL`):**
   - Apakah `EMAIL_PROVIDER` tepat bernilai `resend`.
   - Apakah `EMAIL_FROM_ADDRESS` sudah memakai alamat pada domain kustom sendiri (bukan `onboarding@resend.dev`, `*.vercel.app`, atau `@gmail.com`).
   - Apakah `APP_BASE_URL` tepat bernilai `https://warismu.vercel.app` (HTTPS tanpa `/#/` dan tanpa trailing `/`).
   - Apakah `RESEND_API_KEY` Production valid, aktif, dan berbeda dari kunci Preview `staging` (`IexyqDWjbZwiuw7v`).
4. **Status Verifikasi DNS Domain di Resend Dashboard:** Status `Verified` untuk SPF, DKIM, dan DMARC pada akun Resend Production.
5. **Ketersediaan Root CA Resmi Supabase Production untuk `DB_SSL_CA`:** Validasi sertifikat CA Supabase Production terhadap host pooler Production (belum dipasang di Vercel Production).

---

## 7. Rekomendasi Tindakan Berikutnya (Memerlukan Persetujuan & Eksekusi Manual Terkontrol)

Jangan melakukan perubahan langsung sebelum mendapat persetujuan pemilik proyek dan menjadwalkan jendela pemeliharaan Production:

1. **Pisahkan & Amankan Kredensial Inti Production di Vercel Dashboard (`F6-H02-01`, `F6-H02-02`, `F6-H02-03`):**
   - **Status persetujuan:** disetujui secara kondisional oleh pemilik proyek; **belum diterapkan** karena prasyarat rahasia belum tersedia.
   - **Prasyarat 1:** tambahkan `GEMINI_API_KEY` khusus `Preview (gitBranch: "staging")`, tipe `Sensitive`.
   - **Prasyarat 2:** tambahkan `DB_SSL_CA` khusus `Production`, tipe `Sensitive`.
   - Setelah itu, PATCH metadata ketiga entri bersama (`DATABASE_URL` `7L3dYdSaV0WW7G3J`, `JWT_SECRET` `9Q8CzIgQkvoPeiKN`, `GEMINI_API_KEY` `7iks0qzXMc0Y9cVs`) menjadi `target: ["production"]` dan `type: "sensitive"` **tanpa menyuplai ulang nilai rahasia** (Vercel REST API mendukung perubahan target/type tanpa `value`).
   - Verifikasi ulang metadata dengan `decrypt=false`; jangan membaca atau mencetak nilai.
2. **Verifikasi Kepatuhan Resend & `APP_BASE_URL` Production (`F6-H02-04`):**
   - Pastikan domain kustom terverifikasi DNS (SPF/DKIM/DMARC) pada akun Resend.
   - Verifikasi secara privat bahwa `EMAIL_PROVIDER=resend`, `EMAIL_FROM_ADDRESS=noreply@<domain-terverifikasi>`, `EMAIL_FROM_NAME=WarisMu`, `APP_BASE_URL=https://warismu.vercel.app`, dan `RESEND_API_KEY` Production valid.
3. **Siapkan Strict TLS Database Production (`F6-H02-05`) & Paritas Config (`F6-H02-07`):**
   - Unduh Root CA resmi dari proyek **Supabase Production** dan pasang sebagai `Sensitive` env var **`DB_SSL_CA`** khusus **`Production`**.
   - Opsional namun direkomendasikan: tambahkan `JWT_ACCESS_EXPIRES_IN=15m`, `REFRESH_TOKEN_TTL_DAYS=7`, `COOKIE_SAMESITE=Strict`, dan `TRUST_PROXY=0` pada scope **`Production`**.
4. **Validasi Ulang Read-Only Pasca-Perbaikan:**
   - Setelah pemilik proyek melakukan penyesuaian, jalankan kembali audit metadata `F6-H02` untuk memastikan seluruh kredensial sensitif Production hanya berscope `Production`, bertipe `sensitive` (`secret`), bebas peringatan `readable-secret` pada kredensial rahasia, dan `DB_SSL_CA` Production terpasang.

---

## 8. Status Akhir F6-H02

**`FAIL` (belum diperbaiki; remediasi disetujui tetapi tertunda oleh prasyarat)**

**Alasan Penetapan Status `FAIL` (Berbasis Kriteria Penyelesaian F6-H02):**
- Meskipun metadata konfigurasi berhasil diaudit secara read-only (`20/20` entri) tanpa satu pun rahasia terekspos, **syarat kelulusan *"Tidak ditemukan pencampuran kredensial Production dan Preview"* belum terpenuhi**:
  1. `GEMINI_API_KEY` masih berbagi satu entri `["preview", "production"]` tanpa pembatasan `gitBranch`, dan **belum ada override staging**.
  2. `DATABASE_URL` dan `JWT_SECRET` Production masih memiliki entri `["preview", "production"]` (`gitBranch: null`), sehingga branch Preview selain `staging` mewarisi kredensial Production.
  3. Ketiga kredensial Production tersebut masih bertipe `config` (`readable-secret`).
  4. `DB_SSL_CA` Production belum terpasang, dan seluruh nilai aktual entri `sensitive` Production (`EMAIL_*`, `APP_BASE_URL`) serta target/kekuatan `DATABASE_URL`/`JWT_SECRET` Production berstatus **`NOT VERIFIED`**.
  5. Deployment Production aktif masih `dpl_7ybVMth...` dari **2026-11-25**; lima build Production terbaru gagal karena `main` memiliki **14 fungsi** melampaui batas **12** Hobby.

**Status yang dapat dicapai setelah remediasi:**
- **`PARTIAL`** untuk metadata, setelah ketiga entri di-PATCH dan `DB_SSL_CA` Production ditambahkan.
- **Tetap `BLOCKED`** untuk runtime Production sampai `main` menerima relokasi helper `api/lib/*` → `lib/*` (atau plan dinaikkan) dan deployment Production baru dijalankan. Keduanya memerlukan persetujuan terpisah dan **tidak** dilakukan dalam F6-H02.

---

## 9. Konfirmasi Kepatuhan Keamanan Mutlak

Dengan ini dikonfirmasi secara eksplisit bahwa selama pelaksanaan audit **F6-H02**:
- **Tidak ada** Environment Variables Vercel yang diubah, ditambah, dihapus, atau dipindahkan.
- **Tidak ada** nilai rahasia, API key, password, `JWT_SECRET`, sertifikat PEM, atau connection string `DATABASE_URL` yang dibaca, dicetak ke log terminal, disalin, atau disimpan dalam laporan ini.
- **Tidak ada** deployment Production maupun Preview yang dijalankan.
- **Tidak ada** perubahan pada branch `main` (`c1a7d12`) maupun branch `staging` (`5180e4d`).
- **Tidak ada** akses, query, ataupun migrasi pada Supabase Production.
- **Tidak ada** perubahan konfigurasi project Vercel maupun file kode aplikasi.
- **Tidak ada** `git commit` maupun `git push` yang dijalankan *(hanya penulisan berkas laporan audit ini di `docs/audit/PHASE_6_H02_VERCEL_PRODUCTION_ENV_AUDIT.md`)*.

# Laporan Fase 5B — Penyelesaian Blocker Persiapan Staging WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Fase:** Fase 5B — Penyelesaian Blocker Persiapan Staging (Kode & Konfigurasi Lokal)
- **Acuan Audit:** `docs/audit/PHASE_5A_STAGING_READINESS_REPORT.md`
- **Tanggal:** 30 November 2026
- **Status Akhir:** **`READY WITH CONDITIONS`** *(Seluruh blocker kode & repositori selesai; sisa prasyarat bersifat operasional/infrastruktur eksternal di luar batasan Fase 5B).*

---

## 1. Blocker yang Ditemukan (Dari Audit Tahap 5A)

1. **Blocker Deteksi Serverless Functions Vercel (High — Batas 12 Fungsi Hobby Plan):**
   - Sebelumnya terdapat **15 file `.js`** di dalam folder `api/`: 6 endpoint API nyata + **9 file helper** di `api/lib/` (`auth.js`, `cookies.js`, `db.js`, `devProxy.js`, `faraidh.js`, `faraidhLokal.js`, `llmRouter.js`, `mailer.js`, `rateLimit.js`) tanpa awalan `_`.
   - Pada proyek non-Next.js (Vue + Vite) di **Vercel Hobby Plan** (batas maksimum **12 Serverless Functions** per deployment), Vercel menganggap setiap file `.js` di dalam `api/` yang tidak berawalan `_` atau `.` sebagai Serverless Function terpisah (`15 > 12`), sehingga berisiko menggagalkan deployment sekaligus mengekspos file helper sebagai endpoint publik tanpa default handler.
   - Selain itu, `vite.config.js` `berkasHandler()` sebelumnya belum memblokir segmen path berawalan `_` atau `.` agar konsisten dengan aturan Vercel.
2. **Blocker Keamanan `.gitignore` (Medium):**
   - `.gitignore` sebelumnya hanya mengabaikan `.env`, `.env.local`, dan `.env.*.local` — **tidak mengabaikan `.env.staging` atau `.env.production`**, sehingga berisiko membocorkan rahasia staging ke Git.
3. **Ketidaklengkapan Dokumentasi `.env.example` (Low/Medium):**
   - `.env.example` sebelumnya belum mendokumentasikan `TRUST_PROXY`, `COOKIE_SAMESITE`, `RESEND_API_KEY` aktif (masih dikomentari), syarat panjang minimal `JWT_SECRET >= 32` karakter, serta variabel opsional `OPENROUTER_SITE_URL` & `FARAIDH_TIMEOUT_MS`.
4. **Hambatan Strategi Email di Vercel Preview/Staging (High — Konfigurasi Eksternal):**
   - `lib/mailer.js:60-62` (`apakahProduksi()`) mengevaluasi `NODE_ENV === 'production' || Boolean(process.env.VERCEL)`. Karena Vercel Preview/Staging selalu menyetel `VERCEL=1` dan `NODE_ENV=production`, sender sandbox `onboarding@resend.dev` otomatis ditolak (`INVALID_EMAIL_SENDER_PRODUCTION`). Aturan keamanan produksi ini **tidak boleh dihapus atau dilonggarkan**.
5. **Prasyarat Infrastruktur Staging Eksternal:**
   - Instance Supabase Staging terpisah, Environment Variables Vercel Staging, dan branch `staging` (commit perubahan Fase 1–5B) berada di luar lingkup perubahan kode lokal dan tetap menjadi syarat operasional sebelum deployment staging.

---

## 2. Perubahan yang Dilakukan

1. **Relokasi Seluruh Helper Backend ke Root `lib/` (Rekomendasi Resmi Vercel):**
   - Seluruh direktori `api/lib/` (9 file helper) dipindahkan secara atomik ke `lib/` di root proyek (`warismu/lib/`), **di luar direktori `api/`**.
   - **Mengapa root `lib/` dipilih (bukan `api/_lib/`):**
     - Merupakan praktik terbaik resmi Vercel: modul di luar `api/` memiliki risiko **0%** terdeteksi sebagai Serverless Function atau endpoint publik, dan dibundel secara bersih oleh *Node File Trace (NFT)* Vercel melalui import statis relatif (`../lib/*.js`, `../../lib/*.js`).
     - Memisahkan kode bersama murni (seperti `lib/faraidhLokal.js` yang dipakai bersama oleh frontend `src/lib/faraidhCalculator.js` dan backend `lib/faraidh.js`) secara bersih tanpa frontend mengimpor dari folder `api/`.
   - Tidak ada perubahan logika atau perilaku pada endpoint API, mesin Faraid, maupun AI Chat.
   - `vite.config.js:43-53` diperkuat agar `berkasHandler()` secara defensif juga menolak segmen URL berawalan `_` atau `.`, menyelaraskan perilaku `vite dev` lokal dengan aturan routing Vercel.
2. **Hardening `warismu/.gitignore`:**
   - Menambahkan pola `.env.*`, pengecualian eksplisit `!.env.example` (ditempatkan setelah `.env.*`), serta `*.pem`, sambil mempertahankan `.env`, `.env.local`, `.env.*.local`, dan `.vercel`.
   - Diverifikasi langsung melalui `git -C warismu check-ignore -v`:
     - `.env`, `.env.local`, `.env.staging`, `.env.staging.local`, `.env.production`, `.env.production.local`, `.env.development`, `.vercel`, `.vercel/project.json`, `secret.pem` → **SEMUA DIABAIKAN**.
     - `.env.example` → **TIDAK DIABAIKAN** (`exit code 1`).
3. **Pembaruan Lengkap `warismu/.env.example`:**
   - Mendokumentasikan seluruh variabel wajib dan opsional kode terbaru: `DATABASE_URL`, `JWT_SECRET` (catatan wajib `>= 32` karakter & berbeda tiap environment), `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS`, `EMAIL_VERIFY_TTL_HOURS`, `PASSWORD_RESET_TTL_MINUTES`, `COOKIE_SAMESITE`, `TRUST_PROXY`, `APP_BASE_URL`, `EMAIL_PROVIDER`, `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, `EMAIL_TIMEOUT_MS`, `RESEND_API_KEY`, `BREVO_API_KEY`, plus variabel LLM & Faraid opsional — seluruhnya memakai placeholder aman tanpa satu pun rahasia aktif.
4. **Penambahan Suite Regresi Struktur & Staging (`tests/staging-readiness.test.js`):**
   - Menambahkan 3 grup pengujian otomatis (`S5B-01`, `S5B-02`, `S5B-03`) untuk mengunci jumlah Serverless Function `<= 12` (tepat 6 endpoint valid ber-`export default`), kelengkapan `.gitignore`/`.env.example` bebas rahasia, serta keutuhan guard email produksi.

---

## 3. File yang Dipindahkan dan Perubahan Import

### 3.1 File Helper yang Dipindahkan (9 File: `api/lib/*` → `lib/*`)

| No | Lokasi Lama | Lokasi Baru | Perubahan Internal File |
|---:|---|---|---|
| 1 | `api/lib/auth.js` | `lib/auth.js` | Tidak ada (`./db.js` tetap valid) |
| 2 | `api/lib/cookies.js` | `lib/cookies.js` | Tidak ada |
| 3 | `api/lib/db.js` | `lib/db.js` | Tidak ada |
| 4 | `api/lib/devProxy.js` | `lib/devProxy.js` | Tidak ada |
| 5 | `api/lib/faraidh.js` | `lib/faraidh.js` | Tidak ada (`./faraidhLokal.js` tetap valid) |
| 6 | `api/lib/faraidhLokal.js` | `lib/faraidhLokal.js` | Tidak ada (mesin Faraid 100% utuh) |
| 7 | `api/lib/llmRouter.js` | `lib/llmRouter.js` | Tidak ada (`./faraidh.js` tetap valid; AI Chat 100% utuh) |
| 8 | `api/lib/mailer.js` | `lib/mailer.js` | Tidak ada (proteksi produksi 100% utuh) |
| 9 | `api/lib/rateLimit.js` | `lib/rateLimit.js` | Tidak ada (`./db.js` tetap valid) |

*(Direktori `api/lib/` sudah tidak ada lagi di dalam `api/`.)*

### 3.2 File yang Diperbarui Path Import-nya (15 File)

| No | File | Perubahan Import |
|---:|---|---|
| 1 | `api/auth/[action].js` | `../lib/{db,auth,cookies,rateLimit,mailer}.js` → `../../lib/{db,auth,cookies,rateLimit,mailer}.js` |
| 2 | `api/chat.js` | `./lib/{faraidh,llmRouter}.js` → `../lib/{faraidh,llmRouter}.js` |
| 3 | `api/laporan.js` | `./lib/{db,auth}.js` → `../lib/{db,auth}.js` |
| 4 | `api/riwayat.js` | `./lib/{db,auth}.js` → `../lib/{db,auth}.js` |
| 5 | `src/lib/faraidhCalculator.js` | `../../api/lib/faraidhLokal.js` → `../../lib/faraidhLokal.js` |
| 6 | `vite.config.js` | `./api/lib/devProxy.js` → `./lib/devProxy.js` (+ guard `_`/`.` pada `berkasHandler`) |
| 7 | `tests/ai-chat.test.js` | `../api/lib/llmRouter.js` → `../lib/llmRouter.js` |
| 8 | `tests/auth.test.js` | `../api/lib/{auth,cookies,rateLimit}.js` → `../lib/{auth,cookies,rateLimit}.js` |
| 9 | `tests/auth-phase1.test.js` | `../api/lib/{auth,rateLimit}.js` → `../lib/{auth,rateLimit}.js` |
| 10 | `tests/auth-phase2.test.js` | `../api/lib/{auth,rateLimit}.js` → `../lib/{auth,rateLimit}.js` |
| 11 | `tests/auth-phase4.test.js` | `../api/lib/{auth,cookies,devProxy,mailer,rateLimit}.js` → `../lib/{auth,cookies,devProxy,mailer,rateLimit}.js` |
| 12 | `tests/email-phase3.test.js` | `../api/lib/{mailer,auth,rateLimit}.js` → `../lib/{mailer,auth,rateLimit}.js` |
| 13 | `tests/faraid.golden.test.js` | `../api/lib/{faraidhLokal,faraidh}.js` → `../lib/{faraidhLokal,faraidh}.js` |
| 14 | `tests/forgot-password.test.js` | `../api/lib/{auth,mailer,rateLimit}.js` → `../lib/{auth,mailer,rateLimit}.js` |
| 15 | `tests/integration/email-real.integration.mjs` | `../../api/lib/mailer.js` → `../../lib/mailer.js` |

### 3.3 File Konfigurasi & Test Lain yang Diubah / Ditambahkan
- Dimodifikasi: `.gitignore`, `.env.example`.
- Ditambahkan: `tests/staging-readiness.test.js`, `docs/audit/PHASE_5B_STAGING_BLOCKER_REPORT.md`.

---

## 4. Jumlah Endpoint Serverless Function Setelah Perbaikan

Verifikasi rekursif `Get-ChildItem -Recurse warismu/api -File -Filter *.js` dan pengujian otomatis `S5B-01`:

- **Sebelum Fase 5B:** **15 file `.js`** di dalam `api/` (**melampaui** batas 12 fungsi Vercel Hobby Plan; 9 di antaranya adalah file helper).
- **Sesudah Fase 5B:** **6 endpoint Serverless Function** (**50% di bawah batas 12 fungsi Vercel Hobby Plan**, 0 file helper di dalam `api/`):

| No | File Serverless Function | Rute HTTP | Default Handler Terverifikasi |
|---:|---|---|---|
| 1 | `api/auth/[action].js` | `POST /api/auth/:action` (`verify-email`, `resend-verification`, `refresh`, `logout`, `forgot-password`, `validate-reset-token`, `reset-password`, dst.) | `export default` (`function`) — PASS |
| 2 | `api/auth/login.js` | `POST /api/auth/login` (delegasi ke `./[action].js`) | `export default` (`function`) — PASS |
| 3 | `api/auth/register.js` | `POST /api/auth/register` (delegasi ke `./[action].js`) | `export default` (`function`) — PASS |
| 4 | `api/chat.js` | `POST /api/chat` (`vercel.json` `maxDuration: 60`) | `export default` (`function`) — PASS |
| 5 | `api/laporan.js` | `POST /api/laporan` | `export default` (`function`) — PASS |
| 6 | `api/riwayat.js` | `GET / POST / DELETE /api/riwayat` | `export default` (`function`) — PASS |

---

## 5. Hasil Pengujian

| Pemeriksaan | Perintah | Hasil | Detail |
|---|---|---|---|
| **Automated Test Suite** | `npm --prefix warismu test` | **80/80 PASS** (`0 fail`, `0 skipped`, `4596.20 ms`) | Naik dari 77/77 (+3 test baru `S5B-01`–`S5B-03`). Seluruh suite lulus tanpa regresi: `ai-chat` (6/6), `auth-phase1` (6/6), `auth-phase2` (11/11), `auth-phase4` (7/7), `auth` (10/10), `email-phase3` (6/6), `faraid.golden` (26/26), `forgot-password` (5/5), `staging-readiness` (3/3). |
| **Production Build** | `npm --prefix warismu run build` | **PASS** (Exit Code `0`) | `vite v8.3.4`, `60 modules transformed`, `1.69 s` (`dist/index.html` `1.37 kB`, `index-BXqGb59m.css` `122.53 kB`, `index-wEFb8Ftz.js` `323.20 kB`). Bundling frontend `src/lib/faraidhCalculator.js` → `../../lib/faraidhLokal.js` sukses bersih. |
| **Syntax Check Integrasi** | `node --check warismu/tests/integration/email-real.integration.mjs` | **PASS** (Exit Code `0`) | Import `../../lib/mailer.js` valid secara sintaks ESM. |
| **Verifikasi `.gitignore`** | `git -C warismu check-ignore -v ...` | **PASS** | `.env`, `.env.local`, `.env.staging`, `.env.staging.local`, `.env.production`, `.env.production.local`, `.env.development`, `.vercel`, `.vercel/project.json`, `secret.pem` diabaikan; `.env.example` **tidak diabaikan** (exit code `1`). |

---

## 6. Status Strategi Email Staging

- **Proteksi Keamanan Produksi (`lib/mailer.js:60-62, 196-213`):** **100% UTUH — TIDAK DILONGGARKAN.** `onboarding@resend.dev` tetap ditolak (`INVALID_EMAIL_SENDER_PRODUCTION`) dan `localhost` tetap ditolak (`INVALID_APP_BASE_URL`) setiap kali `NODE_ENV=production` atau `VERCEL` aktif (terverifikasi kembali pada `E3-04`, `L4-06`, dan `S5B-03`).
- **Status Pengiriman Email Staging Nyata Saat Ini:** **`NOT TESTED` pada Vercel Staging** (belum ada deployment staging dan belum ada kredensial staging yang dikonfigurasi; pengujian live sejauh ini hanya pada lokal via `onboarding@resend.dev` → `delivered@resend.dev` di Fase 3).

### Perbandingan & Rekomendasi Strategi Email Staging (Tanpa Mengubah Aturan Produksi)

| Opsi Strategi | Estimasi Biaya | Kompatibel `lib/mailer.js` di Vercel Staging? | Risiko Kirim ke Publik | Rekomendasi |
|---|---|---|---|---|
| **Opsi A — Brevo Free Tier (`EMAIL_PROVIDER=brevo`) + Verified Single Sender** | **Rp 0** (300 email/hari gratis, tanpa beli domain) | **YA, langsung lolos** (`lib/mailer.js:205` hanya memblokir webmail gratis untuk Resend; teruji di `S5B-03`). | **Rendah** bila hanya dipakai tester internal memakai alamat email tim/alias `+staging` & akses staging terbatas. | **Paling Ekonomis & Tercepat** untuk memulai staging hari ini tanpa membeli domain & tanpa melonggarkan kode produksi. |
| **Opsi B — Resend (`EMAIL_PROVIDER=resend`) + Subdomain Terverifikasi DNS (`noreply@staging.<domain>`)** | **Rp 0** Resend Free (3.000/bln) + biaya 1 domain murah (mis. `.my.id` ~Rp 15rb–Rp 50rb/thn) | **YA, langsung lolos** (`S5B-03`) + **100% parity** dengan Resend produksi (SPF/DKIM/DMARC ikut teruji!). | **Rendah** (bisa memakai alamat sink resmi `delivered@resend.dev` untuk uji otomatis & inbox tim internal untuk E2E manual). | **Paling Aman & Ideal** menuju produksi karena langsung memvalidasi konfigurasi DNS & Resend yang sama dengan produksi. |
| **Opsi C — Email Sandbox / Catch-All Pihak Ketiga (mis. Mailtrap Sandbox)** | Gratis terbatas / berbayar | **TIDAK langsung** (butuh adapter SMTP/API baru di luar `brevo`/`resend`, tidak menguji jalur Resend/Brevo nyata). | **Nol** (semua email tertangkap sandbox). | Tidak disarankan saat ini karena menambah kode adapter baru yang tidak digunakan di produksi. |

> [!TIP]
> **Rekomendasi Konkret:**
> 1. **Jika belum memiliki domain sendiri:** Gunakan **Opsi A (`EMAIL_PROVIDER=brevo` + Verified Single Sender)** khusus pada Environment Variables **Vercel Staging** agar seluruh alur verifikasi & reset password dapat diuji nyata di staging dengan biaya Rp 0 tanpa mengubah 1 baris pun kode produksi.
> 2. **Jika sudah/akan mendaftarkan domain proyek (`.my.id` / `.id` / `.com`):** Gunakan **Opsi B (`EMAIL_PROVIDER=resend` + `EMAIL_FROM_ADDRESS=noreply@staging.<domain>`)** agar staging sekaligus memverifikasi DNS SPF/DKIM/DMARC untuk produksi.

---

## 7. Blocker yang Masih Tersisa (Infrastruktur & Operasional Eksternal)

Seluruh blocker **di level kode dan konfigurasi repositori** sudah selesai. Yang tersisa adalah prasyarat operasional/eksternal yang secara eksplisit berada di luar batasan Fase 5B:

1. **Git Branching & Commit Staging:** Seluruh perubahan Fase 1–5B masih berada di working tree lokal pada branch `main` (belum dibuat branch `staging` dan belum di-commit/di-push ke branch staging). *Jangan push langsung ke `main`/production.*
2. **Provisioning Database Supabase Staging:** Proyek Supabase Staging terpisah belum dibuat dan skema SQL (`db/schema.sql` → `db/migrations/002_rls_and_indexes.sql`) belum dijalankan pada instance Postgres staging nyata (termasuk smoke test live query `make_interval` di `lib/rateLimit.js` & RLS role `postgres`).
3. **Konfigurasi Environment Variables & Deployment Vercel Staging:** Proyek/environment Vercel Staging terpisah belum dikonfigurasi dengan `DATABASE_URL` staging, `JWT_SECRET` baru (`>= 32` byte, berbeda dari produksi), `APP_BASE_URL` HTTPS staging stabil, serta kredensial email staging sesuai opsi yang dipilih (Opsi A Brevo atau Opsi B Resend berdomain).
4. **Pengujian End-to-End (E2E) Browser & Email Nyata di Staging:** Masih berstatus `NOT TESTED` sampai 3 langkah infrastruktur di atas tersedia.

---

## 8. Status Akhir

**Status Akhir: `READY WITH CONDITIONS`**

- **Kesiapan Kode & Repositori:** **100% SIAP** untuk deployment staging (6 Serverless Functions `<= 12` Vercel Hobby limit, 0 helper di dalam `api/`, `.gitignore` & `.env.example` aman dan terverifikasi, proteksi email produksi utuh, **80/80 automated test PASS**, **production build PASS**).
- **Kondisi Sebelum Deploy & Uji Staging (Tahap 5C):** Menyelesaikan 3 langkah operasional eksternal (commit ke branch `staging`, provisioning DB Supabase Staging dengan `schema.sql` → `002_rls_and_indexes.sql`, dan pengisian Environment Variables Vercel Staging beserta pilihan kredensial email staging Opsi A atau Opsi B).

# Laporan Uji Integrasi Lokal Email Resend — WarisMu (Fase 3)

- **Proyek:** WarisMu — Aplikasi Perhitungan Hukum Waris Islam (Faraid) & Chatbot Konsultasi AI
- **Lingkungan Pengujian:** Lokal / Development (`NODE_ENV` non-production, tanpa `VERCEL`)
- **Provider Email:** Resend HTTP API (`https://api.resend.com/emails`) dengan sender uji gratis `onboarding@resend.dev`
- **Tanggal Pengujian:** 30 November 2026
- **Kategori Status:** `PASS` | `PARTIAL` | `BLOCKED` | `NOT TESTED`

---

## 1. Konfigurasi Lokal yang Digunakan (Tanpa Rahasia)

Konfigurasi aktif pada `warismu/.env.local` (di-gitignore; **tidak pernah ditulis ke source code** dan nilai API key tidak dicetak):

| Variabel Environment | Nilai / Status di `.env.local` | Catatan |
|---|---|---|
| `EMAIL_PROVIDER` | `resend` | Dipilih secara eksplisit sebagai satu-satunya provider aktif. |
| `RESEND_API_KEY` | `[TERISI — REDACTED]` | Dibaca dari environment `.env.local` saat runtime; tidak pernah ditulis ke kode atau log. |
| `EMAIL_FROM_NAME` | `WarisMu` | Identitas nama pengirim aplikasi. |
| `EMAIL_FROM_ADDRESS` | `onboarding@resend.dev` | Diizinkan khusus untuk pengembangan/pengujian lokal (`!apakahProduksi()`). |
| `APP_BASE_URL` | `http://localhost:5173` | Diizinkan khusus untuk pengembangan lokal; tetap ditolak pada lingkungan produksi. |

### Konfirmasi Keamanan Produksi (Tidak Dilonggarkan)
Validasi pada `api/lib/mailer.js:186-214` dan `api/lib/mailer.js:116-146` **tetap utuh 100%**:
- `onboarding@resend.dev` (domain `resend.dev`) tetap **DITOLAK** (`INVALID_EMAIL_SENDER_PRODUCTION`) ketika `NODE_ENV === 'production'` atau `VERCEL` aktif.
- `http://localhost:5173` tetap **DITOLAK** (`INVALID_APP_BASE_URL`) pada lingkungan produksi.
- Domain `@*.vercel.app` tetap **DITOLAK** (`INVALID_EMAIL_SENDER_DOMAIN`) pada semua lingkungan.
- Konfigurasi Vercel production dan database Supabase production **tidak disentuh**.

---

## 2. Kendala Ditemukan & Perbaikan Ruang Lingkup Lokal

1. **Duplikasi Variabel pada `.env.local`:**
   - **Temuan:** Baris 52–55 pada `warismu/.env.local` masih memuat variabel lama `EMAIL_PROVIDER=brevo` dan `EMAIL_FROM_ADDRESS=thopanrahman@gmail.com` di atas blok Resend baru (baris 58–62).
   - **Perbaikan:** Menonaktifkan (mengomentari) 4 baris Brevo lama tersebut agar hanya konfigurasi Resend lokal yang aktif, tanpa menyentuh maupun mencetak `RESEND_API_KEY`.
2. **Resolusi Path & Prioritas Duplikat di `tests/integration/email-real.integration.mjs`:**
   - **Temuan:** `muatEnvLokal()` sebelumnya hanya mencari `.env.local` di `process.cwd()` (gagal memuat `warismu/.env.local` bila dijalankan dari direktori induk) dan memakai perilaku *first-key-wins* terhadap kunci duplikat dalam file.
   - **Perbaikan:** Mengubah pencarian file menjadi relatif terhadap `import.meta.url` (`../../.env.local`) dengan fallback `process.cwd()`, serta mempertahankan prioritas variabel shell sambil membiarkan baris terakhir di dalam `.env.local` menimpa duplikat sebelumnya.
3. **Penambahan Assertion Unit Test Lokal vs Produksi (`tests/email-phase3.test.js`):**
   - Menambahkan assertion eksplisit pada `E3-04` untuk memastikan `EMAIL_PROVIDER=resend` + `EMAIL_FROM_ADDRESS=onboarding@resend.dev` + `APP_BASE_URL=http://localhost:5173` mengembalikan `ok: true` di mode `development`, sekaligus tetap mengembalikan `INVALID_EMAIL_SENDER_PRODUCTION` di mode `production`.

---

## 3. Hasil Pengujian Integrasi Nyata Resend (Lokal)

Untuk mematuhi batasan **tidak mengirim email ke pengguna sungguhan tanpa persetujuan**, pengujian nyata dijalankan terhadap alamat penerima simulasi resmi dari Resend (**`delivered@resend.dev`**), yang mengeksekusi permintaan HTTPS sungguhan ke `https://api.resend.com/emails` memakai `RESEND_API_KEY` asli dan sender `WarisMu <onboarding@resend.dev>`.

| Jenis Email | Perintah Uji | Penerima Uji | Status | Bukti Respons Provider Resend |
|---|---|---|---|---|
| **Verifikasi Email** | `node warismu/tests/integration/email-real.integration.mjs delivered@resend.dev --jenis=verify` | `delivered@resend.dev` | **`PASS`** | `provider: 'resend'`, `messageId: '01a22b6e-4811-7544-9ff2-8c766b50f41d'` |
| **Reset Password** | `node warismu/tests/integration/email-real.integration.mjs delivered@resend.dev --jenis=reset` | `delivered@resend.dev` | **`PASS`** | `provider: 'resend'`, `messageId: '01a22b6e-f1e9-794a-bca4-270d5ea9ac87'` |

- **Keamanan Log Terverifikasi:** Output terminal tidak menampilkan `RESEND_API_KEY`, tidak menampilkan token 64-hex, dan tidak menampilkan tautan rahasia.
- **Verifikasi Kotak Masuk Pribadi (Opsional — Dengan Persetujuan Pengguna):** Jika Anda ingin melihat tampilan HTML & teks email secara langsung di kotak masuk Gmail pemilik akun Resend, Anda dapat menjalankan perintah berikut dari folder `warismu/`:
  - `node tests/integration/email-real.integration.mjs <email-pemilik-akun-resend> --jenis=verify`
  - `node tests/integration/email-real.integration.mjs <email-pemilik-akun-resend> --jenis=reset`

---

## 4. Hasil Test Keseluruhan & Build

### 4.1 Automated Test Suite (`npm --prefix warismu test`)
- **Status:** **`PASS` — 70/70 PASS, 0 FAIL, 0 SKIPPED** (`6385.89 ms`)
- Rincian per suite:
  - `tests/email-phase3.test.js`: **6/6 PASS** (termasuk verifikasi `onboarding@resend.dev` diizinkan lokal & tetap diblokir di produksi)
  - `tests/auth.test.js`: **10/10 PASS**
  - `tests/auth-phase1.test.js`: **6/6 PASS** (`H-01`–`H-04` utuh)
  - `tests/auth-phase2.test.js`: **11/11 PASS** (`M-01`–`M-10` utuh)
  - `tests/forgot-password.test.js`: **5/5 PASS**
  - `tests/faraid.golden.test.js`: **26/26 PASS** (0 regresi Faraid)
  - `tests/ai-chat.test.js`: **6/6 PASS** (0 regresi AI Chat)

### 4.2 Production Build (`npm --prefix warismu run build`)
- **Status:** **`PASS` (Exit Code 0)**
- Output: `vite v8.3.4`, `59 modules transformed`, selesai dalam `1.78 s` (`dist/index.html` `1.37 kB`, `dist/assets/index-BXqGb59m.css` `122.53 kB`, `dist/assets/index-DjcR12v4.js` `322.69 kB`).

---

## 5. Kendala & Batasan Sender Gratis `onboarding@resend.dev`

1. **Batasan Penerima Sandbox Resend:** Dengan sender gratis `onboarding@resend.dev` (tanpa domain sendiri yang diverifikasi), Resend hanya mengizinkan pengiriman ke **alamat email pemilik akun Resend sendiri** dan **alamat uji resmi Resend** (`delivered@resend.dev`, `bounced@resend.dev`, `complained@resend.dev`). Mencoba mengirim ke alamat email pengguna lain akan ditolak Resend dengan HTTP 403 (`You can only send testing emails to your own email address`).
2. **Batas Kecepatan (Rate Limit) Resend Free Tier:** Maksimal ~2 request/detik dan kuota harian/bulanan terbatas (cukup untuk pengembangan lokal & demo terbatas).
3. **Pemblokiran Otomatis di Produksi:** `api/lib/mailer.js` secara sengaja memblokir `onboarding@resend.dev` dan `localhost` saat `NODE_ENV=production` atau `VERCEL` aktif, sehingga tidak akan lolos ke produksi tanpa konfigurasi domain pengirim yang sah.

---

## 6. Status Kesiapan Integrasi

| Lingkup | Status | Penjelasan |
|---|---|---|
| **Pengujian Lokal / Development (Resend `onboarding@resend.dev`)** | **`PASS`** | Kedua alur email nyata (**Verifikasi Email** & **Reset Password**) terverifikasi diterima langsung oleh Resend HTTP API dengan `messageId` valid; 70/70 unit test & build lulus tanpa regresi. |
| **Pengiriman Produksi (Semua Pengguna Publik)** | **`BLOCKED`** | Masih memerlukan konfigurasi produksi: verifikasi domain pengirim sendiri (SPF/DKIM/DMARC) untuk Resend *atau* sender/domain terverifikasi untuk Brevo, plus pengisian Environment Variables di Vercel Production (`APP_BASE_URL` HTTPS). |
| **Uji E2E Klik Tautan di Browser & Supabase Live** | **`NOT TESTED`** | Belum dijalankan karena tidak menyentuh database Supabase produksi maupun menjalankan sesi browser interaktif ke akun pengguna sungguhan. |

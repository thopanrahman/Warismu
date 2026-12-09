# Laporan Implementasi Fase 3 — Integrasi Email Transaksional WarisMu (C-01)

- **Proyek:** WarisMu — Aplikasi Perhitungan Hukum Waris Islam (Faraid) & Chatbot Konsultasi AI
- **Dokumen Rujukan:** `docs/audit/AUTHENTICATION_AUDIT.md`, `docs/audit/PHASE_1_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_2_IMPLEMENTATION_REPORT.md`
- **Tanggal Implementasi:** 30 November 2026
- **Kategori Status:** `PASS` | `PARTIAL` | `BLOCKED` | `NOT TESTED`

---

## 1. Hasil Audit Konfigurasi Email Sebelumnya

Pemeriksaan dilakukan secara langsung terhadap `api/lib/mailer.js`, `api/auth/[action].js`, `.env.example`, `.env.local` (tanpa mencetak nilai rahasia), `index.html`, `vercel.json`, `vite.config.js`, 5 halaman autentikasi frontend, dan `tests/integration/email-real.integration.mjs`.

### Tabel Status 6 Variabel Konfigurasi Email (Lingkungan Lokal `.env.local` & Template `.env.example`)

| Variabel | Status Lokal (`.env.local`) | Status Produksi (Vercel) | Keterangan Audit |
|---|---|---|---|
| `EMAIL_PROVIDER` | **Sudah tersedia dan benar** (`brevo`) | **NOT TESTED** *(di luar akses)* | Memilih provider utama secara eksplisit (`brevo` atau `resend`). |
| `BREVO_API_KEY` | **Belum tersedia** *(masih dikomentari pada baris 53)* | **NOT TESTED** *(di luar akses)* | Penyebab utama `C-01`: API key Brevo belum aktif di `.env.local`. |
| `RESEND_API_KEY` | **Belum tersedia** *(tidak didefinisikan)* | **NOT TESTED** *(di luar akses)* | Tidak diperlukan bila memilih `EMAIL_PROVIDER=brevo`; wajib bila memilih `EMAIL_PROVIDER=resend`. |
| `EMAIL_FROM_ADDRESS` | **Tersedia tetapi belum benar untuk produksi Resend / butuh verifikasi Brevo** | **NOT TESTED** *(di luar akses)* | Di `.env.local` berisi alamat `@gmail.com` pribadi (untuk Brevo wajib diverifikasi sebagai *Verified Sender*; untuk Resend produksi tidak diizinkan & wajib domain sendiri terverifikasi DNS). Sebelumnya `mailer.js` memiliki fallback hardcoded `warismu@gmail.com` / `onboarding@resend.dev`. |
| `EMAIL_FROM_NAME` | **Sudah tersedia dan benar** (`WarisMu`) | **NOT TESTED** *(di luar akses)* | Sesuai identitas aplikasi WarisMu. |
| `APP_BASE_URL` | **Tersedia untuk dev lokal (`http://localhost:5173`), belum aman bila terbawa ke produksi** | **NOT TESTED** *(di luar akses)* | Sebelumnya `mailer.js` masih mengizinkan URL `localhost` dikirim dalam email pada lingkungan `NODE_ENV=production` / `VERCEL`. |

### Kelemahan Kode Email yang Ditemukan Saat Audit Ulang
1. `api/lib/mailer.js` sebelumnya melakukan auto-failover ke provider kedua saat provider utama gagal/timeout (berisiko pergantian provider diam-diam & pengiriman email ganda).
2. Tidak ada validasi eksplisit terhadap `EMAIL_PROVIDER`, `EMAIL_FROM_ADDRESS` (termasuk pemblokiran `@*.vercel.app` & `onboarding@resend.dev` di produksi), maupun pemblokiran `localhost` pada `APP_BASE_URL` di produksi.
3. Klasifikasi error provider masih terlalu generik (tidak membedakan `401/403` API key salah, `429` rate limit provider, `AbortError` timeout, vs network unreachable) dan masih mencetak potongan raw response body provider ke `console.error`.
4. `index.html` dan `vercel.json` belum memasang `Referrer-Policy: no-referrer`; `VerifyEmailPage.vue` & `ResetPasswordPage.vue` masih membiarkan raw token tersisa di address bar URL hash; aksi `verify-email` & `resend-verification` di frontend belum memiliki timeout `AbortController`.

---

## 2. Status Temuan C-01

- **Status Keseluruhan `C-01`:** **`PARTIAL`** *(Infrastruktur kode, keamanan email, & unit test mock **`PASS`**; pengiriman email nyata ke inbox masih **`BLOCKED`** oleh kredensial eksternal `BREVO_API_KEY` / `RESEND_API_KEY` & verifikasi sender yang harus dikonfigurasi manual oleh pemilik proyek).*
- Tidak ada fallback diam-diam atau status sukses palsu: selama kredensial provider belum dikonfigurasi, `POST /api/auth/forgot-password` dan `POST /api/auth/resend-verification` secara jujur membalas `503 EMAIL_SERVICE_UNAVAILABLE`, sedangkan `POST /api/auth/register` mengembalikan `emailSent: false` dan langsung menginvalidasi token yang gagal dikirim.

---

## 3. Provider yang Didukung

| Provider | Nilai `EMAIL_PROVIDER` | Endpoint HTTP API | Kredensial Wajib | Persyaratan Pengirim |
|---|---|---|---|---|
| **Brevo** *(Default)* | `brevo` | `https://api.brevo.com/v3/smtp/email` | `BREVO_API_KEY` | `EMAIL_FROM_ADDRESS` diverifikasi di Brevo (*Single Sender* untuk tahap awal atau *Authenticated Domain* SPF/DKIM/DMARC untuk produksi). |
| **Resend** | `resend` | `https://api.resend.com/emails` | `RESEND_API_KEY` | Produksi **wajib domain sendiri terverifikasi DNS** (SPF/DKIM). `onboarding@resend.dev` **hanya untuk pengujian terbatas non-produksi** dan secara kode diblokir ketika `NODE_ENV=production` atau `VERCEL` aktif. |

- **Kebijakan Pemilihan Provider:** Hanya **satu provider utama** yang dipilih secara eksplisit melalui `EMAIL_PROVIDER`. Sistem **tidak** berpindah ke provider lain secara diam-diam dan **tidak** melakukan retry otomatis yang berisiko mengirim email ganda.

---

## 4. File yang Diubah & Ditambahkan pada Fase 3

*(Tidak ada perubahan skema/migrasi database pada Fase 3.)*

| No | File | Jenis | Ringkasan Perubahan |
|---:|---|---|---|
| 1 | `api/lib/mailer.js` | Diubah | Pemilihan satu provider eksplisit (`brevo`/`resend`), `validasiUrlAplikasi()` (tolak `localhost` & paksa HTTPS di produksi), `validasiKonfigurasiEmail()` (wajib `EMAIL_FROM_ADDRESS`, tolak `*.vercel.app`, tolak `onboarding@resend.dev` & webmail gratis Resend di produksi), klasifikasi error (`EMAIL_AUTH_ERROR`, `EMAIL_PROVIDER_RATE_LIMITED`, `EMAIL_PROVIDER_HTTP_ERROR`, `EMAIL_PROVIDER_TIMEOUT`, `EMAIL_PROVIDER_NETWORK_ERROR`), timeout konfigurabel (`EMAIL_TIMEOUT_MS`), sanitasi log tanpa raw body/key/token, dan tanpa retry ganda. |
| 2 | `api/auth/[action].js` | Diubah | Meneruskan `req` ke `cekEmailSiap(req)` pada `resend-verification` & `forgot-password` agar validasi URL produksi & konfigurasi provider diperiksa sebelum membuat token; menyempurnakan deteksi injeksi mock pada `deps`. |
| 3 | `index.html` | Diubah | Menambahkan `<meta name="referrer" content="no-referrer" />` untuk mencegah kebocoran URL melalui header `Referer`. |
| 4 | `vercel.json` | Diubah | Menambahkan header HTTP global `Referrer-Policy: no-referrer` pada semua rute (`/(.*)`). |
| 5 | `src/pages/VerifyEmailPage.vue` | Diubah | Menyimpan token ke state lokal lalu langsung membersihkan `?token=` dari URL address bar (`bersihkanTokenDariUrl()`), serta menambahkan timeout `AbortController` 10 detik pada `verify-email` & `resend-verification`. |
| 6 | `src/pages/ResetPasswordPage.vue` | Diubah | Menyimpan token ke `ref` lalu langsung membersihkan `?token=` dari URL address bar (`bersihkanTokenDariUrl()`) tanpa mengganggu validasi/form aktif. |
| 7 | `src/pages/LoginPage.vue` | Diubah | Menambahkan timeout `AbortController` 10 detik pada tombol `kirimUlangVerifikasi()`. |
| 8 | `src/pages/RegisterPage.vue` | Diubah | Menambahkan timeout `AbortController` 10 detik pada tombol `kirimUlangVerifikasi()`. |
| 9 | `.env.example` | Diubah | Memperjelas konfigurasi satu provider eksplisit, `EMAIL_TIMEOUT_MS`, HTTPS `APP_BASE_URL`, larangan `*.vercel.app`, serta peringatan `onboarding@resend.dev` & DNS Resend. |
| 10 | `vite.config.js` | Diubah | Menambahkan log startup status konfigurasi email (`EMAIL_PROVIDER`, keberadaan API key provider terpilih, & `EMAIL_FROM_ADDRESS`) tanpa mencetak nilai rahasia. |
| 11 | `tests/integration/email-real.integration.mjs` | Diubah | Mendukung uji pengiriman nyata untuk `--jenis=verify` maupun `--jenis=reset` memakai `validasiKonfigurasiEmail()`, keluar `BLOCKED` bila belum siap, tanpa mencetak API key atau token. |
| 12 | `tests/email-phase3.test.js` | Ditambahkan | Suite pengujian Fase 3 (`E3-01` s/d `E3-08`) mencakup seluruh 16 skenario wajib integrasi email & keamanan URL/referrer/log. |
| 13 | `tests/forgot-password.test.js` | Diubah | Menambahkan `EMAIL_FROM_ADDRESS` produksi pada `FP-13` dan menyelaraskan kode error terstandar `EMAIL_PROVIDER_HTTP_ERROR`. |

---

## 5. Perubahan Teknis Utama

1. **Satu Provider Eksplisit & Anti Email Ganda:** `kirimEmailTransaksional()` hanya memanggil `kirimViaBrevo` atau `kirimViaResend` sesuai `EMAIL_PROVIDER`, tepat satu kali tanpa retry otomatis atau pergantian provider diam-diam.
2. **Validasi Konfigurasi & Keamanan URL/Sender Produksi:**
   - `validasiUrlAplikasi(req)` menolak `localhost` / `127.0.0.1` / `[::1]` / `0.0.0.0` pada `NODE_ENV=production` atau `VERCEL` (`INVALID_APP_BASE_URL`) dan memaksa `https://` untuk domain publik.
   - `validasiKonfigurasiEmail(req)` mewajibkan `EMAIL_FROM_ADDRESS` valid, menolak `@*.vercel.app` di semua lingkungan, menolak `onboarding@resend.dev` di produksi, dan menolak domain webmail gratis (`@gmail.com`, `@yahoo.com`, `@outlook.com`, dll.) ketika `EMAIL_PROVIDER=resend` di produksi.
3. **Penanganan Error Jelas & Sanitasi Log:**
   - HTTP `401`/`403` → `EMAIL_AUTH_ERROR`; HTTP `429` → `EMAIL_PROVIDER_RATE_LIMITED`; HTTP `4xx`/`5xx` lain → `EMAIL_PROVIDER_HTTP_ERROR`; `AbortError` → `EMAIL_PROVIDER_TIMEOUT`; kesalahan jaringan lain → `EMAIL_PROVIDER_NETWORK_ERROR`.
   - `console.error` hanya mencatat `{ provider, code, status }` / `{ provider, code, reason }` tersanitasi (`sanitasiPesanLog`) — tidak pernah mencetak body respons mentah, API key, token 64-hex, atau tautan rahasia.
4. **Konten Email Dual-Format & Identitas WarisMu:** Baik verifikasi email maupun reset password menyertakan versi **HTML** (dengan `escapeHtml()` anti-XSS & identitas `WARISMU — ASISTEN WARIS ISLAM`) serta versi **plain text** dengan catatan masa berlaku (`24 jam` / `30 menit`) dan peringatan satu kali pakai.
5. **Pencegahan Kebocoran Token di Browser:** `index.html` (`<meta name="referrer" content="no-referrer" />`) + `vercel.json` (`Referrer-Policy: no-referrer`) + `bersihkanTokenDariUrl()` pada `VerifyEmailPage.vue` dan `ResetPasswordPage.vue` segera menghapus `?token=` dari address bar setelah dibaca ke memori komponen.

---

## 6. Hasil Pengujian (`npm --prefix warismu test`)

- **Status Keseluruhan:** **`PASS` — 70/70 PASS, 0 FAIL, 0 SKIPPED** (`8916.40 ms`)
- Rincian per berkas uji:
  - `tests/email-phase3.test.js`: **6/6 grup uji (`E3-01` s/d `E3-08`, mencakup 16 skenario wajib Fase 3) PASS**
  - `tests/auth.test.js`: **10/10 PASS** (0 regresi)
  - `tests/auth-phase1.test.js`: **6/6 PASS** (0 regresi Fase 1 `H-01`–`H-04`)
  - `tests/auth-phase2.test.js`: **11/11 PASS** (0 regresi Fase 2 `M-01`–`M-10`)
  - `tests/forgot-password.test.js`: **5/5 PASS** (0 regresi `FP-01`–`FP-15`)
  - `tests/faraid.golden.test.js`: **26/26 PASS** (0 regresi mesin Faraid `TC-01`–`TC-26`)
  - `tests/ai-chat.test.js`: **6/6 PASS** (0 regresi AI Chat `AI-01`–`AI-06`)

### Matriks 16 Skenario Pengujian Wajib Fase 3

| No | Skenario Wajib | ID Uji | Status |
|---:|---|---|---|
| 1 | Pengiriman email verifikasi berhasil | `E3-01`, `E3-05` | **PASS** *(Mock HTTP)* |
| 2 | Pengiriman email reset password berhasil | `E3-01`, `E3-06` | **PASS** *(Mock HTTP)* |
| 3 | API key tidak tersedia | `E3-02` | **PASS** |
| 4 | API key salah (`401`/`403`) | `E3-03` | **PASS** |
| 5 | Provider mengembalikan HTTP error (`500`/`429`) | `E3-03`, `E3-07` | **PASS** |
| 6 | Provider timeout (`AbortError`) | `E3-03` | **PASS** |
| 7 | Provider tidak dapat dihubungi (network failure) | `E3-03` | **PASS** |
| 8 | Token verifikasi kedaluwarsa (`410`) | `E3-05` | **PASS** |
| 9 | Token verifikasi digunakan ulang (`400`) | `E3-05` | **PASS** |
| 10 | Token reset kedaluwarsa (`410`) | `FP-06`, `BB-AUTH-13` | **PASS** |
| 11 | Token reset digunakan ulang (`400`) | `E3-06`, `FP-07` | **PASS** |
| 12 | Pengiriman ulang verifikasi (membatalkan token lama) | `E3-05` | **PASS** |
| 13 | Email tidak terdaftar (anti-enumerasi tanpa kirim email) | `E3-06`, `FP-02` | **PASS** |
| 14 | Password berhasil diubah & login password baru | `E3-06`, `FP-08/09` | **PASS** |
| 15 | Semua sesi lama dicabut setelah reset password (RT + AT) | `E3-06`, `P2-04` | **PASS** |
| 16 | Kegagalan email tidak menghasilkan sukses palsu & zero secret leak | `E3-03`, `E3-07`, `FP-14` | **PASS** |

---

## 7. Hasil Build (`npm --prefix warismu run build`)

- **Status:** **`PASS` (Exit Code 0)**
- Output: `vite v8.3.4`, `59 modules transformed`, selesai dalam `10.82 s` tanpa error kompilasi:
  - `dist/index.html`: `1.37 kB` (gzip `0.71 kB`)
  - `dist/assets/index-BXqGb59m.css`: `122.53 kB` (gzip `30.72 kB`)
  - `dist/assets/index-DjcR12v4.js`: `322.69 kB` (gzip `94.24 kB`)

---

## 8. Status Integrasi Provider Nyata

- **Status:** **`BLOCKED`** *(bukan `PASS` — pengujian pengiriman email nyata ke inbox belum dapat dijalankan karena `BREVO_API_KEY` pada `.env.local` masih dikomentari dan `RESEND_API_KEY` belum diisi).*
- **Bukti Verifikasi Guard Integrasi:** Eksekusi `node warismu/tests/integration/email-real.integration.mjs uji@example.com` menghasilkan:
  ```text
  [BLOCKED] Konfigurasi email belum siap untuk pengujian nyata: {
    provider: 'brevo',
    code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
    error: 'Layanan pengiriman email belum dikonfigurasi pada server.'
  }
  ```
- **Cara Menjalankan Uji Integrasi Nyata Secara Mandiri (Setelah Anda Mengisi Kredensial di `.env.local`):**
  1. Uji email verifikasi nyata:
     `node tests/integration/email-real.integration.mjs email-anda@domain.com --jenis=verify`
  2. Uji email reset password nyata:
     `node tests/integration/email-real.integration.mjs email-anda@domain.com --jenis=reset`
  *(Jalankan dari direktori `warismu/`. Skrip tidak pernah mencetak API key maupun token mentah.)*

---

## 9. Environment Variables yang Harus Dikonfigurasi Manual

Jangan membagikan nilai API key rahasia di chat atau commit ke Git (`.env.local` sudah di-gitignore). Konfigurasikan secara manual pada **`.env.local` (pengembangan lokal)** dan **Vercel Dashboard → Project → Settings → Environment Variables (Production & Preview)**:

| Variabel | Contoh Nilai Lokal (`.env.local`) | Contoh Nilai Produksi (Vercel) | Keterangan |
|---|---|---|---|
| `EMAIL_PROVIDER` | `brevo` *(atau `resend`)* | `brevo` *(atau `resend`)* | Pilih tepat **satu** provider utama. |
| `BREVO_API_KEY` | *(API key dari dashboard Brevo)* | *(API key dari dashboard Brevo)* | Wajib jika `EMAIL_PROVIDER=brevo`. |
| `RESEND_API_KEY` | *(API key dari dashboard Resend)* | *(API key dari dashboard Resend)* | Wajib jika `EMAIL_PROVIDER=resend`. |
| `EMAIL_FROM_NAME` | `WarisMu` | `WarisMu` | Nama pengirim di inbox penerima. |
| `EMAIL_FROM_ADDRESS` | `sender-terverifikasi@domain-anda.com` | `noreply@domain-anda.com` | **Dilarang `@*.vercel.app`** dan **dilarang `onboarding@resend.dev` di produksi**. Untuk Brevo bisa memakai single sender terverifikasi atau domain sendiri; untuk Resend produksi **wajib domain sendiri terverifikasi DNS**. |
| `APP_BASE_URL` | `http://localhost:5173` | `https://<domain-aplikasi-warismu>` | **Wajib HTTPS dan bukan localhost** di produksi. |
| `EMAIL_TIMEOUT_MS` | `8000` *(opsional)* | `8000` *(opsional)* | Timeout permintaan HTTP ke provider (ms). |
| `EMAIL_VERIFY_TTL_HOURS` | `24` *(opsional)* | `24` *(opsional)* | Masa berlaku tautan verifikasi email (jam). |
| `PASSWORD_RESET_TTL_MINUTES` | `30` *(opsional)* | `30` *(opsional)* | Masa berlaku tautan reset password (menit). |

---

## 10. Persyaratan DNS Jika Menggunakan Domain Pengirim Sendiri

Untuk keandalan pengiriman email produksi (tidak masuk folder spam dan wajib bila memakai **Resend** produksi), pemilik domain perlu menambahkan record DNS berikut pada penyedia DNS (Cloudflare, Niagahoster, Namecheap, dll.) sesuai instruksi persis di dashboard **Brevo** atau **Resend**:

1. **SPF (`TXT` record pada root atau subdomain pengirim, mis. `mail.domainanda.com`):**
   - Menentukan server email yang diizinkan mengirim atas nama domain Anda (mis. `include:spf.brevo.com` untuk Brevo atau record `TXT`/`MX` subdomain `send` yang diberikan Resend).
   - Catatan: Satu hostname hanya boleh memiliki **satu** record `v=spf1` (gabungkan `include:` bila sudah ada SPF lain).
2. **DKIM (`TXT` atau `CNAME` record sesuai selector provider):**
   - Menandatangani email secara kriptografis agar server penerima (Gmail/Outlook/Yahoo) memverifikasi keaslian pengirim.
   - Tambahkan 1–3 record `TXT`/`CNAME` DKIM yang dibuat otomatis oleh dashboard Brevo atau Resend hingga status domain berubah menjadi **Verified**.
3. **DMARC (`TXT` record pada `_dmarc.domainanda.com`):**
   - Disarankan mulai dengan kebijakan pemantauan lalu perketat setelah SPF & DKIM terverifikasi:
     `v=DMARC1; p=quarantine; rua=mailto:dmarc@domainanda.com; adkim=r; aspf=r` (atau `p=none` saat masa awal pemantauan).
4. **Larangan & Catatan Penting:**
   - **Jangan** menggunakan `@*.vercel.app` sebagai `EMAIL_FROM_ADDRESS` (Anda tidak memiliki kontrol DNS domain `vercel.app`).
   - **Jangan** menggunakan `onboarding@resend.dev` untuk produksi (hanya menerima pengiriman terbatas ke alamat pemilik akun Resend dan secara sengaja diblokir oleh `mailer.js` pada lingkungan produksi).
   - Status verifikasi domain saat ini **belum dapat diverifikasi (`NOT TESTED`)** karena sepenuhnya bergantung pada kepemilikan domain dan dashboard provider eksternal milik pengguna.

---

## 11. Risiko dan Pekerjaan yang Belum Selesai

1. **Aktivasi Kredensial & Uji Inbox Nyata (`C-01` — `BLOCKED`):** Pengiriman nyata ke inbox Gmail/Outlook belum teruji sampai pengguna mengisi `BREVO_API_KEY` atau `RESEND_API_KEY` dan menjalankan `email-real.integration.mjs`.
2. **Uji Integrasi Supabase PostgreSQL Nyata (`NOT TESTED`):** Eksekusi migrasi `001_auth_enhancement.sql` & `002_rls_and_indexes.sql` serta uji query langsung pada instance Supabase staging/produksi belum dilakukan.
3. **Uji E2E Browser Multi-Tab Nyata (`NOT TESTED`):** Alur klik tautan dari email nyata, scrubbing `?token=` di address bar, cookie `HttpOnly; Secure` pada HTTPS Vercel, serta sinkronisasi multi-tab nyata belum dijalankan di browser.
4. **Sisa Hardening Minor (`L-04`, `L-05`, `L-07`):**
   - `L-04`: `expiresIn: 900` & `TTL_REFRESH_HARI` dinamis, cek panjang minimum `JWT_SECRET`, serta klaim `iss`/`aud` pada JWT.
   - `L-05`: Pertimbangan memperketat `SameSite=Lax` ke `SameSite=Strict` pada cookie `warismu_rt` (`Path=/api/auth`).
   - `L-07`: Meneruskan `socket: req.socket` pada middleware lokal `vite.config.js`.
   *(Catatan: `L-01`, `L-02`, `L-03`, dan `L-06` sudah ikut tertangani pada Fase 2 dan Fase 3.)*

---

## 12. Status Kesiapan Fase 4 & Konfirmasi Batasan

- **Status Kesiapan ke Fase 4 (Final Polish, Hardening Minor `L-04/L-05/L-07`, & Uji Integrasi Staging/E2E):** **SIAP** di sisi kode aplikasi (**70/70 unit test PASS**, **build PASS**, **0 regresi**). Untuk menutup `C-01` dari `PARTIAL` menjadi `PASS` 100%, langkah manual pengguna pada Bagian 8–10 diperlukan terlebih dahulu.
- **Konfirmasi Batasan Fase 3:**
  - Database produksi Supabase **TIDAK disentuh** dan tidak ada migrasi dijalankan.
  - `.env.local` dan Environment Variables Vercel **TIDAK diubah** secara otomatis, serta tidak ada permintaan API key rahasia di percakapan.
  - Fitur perhitungan Faraid dan AI Chat **TIDAK diubah**.
  - Tidak dilakukan deployment dan tidak dilakukan `git push`.

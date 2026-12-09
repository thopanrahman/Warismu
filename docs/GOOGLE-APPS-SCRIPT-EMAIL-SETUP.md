# Panduan Setup Email Transaksional WarisMu via Google Apps Script

Dokumen ini menjelaskan langkah lengkap mengonfigurasi dan menguji layanan pengiriman email **Verifikasi Akun**, **Lupa Password**, dan **Formulir Kontak** WarisMu menggunakan **Google Apps Script Web App (`Gmail MailApp`)** sebagai pengganti Resend.

---

## Arsitektur Pengiriman Email

```text
Pengguna WarisMu (Browser)
        │
        ▼ (POST /api/auth/register | /api/auth/resend-verification | /api/auth/forgot-password | /api/kontak)
Backend WarisMu (Vercel / Node.js — lib/mailer.js)
        │  1. Generate token acak 256-bit, simpan HANYA hash SHA-256 di DB
        │  2. Buat tanda tangan HMAC-SHA256 + timestamp + nonce
        ▼ (POST JSON -> https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec)
Google Apps Script Web App (google-apps-script/Code.gs)
        │  3. Verifikasi HMAC-SHA256, jendela waktu ±5 menit, & anti-replay nonce
        │  4. Validasi tipe email, format penerima, rate limit, & sisa kuota MailApp
        │  5. Susun template HTML/teks resmi WarisMu memakai APP_BASE_URL terpercaya
        ▼ (MailApp.sendEmail)
Gmail → Kotak Masuk Email Masing-Masing Pengguna
```

> **Catatan Batasan Kuota (Penting):**
> Gmail dan Google Apps Script memiliki **batas kuota pengiriman harian** yang ditetapkan Google (umumnya **±100 penerima/hari** untuk akun `@gmail.com` gratis dan **±1.500 penerima/hari** untuk Google Workspace, dapat berubah mengikuti kebijakan Google). Layanan ini **tidak** dirancang untuk pengiriman massal tanpa batas.

---

## 1. Cara Membuat Proyek Google Apps Script (WAJIB Menggunakan `warisanmu12@gmail.com`)

> **PENTING — Identitas Pengirim Aktual:**
> `MailApp.sendEmail()` pada Google Apps Script **selalu mengirim menggunakan alamat email akun Google yang memiliki dan mengeksekusi Web App** (`Execute as: Me`). Mengatur `SENDER_NAME=WarisMu` hanya mengubah nama tampilan, **bukan** alamat pengirim.
> - **WAJIB** login, membuat proyek, dan mengotorisasi Apps Script menggunakan akun resmi **`warisanmu12@gmail.com`**.
> - **DILARANG** menggunakan akun Gmail pribadi pengembang sebagai pemilik/eksekutor Web App.
> - `Code.gs` juga memasang pengaman `Session.getEffectiveUser().getEmail()` sehingga akan **menolak pengiriman (`403 WRONG_SENDER_ACCOUNT`)** apabila Web App tidak sengaja dijalankan dari akun selain `warisanmu12@gmail.com`.

1. Keluar dari akun Google pribadi (atau buka jendela *Incognito/Profile* khusus) lalu masuk ke Google menggunakan **`warisanmu12@gmail.com`**.
2. Buka [https://script.google.com/](https://script.google.com/) lalu pastikan ikon profil di kanan atas menunjukkan **`warisanmu12@gmail.com`**.
3. Klik **New Project** (Proyek Baru) dan beri nama **`WarisMu Email Service`**.
4. Pastikan file default `Code.gs` terbuka di editor.

---

## 2. Source Code & Manifest yang Digunakan

1. Buka file [`google-apps-script/Code.gs`](../google-apps-script/Code.gs) pada repositori WarisMu, salin **seluruh isinya**, dan tempel ke file `Code.gs` di tab **Editor (`< >`)** Google Apps Script (menggantikan `function myFunction() {}`).
2. Aktifkan file manifest `appsscript.json` agar izin OAuth menggunakan prinsip *least-privilege* (hanya `script.send_mail` dan `userinfo.email`, tanpa akses baca kotak masuk Gmail):
   - Buka **Project Settings** (ikon gerigi ⚙️ di sidebar kiri).
   - Centang **Show "appsscript.json" manifest file in editor**.
   - Kembali ke **Editor (`< >`)**, klik file **`appsscript.json`**, lalu ganti seluruh isinya dengan isi [`google-apps-script/appsscript.json`](../google-apps-script/appsscript.json).
3. Tekan **Ctrl+S** (ikon Save) untuk menyimpan kedua file.

> **Penting:** Jangan menuliskan nilai `GOOGLE_APPS_SCRIPT_SECRET` atau kredensial apa pun langsung di dalam `Code.gs` atau `appsscript.json`. Seluruh rahasia disimpan di **Script Properties**.

---

## 3. Cara Mengatur Script Properties

Di editor Google Apps Script (masih login dengan **`warisanmu12@gmail.com`**):
1. Klik ikon **Project Settings** (gerigi ⚙️) di sidebar kiri.
2. Gulir ke bagian **Script Properties** lalu klik **Add script property** (atau **Edit script properties** → **Add script property**).
3. Tambahkan properti berikut satu per satu:

| Property Name | Wajib? | Nilai untuk WarisMu | Keterangan |
|---|---|---|---|
| `GOOGLE_APPS_SCRIPT_SECRET` | **Wajib** | *(salin dari `GOOGLE_APPS_SCRIPT_SECRET` di `.env.local` lokal Anda — 64 karakter hex)* | Shared secret HMAC-SHA256 minimal 32 karakter. Wajib **persis sama** dengan environment backend. |
| `APP_BASE_URL` | **Wajib** | `https://warismu.vercel.app` | URL publik utama WarisMu tanpa slash `/` di akhir. Dipakai membangun tautan `#/verifikasi-email` dan `#/reset-password`. |
| `ALLOWED_APP_ORIGINS` | **Disarankan** | `https://warismu.vercel.app,http://localhost:5173` *(tambahkan URL Preview Vercel jika dipakai)* | Daftar origin (dipisah koma) yang diizinkan sebagai override `appBaseUrl`. Origin di luar daftar otomatis diabaikan dan dikembalikan ke `APP_BASE_URL`. |
| `OFFICIAL_SENDER_EMAIL` | **Wajib** | `warisanmu12@gmail.com` | Akun pengirim resmi yang ditegakkan oleh `Code.gs` melalui `Session.getEffectiveUser().getEmail()`. |
| `SENDER_NAME` | Opsional | `WarisMu` | Nama tampilan pengirim yang tampil di kotak masuk penerima. |
| `CONTACT_RECIPIENT_EMAIL` | Opsional | `warisanmu12@gmail.com` | Alamat tujuan tunggal yang diizinkan untuk formulir kontak (`type: "contact"`). |
| `RATE_LIMIT_PER_RECIPIENT_PER_15M` | Opsional | `5` | Batas pengiriman per penerima per 15 menit pada sisi Apps Script. |
| `RATE_LIMIT_GLOBAL_PER_MINUTE` | Opsional | `20` | Batas pengiriman global per menit pada sisi Apps Script. |

4. Klik **Save script properties**.

*(Bila perlu membuat secret baru kapan saja, jalankan: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` di terminal lokal — jangan pernah commit atau tampilkan nilainya di log/laporan.)*

---

## 4. Cara Deploy Sebagai Web App (UI Google Apps Script Saat Ini)

1. Kembali ke tab **Editor (`< >`)** lalu jalankan pemeriksaan awal:
   - Pada dropdown fungsi di toolbar atas (di sebelah tombol **Run**), pilih **`checkEmailQuota`**.
   - Klik **Run**.
   - Jika diminta izin, klik **Review permissions** → pilih akun **`warisanmu12@gmail.com`** → jika muncul peringatan *"Google hasn't verified this app"*, klik **Advanced** → **Go to WarisMu Email Service (unsafe)** → **Allow** *(izin minimal: mengirim email & membaca email akun Anda sendiri)*.
   - Pastikan **Execution log** menampilkan `"configured": true`, `"senderAccountMatches": true`, `"effectiveSenderEmail": "warisanmu12@gmail.com"`, dan `"remainingDailyQuota"` > 0.
2. Di pojok kanan atas editor Apps Script, klik tombol biru **Deploy** → **New deployment**.
3. Di sisi kiri dialog *New deployment*, klik ikon gerigi ⚙️ di sebelah **Select type** → pilih **Web app**.
4. Isi konfigurasi deployment:
   - **Description**: `WarisMu Email Service v1`
   - **Execute as**: **Me (`warisanmu12@gmail.com`)**
   - **Who has access**: **Anyone** *(wajib "Anyone" agar backend Vercel dapat memanggil POST tanpa cookie sesi Google; endpoint tetap terkunci oleh HMAC-SHA256 + timestamp ±5 menit + anti-replay nonce)*
5. Klik **Deploy**.
6. Salin **Web app URL** yang berakhiran `/exec`, contoh:
   `https://script.google.com/macros/s/AKfycbxxxxxxxxxxxxxxxxxxxxxxxx/exec`

> **Catatan Pembaruan Kode:** Setiap kali mengubah kode `Code.gs` atau `appsscript.json`, klik **Deploy** → **Manage deployments** → ikon pensil (**Edit**) → ubah **Version** menjadi **New version** → klik **Deploy**. URL `/exec` tetap sama, tetapi versi baru baru aktif setelah langkah ini.

---

## 5. Konfigurasi Environment Backend WarisMu

### A. Pengembangan Lokal (`.env.local`)

Tambahkan/perbarui variabel berikut di `warismu/.env.local` (dan hapus variabel `RESEND_API_KEY` / `BREVO_API_KEY` lama):

```env
APP_BASE_URL=http://localhost:5173
EMAIL_PROVIDER=google_apps_script
EMAIL_FROM_NAME=WarisMu
CONTACT_RECIPIENT_EMAIL=warisanmu12@gmail.com
EMAIL_TIMEOUT_MS=15000
GOOGLE_APPS_SCRIPT_URL=https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec
GOOGLE_APPS_SCRIPT_SECRET=<shared-secret-minimal-32-karakter>
```

> Untuk pengujian lokal, pastikan `http://localhost:5173` (atau port dev yang dipakai) ditambahkan sementara ke `ALLOWED_APP_ORIGINS` di Script Properties agar tautan verifikasi di email mengarah ke server lokal Anda.

### B. Vercel Deployment (Preview / Staging & Production)

Buka **Vercel Dashboard → Project WarisMu → Settings → Environment Variables**, lalu atur untuk masing-masing lingkungan (**Preview** dan **Production**):

| Variabel | Preview / Staging | Production |
|---|---|---|
| `EMAIL_PROVIDER` | `google_apps_script` | `google_apps_script` |
| `GOOGLE_APPS_SCRIPT_URL` | `https://script.google.com/macros/s/.../exec` | `https://script.google.com/macros/s/.../exec` |
| `GOOGLE_APPS_SCRIPT_SECRET` | `<secret-minimal-32-karakter>` | `<secret-minimal-32-karakter>` |
| `APP_BASE_URL` | `https://<url-preview-staging>.vercel.app` | `https://<domain-produksi-warismu>` |
| `EMAIL_FROM_NAME` | `WarisMu` | `WarisMu` |
| `CONTACT_RECIPIENT_EMAIL` | `warisanmu12@gmail.com` | `warisanmu12@gmail.com` |
| `EMAIL_TIMEOUT_MS` | `15000` | `15000` |

**Penghentian Konfigurasi Lama:** Jangan hapus variabel lama (`RESEND_API_KEY`, `BREVO_API_KEY`, `EMAIL_FROM_ADDRESS`) sebelum pengiriman email Gmail nyata ke dua alamat berbeda dan formulir kontak terbukti berhasil. Setelah tervalidasi penuh, barulah hapus variabel lama tersebut.

> **Keamanan Frontend:** Jangan pernah memberi awalan `VITE_` pada `GOOGLE_APPS_SCRIPT_URL` atau `GOOGLE_APPS_SCRIPT_SECRET`. Kedua nilai ini hanya boleh dibaca oleh Serverless Function backend.

---

## 6. Cara Menguji Pengiriman Email ke Alamat Berbeda

### A. Uji Cepat Melalui Skrip Integrasi (Verifikasi 2 Email + Reset 2 Email + Formulir Kontak)

Setelah `.env.local` diisi dengan URL `/exec` dan secret yang valid, jalankan perintah berikut dari folder `warismu/`:

```bash
# 1. Uji lengkap sekaligus (verifikasi 2 email + lupa password 2 email + formulir kontak)
node tests/integration/email-real.integration.mjs alamat.pertama@gmail.com alamat.kedua@yahoo.com --jenis=all

# 2. Atau uji satu per satu:
node tests/integration/email-real.integration.mjs alamat.pertama@gmail.com alamat.kedua@yahoo.com --jenis=verify
node tests/integration/email-real.integration.mjs alamat.pertama@gmail.com alamat.kedua@yahoo.com --jenis=reset
node tests/integration/email-real.integration.mjs --jenis=contact
```

Periksa kedua kotak masuk penerima serta kotak masuk `warisanmu12@gmail.com` (untuk uji kontak) dan pastikan:
- Masing-masing penerima menerima email ke alamatnya sendiri (bukan hanya email pemilik akun).
- **Verifikasi Header `From` Aktual**: Buka detail pengirim (atau menu *Show original / Tampilkan asli* di Gmail) dan pastikan header `From:` menunjukkan **`WarisMu <warisanmu12@gmail.com>`**, bukan alamat Gmail pengembang.
- Tampilan HTML WarisMu rapi, tombol CTA berfungsi, masa berlaku tautan tampil (`24 jam` untuk verifikasi, `30 menit` untuk reset password), serta terdapat pemberitahuan keamanan.

### B. Uji End-to-End Melalui Aplikasi WarisMu

1. Jalankan `npm run dev` dan buka `/#/daftar`.
2. Daftarkan akun menggunakan **email pertama** → cek email masuk → coba login sebelum verifikasi (harus ditolak) → klik tautan verifikasi → login berhasil.
3. Ulangi pendaftaran menggunakan **email kedua yang berbeda** → cek email masuk → klik tautan verifikasi → login berhasil.
4. Uji `/#/lupa-password` dengan kedua email tersebut → buka tautan reset → ubah password → pastikan password lama ditolak dan tautan reset tidak bisa dipakai ulang.

---

## 7. Cara Melihat Kuota Pengiriman

1. Buka proyek **WarisMu Email Service** di [https://script.google.com/](https://script.google.com/).
2. Pada toolbar atas editor, pilih fungsi **`checkEmailQuota`** pada dropdown fungsi.
3. Klik **Run**.
4. Lihat panel **Execution log** di bagian bawah. Contoh keluaran:

```json
{
  "configured": true,
  "configError": null,
  "hasSecret": true,
  "appBaseUrl": "https://warismu.vercel.app",
  "senderName": "WarisMu",
  "contactRecipient": "warisanmu12@gmail.com",
  "remainingDailyQuota": 98
}
```

- `remainingDailyQuota` menunjukkan sisa jatah email `MailApp` untuk periode 24 jam berjalan.
- Selain itu, setiap respons sukses dari `doPost` juga mengembalikan angka `remainingQuota` ke backend (tanpa informasi rahasia).

---

## 8. Troubleshooting Jika Email Gagal Terkirim

| Kode / Gejala | Penyebab Utama | Solusi |
|---|---|---|
| `EMAIL_WRONG_SENDER_ACCOUNT` (`WRONG_SENDER_ACCOUNT`) | Web App dideploy/dijalankan menggunakan akun Google selain `warisanmu12@gmail.com` | Login ke `script.google.com` dengan akun **`warisanmu12@gmail.com`**, buat & deploy Web App dari akun tersebut (*Execute as: Me*), lalu perbarui `GOOGLE_APPS_SCRIPT_URL`. |
| `EMAIL_AUTH_ERROR` (respons HTML `accounts.google.com`) | Deployment Web App diset **Who has access: Only myself** | Edit deployment di Apps Script → ubah **Who has access** menjadi **Anyone** → deploy **New version**. |
| `EMAIL_AUTH_ERROR` (`INVALID_SIGNATURE`) | Nilai `GOOGLE_APPS_SCRIPT_SECRET` di backend berbeda dengan Script Properties | Pastikan nilai keduanya **persis sama** (tanpa spasi/kutip tambahan), minimal 32 karakter. |
| `EMAIL_AUTH_ERROR` (`REQUEST_EXPIRED`) | Jam sistem server lokal melenceng lebih dari 5 menit | Sinkronkan jam sistem OS (*Set time automatically*). |
| `INVALID_EMAIL_PROVIDER` | Variabel lama `EMAIL_PROVIDER=resend` masih tersimpan di `.env.local` / Vercel | Ubah `EMAIL_PROVIDER=google_apps_script` atau hapus variabel `EMAIL_PROVIDER` agar memakai default `google_apps_script`. |
| `INVALID_EMAIL_ENDPOINT_URL` | URL berakhir `/dev` bukan `/exec`, atau bukan HTTPS `script.google.com` | Salin ulang **Web app URL** yang berakhiran `/exec` dari menu **Deploy → Manage deployments**. |
| `EMAIL_PROVIDER_RATE_LIMITED` (`EMAIL_QUOTA_EXCEEDED`) | Kuota harian Gmail `MailApp` telah habis (`0`) | Periksa dengan `checkEmailQuota()`. Tunggu reset kuota 24 jam Google atau gunakan akun Google Workspace untuk kuota lebih besar. |
| Tautan di email mengarah ke domain produksi saat uji di Staging/Local | Origin Staging/Local belum masuk `ALLOWED_APP_ORIGINS` | Tambahkan origin (mis. `https://warismu-staging.vercel.app`) ke Script Properties `ALLOWED_APP_ORIGINS`. |
| Email masuk ke folder Spam | Pengirim baru dari Gmail gratis belum memiliki reputasi di inbox penerima | Tandai *Not Spam* pada email uji pertama; hindari mengirim konten promosi dan jaga volume di bawah kuota harian. |

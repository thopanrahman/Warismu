# WarisMu — Asisten Edukasi & Simulasi Waris Islam

> Platform edukasi kewarisan Islam (*faraid*) berbasis web yang menggabungkan **Kalkulator Faraid Interaktif** dan **Konsultasi AI Berbasis Percakapan** dengan **satu mesin hitung Faraid deterministik terpadu**.

**Tugas Proyek — Informatika (ITK).** Repository ini berisi **Frontend Vue 3** (`src/`), **API Serverless** (`api/`), **Skema & Migrasi PostgreSQL** (`db/`), serta **42 Automated Tests** (`tests/`). Mesin AI menggunakan rantai *fallback* **Gemini → DeepSeek (Zro) → OpenRouter → NVIDIA (fail-fast) → Mock** dengan label mode cadangan eksplisit agar aplikasi tetap stabil.

---

## Developer
- **Nama:** Thopan Rahman Hakim
- **NIM:** 11241084
- **Program Studi:** Informatika — Institut Teknologi Kalimantan
- **Website (Vercel):** [https://warismu.vercel.app](https://warismu.vercel.app)
- **GitHub Repo:** [https://github.com/thopanrahman/Warismu](https://github.com/thopanrahman/Warismu)

---

## Arah Desain (Modern Islamic Editorial & Anti-Slop)
Mengacu pada [docs/design/DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md):
- **Warna Brand:** `forest-900` `#1d3e32` (alias `waris-900`), `forest-950` `#0d231b`, `sage-500` `#728b6f`, latar `canvas` `#fbfcf9`, teks `ink-900` `#13251c`, aksen syariat `dalil-500` `#b47a18`, dan status `danger` `#b91c1c`.
- **Tipografi:** **Fraunces** (Editorial Serif untuk heading), **Plus Jakarta Sans** (UI/body), dan **Amiri** (ayat Al-Qur'an).
- **Kaidah:** 100% layout Flexbox/Grid Tailwind (tanpa `<table>` layout), aksesibel keyboard (`focus-visible`, modal `Escape`), dan bebas *AI Slop*.

---

## Fitur Utama
- **Kalkulator Faraid Interaktif (`/kalkulator`):** Simulasi instan menggunakan solver terpadu (`api/lib/faraidhLokal.js`), 3 preset kasus nyata, 16 kontrol ahli waris (inti & sekunder), pengurang kewajiban (hutang, pemakaman, wasiat maks 1/3), bar proporsi, catatan kasus khusus (*Aul*, *Radd*, *Gharrawain*, *Musytarakah*), daftar ahli waris terhalang (*mahjub*), salin, cetak, dan integrasi "Tanya AI".
- **Chatbot Konsultasi AI Hybrid (`/chat`):** Percakapan natural, kartu pelengkap data interaktif 4-bagian, mode Q&A fikih, sidebar riwayat tersimpan & pencarian, tombol salin & lapor jawaban, serta fallback mode cadangan berlabel jelas.
- **Mesin Faraid Deterministik Terpadu (*Single Source of Truth*):** Seluruh kalkulasi backend (`/api/chat`) dan frontend (`/kalkulator`) dijalankan oleh [api/lib/faraidhLokal.js](api/lib/faraidhLokal.js) — AI tidak pernah menghitung atau mengubah angka pembagian.
- **Resiliensi Multi-LLM (`api/lib/llmRouter.js`):** Fallback otomatis **Gemini → DeepSeek (Zro) → OpenRouter → NVIDIA (fail-fast ≤12s) → Mock**, pagu total 60 detik, lengkap dengan guard pencegahan salah penempatan kunci API.
- **Autentikasi Dual-Token & Keamanan (`/daftar`, `/masuk`, `/verifikasi-email`, `/lupa-password`, `/reset-password`):**
  - Verifikasi email wajib sebelum login (token 256-bit hash SHA-256, TTL 24 jam, *single-use*, resend cooldown 60 detik).
  - Short-lived Access Token JWT HS256 (15 menit, disimpan di memori JS — bukan `localStorage`) + Long-lived Refresh Token (7 hari, cookie `HttpOnly; SameSite=Lax; Path=/api/auth`, rotasi atomik dalam transaksi SQL `BEGIN/COMMIT`, deteksi *token reuse* per `family_id`, proteksi CSRF *same-origin*).
  - Lupa & Reset Password berbasis tautan email nyata via Brevo/Resend (**tanpa Console Fallback / sukses palsu**, TTL **30 menit**, pre-validasi token lewat `POST /api/auth/validate-reset-token`, pembaruan password & pencabutan seluruh sesi perangkat secara atomik dalam transaksi SQL, tanpa *auto-login*, tanpa membypass verifikasi email).
  - Rate limiting sliding-window berbasis PostgreSQL `auth_rate_limits` (+ fallback memori).
  - Migrasi otomatis sesi chat tamu (`migrasiSesiTamu`) saat login pertama kali setelah verifikasi.
- **Pustaka Faraid (`/panduan`, `/panduan/:id`):** 15 artikel edukasi fikih faraid & KHI dengan filter kategori dan dalil Arab.
- **12 Rute Halaman:** `/`, `/kalkulator`, `/chat`, `/panduan`, `/panduan/:id`, `/tentang`, `/kontak`, `/daftar`, `/masuk`, `/verifikasi-email`, `/lupa-password`, `/reset-password`.

---

## Struktur Direktori
```text
warismu/
├── .ai/CONTEXT.md                # Konteks arsitektur & invariant proyek
├── api/                          # Vercel Serverless Functions (Node.js ESM — 6 fungsi)
│   ├── auth/
│   │   ├── [action].js           # Router terpadu 8 endpoint /api/auth/*
│   │   ├── login.js              # Wrapper delegasi -> [action].js
│   │   └── register.js           # Wrapper delegasi -> [action].js
│   ├── lib/
│   │   ├── auth.js               # JWT HS256 (15m), SHA-256 hash, validasi email & password
│   │   ├── cookies.js            # Helper Cookie HttpOnly (warismu_rt)
│   │   ├── db.js                 # Singleton pg.Pool + helper transaksi atomik dalamTransaksi()
│   │   ├── faraidh.js            # Wrapper validasi 23 ahli waris & delegasi ke faraidhLokal.js
│   │   ├── faraidhLokal.js       # Mesin hitung Faraid deterministik terpadu (Single Source of Truth)
│   │   ├── llmRouter.js          # Router Multi-LLM fallback + fail-fast + mock fallback
│   │   ├── mailer.js             # Adapter email transaksional (Brevo -> Resend -> Console)
│   │   └── rateLimit.js          # Sliding-window rate limiter PostgreSQL + fallback memori
│   ├── chat.js                   # POST /api/chat (orkestrator hybrid & Q&A fikih)
│   ├── laporan.js                # POST /api/laporan (pelaporan jawaban AI)
│   └── riwayat.js                # GET/POST/DELETE /api/riwayat (riwayat sesi chat terisolasi)
├── db/
│   ├── schema.sql                # Skema PostgreSQL lengkap D1-D8
│   └── migrations/
│       ├── 001_auth_enhancement.sql
│       ├── 001_auth_enhancement_rollback.sql
│       └── 002_rls_and_indexes.sql
├── docs/                         # Arsitektur, Design System, Testing, Maintenance, & Audit Readiness
├── public/                       # Aset statis publik (favicon, 15 cover artikel panduan)
├── src/                          # Frontend SPA Vue 3 (13 komponen, 12 halaman rute)
└── tests/                        # 42 Automated Tests (faraid.golden, auth, ai-chat)
```

---

## Instalasi, Migrasi Database, & Deployment

### 1. Pengembangan Lokal
```bash
npm install
cp .env.example .env.local
```
Isi `.env.local` (jangan pernah commit file ini):
- Wajib untuk Database & Auth: `DATABASE_URL` (Supabase pooler port `6543` + `?pgbouncer=true`), `JWT_SECRET` (string acak ≥32 karakter), `APP_BASE_URL=http://localhost:5173`.
- Wajib untuk Email Transaksional (Verifikasi Email & Reset Password): `EMAIL_PROVIDER=brevo` + `BREVO_API_KEY` (atau `RESEND_API_KEY`) dan `EMAIL_FROM_ADDRESS`. **Tidak ada Console Fallback / dummy success:** bila API key kosong, endpoint forgot-password & resend mengembalikan `503 EMAIL_SERVICE_UNAVAILABLE`.
- Uji email nyata setelah API key diisi: `node tests/integration/email-real.integration.mjs email-tujuan@domain.com`.
- LLM Fallback: `LLM_PROVIDER_ORDER=gemini,deepseek,openrouter,nvidia`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`.

Jalankan server lokal (wajib gunakan `npm run dev`, bukan `npm run preview`, agar middleware API lokal aktif):
```bash
npm run dev
```

### 2. Migrasi Database Supabase
Jalankan berurutan di **Supabase SQL Editor** (semua idempotent / aman dijalankan ulang):
1. `db/schema.sql` (untuk database baru) **atau** `db/migrations/001_auth_enhancement.sql` (untuk upgrade database lama; rollback tersedia di `db/migrations/001_auth_enhancement_rollback.sql`).
2. `db/migrations/002_rls_and_indexes.sql` (mengaktifkan RLS ketat pada tabel D1–D8, indeks kinerja, dan fungsi pembersihan retensi 12 bulan `bersihkan_data_kedaluwarsa()`).

### 3. Pengujian & Build Produksi
```bash
npm test          # Menjalankan 47 unit & integration tests (Faraid, Auth/Security, Forgot Password, AI Fallback)
npm run build     # Verifikasi bundle produksi Vite ke dist/
```

### 4. Deployment ke Vercel
1. Pastikan seluruh variabel pada `.env.example` telah diisi di **Vercel Project Settings → Environment Variables** (`APP_BASE_URL=https://warismu.vercel.app`, `BREVO_API_KEY`, `OPENROUTER_API_KEY`, `LLM_PROVIDER_ORDER=gemini,deepseek,openrouter,nvidia`, dll.).
2. Pastikan migrasi SQL `001` & `002` sudah dijalankan di Supabase.
3. Push ke branch `main` GitHub untuk memicu auto-deploy Vercel.

---

## Kredit & Atribusi
- Struktur model 23 ahli waris & keluaran `PenerimaWaris` diadaptasi dari proyek open source **[Faraidh-API](https://github.com/alamrumambi/Faraidh-API)** oleh [alamrumambi](https://github.com/alamrumambi), kemudian direfaktorisasi menjadi solver deterministik terpadu WarisMu yang selaras dengan QS. An-Nisa (11, 12, 176), KHI Buku II (Pasal 171–193), dan buku *"Fikih Faraidh"* karya Dr. Khairuddin, M.Ag.
- Gambar cover Pustaka Faraid bersumber dari [Unsplash](https://unsplash.com) ([Unsplash License](https://unsplash.com/license)).
- Tipografi **Fraunces**, **Plus Jakarta Sans**, **Nunito**, dan **Amiri** dari [Google Fonts](https://fonts.google.com) (SIL Open Font License).

# Change Log — Perbaikan Hasil Peer Testing (IPPL)

Tanggal: 27 Oktober 2026
Status build: `npm run build` berhasil (48 modules transformed, tanpa error).

| ID | Masalah | Status Perbaikan | File yang Diubah |
|---|---|---|---|
| B-01 | Tombol Enter tidak mengirim pesan chat | Selesai — `@keydown.enter.exact.prevent` memanggil `kirimPesan()`; Shift+Enter tetap membuat baris baru | `src/pages/ChatPage.vue` |
| B-02 | Loading login/register berputar tanpa batas saat database/API mati | Selesai — `AbortController` dengan timeout 10 detik, `finally` selalu mematikan loading, error koneksi ditampilkan merah | `src/pages/LoginPage.vue`, `src/pages/RegisterPage.vue` |
| B-03 | Teks jawaban AI tidak bisa disalin | Selesai — tombol copy di kanan bawah bubble AI memakai `navigator.clipboard.writeText()`, ikon berubah menjadi centang selama 2 detik | `src/components/ChatBubble.vue` |
| V-01 | Pesan chat kosong/hanya spasi bisa dikirim | Selesai — validasi `trim()` sebelum pesan diproses | `src/pages/ChatPage.vue` |
| V-02 | Password lemah (contoh: `123`) bisa dipakai registrasi | Selesai — validasi frontend + backend: minimal 8 karakter, wajib huruf dan angka; pesan error tampil di bawah input | `src/pages/RegisterPage.vue`, `api/auth/register.js` |
| V-03 | Tombol kirim bisa diklik berulang saat AI membalas | Selesai — tombol kirim `disabled` saat `sedangMengetik`, dengan `opacity-50` dan `cursor-not-allowed` | `src/pages/ChatPage.vue` |
| U-01 | Tamu tidak mendapat penanda bahwa riwayat tidak disimpan | Selesai — badge `text-waris-500`: “Mode Tamu — Riwayat tidak disimpan otomatis” di bawah profil tamu | `src/components/ChatSidebar.vue` |
| U-02 | Menu navbar berdesakan di layar tablet (768px) | Terverifikasi — menu teks sudah `hidden lg:flex` dan hamburger `lg:hidden`; ditambah `aria-controls`, label aksesibel, serta drawer yang bisa di-scroll | `src/components/Navbar.vue` |

## Catatan

- Logika API lokal di `vite.config.js` tidak diubah.
- Skema database Supabase tidak diubah.
- Warna utama UI tetap memakai `waris-900` sesuai `docs/design/DESIGN_SYSTEM.md`.


---

# Change Log — Audit Menyeluruh, Penyelarasan Faraid, Dual-Token Auth, & Readiness

Tanggal: 29 November 2026  
Status test: `npm test` — **42/42 PASS** (`tests/faraid.golden.test.js`, `tests/auth.test.js`, `tests/ai-chat.test.js`).  
Status build: `npm run build` — **BERHASIL** (58 modules transformed, tanpa error).

| ID | Area | Perubahan Utama | File Terkait |
|---|---|---|---|
| F-01 | Faraid Engine (Critical) | Penyatuan mesin hitung menjadi **Single Source of Truth**; perbaikan 11 divergensi (Aul 125% -> 100%, penggabungan kartu Ayah `1/6 + Sisa`, Gharrawain, Radd dengan/tanpa pasangan, Hijab Nuqshan Ibu, Cucu & Saudara Seayah Bil Ghair, Saudari Seayah 1/6, Hijab Nenek Ayah, Ashabah Ma'al Ghair, bug Suami+Ayah tanpa Ibu) + deteksi ahli waris terhalang (*mahjub*) & Musytarakah. | `api/lib/faraidhLokal.js`, `api/lib/faraidh.js`, `src/lib/faraidhCalculator.js` |
| S-01 | Auth & Security | Transaksi SQL atomik (`dalamTransaksi`) pada rotasi refresh token (`WB-AUTH-05`), proteksi CSRF *same-origin* (`Origin`/`Referer`) & rate limit pada `/refresh` dan `/logout`, perbaikan logika cooldown `rateLimit.js`. | `api/lib/db.js`, `api/auth/[action].js`, `api/lib/rateLimit.js` |
| DB-01 | Database & Integritas | Penambahan skrip rollback migrasi 001 dan migrasi 002 (RLS ketat D1–D8, indeks `sessions`/`reports`, fungsi retensi 12 bulan `bersihkan_data_kedaluwarsa()`). | `db/schema.sql`, `db/migrations/001_auth_enhancement_rollback.sql`, `db/migrations/002_rls_and_indexes.sql` |
| AI-01 | AI & Multi-LLM Fallback | Perbaikan konfigurasi OpenRouter di `.env.local`, guard pencegahan API key OpenRouter dikirim ke OpenAI di `llmRouter.js`, dan perbaikan prioritas `deteksiPertanyaanEdukasi()` agar cerita kasus yang menyebut "anak angkat"/"aul"/"hijab" tetap masuk kalkulasi Faraid. | `.env.local`, `api/lib/llmRouter.js`, `api/chat.js`, `api/riwayat.js` |
| UI-01 | Frontend & Usability | Perbaikan 48 kemunculan bug Tailwind `danger-DEFAULT` -> `danger` di 11 file Vue (tombol "Hapus Semua" & "Coba Lagi" kembali terlihat merah), sinkronisasi reaktif auth (`warismu:auth-changed`), tambah 4 kontrol ahli waris sekunder & tampilan *Mahjub*/Kasus Khusus, perbaikan dropdown `ContactForm.vue`, hapus nomor WA dummy, tambah `Escape` di `InfoModal.vue`, dan `watch` token di `VerifyEmailPage.vue`. | `src/pages/*.vue`, `src/components/*.vue`, `src/lib/akun.js` |
| QA-01 | Testing & Docs | Penambahan Golden Test Dataset Faraid (26 kasus), suite pengujian AI & Fallback (6 kasus), perluasan Auth/Isolation tests (10 kasus), serta sinkronisasi penuh `MasterDocument.md`, `README.md`, `.ai/CONTEXT.md`, dan `docs/audit/WARISMU_READINESS_AUDIT.md`. | `tests/*.test.js`, `docs/**`, `README.md`, `package.json` |

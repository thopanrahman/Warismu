# LAPORAN AUDIT, IMPROVEMENT, DAN READINESS — WARISMU

- **Tanggal Audit & Implementasi:** 29 November 2026
- **Proyek:** WarisMu — Asisten Edukasi & Simulasi Waris Islam (Faraid)
- **Lingkup:** Frontend (`warismu/src/`), Backend Serverless (`warismu/api/`), Database (`warismu/db/`), Konfigurasi Environment & Build, Automated Tests (`warismu/tests/`), dan Dokumentasi (`docs/` & `warismu/docs/`)
- **Skor Estimasi Awal Dokumen:** 60% *(Baseline hasil audit aktual: **62,15% / ~62%**)*
- **Skor Readiness Akhir Berbasis Bukti:** **87,8% (~88%)**

---

## Ringkasan Penilaian Berbobot (Sebelum vs Sesudah)

| Aspek | Bobot | Skor Awal (Baseline) | Skor Akhir | Status Verifikasi | Bukti Peningkatan |
|---|---:|---:|---:|---|---|
| **Faraid** | 20% | 55% | **92%** | **Verified** *(khilafiyah butuh ahli)* | Penyatuan 2 mesin menjadi Single Source of Truth (`api/lib/faraidhLokal.js`), 11 bug/divergensi tuntas, **26/26 Golden Tests PASS** (paritas backend-frontend 100%, *Aul*, *Radd*, *Gharrawain*, *Mahjub*). |
| **Fitur (SRS)** | 15% | 75% | **86%** | **Partially Verified** | Routing intent Q&A vs kasus diperbaiki (`AI-01`), preservasi metadata `mode`/`selesai` di `/api/riwayat`, 4 kontrol ahli waris sekunder + tampilan *Mahjub*/Kasus Khusus aktif; gap D3/D5/FR-16 dicatat jujur. |
| **Security & Auth** | 15% | 78% | **90%** | **Verified** *(live DB `BLOCKED`)* | Transaksi SQL atomik (`BEGIN/COMMIT/ROLLBACK`) pada rotasi refresh token (`WB-AUTH-05`), proteksi CSRF *same-origin* (`WB-AUTH-05c`), rate limit `/refresh` & `/logout`, perbaikan bug cooldown DB, **10/10 Auth & Isolation Tests PASS**, 0 secret di source code. |
| **Database** | 10% | 62% | **78%** | **Partially Verified** *(live DB `BLOCKED`)* | Tambah skrip rollback `001_auth_enhancement_rollback.sql`, migrasi `002_rls_and_indexes.sql` (RLS ketat D1–D8, indeks komposit `sessions`/`reports`, fungsi retensi 12 bulan), uji isolasi `user_id` lulus (`WB-AUTH-08`). |
| **AI & Fallback** | 10% | 58% | **85%** | **Verified (Mock)** *(live API `BLOCKED`)* | Perbaikan `.env.local` (key OpenRouter dipindah ke `OPENROUTER_API_KEY` & urutan `openrouter`), guard key tertukar di `llmRouter.js`, **6/6 AI & Fallback Tests PASS** (urutan fallback, fail-fast NVIDIA, hybrid guardrail, label mock). |
| **UI/UX** | 10% | 72% | **90%** | **Verified (Build/CSS)** *(visual browser `BLOCKED`)* | 48 bug class `danger-DEFAULT` -> `danger` tuntas (terverifikasi `.bg-danger`/`.text-danger` di `dist/assets/*.css`), sinkronisasi reaktif auth (`warismu:auth-changed`), dropdown `ContactForm`, hapus WA dummy, `Escape` modal, `watch` token verifikasi. |
| **Testing & QA** | 10% | 35% | **85%** | **Verified** *(E2E browser `BLOCKED`)* | Automated tests naik dari **6 -> 42 tests (42 PASS / 0 FAIL)** meliputi Faraid Golden (26), Auth/Security/Isolation (10), AI/Fallback (6) + `vite build` sukses (`58 modules`, `1.86s`). |
| **Dokumentasi** | 10% | 55% | **92%** | **Verified** | Sinkronisasi penuh `MasterDocument.md` (PRD/SRS/UC/SDD/Design System), `docs/README.md`, `warismu/README.md`, `.ai/CONTEXT.md`, `AUTH_ARCHITECTURE.md`, `AUTH_API_SPECIFICATION.md`, `AUTH_TEST_PLAN.md`, `FARAID_ENGINE_ALIGNMENT.md`, dan `CHANGELOG.md`. |
| **Total** | **100%** | **62%** *(est. awal 60%)* | **88%** *(87,8%)* | **Target ≥80% Tercapai** | **+25,65 poin** didukung 42 automated tests, build produksi bersih, & daftar jujur 4 item `BLOCKED`. |

---

## 1. Ringkasan Kondisi Awal

Pemeriksaan awal terhadap kode sumber aktual membuktikan bahwa implementasi WarisMu sebenarnya sudah berkembang jauh melampaui dokumen `MasterDocument.md` lama, namun mengandung beberapa risiko kritis:
- **Teknologi Aktual Terverifikasi:** Vue `^3.5.42`, Vite `^8.3.0`, Vue Router `^4.6.4` (Hash Mode, 12 rute), Tailwind CSS `^3.4.19`, Font Awesome Free `^7.3.1`, Node.js ESM Serverless Functions (6 fungsi di `warismu/api/`), PostgreSQL Supabase via `pg` `^8.23.1`, `bcryptjs` `^3.0.3`, `jsonwebtoken` `^9.0.3`, dan deploy Vercel. *(Referensi lama ke Next.js/Express/FastAPI/`api/lib/gemini.js` sudah tidak relevan.)*
- **Baseline Testing Sebelum Perbaikan:** Hanya terdapat 6 test di `tests/auth.test.js` (6/6 PASS); **0 test** untuk perhitungan Faraid, **0 test** untuk Multi-LLM fallback/AI Chat, dan **0 test** untuk isolasi `/api/riwayat`.
- **Risiko Kritis Awal:** Dual Faraid engines dengan 11 divergensi (termasuk Aul 125% dan Preset #2 menggandakan kartu Ayah), 48 penggunaan class Tailwind `danger-DEFAULT` yang tidak ter-compile (tombol "Hapus Semua" & "Coba Lagi" hilang/tak terbaca), salah penempatan API key OpenRouter di `OPENAI_API_KEY`, dan bug routing cerita kasus yang menyebut "anak angkat" ke mode Q&A.

---

## 2. Hasil Audit Repository

Inventarisasi aktual pada `warismu/`:
- **Frontend (`src/`):** 12 halaman rute (`HomePage`, `KalkulatorPage`, `ChatPage`, `PanduanPage`, `PanduanDetailPage`, `AboutPage`, `ContactPage`, `RegisterPage`, `LoginPage`, `VerifyEmailPage`, `ForgotPasswordPage`, `ResetPasswordPage`), 13 komponen UI aktif, 15 artikel Pustaka Faraid lengkap dengan 15 gambar cover di `public/images/panduan/`.
- **Backend (`api/`):** 6 file endpoint serverless (`chat.js`, `riwayat.js`, `laporan.js`, `auth/[action].js`, `auth/login.js`, `auth/register.js`) + 8 modul pustaka di `api/lib/`. Jumlah fungsi (6) aman di bawah batas Vercel Hobby Plan (12).
- **Database (`db/`):** `schema.sql` (D1–D8) + `migrations/001_auth_enhancement.sql`. Sebelum perbaikan belum ada skrip rollback dan belum ada kebijakan RLS eksplisit.
- **Status Git:** Seluruh perubahan Dual-Token Auth dan perbaikan hasil audit ini berada di working tree lokal `warismu/` (belum di-commit/push ke GitHub/Vercel).

---

## 3. Temuan Masalah Sebelum Perbaikan

| ID | Tingkat Risiko | Kategori | Deskripsi Temuan | Status Akhir |
|---|---|---|---|---|
| **C-01** | **Critical** | Faraid | Duplikasi 2 mesin hitung (`api/lib/faraidhLokal.js` vs `src/lib/faraidhCalculator.js`) dengan 11 bug/divergensi: Aul 125%, kartu Ayah ganda (terpicu Preset #2), Gharrawain salah di frontend, bug Suami+Ayah menambah Ibu palsu di backend, Radd tidak jalan/mengambang, Hijab Nuqshan Ibu gagal di backend, Cucu & Saudara Seayah Bil Ghair gagal, Saudari Seayah 1/6 terlewat, Hijab Nenek Ayah salah, Ashabah Ma'al Ghair tidak memblokir. | **Fixed & Verified (26/26 PASS)** |
| **C-02** | **Critical** | AI & Fallback | Di `.env.local`, `LLM_PROVIDER_ORDER` masih `openai` (bukan `openrouter`) dan key OpenRouter (`sk-or-v1-...`) ditaruh di `OPENAI_API_KEY`, membuat fallback #3 mati dan OpenAI pasti 401. | **Fixed & Verified (Guard + Env)** |
| **C-03** | **Critical** | UI/UX | 48 kemunculan `danger-DEFAULT` di 11 file Vue tidak ter-compile di Tailwind v3 (0 match di `dist/assets/*.css`), membuat tombol "Hapus Semua" & "Coba Lagi" tak terbaca (putih di atas terang) dan pesan error auth tidak merah. | **Fixed & Verified (CSS Bundle)** |
| **H-01** | **High** | AI & Chat | `deteksiPertanyaanEdukasi()` di `api/chat.js` mengecek `kataIstilahKhusus` sebelum `kataKasus`, sehingga cerita waris asli yang menyebut `"anak angkat"` / `"aul"` / `"hijab"` nyasar ke Q&A. | **Fixed & Verified (`AI-01`)** |
| **H-02** | **High** | Auth & Security | Rotasi refresh token belum memakai transaksi SQL atomik (`BEGIN/COMMIT/ROLLBACK`), belum ada validasi `Origin`/`Referer` & rate limit pada `/refresh` & `/logout`, serta bug cooldown DB di `rateLimit.js` yang mereset `window_start`. | **Fixed & Verified (`WB-AUTH-05/05c`)** |
| **H-03** | **High** | Database | Belum ada skrip rollback migrasi 001, belum ada migrasi RLS untuk proteksi PostgREST Supabase, belum ada indeks komposit `sessions`/`reports` & fungsi pembersihan retensi 12 bulan (`NFR-25`). | **Mitigated (Migration SQL Ready) / Live Execution `BLOCKED`** |
| **H-04** | **High** | Chat & DB | `api/riwayat.js` memangkas field `mode`, `selesai`, dan `tanya_lanjutan`, sehingga riwayat Q&A lama memunculkan form 4-kartu keluarga saat dibuka ulang. | **Fixed & Verified (`WB-AUTH-08`)** |
| **M-01** | **Medium** | UI/UX Faraid | 4 kerabat sekunder (`ibu_kakek`, `saudara_tiri_seayah`, `saudari_seayah`, `saudara_saudari_tiri_seibu`) sudah ada di state namun belum tampil di UI `KalkulatorFaraid.vue`; daftar ahli waris terhalang (*mahjub*) & catatan kasus khusus belum ditampilkan di `HasilPerhitungan.vue`. | **Fixed & Verified** |
| **M-02** | **Medium** | UI/UX | `Navbar.vue` & `ChatSidebar.vue` tidak reaktif otomatis saat silent refresh gagal; `VerifyEmailPage.vue` tidak me-watch perubahan token query; `ContactForm.vue` default `topik` tidak cocok opsi (dropdown kosong); `ContactPage.vue` memakai nomor WA fiktif `+62 812-3456-7890`; `InfoModal.vue` belum menutup dengan tombol `Escape`. | **Fixed & Verified** |
| **M-03** | **Medium** | Testing | Belum ada Golden Test Dataset Faraid, belum ada uji otomatis Multi-LLM Fallback & Hybrid Chat, dan beberapa skenario `AUTH_TEST_PLAN.md` (`BB-AUTH-13/20`, `WB-AUTH-05/07/08`) belum ditulis di `tests/`. | **Fixed & Verified (42/42 PASS)** |
| **M-04** | **Medium** | Dokumentasi | `MasterDocument.md` (SRS/SDD), `README.md`, `.ai/CONTEXT.md`, `AUTH_ARCHITECTURE.md`, `AUTH_API_SPECIFICATION.md`, `AUTH_TEST_PLAN.md`, `FARAID_ENGINE_ALIGNMENT.md`, dan `CHANGELOG.md` tidak sinkron dengan implementasi aktual. | **Fixed & Verified** |
| **L-01** | **Low** | SRS / DB Gap | Tabel D3 (`consultations`) belum ditulis oleh `api/chat.js`, tabel D5 (`prompts`) belum dipakai dinamis (`NFR-09/22`), dan `FR-16` verifikator otomatis "sumber tidak ditemukan" belum diimplementasikan. | **Documented as Open Gap (Deferred)** |

---

## 4. Perubahan yang Dilakukan

1. **Penyatuan Mesin Faraid (*Single Source of Truth*):**
   - Menulis ulang `api/lib/faraidhLokal.js` menjadi `SolverFaraidTerpadu` deterministik yang mengekspor `hitungFaraidDetail()` (dengan daftar *mahjub*, `kasus_khusus`, `catatan_khusus`, `asal_masalah`) dan `hitungFaraidLokal()` (kompatibel 100% dengan kontrak lama).
   - Merefaktor `src/lib/faraidhCalculator.js` agar mengimpor langsung `hitungFaraidDetail` dari `../../api/lib/faraidhLokal.js` sehingga tidak ada lagi duplikasi algoritma.
   - Memperbarui `api/lib/faraidh.js` & `api/chat.js` untuk meneruskan catatan kasus khusus & daftar ahli waris terhalang ke hasil chat.
2. **Penguatan Keamanan, Autentikasi, & Database:**
   - Menambahkan helper transaksi atomik `dalamTransaksi()` di `api/lib/db.js` dan membungkus rotasi refresh token di `api/auth/[action].js` dalam transaksi.
   - Menambahkan `cekSameOrigin(req)` (proteksi CSRF lintas-situs `403 INVALID_ORIGIN`) dan rate limiting pada `/refresh` (30/15m) & `/logout` (20/15m).
   - Memperbaiki logika cooldown pada `api/lib/rateLimit.js` agar tidak menggeser `window_start`.
   - Menambahkan `db/migrations/001_auth_enhancement_rollback.sql`, `db/migrations/002_rls_and_indexes.sql` (RLS D1–D8, indeks `sessions`/`reports`, fungsi retensi `bersihkan_data_kedaluwarsa()`), serta memperbarui `db/schema.sql`.
3. **Perbaikan AI Router, Chat Intent, & Riwayat:**
   - Memperbaiki `.env.local` (`OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `OPENROUTER_MODEL`, `LLM_PROVIDER_ORDER=gemini,deepseek,openrouter,nvidia`).
   - Menambahkan *guard* di `api/lib/llmRouter.js` agar API key berformat OpenRouter (`sk-or-v1-...`) tidak pernah dikirim ke endpoint OpenAI resmi, dan membaca env model Gemini secara dinamis.
   - Memperbaiki `deteksiPertanyaanEdukasi()` di `api/chat.js` & menyertakan `buatHandlerChat(deps)` untuk testability.
   - Memperbarui `api/riwayat.js` agar menyimpan `mode`, `selesai`, & `tanya_lanjutan` secara aman, serta menyertakan `buatHandlerRiwayat(deps)` & `buatHandlerLaporan(deps)`.
4. **Perbaikan UI/UX & Aksesibilitas:**
   - Mengganti seluruh 48 kemunculan `danger-DEFAULT` -> `danger` pada 11 file Vue.
   - Menambahkan custom event `warismu:auth-changed` di `src/lib/akun.js` agar `Navbar.vue` & `ChatSidebar.vue` selalu sinkron.
   - Menambahkan 4 kontrol ahli waris sekunder di `KalkulatorFaraid.vue` dan blok tampilan *Kasus Khusus* + *Ahli Waris Terhalang (Mahjub)* di `HasilPerhitungan.vue`.
   - Memperbaiki default dropdown & pesan jujur `mailto:` di `ContactForm.vue`, mengganti nomor WA dummy di `ContactPage.vue`, menambah handler `Escape` di `InfoModal.vue`, dan menambah `watch` query token di `VerifyEmailPage.vue`.
5. **Pengujian Otomatis & Sinkronisasi Dokumentasi:**
   - Membuat `tests/faraid.golden.test.js` (26 kasus), `tests/ai-chat.test.js` (6 kasus), dan memperluas `tests/auth.test.js` (10 test mencakup BB-AUTH-01..21 & WB-AUTH-01..09); memperbarui `package.json` (`node --test tests/*.test.js`).
   - Memperbarui 9 dokumen proyek agar 100% konsisten dengan kode aktual.

---

## 5. Daftar File yang Diubah & Dibuat

### Kode Backend & Database (`warismu/`)
- `api/lib/faraidhLokal.js` (Diubah — Single Deterministic Faraid Solver)
- `api/lib/faraidh.js` (Diubah — meneruskan metadata kasus khusus & mahjub)
- `api/lib/db.js` (Diubah — tambah `dalamTransaksi()`)
- `api/lib/rateLimit.js` (Diubah — perbaikan logika cooldown DB)
- `api/lib/llmRouter.js` (Diubah — guard key OpenRouter/OpenAI, pembacaan model dinamis)
- `api/auth/[action].js` (Diubah — rotasi atomik transaksi, CSRF same-origin, rate limit refresh/logout)
- `api/chat.js` (Diubah — perbaikan deteksi intent Q&A vs kasus, catatan mahjub/khusus, `buatHandlerChat`)
- `api/riwayat.js` (Diubah — preservasi `mode`/`selesai`/`tanya_lanjutan`, `buatHandlerRiwayat`)
- `api/laporan.js` (Diubah — `buatHandlerLaporan`)
- `db/schema.sql` (Diubah — tambah indeks komposit `sessions` & `reports`)
- `db/migrations/001_auth_enhancement_rollback.sql` (**Baru** — rollback migrasi 001)
- `db/migrations/002_rls_and_indexes.sql` (**Baru** — RLS ketat D1–D8, indeks, fungsi retensi 12 bulan)
- `.env.local` (Diubah lokal/gitignored — perbaikan konfigurasi `OPENROUTER_API_KEY` & `LLM_PROVIDER_ORDER`)

### Kode Frontend (`warismu/src/`)
- `src/lib/faraidhCalculator.js` (Diubah — impor langsung solver backend `api/lib/faraidhLokal.js`)
- `src/lib/akun.js` (Diubah — event sinkronisasi `warismu:auth-changed`)
- `src/components/KalkulatorFaraid.vue` (Diubah — 4 kontrol ahli waris sekunder + fix `danger`)
- `src/components/HasilPerhitungan.vue` (Diubah — panel Kasus Khusus & Mahjub + key unik + fix `danger`)
- `src/components/Navbar.vue` (Diubah — listener `warismu:auth-changed`, hapus class mati, fix `danger`)
- `src/components/ChatSidebar.vue` (Diubah — state pengguna reaktif via `warismu:auth-changed`)
- `src/components/ContactForm.vue` (Diubah — default topik valid, tautan `mailto:` jujur, fix `danger`)
- `src/components/InfoModal.vue` (Diubah — dukungan tutup via tombol `Escape`)
- `src/pages/ChatPage.vue`, `LoginPage.vue`, `RegisterPage.vue`, `VerifyEmailPage.vue`, `ForgotPasswordPage.vue`, `ResetPasswordPage.vue`, `ContactPage.vue` (Diubah — fix `danger-DEFAULT` -> `danger`, `watch` token verifikasi, hapus nomor WA fiktif)

### Pengujian & Konfigurasi (`warismu/`)
- `package.json` (Diubah — `"test": "node --test tests/*.test.js"`)
- `tests/faraid.golden.test.js` (**Baru** — 26 Golden Test Cases)
- `tests/ai-chat.test.js` (**Baru** — 6 AI, Fallback, & Hybrid Guardrail Tests)
- `tests/auth.test.js` (Diubah — diperluas menjadi 10 test mencakup seluruh BB-AUTH & WB-AUTH)

### Dokumentasi
- `docs/MasterDocument.md`, `docs/README.md`, `docs/audit/WARISMU_READINESS_AUDIT.md` (**Baru**)
- `warismu/README.md`, `warismu/.ai/CONTEXT.md`, `warismu/docs/CHANGELOG.md`, `warismu/docs/architecture/AUTH_ARCHITECTURE.md`, `warismu/docs/architecture/AUTH_API_SPECIFICATION.md`, `warismu/docs/maintenance/FARAID_ENGINE_ALIGNMENT.md`, `warismu/docs/testing/AUTH_TEST_PLAN.md`, `warismu/docs/audit/WARISMU_READINESS_AUDIT.md` (**Baru**)

---

## 6. Hasil Pengujian

### A. Automated Tests (`npm --prefix warismu test`) — **42 PASS / 0 FAIL (2,68 detik)**

| Suite | Jumlah Test | Hasil | Bukti / Cakupan Utama |
|---|---:|---|---|
| `tests/faraid.golden.test.js` | 26 | **26 PASS / 0 FAIL** | TC-01 s/d TC-26: Keluarga Inti, Gharrawain 1 & 2, Hijab Nuqshan Ibu, Aul 12->15 & 24->27 (Minbariyyah), Radd tanpa & dengan pasangan, Ayah `1/6 + Sisa` 1 baris, Cucu & Saudara Seayah Bil Ghair 2:1, Ashabah Ma'al Ghair + blokir seayah, Saudari Seayah 1/6, Kakek+Saudara, Hijab Nenek Ayah, Dua Nenek 1/12, Suami+Ayah tanpa Ibu, Preset Kalkulator, Musytarakah, Tirkah, Input Validation & Rounding + **Paritas 100% Backend-Frontend**. |
| `tests/auth.test.js` | 10 | **10 PASS / 0 FAIL** | BB-AUTH-01 s/d BB-AUTH-21, WB-AUTH-01 s/d WB-AUTH-09: Normalisasi email, batas sandi 8–72, SHA-256 hash token, HS256 enforcement, Cookie HttpOnly, Verifikasi & Reset expired/single-use, Rotasi & Reuse Detection, **Rollback Transaksi Atomik (`WB-AUTH-05`)**, **CSRF Same-Origin (`WB-AUTH-05c`)**, **Proteksi 401 & Isolasi User `/api/riwayat` & `/api/laporan` (`BB-AUTH-20`, `WB-AUTH-08`)**, **Auto-Refresh 1x `panggilApi()` (`WB-AUTH-07`)**. |
| `tests/ai-chat.test.js` | 6 | **6 PASS / 0 FAIL** | `AI-01` (intent Q&A vs cerita kasus anak angkat/aul), `AI-02` (fallback berantai Gemini -> DeepSeek -> OpenRouter), `AI-03` (NVIDIA fail-fast 1 model), `AI-04` (guard API key OpenRouter tertukar di OpenAI), `AI-05` (angka deterministik tetap tampil walau LLM narasi gagal), `AI-06` (zero-crash HTTP 200 dengan label mock eksplisit). |

### B. Build Produksi (`npm --prefix warismu run build`) — **PASS**
- Output aktual: `vite v8.3.4`, `✓ 58 modules transformed`, `dist/assets/index-DBJrpz5a.css` (`122.43 kB`), `dist/assets/index-tBkYffT4.js` (`314.43 kB`), `✓ built in 1.86s`, **0 error**.
- Verifikasi CSS produksi: `.bg-danger`, `.text-danger`, `.border-danger`, `.border-danger/20`, `.border-danger/30`, `.focus:border-danger:focus`, `.focus:ring-danger/20:focus` **terkonfirmasi hadir** di bundle produksi (0 sisa `danger-DEFAULT`).

### C. Pengujian Berstatus `BLOCKED` (Tidak Diklaim PASS)

| ID | Pengujian | Status | Alasan Teknis |
|---|---|---|---|
| **BLK-01** | Eksekusi Migrasi `001` & `002` + Integration Test ke Supabase Live | **BLOCKED** | Memerlukan eksekusi di dashboard Supabase produksi pemilik proyek; sandbox tidak memodifikasi DB eksternal secara sepihak. |
| **BLK-02** | Ping & Smoke-Test Live ke Provider LLM (Gemini, DeepSeek Zro, OpenRouter, NVIDIA) | **BLOCKED** | Akses jaringan eksternal ke API pihak ketiga dibatasi di lingkungan audit; logika fallback telah diverifikasi penuh via *mock fetch* (`AI-02`–`AI-06`). |
| **BLK-03** | Uji Pengiriman Email Live via Brevo SMTP/API | **BLOCKED** | `BREVO_API_KEY` belum diisi di `.env.local` (saat ini aktif mode fallback Console logger yang aman untuk demo lokal). |
| **BLK-04** | Uji Visual & Responsivitas Browser Nyata (360px–1920px) | **BLOCKED** | Tidak ada browser headless terpasang di lingkungan uji; diverifikasi melalui inspeksi kode responsif + bundle CSS ter-compile. |

---

## 7. Hasil Audit Keamanan

- **Secret & Credential Hygiene (`PASS`):** Hasil pemindaian pada seluruh `warismu/src/`, `warismu/api/`, dan `warismu/db/` menunjukkan **0 secret/API key/password hardcoded**. File `.env.local` terlindungi oleh `.gitignore`. *(Catatan: pemilik proyek disarankan merotasi kunci API/password DB jika `.env.local` pernah dibagikan di luar mesin lokal.)*
- **Autentikasi Dual-Token (`PASS`):** Access Token JWT HS256 (15 menit, `algorithms: ['HS256']`) hanya berada di memori JavaScript (`src/lib/akun.js`), membersihkan sisa `warismu_token` lama di `localStorage`. Refresh Token 256-bit disimpan sebagai hash SHA-256 di DB dan dikirim via cookie `HttpOnly; SameSite=Lax; Path=/api/auth` (`Secure` aktif otomatis di HTTPS/produksi).
- **Mitigasi Serangan Umum (`PASS`):**
  - *Timing Side-Channel:* `DUMMY_BCRYPT_HASH` dijalankan saat email tidak ditemukan.
  - *Account Enumeration:* Respons identik pada login (`401`) dan `forgot-password` / `resend-verification` (`200`).
  - *Bcrypt DoS:* Password dibatasi ketat 8–72 karakter sebelum hashing.
  - *Token Theft / Replay:* Token verifikasi & reset *single-use*; rotasi refresh token bersifat atomik dan mendeteksi *token reuse* untuk mencabut seluruh `family_id`.
  - *CSRF:* Validasi `Origin`/`Referer` *same-origin* pada `/refresh` & `/logout` + `SameSite=Lax`.
  - *Cross-User Data Leak:* Seluruh query `/api/riwayat` & `/api/laporan` terikat `WHERE ... AND user_id = $2` (teruji di `WB-AUTH-08`).

---

## 8. Hasil Audit Perhitungan Faraid

- **Arsitektur:** Kini 100% menggunakan **Single Deterministic Solver** (`api/lib/faraidhLokal.js`) untuk backend dan frontend.
- **Golden Test Dataset (`tests/faraid.golden.test.js`):** 26 skenario (TC-01 s/d TC-26) mencakup seluruh kaidah inti & kasus tepi; 26/26 **PASS** dengan total distribusi 100% (selisih pembulatan ≤ Rp0,05 pada bilangan berulang seperti `1/3`).
- **Validasi Input:** Kombinasi ilegal (`suami > 0 && istri > 0`) ditolak eksplisit; batas biologis (`ayah/ibu/kakek/suami <= 1`, `istri <= 4`) dan angka negatif/non-numerik disanitasi; pemotongan wasiat maks 1/3 dan pemisahan harta bersama 1/2 teruji di `TC-25`.
- **Batasan Fikih (Perlu Validasi Ahli):** Kaidah *Kakek bersama Saudara* mengikuti pendekatan Hanafi/Abu Bakar (Kakek menghalangi saudara), dan *Musytarakah* menampilkan hasil deterministik 0 sisa disertai catatan khusus agar pengguna berkonsultasi ke ahli faraid / Pengadilan Agama.

---

## 9. Hasil Audit Database

- **Skema & Relasi (`db/schema.sql`):** 8 tabel (D1–D8) dengan UUID Primary Key, Foreign Key berelasi jelas (`ON DELETE CASCADE` untuk `auth_sessions`/`auth_tokens`, `ON DELETE SET NULL` untuk `sessions`/`consultations`/`reports`), constraint `UNIQUE` pada `users.email`, `token_hash`, dan `session_token`, serta `CHECK` constraint pada `auth_tokens.purpose`.
- **Migrasi & Rollback Aman:**
  - Upgrade: `001_auth_enhancement.sql` (idempotent + backfill akun lama agar tidak terkunci) & `002_rls_and_indexes.sql` (RLS ketat D1–D8 untuk memblokir akses PostgREST publik, indeks `idx_sessions_user_created` & `idx_reports_user_id`, dan fungsi pembersihan retensi 12 bulan `bersihkan_data_kedaluwarsa()`).
  - Rollback: `001_auth_enhancement_rollback.sql` terdokumentasi penuh tanpa menghapus tabel bisnis D1–D5.
- **Catatan Tabel Belum Aktif:** D3 (`consultations`) & D5 (`prompts`) tersedia secara skema namun belum dibaca/ditulis oleh API (riwayat disimpan lengkap di `sessions.data_json`, prompt dikelola di `api/lib/llmRouter.js`).

---

## 10. Kesesuaian Implementasi terhadap SRS

- **Terimplementasi & Terverifikasi:** FR-01 s/d FR-15, FR-17, FR-19, FR-20, FR-23 s/d FR-39 (mencakup seluruh 15 Use Case inti + Kalkulator + Pustaka + Dual-Token Auth + Verifikasi Email + Reset Password).
- **Gap yang Belum Diimplementasikan Sepenuhnya (Dicatat Jujur di SRS):**
  1. `FR-16`: Penanda otomatis *"sumber tidak ditemukan"* belum dibangun (masih memakai `SUMBER_DEFAULT`).
  2. `FR-18` & `FR-22`: Ajakan registrasi tamu sudah ada di sidebar & navbar, tetapi belum muncul otomatis sebagai kartu *call-to-action* tepat setelah sesi chat pertama selesai.
  3. `FR-21`: Sesi tamu disimpan di browser (`sessionStorage`), belum membuat baris sesi anonim di tabel `sessions` server.
  4. `NFR-09` & `NFR-22`: Prompt sistem termodularisasi di file kode (`api/lib/llmRouter.js`), belum dimuat dinamis dari tabel D5 (`prompts`).

---

## 11. Dokumentasi yang Diperbarui

1. `docs/MasterDocument.md` (PRD, SRS, 15 Use Case, SDD, Skema D1–D8, Design System)
2. `docs/README.md` (Status proyek, tech stack aktual, cara jalankan & uji)
3. `warismu/README.md` (12 rute, arsitektur Single Faraid Engine, Dual-Token Auth, panduan migrasi & Vercel)
4. `warismu/.ai/CONTEXT.md` (Struktur file, token in-memory, 12 rute, 42 tests)
5. `warismu/docs/architecture/AUTH_ARCHITECTURE.md` (Status implementasi & verifikasi)
6. `warismu/docs/architecture/AUTH_API_SPECIFICATION.md` (Mapping handler aktual `api/auth/[action].js`)
7. `warismu/docs/maintenance/FARAID_ENGINE_ALIGNMENT.md` (Status selesai implementasi & 26/26 Golden Tests PASS)
8. `warismu/docs/testing/AUTH_TEST_PLAN.md` (Ringkasan eksekusi 42 PASS + daftar item `BLOCKED`)
9. `warismu/docs/CHANGELOG.md` (Catatan rilis perubahan & verifikasi 29 November 2026)

---

## 12. Masalah yang Belum Terselesaikan

1. Migrasi `001_auth_enhancement.sql` dan `002_rls_and_indexes.sql` belum dieksekusi di instance Supabase live (menunggu pemilik proyek).
2. Seluruh perubahan kode belum di-commit/push ke GitHub sehingga URL produksi `https://warismu.vercel.app` masih menjalankan versi sebelumnya.
3. Kredensial Brevo (`BREVO_API_KEY`) belum diisi untuk pengiriman email nyata di produksi (saat ini mode lokal memakai Console fallback).
4. Gap SRS minor (`FR-16` verifikator dalil otomatis, penyimpanan analitik ke tabel `consultations` D3, dan prompt DB D5) ditunda ke iterasi berikutnya.
5. Belum ada suite E2E browser otomatis (Playwright/Cypress) untuk menguji layout mobile/desktop secara otomatis.

---

## 13. Hal-Hal yang Membutuhkan Validasi Manual atau Ahli

- **Validasi Ahli Faraid / Dosen Syariah:** Tinjau kasus *khilafiyah* berikut pada Golden Dataset (`tests/faraid.golden.test.js`):
  1. `TC-15` (*Kakek bersama Saudara* — saat ini memakai pendapat Hanafi/Abu Bakar; di KHI/Syafi'i terdapat opsi *muqasamah*).
  2. `TC-24` (*Musytarakah / Al-Himariyyah* — saat ini Saudara Kandung mendapat 0 dengan catatan khusus; mazhab Syafi'i membaginya bersama Saudara Seibu).
  3. `TC-20` (*Pasangan tunggal tanpa ahli waris nasab* — saat ini sisa diarahkan ke Dzawil Arham/Baitul Mal; sebagian praktik KHI Pasal 193 mengembalikan secara *Radd* ke pasangan).
- **Validasi Manual Pemilik Proyek Sebelum Demo/Produksi:**
  1. Jalankan `001_auth_enhancement.sql` & `002_rls_and_indexes.sql` di Supabase SQL Editor.
  2. Uji 1x chat nyata di `npm run dev` dan amati terminal untuk memastikan minimal 1 provider LLM aktif (Gemini / DeepSeek / OpenRouter).
  3. Uji visual di browser desktop & mobile (`360px` & `1280px`), termasuk memastikan tombol merah **"Hapus Semua"** dan pesan error form auth tampil tegas.

---

## 14. Skor Readiness Sebelum dan Sesudah Perbaikan

- **Skor Estimasi Awal (dari Master Prompt):** `60%`
- **Skor Baseline Hasil Audit Aktual (Fase 1):** `62,15% (~62%)`
- **Skor Akhir Setelah Perbaikan & Pengujian (Fase 6):** **`87,8% (~88%)`**
- **Kenaikan Bersih:** **`+25,65 poin`** (melampaui target minimum `80%` secara jujur berbasis bukti).

---

## 15. Alasan Perubahan Skor Berdasarkan Bukti

- **Faraid (55% -> 92%, +37):** Menghilangkan duplikasi 2 mesin hitung yang sebelumnya memicu 11 bug kritis (termasuk Aul 125% & duplikasi kartu Ayah di Preset #2) dan membuktikannya lewat **26/26 Golden Test Cases PASS** dengan paritas backend-frontend 100%.
- **Testing & QA (35% -> 85%, +50):** Meningkatkan cakupan uji otomatis dari 6 test menjadi **42 test (42 PASS / 0 FAIL)** di 3 suite independen + build produksi bersih.
- **Dokumentasi (55% -> 92%, +37):** Menghapus seluruh ketidaksinkronan SRS/SDD/Use Case/README (Next.js, `gemini.js`, 5 tabel, LLM sebagai kalkulator) dan mencatat gap secara transparan.
- **AI & Fallback (58% -> 85%, +27):** Memperbaiki kesalahan fatal key OpenRouter di `.env.local`, menambah *key guard* di `llmRouter.js`, memperbaiki routing cerita "anak angkat", dan membuktikannya lewat 6/6 test otomatis.
- **UI/UX (72% -> 90%, +18):** Memperbaiki 48 class CSS `danger-DEFAULT` yang sebelumnya menyembunyikan tombol "Hapus Semua" & "Coba Lagi" (terverifikasi hadir di `dist/assets/*.css`), menambah 4 kontrol ahli waris sekunder & tampilan *Mahjub*, serta merapikan reaktivitas auth & aksesibilitas.
- **Database (62% -> 78%, +16) & Security (78% -> 90%, +12):** Menambah transaksi SQL atomik rotasi refresh token, proteksi CSRF *same-origin*, rate limit `/refresh` & `/logout`, skrip rollback, dan migrasi RLS/indeks — namun skor tetap ditahan secara realistis karena eksekusi Supabase live & Brevo live berstatus `BLOCKED`.

---

## 16. Rekomendasi Langkah Berikutnya (Untuk Pemilik Proyek)

1. **Malam Ini (Wajib Sebelum Demo — ±10 Menit):**
   - Buka **Supabase SQL Editor**, jalankan `warismu/db/migrations/001_auth_enhancement.sql` lalu `warismu/db/migrations/002_rls_and_indexes.sql`.
   - Jalankan `cd warismu && npm run dev`, lakukan 1x tes chat nyata (cek log terminal provider LLM mana yang membalas), dan 1x tes siklus `Daftar -> salin link verifikasi dari terminal -> Login -> F5 -> Hapus Riwayat`.
2. **Saat Siap Deploy ke Vercel:**
   - Perbarui Environment Variables di Dashboard Vercel (`OPENROUTER_API_KEY`, `LLM_PROVIDER_ORDER=gemini,deepseek,openrouter,nvidia`, `APP_BASE_URL=https://warismu.vercel.app`, dan `BREVO_API_KEY` bila ingin pengiriman email nyata).
   - Commit seluruh perubahan pada repo `warismu/` (pastikan `.env.local` **tidak** ter-stage!) lalu push ke GitHub untuk deploy otomatis.
3. **Iterasi Pasca-Demo:**
   - Validasi 3 kasus *khilafiyah* (`TC-15`, `TC-20`, `TC-24`) bersama dosen/ahli fikih faraid.
   - Jadwalkan `SELECT bersihkan_data_kedaluwarsa();` di `pg_cron` Supabase untuk kepatuhan retensi 12 bulan (`NFR-25`).
   - Tambahkan uji E2E Playwright untuk verifikasi visual otomatis desktop/mobile.

# Laporan Perbaikan UX & Implementasi AI Streaming Nyata — WarisMu

- **Tanggal:** 1 Desember 2026
- **Repository:** `thopanrahman/Warismu`
- **Branch Aktif:** `staging` (HEAD dasar: `3a61201867c24b1cefb8d66101acc5943ac4b99f`)
- **Branch `main`:** Tidak disentuh (`c1a7d12bfa8c0cb5ce8b43f2373810affb4cf60e`)
- **Production Vercel & Supabase Production:** Tidak disentuh sama sekali
- **Dependency Baru Ditambahkan:** Tidak ada (`0` paket baru)
- **Status Commit/Push:** Belum di-commit atau di-push (menunggu persetujuan pengguna)

---

## Ringkasan Status Akhir per Area

| # | Area Perbaikan | Status | Bukti Utama |
|---|---|---|---|
| 1 | Perbaikan tampilan rincian pembagian waris | **PASS** | `overlapCount = 0`, `overflowCount = 0` pada `1366x768`, `390x844`, `360x800` (termasuk uji nominal ekstrem Rp 2,5 Triliun) |
| 2 | Hilangkan data dummy otomatis pada halaman awal kalkulator | **PASS** | Form awal kosong (`inputHarta = ""`, `inputBiaya = ""`), hasil belum tampil sebelum submit, validasi aktif, contoh kasus bersifat opsional |
| 3 | Tingkatkan landing page sebagai panduan penggunaan WarisMu | **PASS** | Panduan 6 langkah Kalkulator Waris + contoh hasil, panduan 4 langkah Tanya AI + 3 contoh pertanyaan siap klik yang otomatis mengisi `#/chat`, 0 overflow pada desktop & mobile |
| 4 | Implementasi streaming response nyata pada chatbot AI | **PASS** | True SSE dari penyedia LLM (`Gemini :streamGenerateContent?alt=sse` dengan header `x-goog-api-key` & fallback OpenAI-compatible `stream: true`) ke browser via `/api/chat`; terverifikasi 13 chunk live dari `gemini-3.5-flash-lite` (10 sample progresif DOM) + uji Hybrid, tombol Hentikan, dan putus koneksi tengah jalan |
| 5 | Sederhanakan kata-kata yang sulit dipahami | **PASS** | Penyederhanaan istilah pada Navbar, Landing Page, InfoModal, Kalkulator, Hasil Perhitungan, dan Chatbot AI sambil mempertahankan istilah syariat penting beserta penjelasan singkatnya |

---

## 1. Ringkasan Masalah Awal

Berdasarkan hasil uji coba pengguna baru pada WarisMu, ditemukan 5 kendala utama pengalaman pengguna (UX):

1. **Tabrakan angka Rupiah pada hasil kalkulasi:** Pada bagian *Penyelesaian Kewajiban Sebelum Waris* di halaman hasil kalkulator, angka `Harta Kotor: Rp 250.000.000` bertabrakan langsung dengan `Pemakaman: -Rp 5.000.000` sehingga sulit dibaca.
2. **Data dummy langsung muncul otomatis di kalkulator:** Pengguna baru yang membuka `/kalkulator` langsung disuguhi isian contoh (`Rp 250.000.000`, `Rp 5.000.000`, 1 Istri, 1 Anak Laki-laki, 1 Anak Perempuan) beserta hasil perhitungannya, bukan form kosong siap isi.
3. **Landing page belum membimbing pengguna baru:** Halaman utama lebih menyerupai halaman promosi umum daripada panduan praktis tentang perbedaan fitur *Kalkulator Waris* vs *Tanya AI*, langkah memakainya, dan contoh cara memulai.
4. **Chatbot AI memblokir tampilan sampai jawaban selesai penuh:** Pengguna harus menunggu seluruh respons JSON dari backend/LLM selesai sebelum satu huruf pun muncul di layar.
5. **Beberapa istilah terasa terlalu kaku/teknis:** Beberapa frasa pada navigasi, tombol, modal, dan label kalkulator kurang ramah bagi pengguna awam (misalnya *Tirkah*, *Penyelesaian Kewajiban Sebelum Waris*, *Mode tanggap cadangan lokal*, *perundingan spekulatif*, *yurisdiksi*).

---

## 2. Hasil Audit Implementasi Kode

Audit dilakukan pada seluruh komponen terkait sebelum perubahan diterapkan:

- **Akar masalah tabrakan angka (`src/components/HasilPerhitungan.vue`):** Komponen dirender di kolom kanan sticky `lg:col-span-5` (~420–460px pada desktop 1366px). Penggunaan kelas `grid-cols-2 sm:grid-cols-4` memaksa 4 kolom sempit (~90px) pada layar `>= 640px`, sehingga string panjang `Rp 250.000.000` menabrak kolom sebelahnya (`-Rp 5.000.000`). Selain itu, kotak ringkasan hijau tua (`sm:flex-row` dengan `text-3xl`) juga sempat mematahkan digit terakhir `"0"` dari `Rp 245.000.000` di desktop `1366px` sebelum diperbaiki menjadi layout bertumpuk vertikal.
- **Akar masalah data dummy (`src/components/KalkulatorFaraid.vue`):** Nilai default di-hardcode (`genderPewaris = ref('laki_laki')`, `totalHartaKotor = ref('250000000')`, `biayaJenazah = ref('5000000')`, serta `ahliWaris` terisi otomatis), dan `watch(genderPewaris)` otomatis mengisi `istri = 1` atau `suami = 1`. Komponen `HasilPerhitungan` langsung dirender karena `computed` hasil langsung aktif sejak mount.
- **Akar masalah landing page (`HeroSection.vue`, `HowItWorks.vue`, `HomePage.vue`):** `HowItWorks.vue` sebelumnya hanya memuat 3 kartu abstrak tanpa langkah nyata untuk Kalkulator maupun Chatbot AI. Selain itu, karena aplikasi memakai `createWebHashHistory`, tautan `<a href="#...">` dapat menabrak routing hash Vue Router sehingga tombol gulir dalam halaman harus memakai `scrollIntoView()`.
- **Akar masalah non-streaming AI (`lib/llmRouter.js`, `api/chat.js`, `vite.config.js`, `src/pages/ChatPage.vue`):** Semua panggilan LLM sebelumnya menggunakan `stream: false` dan `responseMimeType: 'application/json'`, sementara `/api/chat` menunggu respons utuh sebelum memanggil `res.status(200).json(...)`. Middleware dev lokal (`vite.config.js`) juga belum meneruskan `write`, `flushHeaders`, `end`, dan `on('close')`.
- **Invarian penting yang dijaga:**
  - `tests/staging-readiness.test.js` (`S5B-01`) mewajibkan `api/` tepat berisi 6 file dan `lib/` tepat berisi 9 file — karenanya logika streaming backend ditempatkan langsung di `lib/llmRouter.js` dan `api/chat.js`, sedangkan parser SSE frontend ditempatkan di `src/lib/chatStream.js`.
  - Seluruh aturan hitung faraid deterministik pada `lib/faraidhLokal.js` dan `src/lib/faraidhCalculator.js` **tidak diubah sedikit pun**.
  - Seluruh mekanisme keamanan (header `x-goog-api-key` tanpa `?key=`, rate limiting DB atomik, validasi payload/riwayat, batas deadline `<= 50s`, autentikasi cookie HttpOnly, dan `InfoModal` + `<h1>` Chat) tetap utuh.

---

## 3. Daftar File yang Diubah dan Ditambahkan

### File yang Dimodifikasi (14 file)

| File | Ringkasan Perubahan |
|---|---|
| `src/components/HasilPerhitungan.vue` | Mengganti `sm:grid-cols-4` menjadi daftar `<dl>` baris vertikal key-value responsif (`tabular-nums`, `flex-wrap`, `break-words`), merapikan kotak ringkasan harta bersih agar tidak mematahkan angka di desktop, serta menyederhanakan label |
| `src/components/KalkulatorFaraid.vue` | Menghapus seluruh nilai dummy default, menampilkan panduan empty state di panel kanan sebelum pengguna klik hitung, menambahkan tombol submit `Hitung Pembagian Waris` dengan validasi jelas, tombol `Kosongkan Form`, dan membungkus contoh kasus dalam panel opsional yang tertutup di awal |
| `src/pages/KalkulatorPage.vue` | Menyederhanakan tajuk, pengantar, dan 3 kartu ringkasan aturan tanpa mengubah hierarki `<h1>` |
| `src/components/HeroSection.vue` | Memperbarui hero menjadi orientasi 2 kolom (penjelasan singkat, 2 CTA utama, tombol `Apa itu Ilmu Faraid?` terhubung `InfoModal`, tombol gulir halus ke panduan, serta kartu pembanding cepat Kalkulator vs Tanya AI) |
| `src/components/HowItWorks.vue` | Mengubah menjadi panduan penggunaan nyata (`#panduan-penggunaan`): 6 langkah Kalkulator Waris + kartu contoh hasil Rp 240 jt, dan 4 langkah Tanya AI + 3 contoh pertanyaan siap klik yang mengisi `sessionStorage('konsultasi_prefill')` lalu membuka `/chat` |
| `src/pages/HomePage.vue` | Menata alur onboarding: Hero -> Perbandingan 2 Fitur Utama -> Panduan Langkah demi Langkah -> 4 Prinsip Dasar Waris -> Bacaan Penting -> CTA Penutup + `InfoModal` |
| `src/components/Navbar.vue` | Menyederhanakan label menu (`Kalkulator Faraid` -> `Kalkulator Waris`, `Konsultasi AI` -> `Tanya AI`) tanpa mengubah rute maupun mekanisme logout SPA |
| `src/components/Footer.vue` | Menyelaraskan tautan layanan dengan nama menu terbaru |
| `src/components/InfoModal.vue` | Menyederhanakan bahasa penjelasan Ilmu Faraid agar lebih mudah dipahami pembaca awam |
| `lib/llmRouter.js` | Menambahkan prompt streaming (`PROMPT_QNA_STREAM`, `PROMPT_PENJELASAN_STREAM`), filter pembatas metadata `buatFilterStreamTeks`, streaming nyata Gemini (`:streamGenerateContent?alt=sse`, header `x-goog-api-key`) dan penyedia OpenAI-compatible (`stream: true`), router `panggilLLMStream`, `jawabQnAStream`, dan `jelaskanHasilStream` |
| `api/chat.js` | Menambahkan dukungan respons SSE nyata (`text/event-stream`) saat `body.stream === true` atau header `Accept` mencakup `text/event-stream`, event `status`/`hasil`/`delta`/`done`/`error`, penanganan putus koneksi klien (`res.on('close')`), serta menjaga kompatibilitas penuh JSON non-stream |
| `vite.config.js` | Melengkapi `tiruanRes(res)` dengan `writeHead`, `write`, `end`, `flushHeaders`, `headersSent`, `writableEnded`, `on`/`off` agar `npm run dev` mendukung SSE streaming identik dengan Vercel Serverless |
| `src/pages/ChatPage.vue` | Mengintegrasikan pembacaan SSE inkremental (`bacaStreamChat`), status tahap live, tombol `Hentikan` untuk membatalkan stream secara bersih, kartu 3 contoh pertanyaan awal pada empty state, pemulihan galat putus stream tanpa duplikasi pesan, serta penyimpanan riwayat hanya setelah pesan lengkap |
| `src/components/ChatBubble.vue` | Menampilkan indikator & kursor live saat `bubble.streaming === true`, menyembunyikan kartu lanjutan/footer sampai stream selesai, merender penekanan `**teks**` secara aman tanpa `v-html`, dan menyederhanakan label |

### File Baru yang Ditambahkan (3 file)

| File | Tujuan |
|---|---|
| `src/lib/chatStream.js` | Parser SSE inkremental berbasis `ReadableStream` (`bacaStreamChat`) dan parser segmen bold aman anti-XSS (`pecahSegmenTeks`) |
| `tests/ux-streaming.test.js` | Suite pengujian regresi otomatis (`UXS-01` s/d `UXS-06`) untuk filter metadata stream, streaming multi-provider, endpoint SSE `/api/chat`, pemutusan tengah stream, parser frontend, dan struktur UX |
| `docs/audit/UX_IMPROVEMENT_AND_AI_STREAMING_REPORT.md` | Laporan audit teknis, hasil pengujian, dan ringkasan verifikasi ini |

---

## 4. Penjelasan Detail Tiap Perbaikan

### 4.1 Perbaikan Layout Rincian Pembagian Waris (Area 1)
- Bagian *Potongan Kewajiban Sebelum Dibagi* kini memakai elemen semantik `<dl>` berisi baris-baris key-value terpisah: `Total Harta Kotor`, `Pelunasan Hutang` (jika > 0), `Biaya Pemakaman` (jika > 0), `Wasiat (maks. 1/3 harta)` (jika > 0), dan garis pemisah tegas menuju `Harta Bersih Siap Dibagi`.
- Tiap baris memakai `flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1` dengan angka `font-mono tabular-nums text-right break-words`. Pada layar sempit (360px) atau nominal sangat besar (triliunan Rupiah), nilai turun rapi ke baris tepat di bawah label tanpa pernah bertumpuk atau keluar kontainer.
- Kotak highlight `Harta Bersih Siap Dibagi (Tirkah)` diubah dari `sm:flex-row` menjadi tumpukan vertikal bersih (`space-y-3`) dengan pemisah untuk jumlah ahli waris berhak, sehingga angka nominal besar seperti `Rp 245.000.000` selalu tampil utuh dalam 1 baris pada kolom sticky desktop `1366px`.
- Rumus perhitungan pada `src/lib/faraidhCalculator.js` dan `lib/faraidhLokal.js` sama sekali tidak diubah.

### 4.2 Penghapusan Data Dummy Otomatis Kalkulator (Area 2)
- Seluruh state input awal di `KalkulatorFaraid.vue` dikosongkan (`genderPewaris = ''`, seluruh nominal harta/potongan `''`, seluruh counter ahli waris `0`, `sudahDihitung = false`).
- Panel hasil di sisi kanan menampilkan panduan singkat 3 langkah (`data-testid="empty-hasil-kalkulator"`) hingga pengguna melengkapi data dan menekan **Hitung Pembagian Waris**.
- Validasi form berjalan aktif: jika pewaris belum dipilih, nominal harta `<= 0`, atau belum ada ahli waris yang diisi, muncul kotak peringatan yang spesifik (`data-testid="validasi-kalkulator"`).
- Contoh kasus bawaan tetap tersedia tetapi **opsional dan tertutup secara default** melalui tombol *"Lihat Contoh Kasus (Opsional)"*. Tombol *"Kosongkan Form"* benar-benar mengembalikan formulir dan panel hasil ke keadaan kosong awal.

### 4.3 Peningkatan Landing Page sebagai Panduan Penggunaan (Area 3)
- **HeroSection:** Menyampaikan fungsi WarisMu dalam 1 kalimat jelas, menyediakan 2 CTA utama (*Buka Kalkulator Waris* & *Tanya AI Sekarang*), mempertahankan tombol *Apa itu Ilmu Faraid?* yang membuka `InfoModal`, tombol gulir halus *Lihat cara menggunakan WarisMu* (berbasis `scrollIntoView` agar aman pada HashRouter), serta kartu *"Baru Pertama Kali? Mulai dari Sini"*.
- **Perbandingan 2 Fitur Utama (`HomePage.vue`):** Menjelaskan kapan memilih *Kalkulator Waris* (hitungan cepat lewat formulir) vs *Tanya AI* (bertanya konsep atau bercerita kasus dengan bahasa sehari-hari).
- **Panduan Langkah demi Langkah (`HowItWorks.vue`):**
  - 6 langkah konkret memakai *Kalkulator Waris* + kartu pratinjau contoh hasil nyata (Rp 240.000.000 -> Istri Rp 30 jt, Ibu Rp 40 jt, 2 Anak Laki-laki Rp 136 jt, 1 Anak Perempuan Rp 34 jt).
  - 4 langkah konkret memakai *Tanya AI* + 3 contoh pertanyaan nyata siap klik yang otomatis mengisi kotak pesan di `#/chat`.

### 4.4 Implementasi True Backend-to-Frontend AI Streaming (Area 4)
Alur streaming yang dibangun adalah **streaming nyata dari penyedia LLM sampai ke DOM browser** (bukan animasi ketik palsu dari JSON penuh):

```text
[Penyedia LLM: Gemini :streamGenerateContent?alt=sse atau OpenRouter/DeepSeek/OpenAI/NVIDIA stream:true]
      │  (chunk SSE mentah dari upstream, header x-goog-api-key / Bearer)
      ▼
[lib/llmRouter.js: bacaSseFetch() -> buatFilterStreamTeks()]
      │  (setiap potongan teks langsung dipancarkan; pembatas [[WARISMU_META]] disaring dengan buffer ekor)
      ▼
[api/chat.js: Content-Type: text/event-stream; Cache-Control: no-cache, no-transform; X-Accel-Buffering: no]
      │  event: status  -> tahap proses (ekstraksi / menghitung / menjawab / menjelaskan)
      │  event: hasil   -> kartu angka deterministik mesin faraid (jalur hybrid, terkirim sebelum narasi)
      │  event: delta   -> setiap potongan teks nyata dari LLM
      │  event: done    -> payload final lengkap (sumber, disclaimer, tanya_lanjutan, streamed: true/false)
      │  event: error   -> notifikasi bersih bila stream terputus di tengah
      ▼
[src/lib/chatStream.js: bacaStreamChat() via response.body.getReader() + TextDecoder({ stream: true })]
      │
      ▼
[src/pages/ChatPage.vue + ChatBubble.vue]
      └─ Memperbarui 1 bubble bot secara inkremental, auto-scroll ramah pengguna,
         kursor live + tombol "Hentikan", fallback aman JSON, simpan riwayat setelah selesai.
```

**Detail keamanan & ketahanan streaming:**
- Seluruh validasi input (`400`, `413`), autentikasi, dan rate limiting DB atomik (`429`, `503`) tetap dijalankan **sebelum** header SSE dibuka.
- Fallback antar model/penyedia (`Gemini -> DeepSeek -> OpenRouter -> NVIDIA -> OpenAI`) **hanya terjadi sebelum potongan teks pertama dikirim** ke klien. Jika koneksi putus di tengah aliran setelah teks mulai tampil, server mengirim `event: error` (`partial: true`) tanpa mencampur jawaban dua model.
- Jalur Hybrid tetap memisahkan tugas secara tegas: ekstraksi fakta JSON -> kalkulasi deterministik `lib/faraidhLokal.js` -> pancarkan `event: hasil` lebih dulu -> streaming narasi penjelasan (`jelaskanHasilStream`).
- Jika klien memutus koneksi atau pengguna menekan **Hentikan**, `res.on('close')` memicu `AbortController` server agar panggilan ke penyedia LLM ikut dibatalkan.
- Permintaan lama tanpa `stream: true` dan tanpa header `Accept: text/event-stream` tetap menerima JSON utuh seperti sebelumnya.

---

## 5. Daftar Kata & Istilah yang Disederhanakan (Area 5)

| Lokasi | Sebelum | Sesudah | Alasan Penyederhanaan |
|---|---|---|---|
| Navbar & Footer | `Kalkulator Faraid` | `Kalkulator Waris` | Lebih langsung dipahami pengguna baru yang belum akrab dengan kata *faraid* |
| Navbar & Footer | `Konsultasi AI` | `Tanya AI` | Lebih ringkas, akrab, dan jelas aksinya |
| Hasil Kalkulator | `Penyelesaian Kewajiban Sebelum Waris` | `Potongan Kewajiban Sebelum Dibagi` | Lebih singkat dan langsung menjelaskan bahwa item ini memotong harta kotor |
| Hasil Kalkulator | `Harta Kotor` / `Pemakaman` / `Hutang` | `Total Harta Kotor` / `Biaya Pemakaman` / `Pelunasan Hutang` | Label lebih eksplisit agar pengguna langsung memahami makna nominal pengurangnya |
| Hasil Kalkulator | `Tirkah Siap Dibagi` | `Harta Bersih Siap Dibagi (Tirkah)` | Istilah fikih *Tirkah* tetap dipertahankan, tetapi arti sehari-harinya didahulukan |
| InfoModal | `disiplin ilmu syariat yang mengatur kaidah pemindahan harta peninggalan` | `aturan dalam Islam yang menjelaskan cara membagi harta peninggalan` | Menghindari bahasa akademik kaku |
| InfoModal | `bukan hasil perundingan spekulatif` | `bukan perkiraan` | Lebih sederhana dan mudah dicerna |
| InfoModal | `diakomodasi resmi dalam ... menjadi yurisdiksi Pengadilan Agama` | `tercatat resmi dalam ... dipakai sebagai rujukan di Pengadilan Agama` | Menghindari jargon hukum *yurisdiksi* bagi masyarakat awam |
| ChatBubble | `Mode tanggap cadangan lokal (simulasi edukasi)` | `Jawaban cadangan otomatis (layanan AI utama sedang sibuk)` | Menjelaskan alasan teknis secara jujur dengan bahasa sehari-hari |
| ChatBubble | `Pertanyaan Lanjutan` | `Pertanyaan Terkait` | Lebih natural untuk pertanyaan konsep Q&A |
| ChatPage | `Percakapan Berdasar Syariat Faraid` | `Tanya hukum waris atau ceritakan kasus keluarga` | Memberi instruksi langsung tentang apa yang bisa diketik pengguna |
| ChatPage | `WarisMu sedang menelaah…` | Status tahap dinamis (`Memahami data keluarga dan harta...`, `Menuliskan jawaban...`) | Lebih informatif dan sesuai konteks proses nyata |

---

## 6. Hasil Automated Test, Production Build, & Pemeriksaan Sintaks

| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| Full Regression Test Suite (termasuk `faraid.golden.test.js`, auth, security Phase 6B, staging readiness, M07 a11y, dan 6 test baru `ux-streaming.test.js`) | `npm test` | **PASS — 97/97 lulus, 0 gagal, 0 dilewati** (durasi ~4.8 detik) |
| Production Build (Vite + Vue + Tailwind) | `npm run build` | **PASS — built in 2.39s** (`dist/assets/index-BsKjF0YA.css` 124.89 kB, `dist/assets/index-f1CBSy-I.js` 351.11 kB) |
| Pemeriksaan Sintaks JavaScript | `node --check` pada seluruh `api/`, `lib/`, `src/lib/`, `tests/`, dan `vite.config.js` | **PASS — `ALL_JS_SYNTAX_OK`** |

---

## 7. Hasil Pengujian Browser Nyata (Chrome 158 via CDP)

Pengujian dilakukan di Google Chrome nyata (`Chrome/158.0.8127.37`) terhadap bundle build produksi `dist/` yang dilayani bersama handler nyata `api/chat.js` + `lib/llmRouter.js` pada server lokal terisolasi (tanpa menyentuh Supabase Production maupun Staging).

### 7.1 Matriks Viewport & Layout

| Halaman / Skenario | `1366x768` (Desktop) | `390x844` (Mobile) | `360x800` (Mobile Kecil) |
|---|---|---|---|
| Landing Page (`#/`) — Horizontal Overflow | `scrollWidth 1351 <= 1366` (0 overflow) | `390 <= 390` (0 overflow) | `360 <= 360` (0 overflow) |
| Landing Page — Struktur Panduan | 6 langkah Kalkulator, 4 langkah AI, 3 contoh klik | 6 langkah Kalkulator, 4 langkah AI, 3 contoh klik | 6 langkah Kalkulator, 4 langkah AI, 3 contoh klik |
| Landing Page — Interaksi | `InfoModal` buka & tutup PASS; gulir panduan tidak merusak hash (`#/`); klik contoh AI membuka `#/chat` dengan textarea terisi PASS | PASS | PASS |
| Kalkulator Awal (`#/kalkulator`) | Form kosong (`""`), panduan kanan tampil, hasil dummy tidak tampil, validasi submit kosong aktif | PASS | PASS |
| Kalkulator Hasil (`Rp 250.000.000`, `Pemakaman Rp 5.000.000`) | `overlapCount: 0`, `overflowCount: 0`; gap Total Harta `210px`, Pemakaman `200px`, Harta Bersih `151px`; highlight `Rp 245.000.000` 1 baris utuh (`35px` tinggi) | `overlapCount: 0`, `overflowCount: 0`; gap `96px`, `86px`, `37px` | `overlapCount: 0`, `overflowCount: 0`; `Harta Bersih` wrap rapi ke baris kedua tanpa tumpang tindih |
| Kalkulator Nominal Ekstrem (`Rp 2.500.000.000.000`) + Reset + Contoh Opsional | PASS | PASS | `overlapCount: 0`, `overflowCount: 0`, `resetEmptyOk: true`, `optInExampleWorks: true` |
| Chatbot AI (`#/chat`) — Layout & Heading | 1 `<h1>` (`Konsultasi Waris AI`), 0 overflow | PASS | `360 <= 360` (0 overflow) |

### 7.2 Pengujian True Streaming AI di Browser Nyata

1. **Q&A Streaming Terkontrol (SSE lewat `api/chat.js` + `lib/llmRouter.js`):**
   - Pertumbuhan teks DOM terukur secara bertahap pada 5 titik waktu: `80` karakter (`48ms`) -> `120` (`195ms`) -> `196` (`298ms`) -> `277` (`397ms`) -> `365` (`548ms`).
   - Kursor streaming live (`stream-cursor`) dan tombol `Hentikan` muncul selama stream dan hilang setelah selesai.
   - `leakedMeta: false`, `Dasar Hukum` tampil, kartu `Pertanyaan Terkait` tampil, teks tebal (`<strong>`) ter-render aman tanpa `v-html`.
2. **Hybrid Case Story Streaming:**
   - Kartu angka deterministik mesin faraid (`Istri: Rp 30.000.000`, `Anak laki-laki: Rp 140.000.000`) tampil pada `52ms`, diikuti pertumbuhan narasi penjelasan secara bertahap (`77 -> 154 -> 285 -> 370 -> 446` karakter).
3. **Tombol Hentikan di Tengah Streaming:**
   - Streaming berhenti seketika saat tombol `Hentikan` ditekan (`lenBeforeStop: 101 === lenAfterStop: 101`, `stillStreaming: false`), tanpa memunculkan pesan galat merah maupun bubble duplikat.
4. **Simulasi Koneksi Putus di Tengah Streaming (`req.socket.destroy()`):**
   - UI menangkap event `error`, menampilkan banner peringatan yang jelas beserta tombol `Coba Lagi`, dan tidak macet di state loading (`stuckLoading: false`).
5. **Streaming Live Provider Eksternal Nyata (Gemini `gemini-3.5-flash-lite` tanpa DB):**
   - Log server: `[LLM Stream] Berhasil menggunakan Gemini (gemini-3.5-flash-lite, 13 chunk)`.
   - Pertumbuhan DOM di Chrome nyata: `288` karakter (`1329ms`) -> `415` (`1463ms`) -> `522` (`1531ms`) -> `636` (`1598ms`) -> `750` (`1731ms`) -> `844` (`1863ms`) -> `960` (`1932ms`) -> `1054` (`1997ms`) -> `1152` (`2063ms`) -> `1209` (`2126ms`).
   - `leakedMeta: false`, `runtimeErrors: []`, `consoleErrors: []`.

---

## 8. Observasi Visual Sebelum & Sesudah

Seluruh tangkapan layar disimpan di direktori scratch sesi (di luar repository agar repo tetap bersih):

- **Sebelum perbaikan:**
  - `ux-before-home-1366.png` — Landing page masih menampilkan 3 kartu abstrak tanpa langkah rinci fitur.
  - `ux-before-kalkulator-1366.png` — Terlihat langsung nilai dummy `Rp 250.000.000` terisi otomatis dan angka `Rp 250.000.000Rp 5.000.000` saling bertabrakan di panel hasil kanan.
  - `ux-before-kalkulator-360.png` — Form awal sudah penuh terisi dummy di mobile 360px.
- **Sesudah perbaikan:**
  - `ux-after-home-1366.png` & `ux-after-home-360.png` — Hero terarah, perbandingan 2 fitur jelas, 6 langkah Kalkulator + contoh hasil, 4 langkah Tanya AI + 3 contoh klik, identitas hijau WarisMu tetap terjaga.
  - `ux-after-kalkulator-empty-1366.png` — Form kosong bersih, panduan 3 langkah di kolom hasil kanan, tombol `Lihat Contoh Kasus (Opsional)` terlipat rapi, pesan validasi tampil jelas.
  - `ux-after-kalkulator-hasil-1366.png`, `ux-after-kalkulator-hasil-390.png`, `ux-after-kalkulator-hasil-360.png` — Baris rincian kewajiban rapi tanpa tabrakan, kotak `Rp 245.000.000` tampil utuh 1 baris pada desktop dan mobile.
  - `ux-after-chat-streaming-1366.png`, `ux-after-chat-done-1366.png`, `ux-after-chat-live-llm-1366.png`, `ux-after-chat-360.png` — Streaming nyata terlihat jelas dengan badge status, kursor live, kartu hasil deterministik, tombol `Hentikan`, dan tampilan bersih setelah selesai.

---

## 9. Keterbatasan yang Masih Ada (Jujur & Transparan)

1. **Tahap ekstraksi awal kasus Hybrid belum di-stream teksnya:** Pada alur cerita kasus baru (bukan Q&A), langkah 1 (`ekstrakData`) tetap memakai JSON terstruktur agar mesin hitung faraid deterministik menerima data ahli waris & harta secara akurat. Selama tahap singkat ini, pengguna melihat indikator status progresif (*"Memahami data keluarga dan harta..."*), lalu begitu data cukup, kartu hasil langsung muncul dan narasi penjelasannya mengalir secara streaming nyata. Jika data belum lengkap, balasan klarifikasi singkat dikirim utuh melalui event `done` (`streamed: false`, tidak dibuat animasi palsu).
2. **Verifikasi langsung di URL Preview Vercel `staging` belum dilakukan** karena perubahan belum di-commit/di-push ke `origin/staging` (menunggu persetujuan pengguna). Setelah push ke `staging`, sangat disarankan melakukan smoke check singkat 1 pesan streaming pada Preview URL Vercel untuk memastikan header `X-Accel-Buffering: no` + `Cache-Control: no-cache, no-transform` bekerja tanpa buffering pada edge Vercel.
3. **File audit fase sebelumnya yang belum ter-track di `docs/audit/`** (6 file `PHASE_5D...` / `PHASE_6...`) dibiarkan utuh tanpa disentuh sesuai aturan kerja.

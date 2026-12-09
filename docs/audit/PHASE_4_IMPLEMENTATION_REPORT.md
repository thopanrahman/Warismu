# Laporan Implementasi Fase 4 — Audit & Penyelesaian Temuan L-01 sampai L-07 WarisMu

- **Proyek:** WarisMu (`https://github.com/thopanrahman/Warismu`)
- **Fase:** Fase 4 — Audit Ulang & Penyelesaian Temuan Low (`L-01` s.d. `L-07`)
- **Acuan Audit:** `docs/audit/AUTHENTICATION_AUDIT.md`, `docs/audit/PHASE_1_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_2_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_3_IMPLEMENTATION_REPORT.md`, `docs/audit/PHASE_3_EMAIL_LOCAL_TEST_REPORT.md`
- **Cakupan Perubahan:** Hanya perbaikan kode & unit test lokal untuk temuan `L-01` s.d. `L-07` tanpa menyentuh Supabase production, Vercel production, API key, domain, deployment, maupun `git push`.

---

## 1. Ringkasan Audit Awal (Read-Only Sebelum Edit Fase 4)

Sebelum melakukan perubahan apa pun pada Fase 4, dilakukan audit read-only terhadap kondisi aktual repositori untuk ketujuh temuan Low (`L-01` s.d. `L-07`) yang tercatat pada `docs/audit/AUTHENTICATION_AUDIT.md`:

| ID | Topik Temuan | Kondisi Aktual Saat Audit Awal Fase 4 | Kesimpulan Audit Awal |
|---|---|---|---|
| **L-01** | Fetch timeout pada `VerifyEmailPage` & proses resend | `VerifyEmailPage.vue`, `LoginPage.vue`, dan `RegisterPage.vue` sudah memiliki `AbortController` 10 detik sejak Fase 3, namun di `VerifyEmailPage.vue` error timeout dan network error masih tercampur dalam satu blok `catch` generik dan belum memiliki unit test runtime untuk `AbortError`. | **ALREADY FIXED** *(perlu penyelarasan pesan & unit test runtime)* |
| **L-02** | Pembersihan token dari URL setelah verifikasi / reset password | `VerifyEmailPage.vue` dan `ResetPasswordPage.vue` sudah memanggil `router.replace()` untuk menghapus query `token` saat `onMounted` sejak Fase 3, tetapi masih berbentuk kode inline di masing-masing SFC (belum teruji runtime secara terpisah) dan state `ref` token (`tokenAktif`/`token`) belum dibersihkan setelah proses sukses. | **ALREADY FIXED** *(perlu ekstraksi helper murni, pembersihan state memori pasca sukses, & unit test runtime)* |
| **L-03** | Konsistensi logout `Navbar.vue` & `ChatSidebar.vue` | `ChatSidebar.vue` sudah beralih dari `location.reload()` ke `await keluarAkun()` + `pengguna.value = null` + `router.push('/')` sejak Fase 2 (seragam dengan `Navbar.vue`), tetapi `ChatSidebar.vue` belum memanggil `emit('tutup')` untuk menutup drawer mobile saat logout (berbeda dari `Navbar.vue` yang menutup `menuBuka.value = false`). | **ALREADY FIXED** *(perlu penyelarasan minor `emit('tutup')` & unit test konsistensi)* |
| **L-04** | Konsistensi JWT `expiresIn`, TTL dinamis, `issuer (iss)`, dan `audience (aud)` | `TTL_REFRESH_HARI` masih dibaca sekali saat module load di `api/auth/[action].js`; `expiresIn: 900` masih di-hardcode di JSON respons `handleLogin` dan `handleRefresh`; `buatAccessToken()` dan `verifikasiAccessToken()` di `api/lib/auth.js` belum menyertakan/memvalidasi klaim `iss` & `aud`, serta belum ada helper pemeriksaan panjang minimal `JWT_SECRET` (`>= 32` karakter). *(Catatan: interpolasi `${ttlVerifikasiJam()} jam` pada pesan expired verifikasi sudah dinamis sejak fase sebelumnya).* | **OPEN — WAJIB DIPERBAIKI** |
| **L-05** | Konfigurasi cookie `SameSite` dan dampaknya terhadap autentikasi | `api/lib/cookies.js` masih menggunakan `SameSite=Lax` secara hardcoded dan `apakahHttps()` hanya memeriksa `NODE_ENV === 'production'` & header `x-forwarded-proto` (belum memeriksa `Boolean(process.env.VERCEL)`). Cookie `warismu_rt` terikat ke `Path=/api/auth` dan hanya diakses via `fetch()` same-origin dari SPA, sehingga `SameSite=Strict` aman dan lebih ketat terhadap CSRF. | **OPEN — WAJIB DIPERBAIKI** |
| **L-06** | Default sender email & konfigurasi `EMAIL_FROM_ADDRESS` | Sejak Fase 3, `api/lib/mailer.js` tidak lagi memiliki fallback hardcoded `warismu@gmail.com`. `validasiKonfigurasiEmail()` wajib menerima `EMAIL_FROM_ADDRESS` valid, mengizinkan `onboarding@resend.dev` pada development lokal, dan menolak `onboarding@resend.dev`, `*.vercel.app`, serta webmail gratis Resend pada lingkungan production (`NODE_ENV=production` / `VERCEL=1`). `api/lib/db.js:16` masih menggunakan `ssl: { rejectUnauthorized: false }` untuk kompatibilitas Supabase pooler (didokumentasikan sebagai catatan risiko lanjutan). | **ALREADY FIXED** *(perlu uji regresi ulang di suite Fase 4)* |
| **L-07** | Penanganan IP request pada Vite development proxy (`req.socket`) | Log startup `EMAIL_PROVIDER` / `EMAIL_FROM_ADDRESS` sudah ditambahkan di `vite.config.js:140-144` pada Fase 3, namun pemanggilan handler pada `vite.config.js:118` masih meneruskan `{ method, url, headers, body }` **tanpa `socket`**. Dampaknya di lingkungan dev lokal: `socketIp` pada `ipDariPermintaan()` kosong (`!socketIp === true`), sehingga header `X-Forwarded-For` / `X-Real-Ip` tetap dipercaya bahkan tanpa `TRUST_PROXY=1` (celah IP spoofing saat dev lokal) atau jatuh ke fallback statis `127.0.0.1`. | **OPEN — WAJIB DIPERBAIKI** |

---

## 2. Status Masing-Masing Temuan (`L-01` sampai `L-07`)

### 2.1 Ringkasan Status Temuan Audit Low

| ID | Deskripsi Singkat | Status | Keterangan |
|---|---|---|---|
| **L-01** | Fetch timeout pada `VerifyEmailPage` & proses resend | **ALREADY FIXED** | Sudah ditangani di Fase 3; pada Fase 4 diperkeras dengan helper murni `fetchJsonDenganTimeout()` yang membedakan `isTimeout` (`AbortError`) vs `isNetworkError`, plus unit test runtime `L4-01`. |
| **L-02** | Pembersihan token dari URL setelah verifikasi / reset password | **ALREADY FIXED** | Sudah ditangani di Fase 3; pada Fase 4 diekstrak ke helper murni `buatLokasiTanpaToken()` & `bersihkanTokenDariRoute()`, mengosongkan state memori `tokenAktif.value = ''` / `token.value = ''` setelah sukses, plus unit test runtime `L4-02`. |
| **L-03** | Konsistensi logout `Navbar.vue` & `ChatSidebar.vue` | **ALREADY FIXED** | Sudah diselaraskan ke SPA logout di Fase 2; pada Fase 4 disempurnakan dengan `emit('tutup')` pada `ChatSidebar.vue` agar drawer mobile tertutup seragam seperti `menuBuka.value = false` di `Navbar.vue`, plus unit test `L4-03`. |
| **L-04** | Konsistensi JWT `expiresIn`, TTL dinamis, `issuer (iss)`, & `audience (aud)` | **FIXED** | Diperbaiki penuh di `api/lib/auth.js` dan `api/auth/[action].js`, serta diverifikasi melalui `L4-04`. |
| **L-05** | Konfigurasi cookie `SameSite=Strict` & proteksi `Secure` | **FIXED** | Diperbaiki penuh di `api/lib/cookies.js` (default `SameSite=Strict`, dukungan opsional `COOKIE_SAMESITE=Lax|Strict`, cek `VERCEL`), serta diverifikasi melalui `L4-05` dan `WB-AUTH-05b`. |
| **L-06** | Default sender email & validasi `EMAIL_FROM_ADDRESS` | **ALREADY FIXED** | Sudah diperbaiki penuh di Fase 3 (`api/lib/mailer.js:149-224`); diverifikasi ulang pada `L4-06` bahwa `onboarding@resend.dev` tetap aktif di development lokal dan tetap diblokir di production. |
| **L-07** | Penanganan IP request (`req.socket`) pada Vite development proxy | **FIXED** | Diperbaiki penuh melalui helper `api/lib/devProxy.js` dan integrasi pada `vite.config.js`, serta diverifikasi melalui `L4-07`. |

### 2.2 Area yang Berstatus `NOT TESTED` (Transparansi Cakupan Uji)

| Area Verifikasi | Status | Alasan |
|---|---|---|
| Eksekusi SQL & migrasi langsung ke database Supabase production | **NOT TESTED** | Dilarang menyentuh Supabase production; seluruh test autentikasi menggunakan simulator DB in-memory. |
| Perilaku cookie `SameSite=Strict; Secure; HttpOnly` pada domain HTTPS Vercel production di browser nyata | **NOT TESTED** | Tidak dilakukan deployment maupun perubahan konfigurasi Vercel production pada Fase 4. |
| Pengiriman email ke penerima publik memakai custom domain DNS (SPF/DKIM/DMARC) | **NOT TESTED** | Lingkungan lokal masih menggunakan `onboarding@resend.dev`; pembelian/verifikasi domain produksi berada di luar cakupan Fase 4. |
| Pengujian End-to-End (E2E) browser nyata (multi-tab, address bar history, visual UI Vue) | **NOT TESTED** | Suite uji menggunakan `node:test` (unit & integration mock); tidak dijalankan Playwright/Cypress terhadap browser nyata. |

---

## 3. Bukti File dan Perubahan

| Temuan | File Terdampak | Baris Kunci & Ringkasan Perubahan |
|---|---|---|
| **L-01 & L-02** | `src/lib/urlToken.js` *(baru)* | Baris `4-22`: `buatLokasiTanpaToken(route)` & `bersihkanTokenDariRoute(route, router)`. Baris `24-55`: `fetchJsonDenganTimeout(url, body, { timeoutMs, credentials })` dengan `AbortController` dan flag terpisah `isTimeout` vs `isNetworkError`. |
| **L-01 & L-02** | `src/pages/VerifyEmailPage.vue` | Baris `5, 39-41`: memakai `bersihkanTokenDariRoute(route, router)`. Baris `58-66, 91-101`: memakai `fetchJsonDenganTimeout()` dengan pesan spesifik timeout vs galat jaringan. Baris `75`: `tokenAktif.value = ''` pasca verifikasi berhasil. |
| **L-02** | `src/pages/ResetPasswordPage.vue` | Baris `5, 44-46`: memakai `bersihkanTokenDariRoute(route, router)`. Baris `163`: `token.value = ''` pasca reset password berhasil. |
| **L-03** | `src/components/ChatSidebar.vue` | Baris `17`: menyimpan hasil `defineEmits(...)` ke `const emit`. Baris `30-35`: menambahkan `emit('tutup')` pada `keluar()` sebelum `router.push('/')` agar konsisten dengan `Navbar.vue:21-26`. |
| **L-04** | `api/lib/auth.js` | Baris `16-54`: `JWT_ISSUER = 'warismu'`, `JWT_AUDIENCE = 'warismu-web'`, `parseTtlDetik()`, `ttlAccessDetik()`, `ttlRefreshDetik()`, `apakahJwtSecretKuat()`. Baris `84-123`: `buatAccessToken()` & `verifikasiAccessToken()` menandatangani serta memvalidasi `issuer`, `audience`, `algorithms: ['HS256']`, dan mengembalikan `exp`, `iss`, `aud`. |
| **L-04** | `api/auth/[action].js` | Baris `26-27`: impor `ttlAccessDetik` & `ttlRefreshDetik` (menghapus konstanta modul statis `TTL_REFRESH_HARI` / `TTL_REFRESH_DETIK`). Baris `616, 632-640` (`handleLogin`) & `683, 820-832` (`handleRefresh`): membaca TTL dinamis dan menyinkronkan JSON `expiresIn` serta `Max-Age` cookie. |
| **L-05** | `api/lib/cookies.js` | Baris `9-13`: `kebijakanSameSite()` dengan default `Strict` (mendukung `COOKIE_SAMESITE=Lax|Strict`; nilai lain fallback ke `Strict`). Baris `36-40`: `apakahHttps(req)` turut memeriksa `Boolean(process.env.VERCEL)`. Baris `46, 58`: menerapkan `SameSite=${kebijakanSameSite()}` pada set dan clear cookie. |
| **L-06** | `api/lib/mailer.js` *(diverifikasi ulang, tidak diubah)* | Baris `149-224`: `validasiKonfigurasiEmail()` tidak memakai default sender hardcoded, mengizinkan `onboarding@resend.dev` di dev, dan menolak `onboarding@resend.dev` / `*.vercel.app` / webmail gratis Resend di production. |
| **L-07** | `api/lib/devProxy.js` *(baru)* | Baris `4-17`: `buatRequestApiLokal(req, body)` memetakan `method`, `url`, `headers`, `body`, dan `socket: { remoteAddress }` dari `req.socket?.remoteAddress \|\| req.connection?.remoteAddress \|\| '127.0.0.1'`. |
| **L-07** | `vite.config.js` | Baris `6`: impor `buatRequestApiLokal`. Baris `119`: memanggil `handler(buatRequestApiLokal(req, body), tiruanRes(res))` menggantikan objek request tanpa `socket`. |
| **Testing** | `tests/auth-phase4.test.js` *(baru)* | Baris `68-472`: 7 grup pengujian menyeluruh (`L4-01` s.d. `L4-07`). |
| **Testing** | `tests/auth.test.js` & `tests/email-phase3.test.js` | Penyesuaian assertion `WB-AUTH-05b` (`SameSite=Strict`) dan `E3-08` (verifikasi penggunaan `fetchJsonDenganTimeout` & `AbortController` di `src/lib/urlToken.js`). |

---

## 4. Penjelasan Perbaikan Teknis

### L-01 — Fetch Timeout & Penanganan Error Jaringan
- Sebelumnya, `VerifyEmailPage.vue` sudah memakai `AbortController` (10 detik), tetapi error timeout (`AbortError`) dan kegagalan koneksi (`TypeError: Failed to fetch`) diperlakukan sama sehingga pesan ke pengguna tidak spesifik dan logika timeout tidak dapat diuji secara unit tanpa bundler Vue.
- Logika `fetch` JSON ber-timeout diekstrak ke `fetchJsonDenganTimeout()` di `src/lib/urlToken.js`. Helper ini selalu membersihkan timer pada blok `finally`, mengembalikan struktur seragam `{ ok, status, data, isTimeout, isNetworkError }`, dan membedakan `err?.name === 'AbortError'` dari kegagalan jaringan biasa. `VerifyEmailPage.vue` kini menampilkan pesan berbeda untuk timeout vs gangguan koneksi, baik saat verifikasi token maupun saat kirim ulang email verifikasi.

### L-02 — Pembersihan Token dari URL & Memori Komponen
- Logika pembersihan query `token` diekstrak ke helper murni `buatLokasiTanpaToken()` dan `bersihkanTokenDariRoute()` di `src/lib/urlToken.js`. Query non-sensitif lain (seperti `email` untuk prefill resend) tetap dipertahankan, sementara `token` dihapus melalui `router.replace()` begitu halaman dimuat sehingga tidak tertinggal di address bar maupun riwayat navigasi.
- Selain pembersihan URL, baik `VerifyEmailPage.vue` (`tokenAktif.value = ''`) maupun `ResetPasswordPage.vue` (`token.value = ''`) kini juga mengosongkan state token di memori komponen segera setelah verifikasi/reset berhasil.

### L-03 — Konsistensi Logout `Navbar.vue` & `ChatSidebar.vue`
- Kedua komponen sudah menggunakan alur SPA seragam tanpa `location.reload()`: `await keluarAkun()` → `pengguna.value = null` → `router.push('/')`, serta mendengarkan event `warismu:auth-changed`.
- Pada Fase 4, `ChatSidebar.vue` diselaraskan dengan menambahkan `emit('tutup')` pada `keluar()` agar drawer mobile tertutup otomatis saat logout, setara dengan `menuBuka.value = false` pada `Navbar.vue`.

### L-04 — Konsistensi JWT `expiresIn`, TTL Dinamis, `iss`, & `aud`
- Sebelumnya, `api/auth/[action].js` membaca `REFRESH_TOKEN_TTL_DAYS` sekali di tingkat modul (tidak bereaksi bila env berubah saat runtime/pengujian) dan mengembalikan `expiresIn: 900` secara hardcoded pada JSON `login` dan `refresh`. Jika `JWT_ACCESS_EXPIRES_IN` diubah (mis. menjadi `10m`), `exp` di JWT menjadi 600 detik sementara JSON tetap melaporkan `900`.
- Pada `api/lib/auth.js`, ditambahkan `parseTtlDetik()`, `ttlAccessDetik()`, dan `ttlRefreshDetik()`. Baik `buatAccessToken()` maupun respons JSON `handleLogin` / `handleRefresh` kini memakai sumber tunggal `ttlAccessDetik()`, sehingga `exp - iat` di JWT dan field `expiresIn` di JSON selalu identik. Begitu pula `auth_sessions.expires_at` dan cookie `Max-Age` selalu bersumber dari `ttlRefreshDetik()`.
- Klaim standar `iss: 'warismu'` (`JWT_ISSUER`) dan `aud: 'warismu-web'` (`JWT_AUDIENCE`) kini selalu disisipkan pada `jwt.sign()` dan divalidasi ketat di `jwt.verify()`. Token dari issuer/audience lain atau token tanpa `iss`/`aud` otomatis ditolak (`null`). Ditambahkan pula `apakahJwtSecretKuat()` (`>= 32` karakter) untuk mendukung validasi kekuatan secret.
- Catatan kompatibilitas: Access Token berumur pendek (default 15 menit) dan disimpan di memori SPA; jika masih ada token lama dari sebelum pembaruan yang belum menyertakan `iss`/`aud`, `panggilApi()` akan menerima `401` dan melakukan silent refresh otomatis memakai cookie `warismu_rt` yang masih aktif untuk menerbitkan JWT baru ber-`iss`/`aud`.

### L-05 — Konfigurasi Cookie `SameSite=Strict` & Dampak terhadap Autentikasi
- Cookie refresh token `warismu_rt` di `api/lib/cookies.js` diperketat dari `SameSite=Lax` menjadi `SameSite=Strict` secara default, dengan opsi konfigurasi terkontrol `COOKIE_SAMESITE=Lax|Strict` (nilai tidak valid otomatis fallback ke `Strict`).
- **Analisis Dampak pada Seluruh Alur Autentikasi WarisMu:**
  - Cookie `warismu_rt` memiliki `Path=/api/auth` dan **tidak pernah** dipakai untuk navigasi top-level lintas situs (`GET` dari email atau situs eksternal).
  - Saat pengguna mengklik tautan verifikasi email (`/#/verifikasi-email?token=...`) atau reset password (`/#/reset-password?token=...`), browser mendarat terlebih dahulu ke SPA halaman utama (dokumen same-origin). Seluruh permintaan `POST /api/auth/refresh` dan `POST /api/auth/logout` selanjutnya dijalankan sebagai `fetch()` same-origin dari dalam SPA, sehingga browser tetap mengirimkan cookie `SameSite=Strict`.
  - Dengan demikian, `SameSite=Strict` memberikan proteksi CSRF lapis ganda (bersama `cekSameOrigin()`) tanpa mengganggu login, refresh sesi, logout, verifikasi email, maupun reset password.
- Fungsi `apakahHttps(req)` juga diperkuat agar atribut `Secure` selalu aktif saat berjalan di Vercel (`Boolean(process.env.VERCEL)`), bukan hanya `NODE_ENV === 'production'`.

### L-06 — Default Sender Email & Validasi `EMAIL_FROM_ADDRESS`
- Hasil audit ulang memastikan tidak ada lagi sender default hardcoded (`warismu@gmail.com`) di `api/lib/mailer.js`. Jika `EMAIL_FROM_ADDRESS` kosong atau bukan format email valid, `validasiKonfigurasiEmail()` menolak dengan `INVALID_EMAIL_SENDER`.
- Validasi keamanan Fase 3 tetap utuh: `onboarding@resend.dev` diizinkan pada lingkungan development lokal (`NODE_ENV !== 'production'` dan bukan `VERCEL`), namun tetap ditolak tegas (`INVALID_EMAIL_SENDER_PRODUCTION`) pada lingkungan production.

### L-07 — Penanganan IP Request pada Vite Development Proxy (`req.socket`)
- Sebelumnya, `vite.config.js` meneruskan objek tiruan `{ method, url, headers, body }` tanpa `socket`. Karena `api/lib/auth.js:203,212,218` memakai syarat `(diBelakangProxy || !socketIp)` sebelum membaca `x-real-ip` / `x-forwarded-for`, ketiadaan `req.socket` di dev lokal menyebabkan `!socketIp` selalu bernilai `true` sehingga header `X-Forwarded-For` palsu dapat menipu rate limiter saat pengujian lokal.
- Dibuat helper murni `buatRequestApiLokal(req, body)` di `api/lib/devProxy.js` yang meneruskan `socket: { remoteAddress }` dengan urutan fallback `req?.socket?.remoteAddress || req?.connection?.remoteAddress || '127.0.0.1'`, dan dipasang di `vite.config.js:119`.
- Kini saat dev lokal tanpa `TRUST_PROXY=1`, `ipDariPermintaan()` selalu membaca IP koneksi socket nyata (IPv4 LAN, normalisasi `::ffff:127.0.0.1` → `127.0.0.1`, maupun `::1`) dan mengabaikan spoofing `X-Forwarded-For` / `X-Real-Ip`, sementara tetap menghormati entri terakhir `X-Forwarded-For` apabila `TRUST_PROXY=1` diaktifkan.

---

## 5. Hasil Pengujian Sebelum dan Sesudah

| Metrik Pengujian | Sebelum Fase 4 (Akhir Fase 3) | Sesudah Fase 4 | Perubahan |
|---|---|---|---|
| Total Automated Test (`npm test`) | `70/70 PASS` (0 fail, 0 skipped) | `77/77 PASS` (0 fail, 0 skipped) | **+7 test baru (`L4-01` s.d. `L4-07`), 0 regresi** |
| Jumlah File Test | 7 file (`tests/*.test.js`) | 8 file (`tests/*.test.js`) | +1 (`tests/auth-phase4.test.js`) |
| Production Build (`npm run build`) | PASS (`59 modules transformed`) | PASS (`60 modules transformed`) | +1 modul baru (`src/lib/urlToken.js`), 0 error/warning |
| Status Temuan Low (`L-01`–`L-07`) | 4 `ALREADY FIXED`, 3 `OPEN` (`L-04`, `L-05`, `L-07`) | **3 `FIXED`, 4 `ALREADY FIXED`, 0 `OPEN`** | Seluruh 7 temuan Low selesai di level kode & unit test |

---

## 6. Hasil Seluruh Automated Test

Perintah dijalankan: `npm --prefix warismu test` (`node --test tests/*.test.js`)  
**Status:** **PASS (Exit Code 0)** — **77/77 PASS, 0 FAIL, 0 SKIPPED** (`5906.87 ms`)

| File Pengujian | Jumlah Test | Status | Cakupan Utama |
|---|---:|---|---|
| `tests/ai-chat.test.js` | 6 | **6/6 PASS** | Multi-LLM fallback & hybrid chat (tidak regresi) |
| `tests/auth-phase1.test.js` | 6 | **6/6 PASS** | Fase 1 (`H-01`–`H-04`): race condition verify/refresh, normalisasi email, idempotensi migrasi |
| `tests/auth-phase2.test.js` | 11 | **11/11 PASS** | Fase 2 (`M-01`–`M-10`): rate limit atomik/berlapis, sesi aktif, route guard, double-refresh, migrasi tamu |
| `tests/auth-phase4.test.js` | 7 | **7/7 PASS** | **Fase 4 (`L4-01`–`L4-07`):** timeout/network error, URL token scrubbing, konsistensi logout, JWT `iss`/`aud`/TTL dinamis, cookie `SameSite=Strict`/`Secure`, sender dev vs prod, Vite dev proxy `req.socket` |
| `tests/auth.test.js` | 10 | **10/10 PASS** | Siklus penuh autentikasi (`WB-AUTH-*`, `BB-AUTH-*`, termasuk `WB-AUTH-05b` dengan `SameSite=Strict`) |
| `tests/email-phase3.test.js` | 6 | **6/6 PASS** | Fase 3 (`C-01`): Brevo/Resend adapter, keamanan tautan & sender, timeout/URL scrub (`E3-08`) |
| `tests/faraid.golden.test.js` | 26 | **26/26 PASS** | Mesin kalkulator Faraid deterministik (tidak regresi) |
| `tests/forgot-password.test.js` | 5 | **5/5 PASS** | Alur lengkap forgot/validate/reset password (`FP-01`–`FP-15`) |
| **TOTAL** | **77** | **77/77 PASS** | **0 kegagalan, 0 regresi pada Auth, Faraid, maupun AI Chat** |

---

## 7. Hasil Production Build

Perintah dijalankan: `npm --prefix warismu run build` (`vite build`)  
**Status:** **PASS (Exit Code 0)**

- **Bundler:** `vite v8.3.4`
- **Modul ditransformasi:** `60 modules transformed`
- **Waktu build:** `1.48 s`
- **Artefak keluaran:**
  - `dist/index.html` — `1.37 kB` (gzip `0.71 kB`)
  - `dist/assets/index-BXqGb59m.css` — `122.53 kB` (gzip `30.72 kB`)
  - `dist/assets/index-wEFb8Ftz.js` — `323.20 kB` (gzip `94.63 kB`)

---

## 8. Risiko atau Kendala yang Masih Tersisa

Demi penilaian teknis yang jujur dan objektif, berikut risiko dan kendala yang **masih tersisa** setelah Fase 4 selesai:

1. **Belum Ada Pengujian Integrasi Database Supabase Nyata (`M-06` parsial):** Seluruh 77 automated test masih menggunakan mock database in-memory untuk jalur autentikasi. Skema aktual, indeks `idx_users_email_lower`, constraint, migrasi `001_auth_enhancement.sql` & `002_rls_and_indexes.sql`, serta query SQL atomik `auth_rate_limits` belum diverifikasi langsung terhadap PostgreSQL Supabase staging/production.
2. **Konfigurasi Email Produksi Belum Siap untuk Publik (`C-01` produksi):** Pengujian pengiriman email nyata di Fase 3 baru dilakukan secara lokal menggunakan `onboarding@resend.dev` (terbatas untuk pengujian pemilik akun Resend). Untuk lingkungan produksi publik, tetap wajib menggunakan domain sendiri dengan DNS SPF/DKIM/DMARC terverifikasi dan `APP_BASE_URL` ber-HTTPS di Vercel Production.
3. **Verifikasi Cookie `SameSite=Strict; Secure` & Alur Multi-Tab di Browser Nyata Belum Dijalankan:** Meskipun analisis arsitektur SPA (`Path=/api/auth` same-origin `POST`) dan unit test menunjukkan `SameSite=Strict` aman, verifikasi E2E pada browser nyata (Chrome/Firefox/Safari di HTTPS Vercel) untuk alur klik tautan dari klien email (Gmail/Outlook) dan sinkronisasi logout lintas-tab masih berstatus `NOT TESTED`.
4. **Konfigurasi TLS Database (`api/lib/db.js:16`):** Koneksi pool `pg` masih mempertahankan `ssl: { rejectUnauthorized: false }` agar kompatibel dengan Supabase PgBouncer pooler. Untuk hardening infrastruktur lanjutan di masa depan, dapat dipertimbangkan penyediaan CA certificate Supabase secara eksplisit.
5. **Minor Account Enumeration di `POST /api/auth/register` (`L-05` catatan desain):** Endpoint registrasi masih membedakan respons `409 EMAIL_TAKEN` dan `409 EMAIL_NOT_VERIFIED` demi UX (memungkinkan pengguna langsung memicu tombol kirim ulang verifikasi). Ini merupakan trade-off UX vs privasi yang disengaja dan perlu tetap disadari tim.
6. **Perubahan Belum Di-commit / Di-deploy:** Seluruh perbaikan Fase 1 sampai Fase 4 saat ini berada di working tree lokal (belum di-commit, belum di-push ke GitHub, dan belum di-deploy ke Vercel).

---

## 9. Daftar File yang Berubah (Khusus Fase 4)

### File Baru (4 file)
1. `api/lib/devProxy.js` — Helper pemetaan request Vite dev proxy agar `req.socket.remoteAddress` diteruskan (`L-07`).
2. `src/lib/urlToken.js` — Helper murni pembersihan query `token` dari route & fetch JSON ber-timeout (`L-01`, `L-02`).
3. `tests/auth-phase4.test.js` — Suite automated test Fase 4 (`L4-01` s.d. `L4-07`).
4. `docs/audit/PHASE_4_IMPLEMENTATION_REPORT.md` — Laporan implementasi Fase 4 ini.

### File Dimodifikasi (9 file)
1. `api/lib/auth.js` — Penambahan `JWT_ISSUER`, `JWT_AUDIENCE`, `parseTtlDetik()`, `ttlAccessDetik()`, `ttlRefreshDetik()`, `apakahJwtSecretKuat()`, serta validasi `iss`/`aud` pada JWT (`L-04`).
2. `api/auth/[action].js` — Penghapusan TTL statis & hardcoded `expiresIn: 900`, diganti `ttlAccessDetik()` dan `ttlRefreshDetik()` dinamis (`L-04`).
3. `api/lib/cookies.js` — Penguatan cookie refresh menjadi default `SameSite=Strict` + dukungan `COOKIE_SAMESITE` terkontrol + cek `VERCEL` pada `apakahHttps()` (`L-05`).
4. `vite.config.js` — Penggunaan `buatRequestApiLokal(req, body)` pada plugin `apiLokalDev()` (`L-07`).
5. `src/pages/VerifyEmailPage.vue` — Integrasi `bersihkanTokenDariRoute()` & `fetchJsonDenganTimeout()`, pemisahan pesan timeout vs network error, serta pengosongan `tokenAktif.value = ''` setelah sukses (`L-01`, `L-02`).
6. `src/pages/ResetPasswordPage.vue` — Integrasi `bersihkanTokenDariRoute()` & pengosongan `token.value = ''` setelah reset berhasil (`L-02`).
7. `src/components/ChatSidebar.vue` — Penambahan `emit('tutup')` pada `keluar()` agar konsisten menutup panel mobile saat logout seperti `Navbar.vue` (`L-03`).
8. `tests/auth.test.js` — Pembaruan assertion `WB-AUTH-05b` ke `SameSite=Strict` (`L-05`).
9. `tests/email-phase3.test.js` — Pembaruan assertion `E3-08` untuk memeriksa pemakaian `fetchJsonDenganTimeout` dan `AbortController` di `src/lib/urlToken.js` (`L-01`).

---

## 10. Kesimpulan Kesiapan WarisMu Setelah Fase 4

- **Di tingkat kode sumber dan pengujian unit/integrasi mock:** Seluruh temuan audit autentikasi dari `docs/audit/AUTHENTICATION_AUDIT.md` pada kategori **High (`H-01`–`H-04`)**, **Medium (`M-01`–`M-10`)**, **Low (`L-01`–`L-07`)**, serta integrasi lokal **Critical (`C-01` via Resend lokal)** telah ditangani secara terstruktur. Seluruh **77/77 automated test lulus** dan **production build Vite lulus bersih** tanpa regresi pada autentikasi, kalkulator Faraid, maupun AI Chat.
- **Di tingkat kesiapan produksi nyata:** WarisMu **belum boleh diklaim 100% aman atau siap produksi penuh** hanya berdasarkan unit test dan mock database. Sebelum rilis produksi ke pengguna publik, langkah verifikasi operasional berikut **tetap wajib** dijalankan secara terpisah:
  1. Verifikasi & penerapan skema/migrasi aktual pada database Supabase (staging lalu production) beserta smoke test query SQL nyata (termasuk `auth_rate_limits` dan unique index `lower(email)`).
  2. Konfigurasi domain pengirim email terverifikasi (SPF/DKIM/DMARC) + seluruh Environment Variables (`DATABASE_URL`, `JWT_SECRET` minimal 32+ karakter, `APP_BASE_URL` HTTPS, `EMAIL_PROVIDER`, `EMAIL_FROM_ADDRESS`, API key provider) pada Vercel Production.
  3. Pengujian End-to-End (E2E) di browser nyata pada lingkungan HTTPS (registrasi → terima email di inbox nyata → klik tautan verifikasi → login → silent refresh dengan `SameSite=Strict; Secure` → lupa password → reset password → logout lintas-tab).

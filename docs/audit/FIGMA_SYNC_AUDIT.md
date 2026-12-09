# Audit Sinkronisasi Figma <-> WarisMu (`agy` CLI)

- **Proyek:** WarisMu (Vue 3 + Vite + Tailwind CSS + Vercel Serverless)
- **Status Link Figma:** `pending_new_file` *(siap dibuat link file Figma baru lewat skill `figma-audit`)*
- **File Figma Target:** *(belum dibuat — jalankan bootstrap `figma-audit` setelah `/mcp` terhubung)*
- **Kebijakan Tulis ke Figma:** `write-with-per-action-approval` *(diperkuat secara runtime oleh hook `PreToolUse` `force_ask`)*
- **Konfigurasi Peta:** `.agents/figma-map.json`
- **Log Mesin Otomatis:** `.agents/audit-log.jsonl`
- **Diinisialisasi:** 2 Desember 2026

---

## 1. Cara Kerja Audit Dua Arah

1. **Dari Kode -> Figma:** Setiap kali `agy` mengubah file UI atau token (`src/pages/`, `src/components/`, `src/styles/`, `tailwind.config.js`, `src/App.vue`, `src/router/index.js`, `docs/design/DESIGN_SYSTEM.md`), hook `PostToolUse` otomatis mencatat baris `Pending Audit Figma` pada bagian **Log Perubahan Otomatis** di bawah dan di `.agents/audit-log.jsonl`.
2. **Dari Figma -> Kode (`agy` Melihat Figma):** Pengguna dapat meminta `agy` mengaudit halaman/komponen tertentu dari Figma (mis. *"audit HomePage terhadap Figma"*). `agy` membaca desain via Figma MCP (`get_design_context`, `get_screenshot`, `get_variable_defs`, atau `use_figma` read-only) lalu melaporkan drift secara jujur.
3. **Update Frame/Spec di Figma:** Setiap aksi tulis ke Figma (`create_new_file`, `use_figma` mutasi, `generate_figma_design`, `figma.spec` edit) selalu meminta **persetujuan per-aksi** sebelum dieksekusi.
4. **Cek Cepat di Terminal (`agy` CLI / Shell):**
   ```bash
   node .agents/scripts/figma-audit-logger.mjs --status
   node .agents/scripts/figma-audit-logger.mjs --check-drift
   ```

---

## 2. Temuan Drift Awal (Baseline Pra-Figma)

Sebelum mempublikasikan *Figma Variables* pada file baru, pemindaian awal terhadap kode aktual menemukan **11 selisih nilai hex warna** antara `tailwind.config.js` (warna aktif di build produksi) dan `docs/design/DESIGN_SYSTEM.md`:

| Token | `tailwind.config.js` (Aktif di App) | `docs/design/DESIGN_SYSTEM.md` | Status | Rekomendasi |
|---|---|---|---|---|
| `forest-900` | `#1d3e32` | `#0f3b29` | Drift | Tetapkan `tailwind.config.js` sebagai canonical atau perbarui CSS sebelum publish Figma Variables |
| `forest-800` | `#264e3f` | `#16533b` | Drift | Selaraskan ke satu sumber kebenaran |
| `forest-950` | `#0d231b` | `#082117` | Drift | Selaraskan ke satu sumber kebenaran |
| `sage-600` | `#596e57` | `#2d7a56` | Drift | Selaraskan ke satu sumber kebenaran |
| `sage-100` | `#e7ece6` | `#e4efe8` | Drift | Selaraskan ke satu sumber kebenaran |
| `sage-50` | `#f5f7f5` | `#f0f6f2` | Drift | Selaraskan ke satu sumber kebenaran |
| `canvas` | `#fbfcf9` | `#fbfdfa` | Drift | Selaraskan (`src/styles/main.css` juga memakai `#fbfcf9`) |
| `ink-900` | `#13251c` | `#0d1e16` | Drift | Selaraskan (`src/styles/main.css` juga memakai `#13251c`) |
| `ink-700` | `#334e40` | `#2c3f35` | Drift | Selaraskan ke satu sumber kebenaran |
| `ink-500` | `#627e6e` | `#586e62` | Drift | Selaraskan ke satu sumber kebenaran |
| `dalil-500` | `#b47a18` | `#b8860b` | Drift | Selaraskan ke satu sumber kebenaran |
| `surface`, `danger`, `danger-soft` | `#ffffff`, `#b91c1c`, `#fef2f2` | `#ffffff`, `#b91c1c`, `#fef2f2` | Match | Siap dijadikan Figma Variables |

---

## 3. Matriks Inventarisasi Halaman (`src/pages/` — 12 Halaman)

| ID | Halaman | Rute | File Sumber | Target Frame Figma | Node ID | Status | Audit Terakhir |
|---|---|---|---|---|---|---|---|
| `page-home` | HomePage | `/` | `src/pages/HomePage.vue` | `Page / Home (Beranda)` | `-` | `unlinked` | `-` |
| `page-kalkulator` | KalkulatorPage | `/kalkulator` | `src/pages/KalkulatorPage.vue` | `Page / Kalkulator Faraid` | `-` | `unlinked` | `-` |
| `page-chat` | ChatPage | `/chat` | `src/pages/ChatPage.vue` | `Page / Chat Konsultasi AI` | `-` | `unlinked` | `-` |
| `page-about` | AboutPage | `/tentang` | `src/pages/AboutPage.vue` | `Page / Tentang WarisMu` | `-` | `unlinked` | `-` |
| `page-panduan` | PanduanPage | `/panduan` | `src/pages/PanduanPage.vue` | `Page / Panduan Faraid` | `-` | `unlinked` | `-` |
| `page-panduan-detail` | PanduanDetailPage | `/panduan/:id` | `src/pages/PanduanDetailPage.vue` | `Page / Detail Panduan` | `-` | `unlinked` | `-` |
| `page-contact` | ContactPage | `/kontak` | `src/pages/ContactPage.vue` | `Page / Kontak` | `-` | `unlinked` | `-` |
| `page-register` | RegisterPage | `/daftar` | `src/pages/RegisterPage.vue` | `Auth / Daftar Akun` | `-` | `unlinked` | `-` |
| `page-login` | LoginPage | `/masuk` | `src/pages/LoginPage.vue` | `Auth / Masuk` | `-` | `unlinked` | `-` |
| `page-verify-email` | VerifyEmailPage | `/verifikasi-email` | `src/pages/VerifyEmailPage.vue` | `Auth / Verifikasi Email` | `-` | `unlinked` | `-` |
| `page-forgot-password` | ForgotPasswordPage | `/lupa-password` | `src/pages/ForgotPasswordPage.vue` | `Auth / Lupa Password` | `-` | `unlinked` | `-` |
| `page-reset-password` | ResetPasswordPage | `/reset-password` | `src/pages/ResetPasswordPage.vue` | `Auth / Atur Ulang Password` | `-` | `unlinked` | `-` |

---

## 4. Matriks Inventarisasi Komponen (`src/components/` — 13 Komponen)

| ID | Komponen | Kategori | File Sumber | Target Komponen Figma | Node ID | Status | Audit Terakhir |
|---|---|---|---|---|---|---|---|
| `comp-navbar` | Navbar | layout | `src/components/Navbar.vue` | `Navigation / Navbar` | `-` | `unlinked` | `-` |
| `comp-footer` | Footer | layout | `src/components/Footer.vue` | `Navigation / Footer` | `-` | `unlinked` | `-` |
| `comp-brand-logo` | BrandLogo | brand | `src/components/BrandLogo.vue` | `Brand / Logo` | `-` | `unlinked` | `-` |
| `comp-hero-section` | HeroSection | landing | `src/components/HeroSection.vue` | `Landing / HeroSection` | `-` | `unlinked` | `-` |
| `comp-how-it-works` | HowItWorks | landing | `src/components/HowItWorks.vue` | `Landing / HowItWorks` | `-` | `unlinked` | `-` |
| `comp-article-card` | ArticleCard | content | `src/components/ArticleCard.vue` | `Content / ArticleCard` | `-` | `unlinked` | `-` |
| `comp-info-modal` | InfoModal | overlay | `src/components/InfoModal.vue` | `Overlay / InfoModal` | `-` | `unlinked` | `-` |
| `comp-kalkulator-faraid` | KalkulatorFaraid | faraid | `src/components/KalkulatorFaraid.vue` | `Faraid / KalkulatorFaraid` | `-` | `unlinked` | `-` |
| `comp-hasil-perhitungan` | HasilPerhitungan | faraid | `src/components/HasilPerhitungan.vue` | `Faraid / HasilPerhitungan` | `-` | `unlinked` | `-` |
| `comp-chat-sidebar` | ChatSidebar | chat | `src/components/ChatSidebar.vue` | `Chat / ChatSidebar` | `-` | `unlinked` | `-` |
| `comp-chat-bubble` | ChatBubble | chat | `src/components/ChatBubble.vue` | `Chat / ChatBubble` | `-` | `unlinked` | `-` |
| `comp-panel-icon` | PanelIcon | icon | `src/components/PanelIcon.vue` | `Icon / PanelIcon` | `-` | `unlinked` | `-` |
| `comp-contact-form` | ContactForm | form | `src/components/ContactForm.vue` | `Form / ContactForm` | `-` | `unlinked` | `-` |

---

## 5. Checklist Aktivasi Link Figma Baru

- [ ] Jalankan `agy` dari dalam direktori `warismu/` (`cd warismu && agy`).
- [ ] Jalankan `/mcp` di `agy` dan selesaikan autentikasi OAuth untuk server MCP `figma`.
- [ ] Minta `agy` menjalankan bootstrap file Figma baru (`figma-audit` Workflow 1) untuk membuat file baru + 5 halaman standar + Embedded Spec/Changelog.
- [ ] Pastikan `fileKey`, `fileUrl`, `pageId`, dan `auditSpecNodeId` tersimpan di `.agents/figma-map.json`.
- [ ] Rekonsiliasi 11 selisih warna pada Bagian 2, lalu sinkronkan *Figma Variables* (dengan persetujuan per-aksi).

---

## 6. Log Perubahan & Aktivitas Audit Otomatis (`PostToolUse` Hook)

> Baris di bawah ini ditambahkan otomatis oleh `.agents/scripts/figma-audit-logger.mjs`. Jangan hapus komentar penanda `AUTO_AUDIT_LOG_START` / `AUTO_AUDIT_LOG_END`.

<!-- AUTO_AUDIT_LOG_START -->
| Waktu (UTC) | Arah | Tool | Target | Referensi Figma | Status | Catatan |
|---|---|---|---|---|---|---|
| 2026-12-02 01:40:00Z | Setup | `figma-audit-init` | `.agents/figma-map.json` | `pending_new_file` | Initialized | Paket konfigurasi audit Figma <-> WarisMu dipasang (12 halaman, 13 komponen, 3 sumber token, kebijakan persetujuan per-aksi). |
| 2026-12-02 03:31:56Z | Code -> Figma | `create_new_file` | `WarisMu - Design System & UI Audit` | file `-` | Figma Updated (Approved) | Mutasi Figma dijalankan setelah persetujuan per-aksi. |
| 2026-12-02 03:43:04Z | Figma -> Code | `get_metadata` | `WbixDgx0G2pb8GbL5ohQQU` | file `WbixDgx0G2pb8GbL5ohQQU` | Inspected | Inspeksi Figma untuk audit/referensi. |
| 2026-12-02 03:43:08Z | Figma -> Code | `use_figma` | `WbixDgx0G2pb8GbL5ohQQU` | file `WbixDgx0G2pb8GbL5ohQQU` | Inspected | Inspeksi Figma untuk audit/referensi. |
| 2026-12-02 04:09:28Z | Code -> Figma | `use_figma` | `WbixDgx0G2pb8GbL5ohQQU` | file `WbixDgx0G2pb8GbL5ohQQU` | Error | Tool Figma error: Error: in createPage: The Starter plan only comes with 3 pages. Upgrade to Professional for unlimited pages: https://www |
| 2026-12-02 04:10:02Z | Figma -> Code | `get_metadata` | `WbixDgx0G2pb8GbL5ohQQU` | file `WbixDgx0G2pb8GbL5ohQQU` | Inspected | Inspeksi Figma untuk audit/referensi. |
| 2026-12-02 04:45:26Z | Figma -> Code | `use_figma` | `WbixDgx0G2pb8GbL5ohQQU` | file `WbixDgx0G2pb8GbL5ohQQU` | Inspected | Inspeksi Figma untuk audit/referensi. |
| 2026-12-02 05:44:13Z | Code -> Figma | `edit_file` | `src/pages/ContactPage.vue` | Page / Kontak | Pending Audit Figma | Perubahan kode UI/token tercatat; perlu audit/sync ke Figma. |
| 2026-12-02 05:44:14Z | Code -> Figma | `edit_file` | `src/pages/ContactPage.vue` | Page / Kontak | Pending Audit Figma | Perubahan kode UI/token tercatat; perlu audit/sync ke Figma. |
<!-- AUTO_AUDIT_LOG_END -->

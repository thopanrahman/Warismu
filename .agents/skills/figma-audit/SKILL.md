---
name: figma-audit
description: >-
  Bidirectional Figma-to-Code and Code-to-Figma audit and synchronization workflow
  for WarisMu. Use when bootstrapping a new WarisMu Figma file, checking UI/token
  drift between Vue/Tailwind code and Figma frames, auditing pending code edits
  against Figma, or updating Figma frames/variables/specs with per-action approval.
---

# WarisMu Figma Audit & Sync Skill

Skill ini memandu `agy` CLI menjalankan audit dua arah antara kode **WarisMu** (`src/pages/`, `src/components/`, `tailwind.config.js`, `src/styles/main.css`, `docs/design/DESIGN_SYSTEM.md`) dan file **Figma** target dengan kebijakan **`write-with-per-action-approval`**.

---

## Prasyarat Sebelum Mulai

1. Baca [.agents/figma-map.json](../../figma-map.json) untuk memeriksa:
   - Status file Figma (`figma.status`, `figma.fileKey`, `figma.fileUrl`).
   - Daftar 12 halaman, 13 komponen, dan 3 sumber token.
   - Kebijakan persetujuan (`policy.mode`).
2. Cek antrean perubahan dan drift lokal via skrip audit:
   ```bash
   node .agents/scripts/figma-audit-logger.mjs --status
   node .agents/scripts/figma-audit-logger.mjs --check-drift
   ```
3. Pastikan server MCP Figma sudah terhubung (`whoami`). Jika tool MCP Figma belum muncul atau sesi belum terautentikasi, berhenti dan minta pengguna menjalankan `/mcp` di `agy` CLI untuk login OAuth Figma terlebih dahulu.

---

## Workflow 1: Bootstrap File Figma Baru (`pending_new_file`)

Gunakan alur ini saat `figma.fileKey` masih `null` atau pengguna meminta membuat link file Figma WarisMu baru.

1. **Muat skill wajib:** baca skill `figma-create-new-file`.
2. **Resolusi `planKey`:** panggil `whoami` (read-only) untuk melihat daftar plan Figma yang tersedia. Jika lebih dari 1 plan, tampilkan daftar dan minta pengguna memilih.
3. **Minta persetujuan aksi #1 (Buat File):** jelaskan parameter `fileName` (`"WarisMu - Design System & UI Audit"`), `editorType: "design"`, dan `planKey`, lalu panggil `create_new_file` (hook `PreToolUse` juga akan meminta konfirmasi).
4. **Simpan identitas file baru:** segera perbarui `.agents/figma-map.json`:
   - `figma.status = "active"`
   - `figma.fileKey = <file_key>`
   - `figma.fileUrl = "https://www.figma.com/design/<file_key>/WarisMu-Design-System-UI-Audit"`
   - `figma.planKey = <planKey>`
5. **Minta persetujuan aksi #2 (Struktur 5 Halaman + Log Audit):**
   - Muat skill `figma-use` (dan `figma-spec` bila ingin membuat Embedded Figma Spec).
   - Jelaskan rencana pembuatan 5 halaman sesuai `figma.plannedPages` di `.agents/figma-map.json`:
     1. `00 · Audit & Spec Log`
     2. `01 · Design Tokens & Foundation`
     3. `02 · Components`
     4. `03 · Pages - Public & Faraid`
     5. `04 · Pages - Auth Flow`
   - Pada halaman `00 · Audit & Spec Log`:
     - Periksa apakah `typeof figma.spec !== "undefined"`.
     - Jika tersedia, buat Embedded Figma Spec berjudul `"WarisMu - Figma Sync & Audit Log"` menggunakan `figma.spec.createOnCanvasAsync(...)` dan simpan `specNodeId` ke `figma.auditSpecNodeId`.
     - Jika `figma.spec` tidak aktif pada plan Figma pengguna, buat Auto-Layout frame terstruktur `"Audit Log / Sync Ledger"` dan simpan `nodeId`-nya ke `figma.auditSpecNodeId`.
   - Simpan seluruh `pageId` yang dikembalikan ke `.agents/figma-map.json`.
6. **Catat hasil bootstrap** di `docs/audit/FIGMA_SYNC_AUDIT.md`.

---

## Workflow 2: Audit dari Figma -> Kode (`agy` Membaca Figma)

Gunakan saat pengguna meminta pengecekan kesesuaian desain Figma terhadap kode WarisMu (mis. *"cek audit HomePage di Figma"*, *"audit semua drift Figma vs kode"*).

1. **Resolusi target:** ambil `fileKey` dan `nodeId` dari `.agents/figma-map.json` (atau ekstrak langsung dari URL Figma yang diberikan pengguna; ubah `-` menjadi `:` untuk `nodeId`).
2. **Inspeksi Figma (read-only):**
   - Muat skill `figma-design-to-code` sebelum memanggil `get_design_context`.
   - Panggil `get_design_context` (sertakan screenshot), `get_variable_defs`, dan/atau `get_screenshot` bila diperlukan.
   - Untuk inventarisasi node/token cepat, boleh jalankan `use_figma` murni read-only (wajib muat skill `figma-use` dulu).
3. **Inspeksi kode lokal:** baca file `.vue` terkait di `src/pages/` & `src/components/`, `tailwind.config.js`, `src/styles/main.css`, dan `docs/design/DESIGN_SYSTEM.md`.
4. **Audit 6 Dimensi:**
   - **Token Desain:** warna (`forest`/`waris`/`sage`/`ink`/`dalil`/`danger`/`canvas`), font (`Fraunces`, `Plus Jakarta Sans`, `Amiri`), radius, shadow.
   - **Layout & Responsivitas:** struktur desktop (`1440px`) & mobile (`390px`), container `72rem`/`48rem`, tidak ada horizontal overflow.
   - **Komponen & State:** empty, loading, error, guest vs authenticated, serta state khusus WarisMu (*Aul*, *Radd*, *Mahjub*, streaming chat, mock fallback).
   - **Copywriting & Anti-Slop:** tanpa em dash (`—`), tanpa statistik/testimoni palsu, istilah fikih akurat.
   - **Aksesibilitas:** kontras WCAG AA, `:focus-visible`, modal bisa ditutup dengan `Escape`, target klik mobile >= 44px.
   - **Paritas Fungsional:** tidak ada tombol mati atau tautan navigasi kosong; tidak menyentuh kalkulasi faraid deterministik.
5. **Laporan Audit Terstruktur:**
   - Sajikan tabel temuan dengan kolom: `ID`, `Prioritas (HIGH/MEDIUM/LOW)`, `Dimensi`, `Figma Node`, `File Kode`, `Selisih (Drift)`, `Rekomendasi Arah Sinkronisasi (Update Kode / Update Figma)`.
   - Perbarui tabel audit di `docs/audit/FIGMA_SYNC_AUDIT.md`.
   - Tanyakan kepada pengguna item mana yang ingin diperbaiki di kode dan/atau dicatat ke Figma.

---

## Workflow 3: Sinkronisasi Kode -> Figma (Update Frame/Token/Spec Per-Aksi)

Gunakan setelah perubahan UI/token di kode selesai atau saat pengguna menyetujui pembaruan di sisi Figma.

1. **Tinjau perubahan tertunda:**
   ```bash
   node .agents/scripts/figma-audit-logger.mjs --status
   ```
2. **Kelompokkan aksi tulis secara granular (1 aksi = 1 target jelas):**
   - Aksi Token/Variables -> muat `figma-use` + `figma-generate-library`.
   - Aksi Komponen Reusable -> muat `figma-use` + `figma-generate-library`.
   - Aksi Halaman/Frame Komposit -> muat `figma-use` + `figma-generate-design`.
   - Aksi Catatan Audit/Spec -> muat `figma-use` + `figma-spec`.
3. **Konfirmasi Per-Aksi (WAJIB):**
   - Sebelum setiap pemanggilan tool tulis ke Figma, jelaskan ringkas: target halaman/frame, daftar perubahan, dan file sumber kode.
   - Tunggu persetujuan pengguna (dan konfirmasi hook `PreToolUse` `force_ask`).
4. **Verifikasi Visual / Konten:**
   - Untuk perubahan frame/komponen: ambil 1 `get_screenshot` setelah komposisi selesai dan verifikasi hasil render (serta semua `createdNodeIds` / `mutatedNodeIds`).
   - Untuk perubahan Spec: verifikasi dengan `figma.spec.getContent`.
5. **Tutup Jejak Audit:**
   - Perbarui `figmaNodeId`, `syncStatus: "synced"`, dan `lastAuditedAt` pada entri terkait di `.agents/figma-map.json`.
   - Jalankan perintah penandaan sinkronisasi agar log CLI & Markdown tersinkron:
     ```bash
     node .agents/scripts/figma-audit-logger.mjs --mark-synced <relativePath> --node-id <nodeId> --note "<ringkasan>"
     ```
   - Jika disetujui pengguna, tambahkan baris log audit terbaru ke halaman `00 · Audit & Spec Log` di Figma.

---

## Workflow 4: Verifikasi Akhir Sebelum Selesai

1. Pastikan `.agents/figma-map.json` valid JSON dan tidak menyimpan placeholder rusak.
2. Pastikan `docs/audit/FIGMA_SYNC_AUDIT.md` memuat timestamp, file yang diperiksa, `nodeId`, dan status jujur (`synced` / `drift` / `pending` / `blocked`).
3. Jika ada perubahan kode Vue/Tailwind, jalankan verifikasi lokal:
   ```bash
   npm test
   npm run build
   ```

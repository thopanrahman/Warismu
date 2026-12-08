# Aturan Audit & Sinkronisasi Figma <-> WarisMu (`agy` CLI)

Aturan ini berlaku untuk seluruh perubahan antarmuka, token desain, halaman (`src/pages/`), komponen (`src/components/`), gaya (`src/styles/`, `tailwind.config.js`), dan spesifikasi desain (`docs/design/DESIGN_SYSTEM.md`) pada proyek **WarisMu**.

---

## 1. Sumber Kebenaran & Pemetaan

1. Selalu baca `.agents/figma-map.json` sebelum melakukan audit visual, sinkronisasi desain, atau pembaruan frame/spec di Figma.
2. Seluruh jejak perubahan dan status audit dua arah dicatat pada:
   - **Sisi Repo / CLI:** `docs/audit/FIGMA_SYNC_AUDIT.md` (laporan terbaca manusia) dan `.agents/audit-log.jsonl` (log terstruktur otomatis dari hook).
   - **Sisi Figma:** Halaman `00 · Audit & Spec Log` (Embedded Figma Spec atau frame changelog) pada file Figma target.
3. Jika `figma.status` di `.agents/figma-map.json` masih `"pending_new_file"` atau `figma.fileKey` masih `null`, jangan mengarang `fileKey` atau menulis ke file lama tanpa izin; arahkan alur ke bootstrap pembuatan file Figma baru menggunakan skill `figma-audit`.

---

## 2. Kebijakan Tulis ke Figma (Persetujuan Per-Aksi)

Mode aktif proyek ini adalah **`write-with-per-action-approval`**:

1. **Aksi Baca (Diizinkan Langsung untuk Audit):**
   - `whoami`, `get_design_context`, `get_screenshot`, `get_metadata`, `get_variable_defs`, `get_libraries`, `search_design_system`, dan pemanggilan `use_figma` yang murni read-only (hanya membaca struktur/token/spec tanpa mutasi).
2. **Aksi Tulis / Mutasi ke Figma (WAJIB Persetujuan Per-Aksi):**
   - Mencakup `create_new_file`, `use_figma` yang membuat/mengubah/menghapus node/variabel/style/komentar, `generate_figma_design`, pembaruan `figma.spec`, dan penulisan Code Connect.
   - Sebelum menjalankan **setiap** aksi tulis ke Figma, agent **WAJIB** menjelaskan secara ringkas kepada pengguna:
     1. Target (`fileKey`, nama halaman Figma, `nodeId` bila ada).
     2. Ringkasan perubahan yang akan ditulis ke frame/token/spec.
     3. Alasan sinkronisasi (mis. nama file Vue/Tailwind yang berubah atau temuan audit).
   - Hook `PreToolUse` (`figma-write-approval` di `.agents/hooks.json`) memberlakukan keputusan `force_ask` pada tool mutasi Figma agar persetujuan per-aksi tetap terjaga di level runtime.

---

## 3. Prasyarat Skill Figma MCP (Wajib Sebelum Tool Call)

Saat memanggil tool MCP Figma, selalu muat skill prasyarat resminya terlebih dahulu:
- Sebelum `create_new_file` -> muat skill `figma-create-new-file`.
- Sebelum `get_design_context` -> muat skill `figma-design-to-code`.
- Sebelum `use_figma` -> muat skill `figma-use`, ditambah:
  - `figma-generate-design` saat membuat/memperbarui halaman atau komposisi UI.
  - `figma-generate-library` saat membuat/memperbarui variables, styles, atau component set.
  - `figma-spec` saat membaca/mengedit Embedded Figma Spec atau komentar spec.
- Sebelum Code Connect -> muat skill `figma-code-connect`.

---

## 4. Alur Audit Dua Arah

### A. Perubahan dari Kode -> Audit ke Figma
Setiap kali agent mengubah file di `src/pages/`, `src/components/`, `src/styles/`, `tailwind.config.js`, `src/App.vue`, `src/router/index.js`, atau `docs/design/DESIGN_SYSTEM.md`:
1. Hook `PostToolUse` otomatis mencatat event `needs_figma_sync` ke `.agents/audit-log.jsonl` dan menambahkan baris baru ke tabel log otomatis di `docs/audit/FIGMA_SYNC_AUDIT.md`.
2. Di akhir perubahan kode, agent wajib memeriksa entri terkait di `.agents/figma-map.json` dan menyampaikan ringkasan dampak desain (frame/komponen/token Figma mana yang perlu dicek atau diupdate).
3. Jika pengguna menyetujui update ke Figma, lakukan pembaruan secara terstruktur (per aksi / per frame dengan persetujuan), lalu catat `nodeId`, timestamp, dan hasil verifikasi pada `.agents/figma-map.json` dan `docs/audit/FIGMA_SYNC_AUDIT.md`.

### B. Audit dari Figma -> Verifikasi / Sinkronisasi ke Kode
Setiap kali pengguna meminta audit dengan melihat Figma ("cek audit dari Figma", "bandingkan halaman X dengan Figma", "sinkronkan dari Figma"):
1. Ambil konteks visual dan struktur dari Figma (`get_design_context` / `get_screenshot` / `get_variable_defs` / `use_figma` read-only).
2. Bandingkan terhadap kode aktual (`src/pages/`, `src/components/`, `tailwind.config.js`, `src/styles/main.css`) dan `docs/design/DESIGN_SYSTEM.md`.
3. Laporkan daftar temuan (*drift*) secara jujur dan spesifik: sebutkan `nodeId`, nama frame/komponen, file kode terkait, jenis selisih (token warna, tipografi, spacing, state kosong/loading/error, copywriting, aksesibilitas), dan tingkat prioritas.
4. Catat ringkasan hasil audit ke `docs/audit/FIGMA_SYNC_AUDIT.md`, dan bila disetujui pengguna, perbarui catatan audit/spec pada file Figma.

---

## 5. Invarian WarisMu (Tidak Boleh Dilanggar Saat Sinkronisasi)

1. **Integritas Faraid:** Jangan mengubah logika deterministik `api/lib/faraidhLokal.js` atau `src/lib/faraidhCalculator.js` demi penyesuaian visual, dan jangan menampilkan angka pembagian fiktif yang tidak konsisten dengan kaidah faraid.
2. **Disiplin Anti-Slop (`docs/design/DESIGN_SYSTEM.md`):**
   - Tanpa karakter em dash (`—`) pada teks UI (gunakan koma, titik, titik dua, atau tanda kurung).
   - Tanpa angka statistik fiktif atau testimoni palsu.
   - Tanpa tautan navbar mati atau tombol tanpa aksi nyata.
   - Kontras teks memenuhi WCAG AA dan fokus keyboard (`:focus-visible`) tetap jelas.
3. **Kejujuran Audit:** Jangan pernah menandai item sebagai `synced` jika belum benar-benar diverifikasi di kedua sisi (kode dan Figma). Jika MCP Figma belum terhubung atau file baru belum dibuat, laporkan status `pending` / `blocked` apa adanya.

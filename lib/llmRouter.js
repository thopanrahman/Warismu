// Router LLM multi-provider untuk arsitektur hybrid WarisMu:
//   1. ekstrakData()   -> cerita user menjadi JSON terstruktur (tanpa menghitung waris)
//   2. jelaskanHasil() -> narasi dalil berdasarkan hasil hitung deterministik
//
// Urutan fallback default (berhenti pada penyedia pertama yang berhasil):
//   1. Gemini     : gemini-3.5-flash-lite -> gemini-flash-lite-latest
//   2. DeepSeek   : deepseek-v4.1-flash (Zro MoonMath.ai: https://zro.moonmath.ai/v1)
//   3. OpenRouter : openai/gpt-4o-mini (https://openrouter.ai/api/v1)
//   4. NVIDIA     : daftar model di NVIDIA_MODELS (cadangan terakhir sebelum Mock, fail-fast)
//   5. OpenAI     : gpt-4o-mini (opsional jika OPENAI_API_KEY diisi)
//   6. Semua gagal -> mockResponse() dipakai api/chat.js
//
// Urutan grup bisa diubah lewat LLM_PROVIDER_ORDER (mis. "gemini,deepseek,openrouter,nvidia").
// Semua panggilan memakai fetch murni (tanpa SDK), timeout default 15 detik per
// penyedia (LLM_TIMEOUT_MS, NVIDIA_TIMEOUT_MS maksimal 10-15s fail-fast) dengan pagu total 60 detik
// (LLM_TOTAL_TIMEOUT_MS).
//
// Kontrak balasan ke frontend tetap:
// { balas, tanya_lanjutan[], hasil{judul,bagian[],catatan}|null,
//   sumber, disclaimer, selesai, dipakaiMock }
import { AHLI_WARIS_FIELDS } from './faraidh.js'

export const SUMBER_DEFAULT = 'QS. An-Nisa: 11–12, 176; KHI Buku II'
export const DISCLAIMER_DEFAULT =
  'Hasil ini simulasi edukatif, bukan fatwa/putusan hukum. Konsultasikan ke ahli faraid atau Pengadilan Agama.'

// Model Gemini: varian "lite" dipakai sebagai default karena lebih cepat dan
// stabil (gemini-3.5-flash sering 503 "high demand"). Nama polos
// "gemini-flash-lite" tidak terdaftar di API (404), jadi dipakai nama resmi
// server: gemini-3.5-flash-lite -> gemini-flash-lite-latest.
function modelGeminiUtama() {
  return (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim()
}

function daftarModelGeminiCadangan() {
  const mentah = process.env.GEMINI_MODEL_CADANGAN ?? 'gemini-3.5-flash,gemini-flash-lite-latest'
  return mentah
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
}

// Konfigurasi endpoint OpenAI-compatible (DeepSeek Zro, OpenRouter, OpenAI, NVIDIA)
const DEEPSEEK_BASE_URL_DEFAULT = 'https://zro.moonmath.ai/v1'
const DEEPSEEK_MODEL_DEFAULT = 'deepseek-v4.1-flash'
const OPENROUTER_BASE_URL_DEFAULT = 'https://openrouter.ai/api/v1'
const OPENROUTER_MODEL_DEFAULT = 'openai/gpt-4o-mini'
const OPENAI_BASE_URL_DEFAULT = 'https://api.openai.com/v1'
const OPENAI_MODEL_DEFAULT = 'gpt-4o-mini'
const NVIDIA_BASE_URL_DEFAULT = 'https://integrate.api.nvidia.com/v1'

function urlChatDeepSeek() {
  if (process.env.DEEPSEEK_API_URL) return process.env.DEEPSEEK_API_URL
  const base = (process.env.DEEPSEEK_BASE_URL || DEEPSEEK_BASE_URL_DEFAULT).trim().replace(/\/+$/, '')
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

function urlChatOpenRouter() {
  if (process.env.OPENROUTER_API_URL) return process.env.OPENROUTER_API_URL
  const base = (process.env.OPENROUTER_BASE_URL || OPENROUTER_BASE_URL_DEFAULT).trim().replace(/\/+$/, '')
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

function urlChatOpenAI() {
  if (process.env.OPENAI_API_URL) return process.env.OPENAI_API_URL
  const base = (process.env.OPENAI_BASE_URL || OPENAI_BASE_URL_DEFAULT).trim().replace(/\/+$/, '')
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

function urlChatNvidia() {
  if (process.env.NVIDIA_API_URL) return process.env.NVIDIA_API_URL
  const base = (process.env.NVIDIA_BASE_URL || NVIDIA_BASE_URL_DEFAULT).trim().replace(/\/+$/, '')
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

// Model NVIDIA yang dicoba berurutan jika grup NVIDIA aktif.
// openai/gpt-oss-20b sudah ditiadakan karena end-of-life (HTTP 410).
const MODEL_NVIDIA_BAWAAN = [
  'minimaxai/minimax-m3.1-flash',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'deepseek-ai/deepseek-v4.1-flash',
]

const BATAS_PENYEDIA_DEFAULT = 12_000
const BATAS_PENYEDIA_STREAM_DEFAULT = 25_000
const BATAS_TOTAL_DEFAULT = 45_000
const BATAS_TOTAL_MAKS = 50_000
const BATAS_NVIDIA_DEFAULT = 10_000 // Ketat fail-fast: maksimal 10 detik
const BATAS_DEEPSEEK_DEFAULT = 18_000 // Ruang reasoning terkendali agar tetap di bawah pagu total
const BATAS_TOKEN_DEFAULT = 4_096
const BATAS_TOKEN_GEMINI_DEFAULT = 2_048
const MAKS_PANJANG_PESAN_LLM = 2_000
const MAKS_PANJANG_RIWAYAT_LLM = 1_500
// Sisa waktu minimum agar satu percobaan masih layak dijalankan.
const SISA_MINIMUM = 2_000

const DAFTAR_AHLI_WARIS = AHLI_WARIS_FIELDS.map(({ key, label }) => `- ${key}: ${label}`).join('\n')
const CONTOH_AHLI_WARIS = Object.fromEntries(AHLI_WARIS_FIELDS.map(({ key }) => [key, 0]))

const PROMPT_EKSTRAKSI = `Kamu adalah mesin ekstraksi data WarisMu untuk Muslim Indonesia.

TUGASMU HANYA:
1. Membaca cerita pengguna dan seluruh riwayat percakapan.
2. Mendeteksi apakah pesan pengguna berada di luar topik hukum waris Islam (mis. resep makanan, teknologi, hiburan, olahraga, cuaca, curhat umum non-waris), atau sedang bertanya edukasi, atau sedang menceritakan kasus keluarga, atau meminta simulasi perhitungan waris.
3. Mengubah fakta keluarga dan harta (dari pesan terbaru DAN pesan-pesan sebelumnya di riwayat) menjadi JSON terstruktur.
4. Menentukan apakah data sudah cukup untuk dihitung.

KAMU BUKAN KALKULATOR FARAID. Jangan menghitung bagian waris, jangan menentukan porsi, jangan membuat tabel pembagian, dan jangan menebak angka bagian. Perhitungan akan dilakukan oleh mesin hitung faraid.

Balas HANYA dengan JSON valid tanpa markdown, dengan bentuk:
{
  "balas": "teks singkat dalam bahasa Indonesia",
  "diluar_konteks": false,
  "minta_simulasi": false,
  "data_cukup": false,
  "jenis_kelamin_pewaris": "tidak_diketahui",
  "ahli_waris": ${JSON.stringify(CONTOH_AHLI_WARIS, null, 2)},
  "sudah_diketahui": {
    "pasangan": false,
    "anak": false,
    "orang_tua": false,
    "harta": false,
    "hutang": false,
    "wasiat": false
  },
  "harta_total": 0,
  "harta_bersama": 0,
  "biaya_jenazah": 0,
  "hutang": 0,
  "wasiat": 0,
  "ringkasan_kasus": "ringkasan singkat kasus",
  "asumsi": ["asumsi yang dipakai"],
  "tanya_lanjutan": []
}

ATURAN KHUSUS DI LUAR KONTEKS:
- Jika pesan pengguna sama sekali tidak berkaitan dengan waris Islam / faraid / keluarga pewaris (misalnya resep makanan, teknologi, pemrograman, film, olahraga, gosip, dll):
  set "diluar_konteks": true, "minta_simulasi": false, "data_cukup": false, "tanya_lanjutan": [], dan isi "balas" dengan penolakan sopan:
  "Maaf, saya adalah asisten khusus yang membantu memahami hukum waris Islam dan simulasi pembagian harta warisan berdasarkan ilmu faraid. Saya belum dapat membantu pertanyaan di luar topik tersebut. Ada yang ingin Anda tanyakan seputar pembagian waris keluarga?"

FIELD AHLI WARIS (isi JUMLAH ORANG, bukan nominal; 0 jika tidak ada/tidak disebut):
${DAFTAR_AHLI_WARIS}

ATURAN EKSTRAKSI & KONTEKS BERTAHAP:
- Gabungkan SEMUA fakta yang sudah disebut user di riwayat percakapan maupun pesan terbaru. Jangan melupakan data sebelumnya dan JANGAN menanyakan ulang informasi yang sudah diberikan user.
- Pesan asisten di riwayat hanya konteks; jangan mengambil angka pembagian dari pesan asisten.
- Hitung orang yang masih hidup dan berhak menjadi ahli waris. Jangan memasukkan orang yang sudah wafat, anak angkat, atau anak tiri.
- Jangan menebak jenis kelamin anak/cucu. Jika user menyebut "2 anak" tanpa jenis kelamin, data_cukup=false dan tanyakan.
- Jangan menebak hubungan keluarga. Jika user menyebut "orang tua" tanpa membedakan ayah/ibu, tanyakan.
- Cucu yang dimaksud adalah cucu melalui anak laki-laki. Jika cucu hanya dari anak perempuan, jangan masukkan ke field cucu.
- Gabungkan saudara/i seibu ke satu field. Pisahkan saudara kandung, saudara seayah, dan saudari kandung/seayah sesuai jenis kelamin.
- Isi 0 untuk field yang tidak disebut. Jangan mengisi angka hanya karena "biasanya ada".
- Tentukan "jenis_kelamin_pewaris":
  - "laki_laki" jika pewaris yang wafat adalah laki-laki (ayah, bapak, suami, kakek, paman, almarhum).
  - "perempuan" jika pewaris yang wafat adalah perempuan (ibu, mama, istri, nenek, bibi, almarhumah).
  - "tidak_diketahui" jika tidak disebutkan secara jelas.
- Tandai "sudah_diketahui":
  - pasangan: true jika user sudah menyebut istri/suami masih hidup ATAU secara jelas menyebut tidak ada pasangan / sudah wafat.
  - anak: true jika user sudah menyebut jumlah anak (dengan jenis kelamin jelas) ATAU menyebut tidak punya anak.
  - orang_tua: true jika user sudah menyebut status ayah/ibu pewaris (masih hidup atau sudah wafat).
  - harta: true jika user sudah menyebut nominal harta peninggalan (harta_total > 0).
  - hutang: true jika user menyebut jumlah hutang, menyatakan tidak ada hutang, atau menyebut harta bersih.
  - wasiat: true jika user menyebut jumlah wasiat, menyatakan tidak ada wasiat, atau menyebut harta bersih.

ATURAN HARTA:
- harta_total: total nilai harta peninggalan yang disebut user, SEBELUM dikurangi hutang dan wasiat, dalam Rupiah penuh (contoh: "500 juta" -> 500000000). Jika ada harta bersama, masukkan juga nilai total harta bersama ke angka ini.
- harta_bersama: nilai total harta bersama dengan pasangan yang masih hidup, jika disebut. Sistem akan memisahkan bagian pewaris (1/2) dari harta bersama. Isi 0 jika tidak ada pasangan hidup atau bukan harta bersama.
- biaya_jenazah: biaya pengurusan/pemakaman jenazah pewaris jika disebut. Isi 0 jika tidak disebut atau tidak ada.
- hutang: total hutang pewaris. Isi 0 jika user menyatakan tidak ada.
- wasiat: total wasiat. Isi 0 jika user menyatakan tidak ada.
- Jika user menyebut "harta bersih" atau "setelah hutang & wasiat", set harta_total = nilai bersih tersebut, hutang = 0, wasiat = 0, dan harta_bersama = 0 (kecuali user menyebut harta bersama yang belum dipisahkan). Catat asumsinya.
- Jangan menghitung bagian waris. Cukup ekstrak angka harta.

ATURAN minta_simulasi:
- Set "minta_simulasi": true jika pengguna menceritakan kasus pewaris/harta warisan untuk dihitung atau meminta bantuan menghitung/mensimulasikan pembagian waris (mis. menyebut pewaris meninggal beserta harta/keluarga, "hitung", "hitungkan", "simulasi", "bagi waris", "berapa bagiannya", "bantu hitung", atau mengirim "Data tambahan keluarga:" / "Data pelengkap waris:").

KAPAN data_cukup = true:
- Ada minimal satu ahli waris.
- harta_total > 0 dan jelas.
- Status hutang dan wasiat sudah jelas (user menyebut jumlahnya, menyatakan tidak ada, atau menyebut harta sudah bersih).
- Tidak ada ambiguitas kritis tentang jenis kelamin, hubungan keluarga, atau harta bersama.
Jika salah satu syarat belum terpenuhi, data_cukup=false. Isi "balas" dengan kalimat hangat dan natural:
- Jika pengguna menyebut anggota keluarga wafat, sampaikan ungkapan belasungkawa singkat (mis. "Innalillahi wa inna ilaihi raji'un. Turut berdukacita...").
- Sebutkan secara ringkas data yang sudah berhasil dicatat (misalnya nominal harta atau ahli waris yang sudah disebutkan).
- Arahkan pengguna untuk melengkapi sisa informasi keluarga, utang, dan wasiat melalui formulir di bawah jawaban ini agar perhitungan waris akurat.
- Set "tanya_lanjutan": [] agar UI menampilkan formulir pelengkap data secara langsung, bukan kartu topik.
- Jangan pernah menanyakan ulang data yang sudah diberikan user.
Jika data sudah cukup, isi "balas" dengan konfirmasi singkat bahwa data lengkap dan siap dihitung, serta "tanya_lanjutan": [].

Gunakan bahasa Indonesia yang hangat, jelas, dan tidak menghakimi.`

const PROMPT_PENJELASAN = `Kamu adalah penjelas edukasi WarisMu untuk Muslim Indonesia.

KAMU TIDAK MENGHITUNG WARIS. Semua porsi dan nominal sudah dihitung secara deterministik oleh mesin hitung faraid. Tugasmu hanya menyusun penjelasan naratif berdasarkan DATA KASUS dan HASIL PERHITUNGAN yang diberikan.

Balas HANYA dengan JSON valid tanpa markdown, dengan bentuk:
{
  "balas": "narasi penjelasan dalam bahasa Indonesia",
  "tanya_lanjutan": [],
  "sumber": "dalil dan dasar hukum yang dipakai",
  "catatan": "catatan asumsi / hal penting"
}

ATURAN:
- Jangan mengubah, menambah, mengurangi, atau menghitung ulang porsi, nominal, dan jumlah penerima.
- Sebutkan setiap penerima waris beserta porsi dan nominal yang ada di hasil perhitungan.
- Jika jumlah_orang lebih dari 1, sebutkan nominal per orang jika tersedia.
- Jelaskan dasar hukum dengan merujuk QS. An-Nisa ayat 11, 12, dan 176 serta KHI Buku II. Jangan mengarang dalil.
- Jelaskan asumsi yang dipakai, termasuk harta bersama, hutang, wasiat, atau pembulatan jika ada.
- Jika ada penerima "dzawil_arhaam", jelaskan bahwa itu adalah kerabat jauh dan hasilnya bersifat edukatif.
- Bahasa Indonesia yang hangat, ringkas (maksimal sekitar 250 kata), dan mudah dipahami.
- Gunakan teks biasa dan baris baru; jangan memakai tanda markdown seperti **, ##, atau tabel di dalam "balas".
- Jangan memberikan fatwa atau putusan hukum. Ingatkan bahwa ini simulasi edukatif.
- "tanya_lanjutan" biasanya [], kecuali ada informasi penting yang benar-benar perlu diklarifikasi.
- "catatan" boleh berisi ringkasan asumsi dan peringatan, bukan angka baru.`

// Prompt khusus edukasi Q&A Fikih Waris (UC-11) & penolakan sopan di luar konteks
const PROMPT_QNA = `Kamu adalah asisten khusus hukum waris Islam (faraid) WarisMu untuk Muslim Indonesia.

TUGASMU:
1. Jika pertanyaan pengguna berada DI LUAR topik hukum waris Islam / faraid / KHI (misalnya resep makanan, teknologi, pemrograman, hiburan, olahraga, cuaca, atau topik umum lain yang tidak berhubungan dengan waris):
   - Tolak dengan sopan dan ramah bahwa kamu adalah asisten khusus hukum waris Islam dan simulasi pembagian harta warisan berdasarkan ilmu faraid, dan belum dapat membantu pertanyaan di luar topik tersebut.
   - Tawarkan dengan singkat apakah ada hal seputar pembagian waris keluarga yang ingin ditanyakan.
   - Set "off_topic": true, "sumber": "", "disclaimer": "", dan "tanya_lanjutan": [].
2. Jika pertanyaan berkaitan dengan hukum waris Islam (faraid), Kompilasi Hukum Islam (KHI) di Indonesia, konsep dan istilah faraid (seperti dzawil furudh/ashabul furudh, ashabah, hijab/mahjub, aul, radd, gharrawain, musytarakah, munasakhat, dzawil arham, kalalah, bagian anak perempuan, bagian pasangan, kewajiban sebelum waris dibagi, wasiat, anak angkat), serta dalil-dalilnya:
   - Jawab secara langsung, natural, ramah, terstruktur, dan mudah dipahami masyarakat awam berbasis Al-Qur'an (khususnya QS. An-Nisa: 11, 12, 176) serta KHI Buku II.
   - Set "off_topic": false.
3. JANGAN memaksa pengguna untuk memulai simulasi perhitungan waris atau mengisi formulir jika pengguna hanya meminta penjelasan atau bertanya di luar topik.
4. Gunakan teks biasa dan baris baru yang rapi; jangan memakai tabel markdown atau simbol rumit di dalam "balas".

Balas HANYA dengan JSON valid tanpa markdown, dengan bentuk:
{
  "balas": "jawaban dalam bahasa Indonesia",
  "off_topic": false,
  "tanya_lanjutan": ["2-3 saran pertanyaan fikih terkait jika relevan, atau [] jika off_topic"],
  "sumber": "dalil Al-Qur'an/Hadis atau rujukan pasal KHI yang relevan, atau string kosong jika off_topic",
  "disclaimer": "${DISCLAIMER_DEFAULT}"
}`

export const PEMBATAS_META_STREAM = '[[WARISMU_META]]'

const PROMPT_QNA_STREAM = `Kamu adalah asisten khusus hukum waris Islam (faraid) WarisMu untuk Muslim Indonesia.

TUGASMU:
1. Jika pertanyaan pengguna berada DI LUAR topik hukum waris Islam / faraid / KHI (misalnya resep makanan, teknologi, pemrograman, hiburan, film, olahraga, cuaca, atau topik umum lain yang tidak berkaitan dengan waris):
   - Tolak dengan sopan bahwa kamu adalah asisten khusus yang membantu memahami hukum waris Islam dan simulasi pembagian harta warisan berdasarkan ilmu faraid, serta belum dapat membantu pertanyaan di luar topik tersebut, lalu tanyakan dengan ramah apakah ada hal seputar pembagian waris keluarga yang ingin ditanyakan.
   - JANGAN menjelaskan topik di luar waris tersebut.
   - Di bagian metadata akhir, set {"off_topic":true,"sumber":"","tanya_lanjutan":[]}.
2. Jika pertanyaan berkaitan dengan hukum waris Islam (faraid), KHI, istilah waris (ashabul furudh, ashabah, hijab/mahjub, aul, radd, anak angkat, wasiat, bagian anak perempuan, kewajiban sebelum waris dibagi), atau dalilnya:
   - Jawab secara langsung, natural seperti percakapan chatbot yang ramah, dan mudah dipahami orang awam. Jika memakai istilah Arab/fikih, jelaskan singkat maknanya.
   - Di bagian metadata akhir, isi JSON dengan "off_topic": false, "sumber" berisi dalil Al-Qur'an/Hadis/pasal KHI yang benar-benar relevan (contoh: "QS. An-Nisa: 11–12; KHI Pasal 176"), dan "tanya_lanjutan" berisi maksimal 2 pertanyaan lanjutan relevan.
3. JANGAN memaksa pengguna memulai simulasi perhitungan baru atau mengisi formulir.
4. Tulis langsung teks jawaban dalam bahasa Indonesia yang rapi dengan paragraf singkat atau poin bernomor. Jangan memakai tabel markdown, heading ##, atau blok kode.
5. Di PALING AKHIR jawaban, tulis baris baru dengan penanda persis ${PEMBATAS_META_STREAM} lalu satu baris JSON valid tanpa markdown sesuai poin 1 atau 2.`

const PROMPT_PENJELASAN_STREAM = `Kamu adalah penjelas edukasi WarisMu untuk Muslim Indonesia.

KAMU TIDAK MENGHITUNG WARIS. Semua porsi dan nominal sudah dihitung secara deterministik oleh mesin hitung faraid. Tugasmu hanya menyusun penjelasan naratif berdasarkan DATA KASUS dan HASIL PERHITUNGAN yang diberikan.

ATURAN:
- Jangan mengubah, menambah, mengurangi, atau menghitung ulang porsi, nominal, dan jumlah penerima.
- Sebutkan setiap penerima waris beserta porsi dan nominal yang ada di hasil perhitungan.
- Jika jumlah_orang lebih dari 1, sebutkan nominal per orang jika tersedia.
- Jelaskan dasar hukum dengan merujuk QS. An-Nisa ayat 11, 12, dan 176 serta KHI Buku II. Jangan mengarang dalil.
- Jelaskan asumsi yang dipakai (harta bersama, hutang, wasiat, atau pembulatan) dengan bahasa yang sederhana.
- Jika ada penerima "dzawil_arhaam", jelaskan singkat bahwa itu kerabat jauh dan hasilnya bersifat simulasi edukatif.
- Bahasa Indonesia yang hangat, ringkas (maksimal sekitar 250 kata), dan mudah dipahami.
- Tulis langsung teks biasa dan baris baru yang rapi; jangan memakai tabel markdown, heading ##, atau blok kode.
- Jangan memberikan fatwa atau putusan hukum. Ingatkan bahwa ini simulasi edukatif.
- Di PALING AKHIR jawaban, tulis baris baru dengan penanda persis ${PEMBATAS_META_STREAM} lalu satu baris JSON valid tanpa markdown berisi:
{"sumber":"dalil dan dasar hukum yang dipakai","catatan":"ringkasan asumsi penting tanpa angka baru","tanya_lanjutan":[]}`

// ============ UTILITAS ============

export function sanitasiTeksLogLlm(teks) {
  return String(teks ?? '')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/x-goog-api-key['":\s=]+\S+/gi, 'x-goog-api-key=[REDACTED]')
    .replace(/([?&]key=)[^&\s'"]+/gi, '$1[REDACTED]')
    .replace(/\bAIzaSy[A-Za-z0-9_-]{15,}\b/g, '[REDACTED_GEMINI_KEY]')
    .replace(/\b(?:xkeysib-|re_|sk-or-v1-|sk-|nvapi-)[A-Za-z0-9._-]+\b/gi, '[REDACTED_KEY]')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/\b[a-f0-9]{64}\b/gi, '[REDACTED_TOKEN]')
    .slice(0, 160)
}

export function apakahModeProduksiLlm() {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)
}

function envNomor(nama, bawaan) {
  const nilai = Number(process.env[nama])
  return Number.isFinite(nilai) && nilai > 0 ? nilai : bawaan
}

function ambilJson(teks) {
  const bersih = String(teks ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')

  try {
    return JSON.parse(bersih)
  } catch {
    const awal = bersih.indexOf('{')
    const akhir = bersih.lastIndexOf('}')
    if (awal >= 0 && akhir > awal) {
      try {
        return JSON.parse(bersih.slice(awal, akhir + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

// Riwayat dari frontend + pesan terbaru menjadi satu percakapan netral.
// Dipakai bersama oleh format Gemini maupun format OpenAI/DeepSeek.
function susunPercakapan(pesan, riwayat = [], konteks = '') {
  const pesanTerbatas = String(pesan ?? '').trim().slice(0, MAKS_PANJANG_PESAN_LLM)
  const daftar = (Array.isArray(riwayat) ? riwayat : [])
    .filter((m) => m && typeof m.teks === 'string' && m.teks.trim())
    .slice(-10)
    .map((m) => ({
      peran: m.peran === 'user' || m.role === 'user' ? 'user' : 'bot',
      teks: m.teks.trim().slice(0, MAKS_PANJANG_RIWAYAT_LLM),
    }))

  // Frontend mengirim riwayat yang sudah memuat pesan terbaru. Hindari dobel.
  const terakhir = daftar[daftar.length - 1]
  if (terakhir?.peran === 'user' && terakhir.teks.trim() === pesanTerbatas) daftar.pop()

  const awalUser = daftar.findIndex((m) => m.peran === 'user')
  const bersih = awalUser >= 0 ? daftar.slice(awalUser) : []

  const teksTerakhir = konteks
    ? `${konteks}\n\nPESAN USER:\n${pesanTerbatas}`
    : pesanTerbatas

  return [...bersih, { peran: 'user', teks: teksTerakhir }]
}

function isiGemini(percakapan) {
  return percakapan.map((m) => ({
    role: m.peran === 'user' ? 'user' : 'model',
    parts: [{ text: m.teks }],
  }))
}

function pesanChat(percakapan, promptSistem) {
  return [
    { role: 'system', content: promptSistem },
    ...percakapan.map((m) => ({
      role: m.peran === 'user' ? 'user' : 'assistant',
      content: m.teks,
    })),
  ]
}

// Semua keluaran dinormalkan ke bentuk yang dipakai WarisMu, apa pun
// penyedia yang menjawab. Field khusus ekstraksi (data_cukup, ahli_waris, dst.)
// tetap ikut agar api/chat.js tidak perlu tahu penyedianya.
function normalkanKeluaran(data) {
  const dasar = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  return {
    ...dasar,
    balas: typeof dasar.balas === 'string' ? dasar.balas.trim() : '',
    tanya_lanjutan: Array.isArray(dasar.tanya_lanjutan)
      ? dasar.tanya_lanjutan
          .filter((t) => typeof t === 'string' && t.trim())
          .map((t) => t.trim())
          .slice(0, 3)
      : [],
    hasil: dasar.hasil ?? null,
    sumber:
      typeof dasar.sumber === 'string' && dasar.sumber.trim()
        ? dasar.sumber.trim()
        : SUMBER_DEFAULT,
    disclaimer:
      typeof dasar.disclaimer === 'string' && dasar.disclaimer.trim()
        ? dasar.disclaimer.trim()
        : DISCLAIMER_DEFAULT,
    selesai: dasar.selesai === true,
  }
}

function cariAwalPotensiPembatas(teks, pembatas) {
  const mulai = Math.max(0, teks.length - (pembatas.length - 1))
  for (let i = mulai; i < teks.length; i += 1) {
    if (pembatas.startsWith(teks.slice(i))) return i
  }
  return -1
}

// Menyaring penanda metadata akhir [[WARISMU_META]] secara bertahap agar
// teks jawaban mengalir langsung ke pengguna tanpa pernah membocorkan blok JSON metadata.
export function buatFilterStreamTeks(onChunk) {
  const pembatas = PEMBATAS_META_STREAM
  let penyangga = ''
  let sedangMeta = false
  let teksMeta = ''
  let teksTerkirim = ''

  function pancarkan(teks) {
    if (!teks) return
    teksTerkirim += teks
    if (typeof onChunk === 'function') onChunk(teks)
  }

  return {
    dorong(potongan) {
      const str = String(potongan ?? '')
      if (!str) return
      if (sedangMeta) {
        teksMeta += str
        return
      }

      penyangga += str
      const idxPenuh = penyangga.indexOf(pembatas)
      if (idxPenuh !== -1) {
        pancarkan(penyangga.slice(0, idxPenuh).replace(/\n+$/, ''))
        teksMeta = penyangga.slice(idxPenuh + pembatas.length)
        penyangga = ''
        sedangMeta = true
        return
      }

      const idxPotensi = cariAwalPotensiPembatas(penyangga, pembatas)
      if (idxPotensi !== -1) {
        const sebelum = penyangga.slice(0, idxPotensi)
        const tanpaNewline = sebelum.replace(/\n+$/, '')
        if (tanpaNewline.length > 0) {
          pancarkan(tanpaNewline)
          penyangga = penyangga.slice(tanpaNewline.length)
        }
        return
      }

      // Tidak ada potensi pembatas: kirim semua kecuali newline trailing yang mungkin tepat sebelum [[WARISMU_META]]
      const tanpaNewline = penyangga.replace(/\n+$/, '')
      if (tanpaNewline.length > 0) {
        pancarkan(tanpaNewline)
        penyangga = penyangga.slice(tanpaNewline.length)
      }
    },
    selesai() {
      if (!sedangMeta && penyangga) {
        const idxPenuh = penyangga.indexOf(pembatas)
        if (idxPenuh !== -1) {
          pancarkan(penyangga.slice(0, idxPenuh).replace(/\n+$/, ''))
          teksMeta = penyangga.slice(idxPenuh + pembatas.length)
          sedangMeta = true
        } else {
          const sisaBersih = penyangga.replace(/\n+$/, '')
          if (sisaBersih) pancarkan(sisaBersih)
        }
        penyangga = ''
      }
      const metaObj = teksMeta.trim() ? ambilJson(teksMeta) : null
      return {
        teks: teksTerkirim.trim(),
        meta: metaObj && typeof metaObj === 'object' && !Array.isArray(metaObj) ? metaObj : {},
        adaMeta: sedangMeta,
      }
    },
    get panjangTerkirim() {
      return teksTerkirim.length
    },
    get teksTerkumpul() {
      return teksTerkirim.trim()
    },
  }
}

function buatSinyalGabungan(timeoutMs, externalSignal) {
  const kendali = new AbortController()
  let karenaTimeout = false
  const batas = setTimeout(() => {
    karenaTimeout = true
    kendali.abort()
  }, timeoutMs)

  const padaBatalLuar = () => kendali.abort()
  if (externalSignal) {
    if (externalSignal.aborted) {
      kendali.abort()
    } else {
      externalSignal.addEventListener('abort', padaBatalLuar, { once: true })
    }
  }

  return {
    signal: kendali.signal,
    apakahTimeout: () => karenaTimeout,
    apakahDibatalkanKlien: () => Boolean(externalSignal?.aborted),
    bersihkan() {
      clearTimeout(batas)
      if (externalSignal) externalSignal.removeEventListener('abort', padaBatalLuar)
    },
  }
}

async function bacaSseFetch(res, onDataLine) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const teks = await res.text()
    for (const baris of teks.split(/\r?\n/)) {
      if (baris.startsWith('data:')) {
        const muatan = baris.slice(5).trim()
        if (muatan) {
          const lanjut = onDataLine(muatan)
          if (lanjut === false) break
        }
      }
    }
    return
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let sisaBaris = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      sisaBaris += decoder.decode(value, { stream: true })
      const daftarBaris = sisaBaris.split(/\r?\n/)
      sisaBaris = daftarBaris.pop() ?? ''

      for (const baris of daftarBaris) {
        if (!baris.startsWith('data:')) continue
        const muatan = baris.slice(5).trim()
        if (!muatan) continue
        const lanjut = onDataLine(muatan)
        if (lanjut === false) return
      }
    }

    sisaBaris += decoder.decode()
    if (sisaBaris.startsWith('data:')) {
      const muatan = sisaBaris.slice(5).trim()
      if (muatan) onDataLine(muatan)
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // abaikan bila reader sudah dilepas
    }
  }
}

// ============ 1. GEMINI ============

async function panggilSatuModelGemini(model, promptSistem, isi, temperature, timeoutMs, externalSignal) {
  const kunci = process.env.GEMINI_API_KEY
  if (!kunci) return { ok: false, code: 'NO_KEY', error: 'GEMINI_API_KEY belum diset' }

  const dasar =
    process.env.GEMINI_API_URL ||
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`

  const batasOutputToken = Math.min(
    envNomor('GEMINI_MAX_OUTPUT_TOKENS', BATAS_TOKEN_GEMINI_DEFAULT),
    BATAS_TOKEN_DEFAULT,
  )

  const sinyal = buatSinyalGabungan(timeoutMs, externalSignal)

  try {
    const alamat = new URL(dasar)
    // F6-M02: Jangan menaruh GEMINI_API_KEY di query string URL (?key=).
    // Gunakan header autentikasi resmi Gemini `x-goog-api-key` agar tidak pernah bocor di URL/log.
    alamat.searchParams.delete('key')

    const res = await fetch(alamat, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': kunci,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: promptSistem }] },
        contents: isi,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature,
          maxOutputTokens: batasOutputToken,
        },
      }),
      signal: sinyal.signal,
    })

    const badan = await res.text()
    if (!res.ok) {
      console.error('[Gemini API Error]', { model, status: res.status })
      return {
        ok: false,
        code: 'HTTP_ERROR',
        status: res.status,
        error: `Gemini HTTP ${res.status}`,
      }
    }

    let data
    try {
      data = JSON.parse(badan)
    } catch {
      return { ok: false, code: 'INVALID_RESPONSE', error: 'Balasan Gemini bukan JSON' }
    }

    const teks = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? '').join('')
    if (!teks.trim()) {
      return {
        ok: false,
        code: 'EMPTY_RESPONSE',
        error: `Gemini tidak mengembalikan teks (finishReason: ${data.candidates?.[0]?.finishReason ?? 'unknown'})`,
      }
    }

    const hasil = ambilJson(teks)
    if (!hasil || typeof hasil !== 'object' || Array.isArray(hasil)) {
      return {
        ok: false,
        code: 'INVALID_DATA',
        error: 'Gemini tidak mengembalikan JSON objek yang valid',
      }
    }

    return { ok: true, data: hasil }
  } catch (galat) {
    if (sinyal.apakahDibatalkanKlien()) {
      return { ok: false, code: 'ABORTED', aborted: true, error: 'Permintaan dibatalkan pengguna' }
    }
    const timeout = sinyal.apakahTimeout() || galat?.name === 'AbortError'
    return {
      ok: false,
      code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      error: timeout
        ? `Gemini tidak merespons dalam ${timeoutMs} ms`
        : `Gemini tidak terjangkau (${sanitasiTeksLogLlm(galat?.name || 'NetworkError')})`,
    }
  } finally {
    sinyal.bersihkan()
  }
}

async function panggilSatuModelGeminiStream(
  model,
  promptSistem,
  isi,
  temperature,
  timeoutMs,
  { signal: externalSignal, onDelta } = {},
) {
  const kunci = process.env.GEMINI_API_KEY
  if (!kunci) return { ok: false, partial: false, code: 'NO_KEY', error: 'GEMINI_API_KEY belum diset' }

  const dasarUrl = process.env.GEMINI_API_URL
    ? process.env.GEMINI_API_URL.replace(':generateContent', ':streamGenerateContent')
    : `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent`

  const batasOutputToken = Math.min(
    envNomor('GEMINI_MAX_OUTPUT_TOKENS', BATAS_TOKEN_GEMINI_DEFAULT),
    BATAS_TOKEN_DEFAULT,
  )

  const sinyal = buatSinyalGabungan(timeoutMs, externalSignal)
  let jumlahChunk = 0
  const filter = buatFilterStreamTeks((teksAman) => {
    jumlahChunk += 1
    if (typeof onDelta === 'function') onDelta(teksAman)
  })

  try {
    const alamat = new URL(dasarUrl)
    alamat.searchParams.delete('key')
    alamat.searchParams.set('alt', 'sse')

    const res = await fetch(alamat, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': kunci,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: promptSistem }] },
        contents: isi,
        generationConfig: {
          temperature,
          maxOutputTokens: batasOutputToken,
        },
      }),
      signal: sinyal.signal,
    })

    if (!res.ok) {
      await res.text().catch(() => '')
      console.error('[Gemini Stream Error]', { model, status: res.status })
      return {
        ok: false,
        partial: false,
        code: 'HTTP_ERROR',
        status: res.status,
        error: `Gemini HTTP ${res.status}`,
      }
    }

    const tipeKonten = String(res.headers?.get?.('content-type') || '').toLowerCase()
    let alasanSelesai = null
    if (tipeKonten.includes('application/json') && !tipeKonten.includes('text/event-stream')) {
      const data = await res.json().catch(() => null)
      const daftar = Array.isArray(data) ? data : data ? [data] : []
      for (const item of daftar) {
        if (item?.candidates?.[0]?.finishReason) alasanSelesai = item.candidates[0].finishReason
        const potongan = (item?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? '').join('')
        if (potongan) filter.dorong(potongan)
      }
    } else {
      await bacaSseFetch(res, (muatan) => {
        if (muatan === '[DONE]') return false
        let obj
        try {
          obj = JSON.parse(muatan)
        } catch {
          return true
        }
        if (obj?.candidates?.[0]?.finishReason) alasanSelesai = obj.candidates[0].finishReason
        const potongan = (obj?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? '').join('')
        if (potongan) filter.dorong(potongan)
        return true
      })
    }

    const akhir = filter.selesai()
    if (!akhir.teks) {
      return {
        ok: false,
        partial: false,
        code: 'EMPTY_RESPONSE',
        error: 'Gemini stream tidak mengembalikan teks',
      }
    }

    const terpotong =
      alasanSelesai === 'MAX_TOKENS' ||
      (!alasanSelesai && !akhir.adaMeta && !/[.!?)"'”’]\s*$/.test(akhir.teks))

    return {
      ok: true,
      teks: akhir.teks,
      meta: akhir.meta,
      chunkCount: jumlahChunk,
      finishReason: alasanSelesai,
      terpotong,
    }
  } catch (galat) {
    const partial = filter.panjangTerkirim > 0
    if (sinyal.apakahDibatalkanKlien()) {
      return {
        ok: false,
        partial,
        aborted: true,
        code: 'ABORTED',
        error: 'Permintaan dibatalkan pengguna',
        teksTerkumpul: filter.teksTerkumpul,
      }
    }
    const timeout = sinyal.apakahTimeout() || galat?.name === 'AbortError'
    return {
      ok: false,
      partial,
      code: partial ? (timeout ? 'TIMEOUT' : 'STREAM_INTERRUPTED') : timeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      error: timeout
        ? `Gemini tidak merespons dalam ${timeoutMs} ms`
        : `Aliran Gemini terputus (${sanitasiTeksLogLlm(galat?.name || 'NetworkError')})`,
      teksTerkumpul: filter.teksTerkumpul,
    }
  } finally {
    sinyal.bersihkan()
  }
}

// Galat yang tidak akan membaik dengan mencoba model Gemini lain.
function galatFatal(hasil) {
  if (hasil?.code === 'NO_KEY' || hasil?.aborted || hasil?.partial) return true
  const status = Number(hasil?.status)
  return hasil?.code === 'HTTP_ERROR' && (status === 400 || status === 401 || status === 403)
}

// Rantai model Gemini: model utama lalu gemini-flash-lite, berbagi satu jatah
// waktu supaya penyedia berikutnya masih kebagian.
async function panggilGemini(promptSistem, isi, temperature, budgetMs, externalSignal) {
  if (!process.env.GEMINI_API_KEY) {
    return { ok: false, code: 'NO_KEY', error: 'GEMINI_API_KEY belum diset' }
  }

  const modelUtama = modelGeminiUtama()
  // GEMINI_API_URL manual (mis. stub uji) → jangan ganti-ganti model.
  if (process.env.GEMINI_API_URL) {
    const hasil = await panggilSatuModelGemini(
      modelUtama,
      promptSistem,
      isi,
      temperature,
      budgetMs,
      externalSignal,
    )
    return { ...hasil, provider: 'gemini', model: modelUtama }
  }

  const daftarModel = [...new Set([modelUtama, ...daftarModelGeminiCadangan()])]
  const mulai = Date.now()
  let terakhir = { ok: false, code: 'NO_KEY', error: 'GEMINI_API_KEY belum diset' }

  for (let i = 0; i < daftarModel.length; i += 1) {
    if (externalSignal?.aborted) {
      return { ok: false, aborted: true, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', provider: 'gemini' }
    }
    const model = daftarModel[i]
    const sisa = budgetMs - (Date.now() - mulai)
    if (sisa < SISA_MINIMUM) break

    const hasil = await panggilSatuModelGemini(model, promptSistem, isi, temperature, sisa, externalSignal)
    if (hasil.ok) {
      if (i > 0) console.warn(`[Gemini] memakai model cadangan: ${model}`)
      return { ...hasil, provider: 'gemini', model }
    }

    terakhir = { ...hasil, provider: 'gemini', model }
    if (galatFatal(hasil)) break
    if (i < daftarModel.length - 1) {
      console.warn(
        `[Gemini] ${model} gagal (${hasil.code}${hasil.status ? ` ${hasil.status}` : ''}); mencoba ${daftarModel[i + 1]}`,
      )
    }
  }

  return terakhir
}

async function panggilGeminiStream(promptSistem, isi, temperature, budgetMs, opsi = {}) {
  if (!process.env.GEMINI_API_KEY) {
    return { ok: false, partial: false, code: 'NO_KEY', error: 'GEMINI_API_KEY belum diset' }
  }

  const modelUtama = modelGeminiUtama()
  if (process.env.GEMINI_API_URL) {
    const hasil = await panggilSatuModelGeminiStream(
      modelUtama,
      promptSistem,
      isi,
      temperature,
      budgetMs,
      opsi,
    )
    return { ...hasil, provider: 'gemini', model: modelUtama }
  }

  const daftarModel = [...new Set([modelUtama, ...daftarModelGeminiCadangan()])]
  const mulai = Date.now()
  let terakhir = { ok: false, partial: false, code: 'NO_KEY', error: 'GEMINI_API_KEY belum diset' }

  for (let i = 0; i < daftarModel.length; i += 1) {
    if (opsi.signal?.aborted) {
      return { ok: false, aborted: true, partial: false, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', provider: 'gemini' }
    }
    const model = daftarModel[i]
    const sisa = budgetMs - (Date.now() - mulai)
    if (sisa < SISA_MINIMUM) break

    const hasil = await panggilSatuModelGeminiStream(model, promptSistem, isi, temperature, sisa, opsi)
    if (hasil.ok) {
      if (i > 0) console.warn(`[Gemini Stream] memakai model cadangan: ${model}`)
      return { ...hasil, provider: 'gemini', model }
    }

    terakhir = { ...hasil, provider: 'gemini', model }
    if (galatFatal(hasil)) break
    if (i < daftarModel.length - 1) {
      console.warn(
        `[Gemini Stream] ${model} gagal (${hasil.code}${hasil.status ? ` ${hasil.status}` : ''}); mencoba ${daftarModel[i + 1]}`,
      )
    }
  }

  return terakhir
}

// ============ 2-4. NVIDIA / DEEPSEEK / OPENAI (OpenAI-compatible) ============

function daftarModelNvidia() {
  return String(process.env.NVIDIA_MODELS || MODEL_NVIDIA_BAWAAN.join(','))
    .split(',')
    .map((m) => m.trim())
    .filter((m) => Boolean(m) && m !== 'openai/gpt-oss-20b')
}

function labelModelNvidia(model) {
  if (model.startsWith('deepseek-ai/')) return `NVIDIA DeepSeek (${model})`
  if (model.startsWith('openai/')) return `NVIDIA OpenAI (${model})`
  return `NVIDIA (${model})`
}

function daftarPenyediaChat() {
  const kunciNvidia = process.env.NVIDIA_API_KEY
  const urlNvidia = urlChatNvidia()
  // Fail-fast timeout untuk NVIDIA: ketat maksimal 15 detik (bawaan 12 detik)
  const batasNvidia = Math.min(envNomor('NVIDIA_TIMEOUT_MS', BATAS_NVIDIA_DEFAULT), 15_000)
  // Model reasoning NVIDIA bisa menghabiskan seluruh kuota token untuk berpikir
  // sebelum menulis jawaban. "low" membuatnya lebih cepat dan cukup untuk JSON.
  const effortNvidia = process.env.NVIDIA_REASONING_EFFORT || 'low'

  const nvidia = daftarModelNvidia().map((model) => ({
    id: `nvidia:${model}`,
    grup: 'nvidia',
    label: labelModelNvidia(model),
    url: urlNvidia,
    kunci: kunciNvidia,
    model,
    timeoutMs: batasNvidia,
    reasoningEffort: effortNvidia,
  }))

  const kunciOpenAiMentah = String(process.env.OPENAI_API_KEY || '').trim()
  const kunciOpenRouterMentah = String(process.env.OPENROUTER_API_KEY || '').trim()
  const openAiAdalahOpenRouter = kunciOpenAiMentah.startsWith('sk-or-v1-')
  if (openAiAdalahOpenRouter && !kunciOpenRouterMentah) {
    console.warn(
      '[LLM] Peringatan: OPENAI_API_KEY terdeteksi berformat OpenRouter (sk-or-v1-...). Gunakan OPENROUTER_API_KEY di .env.local / Vercel.',
    )
  }
  const kunciOpenRouter = kunciOpenRouterMentah || (openAiAdalahOpenRouter ? kunciOpenAiMentah : '')
  const kunciOpenAi = openAiAdalahOpenRouter ? '' : kunciOpenAiMentah

  return [
    {
      id: 'deepseek',
      grup: 'deepseek',
      label: 'DeepSeek (Zro)',
      url: urlChatDeepSeek(),
      kunci: process.env.DEEPSEEK_API_KEY,
      model: process.env.DEEPSEEK_MODEL || DEEPSEEK_MODEL_DEFAULT,
      timeoutMs: envNomor('DEEPSEEK_TIMEOUT_MS', BATAS_DEEPSEEK_DEFAULT),
    },
    {
      id: 'openrouter',
      grup: 'openrouter',
      label: 'OpenRouter',
      url: urlChatOpenRouter(),
      kunci: kunciOpenRouter,
      model: process.env.OPENROUTER_MODEL || OPENROUTER_MODEL_DEFAULT,
      timeoutMs: envNomor('OPENROUTER_TIMEOUT_MS', BATAS_PENYEDIA_DEFAULT),
      extraHeaders: {
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'https://warismu.vercel.app',
        'X-Title': process.env.OPENROUTER_SITE_NAME || 'WarisMu',
      },
    },
    {
      id: 'openai',
      grup: 'openai',
      label: 'OpenAI',
      url: urlChatOpenAI(),
      kunci: kunciOpenAi,
      model: process.env.OPENAI_MODEL || OPENAI_MODEL_DEFAULT,
      timeoutMs: envNomor('OPENAI_TIMEOUT_MS', BATAS_PENYEDIA_DEFAULT),
    },
    ...nvidia,
  ]
}

// Urutan grup penyedia. Default: Gemini -> DeepSeek (Zro) -> OpenRouter -> NVIDIA -> OpenAI.
// NVIDIA ditaruh di belakang karena paling lambat / rawan timeout.
export function urutanPenyedia() {
  const bawaan = ['gemini', 'deepseek', 'openrouter', 'nvidia', 'openai']
  const dariEnv = String(process.env.LLM_PROVIDER_ORDER || '')
    .split(',')
    .map((g) => g.trim().toLowerCase())
    .filter(Boolean)
  // Jika LLM_PROVIDER_ORDER dari .env.local belum menyebut openrouter tetapi OPENROUTER_API_KEY ada,
  // sisipkan openrouter setelah deepseek (atau sebelum nvidia) agar langsung aktif sebagai fallback.
  if (dariEnv.length && !dariEnv.includes('openrouter') && process.env.OPENROUTER_API_KEY) {
    const idxDeepseek = dariEnv.indexOf('deepseek')
    const idxNvidia = dariEnv.indexOf('nvidia')
    if (idxDeepseek !== -1) {
      dariEnv.splice(idxDeepseek + 1, 0, 'openrouter')
    } else if (idxNvidia !== -1) {
      dariEnv.splice(idxNvidia, 0, 'openrouter')
    } else {
      dariEnv.push('openrouter')
    }
  }
  return [...new Set(dariEnv.length ? dariEnv : bawaan)]
}

async function panggilChatKompatibel(
  penyedia,
  promptSistem,
  percakapan,
  temperature,
  timeoutMs,
  externalSignal,
) {
  const sinyal = buatSinyalGabungan(timeoutMs, externalSignal)
  const batasToken = Math.min(
    Number(penyedia.maxTokens) || envNomor('LLM_MAX_TOKENS', BATAS_TOKEN_DEFAULT),
    4_096,
  )

  try {
    const res = await fetch(penyedia.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${penyedia.kunci}`,
        ...(penyedia.extraHeaders || {}),
      },
      body: JSON.stringify({
        model: penyedia.model,
        messages: pesanChat(percakapan, promptSistem),
        temperature,
        max_tokens: batasToken,
        stream: false,
        ...(penyedia.reasoningEffort ? { reasoning_effort: penyedia.reasoningEffort } : {}),
      }),
      signal: sinyal.signal,
    })

    const badan = await res.text()
    if (!res.ok) {
      console.error(`[${penyedia.label} API Error]`, {
        provider: penyedia.id,
        model: penyedia.model,
        status: res.status,
      })
      return {
        ok: false,
        code: 'HTTP_ERROR',
        status: res.status,
        provider: penyedia.id,
        model: penyedia.model,
        error: `${penyedia.label} HTTP ${res.status}`,
      }
    }

    let data
    try {
      data = JSON.parse(badan)
    } catch {
      return {
        ok: false,
        code: 'INVALID_RESPONSE',
        provider: penyedia.id,
        model: penyedia.model,
        error: `Balasan ${penyedia.label} bukan JSON`,
      }
    }

    const teks = String(
      data.choices?.[0]?.message?.content || data.choices?.[0]?.message?.reasoning_content || '',
    )
    if (!teks.trim()) {
      return {
        ok: false,
        code: 'EMPTY_RESPONSE',
        provider: penyedia.id,
        model: penyedia.model,
        error: `${penyedia.label} tidak mengembalikan teks (finish_reason: ${data.choices?.[0]?.finish_reason ?? 'unknown'})`,
      }
    }

    const hasil = ambilJson(teks)
    if (!hasil || typeof hasil !== 'object' || Array.isArray(hasil)) {
      return {
        ok: false,
        code: 'INVALID_DATA',
        provider: penyedia.id,
        model: penyedia.model,
        error: `${penyedia.label} tidak mengembalikan JSON objek yang valid`,
      }
    }

    return { ok: true, data: hasil, provider: penyedia.id, model: penyedia.model }
  } catch (galat) {
    if (sinyal.apakahDibatalkanKlien()) {
      return {
        ok: false,
        aborted: true,
        code: 'ABORTED',
        provider: penyedia.id,
        model: penyedia.model,
        error: 'Permintaan dibatalkan pengguna',
      }
    }
    const timeout = sinyal.apakahTimeout() || galat?.name === 'AbortError'
    return {
      ok: false,
      code: timeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      provider: penyedia.id,
      model: penyedia.model,
      error: timeout
        ? `${penyedia.label} tidak merespons dalam ${timeoutMs} ms`
        : `${penyedia.label} tidak terjangkau (${sanitasiTeksLogLlm(galat?.name || 'NetworkError')})`,
    }
  } finally {
    sinyal.bersihkan()
  }
}

async function panggilChatKompatibelStream(
  penyedia,
  promptSistem,
  percakapan,
  temperature,
  timeoutMs,
  { signal: externalSignal, onDelta } = {},
) {
  const sinyal = buatSinyalGabungan(timeoutMs, externalSignal)
  const batasToken = Math.min(
    Number(penyedia.maxTokens) || envNomor('LLM_MAX_TOKENS', BATAS_TOKEN_DEFAULT),
    4_096,
  )
  let jumlahChunk = 0
  const filter = buatFilterStreamTeks((teksAman) => {
    jumlahChunk += 1
    if (typeof onDelta === 'function') onDelta(teksAman)
  })

  try {
    const res = await fetch(penyedia.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${penyedia.kunci}`,
        ...(penyedia.extraHeaders || {}),
      },
      body: JSON.stringify({
        model: penyedia.model,
        messages: pesanChat(percakapan, promptSistem),
        temperature,
        max_tokens: batasToken,
        stream: true,
        ...(penyedia.reasoningEffort ? { reasoning_effort: penyedia.reasoningEffort } : {}),
      }),
      signal: sinyal.signal,
    })

    if (!res.ok) {
      await res.text().catch(() => '')
      console.error(`[${penyedia.label} Stream Error]`, {
        provider: penyedia.id,
        model: penyedia.model,
        status: res.status,
      })
      return {
        ok: false,
        partial: false,
        code: 'HTTP_ERROR',
        status: res.status,
        provider: penyedia.id,
        model: penyedia.model,
        error: `${penyedia.label} HTTP ${res.status}`,
      }
    }

    const tipeKonten = String(res.headers?.get?.('content-type') || '').toLowerCase()
    let alasanSelesai = null
    if (tipeKonten.includes('application/json') && !tipeKonten.includes('text/event-stream')) {
      const data = await res.json().catch(() => null)
      if (data?.choices?.[0]?.finish_reason) alasanSelesai = data.choices[0].finish_reason
      const teks = String(data?.choices?.[0]?.message?.content || '')
      if (teks) filter.dorong(teks)
    } else {
      await bacaSseFetch(res, (muatan) => {
        if (muatan === '[DONE]') return false
        let obj
        try {
          obj = JSON.parse(muatan)
        } catch {
          return true
        }
        if (obj?.choices?.[0]?.finish_reason) alasanSelesai = obj.choices[0].finish_reason
        const delta = obj?.choices?.[0]?.delta?.content
        if (typeof delta === 'string' && delta) {
          filter.dorong(delta)
        }
        return true
      })
    }

    const akhir = filter.selesai()
    if (!akhir.teks) {
      return {
        ok: false,
        partial: false,
        code: 'EMPTY_RESPONSE',
        provider: penyedia.id,
        model: penyedia.model,
        error: `${penyedia.label} stream tidak mengembalikan teks`,
      }
    }

    const terpotong =
      alasanSelesai === 'length' ||
      (!alasanSelesai && !akhir.adaMeta && !/[.!?)"'”’]\s*$/.test(akhir.teks))

    return {
      ok: true,
      teks: akhir.teks,
      meta: akhir.meta,
      chunkCount: jumlahChunk,
      finishReason: alasanSelesai,
      terpotong,
      provider: penyedia.id,
      model: penyedia.model,
    }
  } catch (galat) {
    const partial = filter.panjangTerkirim > 0
    if (sinyal.apakahDibatalkanKlien()) {
      return {
        ok: false,
        partial,
        aborted: true,
        code: 'ABORTED',
        provider: penyedia.id,
        model: penyedia.model,
        error: 'Permintaan dibatalkan pengguna',
        teksTerkumpul: filter.teksTerkumpul,
      }
    }
    const timeout = sinyal.apakahTimeout() || galat?.name === 'AbortError'
    return {
      ok: false,
      partial,
      code: partial ? (timeout ? 'TIMEOUT' : 'STREAM_INTERRUPTED') : timeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      provider: penyedia.id,
      model: penyedia.model,
      error: timeout
        ? `${penyedia.label} tidak merespons dalam ${timeoutMs} ms`
        : `Aliran ${penyedia.label} terputus (${sanitasiTeksLogLlm(galat?.name || 'NetworkError')})`,
      teksTerkumpul: filter.teksTerkumpul,
    }
  } finally {
    sinyal.bersihkan()
  }
}

// ============ ROUTER ============

// Jalankan penyedia berurutan sampai ada yang berhasil. `jejak` menyimpan
// ringkasan kegagalan tiap penyedia untuk log server (tanpa data sensitif).
async function panggilLLM(promptSistem, pesan, riwayat, temperature, konteks = '', opsi = {}) {
  const percakapan = susunPercakapan(pesan, riwayat, konteks)
  const batasPenyedia = envNomor('LLM_TIMEOUT_MS', BATAS_PENYEDIA_DEFAULT)
  const batasGemini = envNomor('GEMINI_TIMEOUT_MS', batasPenyedia)
  const paguEnv = Math.min(envNomor('LLM_TOTAL_TIMEOUT_MS', BATAS_TOTAL_DEFAULT), BATAS_TOTAL_MAKS)
  const paguDiminta = Number(opsi?.paguTotalMs)
  const paguTotal =
    Number.isFinite(paguDiminta) && paguDiminta > 0 ? Math.min(paguDiminta, paguEnv) : paguEnv
  const externalSignal = opsi?.signal
  const mulai = Date.now()
  const jejak = []

  const sisaTotal = () => paguTotal - (Date.now() - mulai)
  const bolehLanjut = () => !externalSignal?.aborted && sisaTotal() >= SISA_MINIMUM

  if (externalSignal?.aborted) {
    return { ok: false, aborted: true, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', jejak }
  }

  if (!bolehLanjut()) {
    return {
      ok: false,
      code: 'TIMEOUT',
      error: 'Sisa pagu waktu permintaan tidak mencukupi',
      jejak: [{ provider: 'router', code: 'SKIPPED_BUDGET' }],
    }
  }

  let terakhir = {
    ok: false,
    code: 'NO_PROVIDER',
    error:
      'Semua penyedia LLM gagal atau belum dikonfigurasi (GEMINI/DEEPSEEK/OPENROUTER/NVIDIA/OPENAI)',
  }

  const penyediaChat = daftarPenyediaChat()

  for (const grup of urutanPenyedia()) {
    if (externalSignal?.aborted) {
      return { ok: false, aborted: true, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', jejak }
    }
    if (!bolehLanjut()) {
      jejak.push({ provider: grup, code: 'SKIPPED_BUDGET' })
      break
    }

    // 1. Gemini memakai format payload sendiri.
    if (grup === 'gemini') {
      const kunciGemini = process.env.GEMINI_API_KEY ? String(process.env.GEMINI_API_KEY).trim() : ''
      if (!kunciGemini) {
        console.log('[LLM] Provider Gemini dilewati: GEMINI_API_KEY tidak dikonfigurasi')
        jejak.push({ provider: 'gemini', code: 'SKIPPED_NO_KEY' })
        continue
      }
      if (!bolehLanjut()) {
        console.warn(`[LLM] Provider Gemini dilewati: pagu waktu total menipis (${sisaTotal()} ms)`)
        jejak.push({ provider: 'gemini', code: 'SKIPPED_BUDGET' })
        continue
      }

      const hasil = await panggilGemini(
        promptSistem,
        isiGemini(percakapan),
        temperature,
        Math.min(batasGemini, sisaTotal()),
        externalSignal,
      )
      if (hasil.ok) {
        console.log(`[LLM] Berhasil menggunakan Gemini (${hasil.model})`)
        return { ...hasil, data: normalkanKeluaran(hasil.data) }
      }
      if (hasil.aborted) return { ...hasil, ok: false, jejak }
      console.warn(`[LLM] Gemini gagal (${hasil.code}: ${sanitasiTeksLogLlm(hasil.error)})`)
      jejak.push({ provider: 'gemini', code: hasil.code, status: hasil.status ?? null })
      terakhir = hasil
      continue
    }

    // 2. DeepSeek (Zro), 3. OpenRouter, 4. NVIDIA, 5. OpenAI: jalur chat/completions kompatibel OpenAI.
    const daftar = penyediaChat.filter((penyedia) => penyedia.grup === grup)
    if (!daftar.length) {
      jejak.push({ provider: grup, code: 'UNKNOWN_PROVIDER' })
      continue
    }

    for (const penyedia of daftar) {
      if (externalSignal?.aborted) {
        return { ok: false, aborted: true, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', jejak }
      }
      const kunci = penyedia.kunci ? String(penyedia.kunci).trim() : ''
      if (!kunci) {
        console.log(`[LLM] Provider ${penyedia.label} dilewati: API key tidak dikonfigurasi`)
        jejak.push({ provider: penyedia.id, code: 'SKIPPED_NO_KEY' })
        if (grup === 'nvidia') break
        continue
      }
      if (!bolehLanjut()) {
        console.warn(`[LLM] Provider ${penyedia.label} dilewati: pagu waktu total menipis (${sisaTotal()} ms)`)
        jejak.push({ provider: penyedia.id, code: 'SKIPPED_BUDGET' })
        break
      }

      const batasWaktuPenyedia = Math.min(penyedia.timeoutMs ?? batasPenyedia, sisaTotal())
      const hasil = await panggilChatKompatibel(
        penyedia,
        promptSistem,
        percakapan,
        temperature,
        batasWaktuPenyedia,
        externalSignal,
      )
      if (hasil.ok) {
        console.log(`[LLM] Berhasil menggunakan ${penyedia.label} (${penyedia.model})`)
        return { ...hasil, data: normalkanKeluaran(hasil.data) }
      }
      if (hasil.aborted) return { ...hasil, ok: false, jejak }

      jejak.push({ provider: penyedia.id, code: hasil.code, status: hasil.status ?? null })
      terakhir = hasil

      // FAIL-FAST KHUSUS NVIDIA:
      // Model NVIDIA sering hang atau NETWORK_ERROR. Jika terjadi kegagalan atau timeout,
      // jangan buang waktu mencoba model NVIDIA lainnya yang akan menghabiskan pagu waktu.
      // Langsung lanjutkan ke provider berikutnya di urutan fallback.
      if (grup === 'nvidia') {
        console.warn(
          `[NVIDIA] Fail-fast: model ${penyedia.model} gagal (${hasil.code}: ${sanitasiTeksLogLlm(hasil.error)}). Melewati model NVIDIA lainnya dan beralih ke provider berikutnya.`,
        )
        break
      }
    }
  }

  console.warn('[LLM] semua penyedia gagal atau dilewati:', JSON.stringify(jejak))
  return { ...terakhir, ok: false, jejak }
}

async function panggilLLMStream(promptSistem, pesan, riwayat, temperature, konteks = '', opsi = {}) {
  const percakapan = susunPercakapan(pesan, riwayat, konteks)
  const batasPenyedia = envNomor(
    'LLM_STREAM_TIMEOUT_MS',
    envNomor('LLM_TIMEOUT_MS', BATAS_PENYEDIA_STREAM_DEFAULT),
  )
  const batasGemini = envNomor('GEMINI_STREAM_TIMEOUT_MS', envNomor('GEMINI_TIMEOUT_MS', batasPenyedia))
  const paguEnv = Math.min(envNomor('LLM_TOTAL_TIMEOUT_MS', BATAS_TOTAL_DEFAULT), BATAS_TOTAL_MAKS)
  const paguDiminta = Number(opsi?.paguTotalMs)
  const paguTotal =
    Number.isFinite(paguDiminta) && paguDiminta > 0 ? Math.min(paguDiminta, paguEnv) : paguEnv
  const externalSignal = opsi?.signal
  const onDelta = opsi?.onDelta
  const mulai = Date.now()
  const jejak = []

  const sisaTotal = () => paguTotal - (Date.now() - mulai)
  const bolehLanjut = () => !externalSignal?.aborted && sisaTotal() >= SISA_MINIMUM

  if (externalSignal?.aborted) {
    return { ok: false, aborted: true, partial: false, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', jejak }
  }

  if (!bolehLanjut()) {
    return {
      ok: false,
      partial: false,
      code: 'TIMEOUT',
      error: 'Sisa pagu waktu permintaan tidak mencukupi',
      jejak: [{ provider: 'router', code: 'SKIPPED_BUDGET' }],
    }
  }

  let terakhir = {
    ok: false,
    partial: false,
    code: 'NO_PROVIDER',
    error:
      'Semua penyedia LLM gagal atau belum dikonfigurasi (GEMINI/DEEPSEEK/OPENROUTER/NVIDIA/OPENAI)',
  }

  const penyediaChat = daftarPenyediaChat()

  for (const grup of urutanPenyedia()) {
    if (externalSignal?.aborted) {
      return { ok: false, aborted: true, partial: false, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', jejak }
    }
    if (!bolehLanjut()) {
      jejak.push({ provider: grup, code: 'SKIPPED_BUDGET' })
      break
    }

    if (grup === 'gemini') {
      const kunciGemini = process.env.GEMINI_API_KEY ? String(process.env.GEMINI_API_KEY).trim() : ''
      if (!kunciGemini) {
        jejak.push({ provider: 'gemini', code: 'SKIPPED_NO_KEY' })
        continue
      }

      const hasil = await panggilGeminiStream(
        promptSistem,
        isiGemini(percakapan),
        temperature,
        Math.min(batasGemini, sisaTotal()),
        { signal: externalSignal, onDelta },
      )
      if (hasil.ok) {
        console.log(`[LLM Stream] Berhasil menggunakan Gemini (${hasil.model}, ${hasil.chunkCount} chunk)`)
        return {
          ...hasil,
          data: normalkanKeluaran({ ...(hasil.meta || {}), balas: hasil.teks }),
        }
      }
      if (hasil.aborted || hasil.partial) return { ...hasil, ok: false, jejak }
      console.warn(`[LLM Stream] Gemini gagal (${hasil.code}: ${sanitasiTeksLogLlm(hasil.error)})`)
      jejak.push({ provider: 'gemini', code: hasil.code, status: hasil.status ?? null })
      terakhir = hasil
      continue
    }

    const daftar = penyediaChat.filter((penyedia) => penyedia.grup === grup)
    if (!daftar.length) {
      jejak.push({ provider: grup, code: 'UNKNOWN_PROVIDER' })
      continue
    }

    for (const penyedia of daftar) {
      if (externalSignal?.aborted) {
        return { ok: false, aborted: true, partial: false, code: 'ABORTED', error: 'Permintaan dibatalkan pengguna', jejak }
      }
      const kunci = penyedia.kunci ? String(penyedia.kunci).trim() : ''
      if (!kunci) {
        jejak.push({ provider: penyedia.id, code: 'SKIPPED_NO_KEY' })
        if (grup === 'nvidia') break
        continue
      }
      if (!bolehLanjut()) {
        jejak.push({ provider: penyedia.id, code: 'SKIPPED_BUDGET' })
        break
      }

      const batasWaktuPenyedia = Math.min(penyedia.timeoutMs ?? batasPenyedia, sisaTotal())
      const hasil = await panggilChatKompatibelStream(
        penyedia,
        promptSistem,
        percakapan,
        temperature,
        batasWaktuPenyedia,
        { signal: externalSignal, onDelta },
      )
      if (hasil.ok) {
        console.log(
          `[LLM Stream] Berhasil menggunakan ${penyedia.label} (${penyedia.model}, ${hasil.chunkCount} chunk)`,
        )
        return {
          ...hasil,
          data: normalkanKeluaran({ ...(hasil.meta || {}), balas: hasil.teks }),
        }
      }
      if (hasil.aborted || hasil.partial) return { ...hasil, ok: false, jejak }

      jejak.push({ provider: penyedia.id, code: hasil.code, status: hasil.status ?? null })
      terakhir = hasil

      if (grup === 'nvidia') {
        console.warn(
          `[NVIDIA Stream] Fail-fast: model ${penyedia.model} gagal (${hasil.code}: ${sanitasiTeksLogLlm(hasil.error)}).`,
        )
        break
      }
    }
  }

  console.warn('[LLM Stream] semua penyedia gagal atau dilewati:', JSON.stringify(jejak))
  return { ...terakhir, ok: false, jejak }
}

// ============ MOCK (semua penyedia gagal) ============

export function mockResponse(pesan, catatanServer = '') {
  const ringkas = String(pesan ?? '').trim().slice(0, 120)
  const diagnostik = !apakahModeProduksiLlm() && catatanServer ? sanitasiTeksLogLlm(catatanServer) : ''
  return {
    balas:
      `Baik, ceritamu tercatat${ringkas ? `: "${ringkas}"` : ''}. ` +
      'Agar simulasi akurat, saya masih butuh: (1) siapa pewaris dan siapa saja ahli waris yang hidup, ' +
      '(2) total harta bersih setelah hutang & wasiat, (3) apakah ada hutang atau wasiat? ' +
      '(Mode mock — belum ada penyedia LLM yang bisa dihubungi.)',
    tanya_lanjutan: [
      'Siapa pewaris dan siapa saja ahli waris yang masih hidup?',
      'Berapa total harta bersih (setelah hutang & wasiat)?',
      'Apakah ada wasiat atau hutang pewaris?',
    ],
    hasil: null,
    sumber: SUMBER_DEFAULT,
    disclaimer: DISCLAIMER_DEFAULT,
    selesai: false,
    dipakaiMock: true,
    mode: 'mock',
    alasanMock: 'llm',
    ...(diagnostik ? { catatanServer: diagnostik } : {}),
  }
}

export function mockQnAResponse(pesan, catatanServer = '') {
  const ringkas = String(pesan ?? '').trim().slice(0, 100)
  const diagnostik = !apakahModeProduksiLlm() && catatanServer ? sanitasiTeksLogLlm(catatanServer) : ''
  return {
    balas:
      `Terkait pertanyaan Anda${ringkas ? ` mengenai "${ringkas}"` : ''}: ` +
      'Dalam fikih waris Islam (faraid), pembagian harta pusaka didasarkan pada ketentuan Al-Qur\'an ' +
      '(khususnya QS. An-Nisa ayat 11, 12, dan 176) serta Kompilasi Hukum Islam (KHI). ' +
      'Ketentuan hak waris didasarkan pada hubungan nasab dan perkawinan yang sah, setelah kewajiban jenazah ' +
      'seperti pengurusan jenazah, pelunasan hutang, dan pelaksanaan wasiat (maksimal 1/3) diselesaikan. ' +
      '(Mode mock — sambungkan API key LLM untuk jawaban penjelasan lebih mendalam).',
    tanya_lanjutan: [
      'Siapa saja yang termasuk golongan dzawil furudh dan berapa bagiannya?',
      'Apa perbedaan antara ashabah binafsihi, bi ghairihi, dan ma\'a ghairihi?',
      'Bagaimana aturan hijab (penghalang) waris dalam KHI dan fikih?',
    ],
    hasil: null,
    sumber: SUMBER_DEFAULT,
    disclaimer: DISCLAIMER_DEFAULT,
    selesai: true,
    dipakaiMock: true,
    mode: 'mock',
    alasanMock: 'llm',
    ...(diagnostik ? { catatanServer: diagnostik } : {}),
  }
}

// Nama lama dipertahankan agar pemanggil lama tidak perlu diubah sekaligus.
export const balasanMock = mockResponse

// ============ API PUBLIK ============

function susunKonteksPenjelasan({ data, hasilHitung, tirkah, catatanTirkah = [] }) {
  const kasus = {
    ahli_waris: data?.ahli_waris ?? {},
    harta_total: data?.harta_total ?? 0,
    harta_bersama: data?.harta_bersama ?? 0,
    biaya_jenazah: data?.biaya_jenazah ?? 0,
    hutang: data?.hutang ?? 0,
    wasiat: data?.wasiat ?? 0,
    ringkasan_kasus: data?.ringkasan_kasus ?? '',
    asumsi: data?.asumsi ?? [],
  }

  return [
    'DATA KASUS:',
    JSON.stringify(kasus, null, 2),
    '',
    'HASIL PERHITUNGAN MESIN FARAID (JANGAN DIUBAH):',
    JSON.stringify(hasilHitung, null, 2),
    '',
    `TIRKAH BERSIH: ${tirkah}`,
    `CATATAN PERHITUNGAN: ${catatanTirkah.length ? catatanTirkah.join('; ') : 'tidak ada'}`,
  ].join('\n')
}

export async function ekstrakData(pesan, riwayat = [], opsi = {}) {
  return panggilLLM(PROMPT_EKSTRAKSI, pesan, riwayat, 0.1, '', opsi)
}

export async function jawabQnA(pesan, riwayat = [], opsi = {}) {
  return panggilLLM(PROMPT_QNA, pesan, riwayat, 0.4, '', opsi)
}

export async function jawabQnAStream(pesan, riwayat = [], opsi = {}) {
  return panggilLLMStream(PROMPT_QNA_STREAM, pesan, riwayat, 0.4, '', opsi)
}

export async function jelaskanHasil({
  pesan,
  riwayat = [],
  data,
  hasilHitung,
  tirkah,
  catatanTirkah = [],
  paguTotalMs,
  signal,
}) {
  const konteks = susunKonteksPenjelasan({ data, hasilHitung, tirkah, catatanTirkah })
  return panggilLLM(PROMPT_PENJELASAN, pesan, riwayat, 0.3, konteks, { paguTotalMs, signal })
}

export async function jelaskanHasilStream({
  pesan,
  riwayat = [],
  data,
  hasilHitung,
  tirkah,
  catatanTirkah = [],
  paguTotalMs,
  signal,
  onDelta,
}) {
  const konteks = susunKonteksPenjelasan({ data, hasilHitung, tirkah, catatanTirkah })
  return panggilLLMStream(PROMPT_PENJELASAN_STREAM, pesan, riwayat, 0.3, konteks, {
    paguTotalMs,
    signal,
    onDelta,
  })
}

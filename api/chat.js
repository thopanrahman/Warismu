// POST /api/chat — orkestrator hybrid (UC-06 s/d UC-09).
//
// Alur:
//   pesan user
//     -> LLM (llmRouter: Gemini -> DeepSeek -> OpenAI -> NVIDIA): ekstraksi fakta -> JSON
//     -> mesin hitung faraid lokal: hitung pembagian secara deterministik
//     -> LLM (llmRouter, urutan fallback sama): susun penjelasan naratif
//     -> response dengan kontrak lama agar frontend tidak berubah
//
// Tidak ada perhitungan faraid di file ini maupun di LLM. Satu-satunya
// sumber angka pembagian adalah lib/faraidh.js.
import { AHLI_WARIS_FIELDS, hitungFaraid } from '../lib/faraidh.js'
import { hitungTirkahBersih, parseAngkaBersih } from '../lib/faraidhLokal.js'
import { tanya } from '../lib/db.js'
import { ipDariPermintaan, penggunaDariPermintaan } from '../lib/auth.js'
import { cekRateLimit, RateLimitUnavailableError } from '../lib/rateLimit.js'
import {
  apakahModeProduksiLlm,
  DISCLAIMER_DEFAULT,
  ekstrakData,
  jawabQnA,
  jawabQnAStream,
  jelaskanHasil,
  jelaskanHasilStream,
  mockQnAResponse,
  mockResponse,
  sanitasiTeksLogLlm,
  SUMBER_DEFAULT,
} from '../lib/llmRouter.js'

export const MAKS_UKURAN_BODY_CHAT_BYTE = 32 * 1024 // 32 KB
export const MAKS_PANJANG_PESAN_CHAT = 2_000
export const MAKS_ITEM_RIWAYAT_DITERIMA = 20
export const MAKS_ITEM_RIWAYAT_LLM = 10
export const MAKS_PANJANG_TEKS_RIWAYAT_INPUT = 8_000
export const MAKS_PANJANG_TEKS_RIWAYAT_LLM = 1_500
export const BATAS_DEADLINE_CHAT_MS = 48_000 // Selalu <= 50 detik (aman di bawah maxDuration 60s Vercel)
const BATAS_EKSTRAKSI_MS = 25_000
const BATAS_PENJELASAN_MS = 22_000
const SISA_MIN_PENJELASAN_MS = 3_000
const PERAN_RIWAYAT_VALID = new Set(['user', 'bot', 'assistant'])

const LABEL_AHLI_WARIS = {
  anak_laki_laki: 'Anak laki-laki',
  cucu_laki_laki: 'Cucu laki-laki',
  anak_perempuan: 'Anak perempuan',
  cucu_perempuan: 'Cucu perempuan',
  ayah: 'Ayah',
  kakek: 'Kakek',
  saudara_saudari_tiri_seibu: 'Saudara seibu',
  saudara_kandung: 'Saudara laki-laki kandung',
  saudara_tiri_seayah: 'Saudara laki-laki seayah',
  anak_laki_laki_saudara_kandung: 'Keponakan laki-laki',
  anak_laki_laki_saudara_tiri_seayah: 'Keponakan laki-laki seayah',
  saudara_kandung_ayah: 'Paman',
  saudara_tiri_seayah_ayah: 'Paman seayah',
  anak_laki_laki_saudara_kandung_ayah: 'Sepupu laki-laki',
  anak_laki_laki_saudara_tiri_seayah_ayah: 'Sepupu laki-laki seayah',
  saudari_kandung: 'Saudari kandung',
  saudari_seayah: 'Saudari seayah',
  ibu: 'Ibu',
  nenek: 'Nenek dari pihak ibu',
  ibu_kakek: 'Nenek dari pihak ayah',
  suami: 'Suami',
  istri: 'Istri',
  pria_wanita_yang_memerdekakan_budak: 'Mukatab',
  dzawil_arhaam: 'Dzawil arham',
}

const formatRupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

function angka(nilai) {
  return parseAngkaBersih(nilai)
}

function rupiah(nilai) {
  const n = angka(nilai)
  return Number.isFinite(n) ? formatRupiah.format(Math.round(n)) : '—'
}

function daftarTeks(nilai, maksimal = 3) {
  if (!Array.isArray(nilai)) return []
  return nilai
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim())
    .slice(0, maksimal)
}

function labelAhliWaris(nama) {
  if (LABEL_AHLI_WARIS[nama]) return LABEL_AHLI_WARIS[nama]
  return String(nama ?? 'Ahli waris').replaceAll('_', ' ')
}

export const PESAN_DILUAR_KONTEKS_DEFAULT =
  'Maaf, saya adalah asisten khusus yang membantu memahami hukum waris Islam dan simulasi pembagian harta warisan berdasarkan ilmu faraid. Saya belum dapat membantu pertanyaan di luar topik tersebut. Ada yang ingin Anda tanyakan seputar pembagian waris keluarga?'

const SINYAL_KASUS_WARIS = [
  'meninggal',
  'wafat',
  'berpulang',
  'almarhum',
  'almarhumah',
  'meninggalkan',
  'harta warisan',
  'harta peninggalan',
  'harta bersih',
  'harta kotor',
  'harta bersama',
  'tirkah',
  'data tambahan keluarga',
  'data pelengkap waris',
  'juta',
  'miliar',
  'milyar',
  'rp ',
  'rp.',
]

const POLA_NOMINAL_RUPIAH = /\brp\.?\s*\d/i

const SINYAL_PERMINTAAN_SIMULASI = [
  'hitung waris',
  'hitung pembagian',
  'hitung warisan',
  'hitungkan',
  'bantu hitung',
  'tolong hitung',
  'minta hitung',
  'ingin menghitung',
  'mau menghitung',
  'mau hitung',
  'simulasi',
  'bagi waris',
  'membagi waris',
  'membagi harta',
  'pembagian hartanya',
  'pembagian warisannya',
  'dapet berapa',
  'dapat berapa',
  'bagiannya berapa',
  'berapa bagian masing',
  'berapa rupiah',
  'data tambahan keluarga',
  'data pelengkap waris',
  'formulir',
]

const KATA_KUNCI_DOMAIN_WARIS = [
  'waris',
  'warisan',
  'faraid',
  'faraidh',
  'mawaris',
  'tirkah',
  'ahli waris',
  'pewaris',
  'muwarits',
  'ashabul furudh',
  'dzawil furudh',
  'zawil furudh',
  'ashabah',
  'asabah',
  'hijab',
  'mahjub',
  'aul',
  'radd',
  'kalalah',
  'gharrawain',
  'musytarakah',
  'munasakhat',
  'dzawil arham',
  'zawil arham',
  'baitul mal',
  'wasiat',
  'hibah',
  'khi',
  'kompilasi hukum islam',
  'an-nisa',
  'annisa',
  'anak angkat',
  'anak tiri',
  'anak kandung',
  'anak perempuan',
  'anak laki',
  'meninggal',
  'wafat',
  'almarhum',
  'almarhumah',
  'harta bersama',
  'gono-gini',
  'gono gini',
  'hutang pewaris',
  'utang pewaris',
  'pemakaman',
  'jenazah',
  'simulasi',
  'data tambahan keluarga',
]

export function deteksiPermintaanSimulasi(teks) {
  const t = String(teks || '').toLowerCase().trim()
  if (!t) return false
  return SINYAL_PERMINTAAN_SIMULASI.some((k) => t.includes(k))
}

const PENANDA_UBAH_SKENARIO = [
  'bagaimana jika',
  'bagaimana kalau',
  'gimana jika',
  'gimana kalau',
  'kalau ternyata',
  'jika ternyata',
  'bila ternyata',
  'ternyata',
  'sebenarnya',
  'ralat',
  'koreksi',
  'revisi',
  'seandainya',
  'misalkan',
  'misalnya',
  'andaikan',
  'kalau ada',
  'jika ada',
  'ada tambahan',
  'kalau ditambah',
  'jika ditambah',
  'tambahkan',
  'ubah',
  'ganti',
  'kurangi',
  'lupa sebut',
  'lupa saya sebut',
  'ternyata masih hidup',
  'ternyata sudah meninggal',
  'ternyata sudah wafat',
]

const KATA_UNSUR_SKENARIO = [
  'istri',
  'suami',
  'pasangan',
  'anak',
  'ayah',
  'ibu',
  'bapak',
  'orang tua',
  'cucu',
  'kakek',
  'nenek',
  'saudara',
  'saudari',
  'harta',
  'utang',
  'hutang',
  'wasiat',
  'juta',
  'miliar',
  'milyar',
  'rupiah',
]

// Mendeteksi pertanyaan lanjutan "what-if" yang mengubah komposisi ahli waris atau nominal harta
// setelah sesi simulasi selesai, agar tetap dihitung secara deterministik oleh mesin Faraid
// dan tidak dihitung secara manual oleh LLM Q&A.
export function deteksiUbahSkenarioWaris(teks, riwayat = []) {
  const t = String(teks || '').toLowerCase().trim()
  if (!t) return false
  const adaKonteksKasus = (Array.isArray(riwayat) ? riwayat : []).some((r) => {
    const rt = String(r?.teks || '').toLowerCase()
    return (
      Boolean(r?.hasil) ||
      r?.selesai === true ||
      SINYAL_KASUS_WARIS.some((k) => rt.includes(k)) ||
      rt.includes('simulasi pembagian waris')
    )
  })
  if (!adaKonteksKasus) return false
  const adaPenanda = PENANDA_UBAH_SKENARIO.some((k) => t.includes(k))
  const adaUnsur = KATA_UNSUR_SKENARIO.some((k) => t.includes(k))
  return adaPenanda && adaUnsur
}

export function deteksiSinyalKasusWaris(teks, riwayat = []) {
  const t = String(teks || '').toLowerCase().trim()
  if (!t) return false

  const adaKasusDiPesan =
    SINYAL_KASUS_WARIS.some((k) => t.includes(k)) ||
    SINYAL_PERMINTAAN_SIMULASI.some((k) => t.includes(k)) ||
    POLA_NOMINAL_RUPIAH.test(t)
  if (adaKasusDiPesan) return true

  // Cek apakah percakapan sebelumnya sedang mengumpulkan data kasus keluarga (konteks bertahap)
  const adaKonteksKasusDiRiwayat = (Array.isArray(riwayat) ? riwayat : []).some((r) => {
    const rt = String(r?.teks || '').toLowerCase()
    return (
      SINYAL_KASUS_WARIS.some((k) => rt.includes(k)) ||
      POLA_NOMINAL_RUPIAH.test(rt) ||
      rt.includes('data tambahan keluarga') ||
      rt.includes('data pelengkap waris')
    )
  })
  if (!adaKonteksKasusDiRiwayat) return false

  // Bila sebelumnya ada konteks kasus keluarga, pesan lanjutan yang relevan dengan keluarga/harta/hutang/wasiat
  // tetap diproses sebagai lanjutan ekstraksi agar data sebelumnya tidak hilang.
  const kataLanjutanKasus = [
    'istri',
    'suami',
    'pasangan',
    'anak',
    'ayah',
    'ibu',
    'bapak',
    'orang tua',
    'cucu',
    'kakek',
    'nenek',
    'saudara',
    'saudari',
    'kakak',
    'adik',
    'harta',
    'rumah',
    'tanah',
    'uang',
    'tabungan',
    'hutang',
    'utang',
    'wasiat',
    'bersih',
    'tidak ada',
    'ga ada',
    'gak ada',
    'nggak ada',
    'sudah wafat',
    'masih hidup',
    'orang',
  ]
  return kataLanjutanKasus.some((k) => t.includes(k)) || /\b\d+\b/.test(t)
}

const KATA_KUNCI_OFF_TOPIC_EKSPLISIT = [
  'resep',
  'nasi goreng',
  'masakan',
  'cara masak',
  'kuliner',
  'film bioskop',
  'rekomendasi film',
  'musik',
  'chord gitar',
  'sepak bola',
  'skor bola',
  'prakiraan cuaca',
  'cuaca hari ini',
  'pemrograman',
  'javascript',
  'python',
  'react',
  'docker',
  'kubernetes',
  'rekomendasi laptop',
  'rekomendasi hp',
  'smartphone',
  'bitcoin',
  'crypto',
  'kripto',
]

export function deteksiDiluarKonteksWaris(teks, riwayat = []) {
  const t = String(teks || '').toLowerCase().trim()
  if (!t) return false

  // Sapaan singkat atau pertanyaan terkait domain waris bukan off-topic
  if (KATA_KUNCI_DOMAIN_WARIS.some((k) => t.includes(k))) return false

  // Pertanyaan off-topic eksplisit (resep, film, coding, laptop, dll.) tetap ditolak
  // meskipun ada riwayat simulasi sebelumnya atau mengandung angka/"juta"/"orang" (BUG-16).
  if (KATA_KUNCI_OFF_TOPIC_EKSPLISIT.some((k) => t.includes(k))) return true

  if (deteksiSinyalKasusWaris(t, riwayat)) return false

  // Sapaan murni (halo, assalamualaikum, selamat pagi) biarkan dijawab Q&A ramah
  if (/^(ass?alam\w*|halo|hai|hi|selamat\s+(pagi|siang|sore|malam)|terima\s*kasih|makasih)[!.,?\s]*$/i.test(t)) {
    return false
  }

  return true
}

export function deteksiPertanyaanEdukasi(teks) {
  const t = String(teks || '').toLowerCase().trim()
  if (!t) return false

  // Sinyal kuat bahwa pengguna sedang bertanya konsep / definisi / dalil secara eksplisit
  const tanyaKonsepEksplisit = [
    'apa itu',
    'pengertian',
    'definisi',
    'apa yang dimaksud',
    'maksud dari',
    'perbedaan',
    'apa arti',
    'apa maksud',
    'bagaimana hukum',
    'bagaimana bagian',
    'bagaimana pembagian',
    'berapa bagian',
    'apa yang harus diselesaikan',
    'sebelum harta warisan',
    'apakah boleh',
    'rukun waris',
    'syarat waris',
    'kewajiban sebelum',
    'hikmah pembagian',
  ]
  const sinyalCeritaKasus = [
    'meninggal',
    'wafat',
    'almarhum',
    'almarhumah',
    'meninggalkan',
    'harta bersih',
    'hitung waris',
    'hitungkan',
    'simulasi',
    'bagi waris',
    'dapet berapa',
    'dapat berapa',
    'bagiannya berapa',
    'juta',
    'miliar',
    'milyar',
    'rp ',
    'rp.',
  ]
  const istilahFikih = [
    'faraid',
    'faraidh',
    'anak angkat',
    'dzawil furudh',
    'ashabul furudh',
    'ashabah',
    'hijab',
    'mahjub',
    'aul',
    'radd',
    'gharrawain',
    'musytarakah',
    'munasakhat',
    'kalalah',
    'dzawil arham',
    'zawil arham',
    'baitul mal',
    'wasiat',
  ]
  const kataTanyaUmum = ['jelaskan', 'beda', 'mengapa', 'kenapa', 'bagaimana hukum', 'apakah boleh']

  const adaTanyaKonsep = tanyaKonsepEksplisit.some((k) => t.includes(k))
  const adaCeritaKasus = sinyalCeritaKasus.some((k) => t.includes(k)) || POLA_NOMINAL_RUPIAH.test(t)
  const adaIstilahFikih = istilahFikih.some((k) => t.includes(k))
  const adaKataTanyaUmum = kataTanyaUmum.some((k) => t.includes(k))

  // Jika ada pertanyaan konsep eksplisit tanpa cerita pewaris/nominal (atau prefill "jelaskan rukun dan hikmah")
  if (adaTanyaKonsep && !adaCeritaKasus) return true
  if (t.includes('rukun dan hikmah') || (t.includes('jelaskan') && t.includes('hasil perhitungan'))) return true

  // Jika pengguna menceritakan kasus nyata (meninggal/wafat/nominal harta), utamakan ekstraksi & kalkulasi Faraid
  // meskipun cerita menyebut "anak angkat", "hijab", "aul", atau "radd".
  if (adaCeritaKasus) return false

  // Tanpa sinyal kasus nyata, istilah fikih atau kata tanya edukasi diarahkan ke Q&A
  return adaIstilahFikih || adaKataTanyaUmum
}

const BATAS_MAKS_NOMINAL_FORM = 1e15
const BATAS_MAKS_AHLI_WARIS_KHUSUS = {
  suami: 1,
  istri: 4,
  ayah: 1,
  ibu: 1,
  kakek: 1,
  nenek: 1,
  ibu_kakek: 1,
  pria_wanita_yang_memerdekakan_budak: 0,
}

export function deteksiJenisKelaminPewaris(teks = '', riwayat = [], ahliWaris = {}) {
  if (angka(ahliWaris?.istri) > 0 && angka(ahliWaris?.suami) === 0) return 'laki_laki'
  if (angka(ahliWaris?.suami) > 0 && angka(ahliWaris?.istri) === 0) return 'perempuan'

  const daftarTeksUser = [
    String(teks || ''),
    ...(Array.isArray(riwayat) ? riwayat : [])
      .filter((r) => r?.peran === 'user' || r?.role === 'user')
      .map((r) => String(r?.teks || ''))
      .reverse(),
  ]

  const polaLakiEksplisit =
    /\b(?:ayah|bapak|papa|abi|suami|kakek|paman|om)\b(?:\s+\w+){0,4}\s+(?:meninggal|wafat|berpulang)\b|\b(?:meninggalnya|wafatnya|peninggalan|harta)\s+(?:ayah|bapak|papa|abi|suami|kakek|almarhum(?!ah))\b/i
  const polaPerempuanEksplisit =
    /\b(?:ibu|mama|umi|bunda|istri|nenek|bibi|tante)\b(?:\s+\w+){0,4}\s+(?:meninggal|wafat|berpulang)\b|\b(?:meninggalnya|wafatnya|peninggalan|harta)\s+(?:ibu|mama|umi|bunda|istri|nenek|almarhumah)\b/i

  for (const kalimat of daftarTeksUser) {
    const cocokLaki = polaLakiEksplisit.test(kalimat)
    const cocokPerempuan = polaPerempuanEksplisit.test(kalimat)
    if (cocokLaki && !cocokPerempuan) return 'laki_laki'
    if (cocokPerempuan && !cocokLaki) return 'perempuan'
  }

  for (const kalimat of daftarTeksUser) {
    const adaAlmarhum = /\balmarhum(?!ah)\b/i.test(kalimat)
    const adaAlmarhumah = /\balmarhumah\b/i.test(kalimat)
    if (adaAlmarhum && !adaAlmarhumah) return 'laki_laki'
    if (adaAlmarhumah && !adaAlmarhum) return 'perempuan'
  }

  return 'tidak_diketahui'
}

function parseNominalKetat(nilai, namaField) {
  if (nilai === undefined || nilai === null || nilai === '') return { ok: true, nilai: 0 }
  if (typeof nilai === 'number') {
    if (!Number.isFinite(nilai) || nilai < 0 || nilai > BATAS_MAKS_NOMINAL_FORM) {
      return { ok: false, error: `Nilai ${namaField} tidak valid.` }
    }
    return { ok: true, nilai: Math.round(nilai) }
  }
  if (typeof nilai === 'string') {
    const bersih = nilai.trim()
    if (!bersih) return { ok: true, nilai: 0 }
    if (bersih.startsWith('-')) return { ok: false, error: `Nilai ${namaField} tidak boleh negatif.` }
    const parsed = parseAngkaBersih(bersih)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > BATAS_MAKS_NOMINAL_FORM) {
      return { ok: false, error: `Nilai ${namaField} tidak valid.` }
    }
    return { ok: true, nilai: Math.round(parsed) }
  }
  return { ok: false, error: `Format ${namaField} tidak valid.` }
}

// Validasi ketat data formulir pelengkap dari frontend di sisi backend.
// Tidak pernah mempercayai hasil/nominal pembagian yang dikirim klien.
export function validasiDataFormulir(mentah, teks = '', riwayat = []) {
  if (!mentah || typeof mentah !== 'object' || Array.isArray(mentah)) {
    return { ok: false, status: 400, code: 'INVALID_FORM_DATA', error: 'Format data formulir waris tidak valid.' }
  }

  const awMentah = mentah.ahli_waris
  if (!awMentah || typeof awMentah !== 'object' || Array.isArray(awMentah)) {
    return { ok: false, status: 400, code: 'INVALID_FORM_DATA', error: 'Data ahli waris wajib berbentuk objek.' }
  }

  const ahliWaris = {}
  for (const { key } of AHLI_WARIS_FIELDS) {
    const nilaiMentah = awMentah[key]
    if (nilaiMentah === undefined || nilaiMentah === null || nilaiMentah === '') {
      ahliWaris[key] = 0
      continue
    }
    const n = Number(nilaiMentah)
    const batasMaks = key in BATAS_MAKS_AHLI_WARIS_KHUSUS ? BATAS_MAKS_AHLI_WARIS_KHUSUS[key] : 99
    if (!Number.isInteger(n) || n < 0 || n > batasMaks) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_HEIR_COUNT',
        error: `Jumlah ${labelAhliWaris(key)} tidak valid (harus bilangan bulat 0–${batasMaks}).`,
      }
    }
    ahliWaris[key] = n
  }

  if (ahliWaris.suami > 0 && ahliWaris.istri > 0) {
    return {
      ok: false,
      status: 400,
      code: 'CONFLICTING_SPOUSE',
      error: 'Suami dan istri tidak dapat menjadi ahli waris secara bersamaan untuk satu pewaris.',
    }
  }

  const hartaTotal = parseNominalKetat(mentah.harta_total, 'harta peninggalan')
  if (!hartaTotal.ok) return { ok: false, status: 400, code: 'INVALID_ESTATE_AMOUNT', error: hartaTotal.error }

  const hartaBersama = parseNominalKetat(mentah.harta_bersama, 'harta bersama')
  if (!hartaBersama.ok) return { ok: false, status: 400, code: 'INVALID_ESTATE_AMOUNT', error: hartaBersama.error }

  const biayaJenazah = parseNominalKetat(mentah.biaya_jenazah ?? mentah.biayaJenazah, 'biaya jenazah')
  if (!biayaJenazah.ok) return { ok: false, status: 400, code: 'INVALID_ESTATE_AMOUNT', error: biayaJenazah.error }

  const hutang = parseNominalKetat(mentah.hutang, 'utang')
  if (!hutang.ok) return { ok: false, status: 400, code: 'INVALID_ESTATE_AMOUNT', error: hutang.error }

  const wasiat = parseNominalKetat(mentah.wasiat, 'wasiat')
  if (!wasiat.ok) return { ok: false, status: 400, code: 'INVALID_ESTATE_AMOUNT', error: wasiat.error }

  const genderMentah = String(mentah.jenis_kelamin_pewaris || '').trim()
  const jenisKelaminPewaris =
    genderMentah === 'laki_laki' || genderMentah === 'perempuan'
      ? genderMentah
      : deteksiJenisKelaminPewaris(teks, riwayat, ahliWaris)

  return {
    ok: true,
    data: {
      balas: '',
      diluar_konteks: false,
      minta_simulasi: true,
      data_cukup: true,
      jenis_kelamin_pewaris: jenisKelaminPewaris,
      ahli_waris: ahliWaris,
      sudah_diketahui: {
        pasangan: true,
        anak: true,
        orang_tua: true,
        harta: hartaTotal.nilai > 0,
        hutang: true,
        wasiat: true,
      },
      harta_total: hartaTotal.nilai,
      harta_bersama: hartaBersama.nilai,
      biaya_jenazah: biayaJenazah.nilai,
      hutang: hutang.nilai,
      wasiat: wasiat.nilai,
      ringkasan_kasus: typeof mentah.ringkasan_kasus === 'string' ? mentah.ringkasan_kasus.trim().slice(0, 400) : '',
      asumsi: [],
      tanya_lanjutan: [],
    },
  }
}

function normalisasiEkstraksi(data = {}, teks = '', riwayat = []) {
  const ahliWaris =
    data.ahli_waris && typeof data.ahli_waris === 'object' && !Array.isArray(data.ahli_waris)
      ? data.ahli_waris
      : {}
  const diketahui =
    data.sudah_diketahui && typeof data.sudah_diketahui === 'object' && !Array.isArray(data.sudah_diketahui)
      ? data.sudah_diketahui
      : {}

  const hartaTotal = angka(data.harta_total)
  const hutang = angka(data.hutang)
  const wasiat = angka(data.wasiat)
  const genderMentah = String(data.jenis_kelamin_pewaris || '').trim()
  const jenisKelaminPewaris =
    genderMentah === 'laki_laki' || genderMentah === 'perempuan'
      ? genderMentah
      : deteksiJenisKelaminPewaris(teks, riwayat, ahliWaris)

  const sudahDiketahui = {
    pasangan:
      diketahui.pasangan === true || angka(ahliWaris.istri) > 0 || angka(ahliWaris.suami) > 0,
    anak:
      diketahui.anak === true ||
      angka(ahliWaris.anak_laki_laki) > 0 ||
      angka(ahliWaris.anak_perempuan) > 0,
    orang_tua:
      diketahui.orang_tua === true || angka(ahliWaris.ayah) > 0 || angka(ahliWaris.ibu) > 0,
    harta: diketahui.harta === true || hartaTotal > 0,
    hutang: diketahui.hutang === true || hutang > 0,
    wasiat: diketahui.wasiat === true || wasiat > 0,
  }

  return {
    balas: typeof data.balas === 'string' ? data.balas.trim() : '',
    diluar_konteks: data.diluar_konteks === true || data.diluar_konteks === 'true',
    minta_simulasi: data.minta_simulasi === true || data.minta_simulasi === 'true',
    data_cukup: data.data_cukup === true || data.data_cukup === 'true',
    jenis_kelamin_pewaris: jenisKelaminPewaris,
    ahli_waris: ahliWaris,
    sudah_diketahui: sudahDiketahui,
    harta_total: hartaTotal,
    harta_bersama: angka(data.harta_bersama),
    biaya_jenazah: angka(data.biaya_jenazah ?? data.biayaJenazah),
    hutang,
    wasiat,
    ringkasan_kasus: typeof data.ringkasan_kasus === 'string' ? data.ringkasan_kasus.trim() : '',
    asumsi: daftarTeks(data.asumsi, 10),
    tanya_lanjutan: daftarTeks(data.tanya_lanjutan, 3),
  }
}

function adaAhliWaris(ahliWaris = {}) {
  return Object.values(ahliWaris).some((nilai) => angka(nilai) > 0)
}

// Tirkah = harta bersih siap dibagi (kontrak tunggal bersama Kalkulator via lib/tirkah.js):
// pisahkan harta bersama, kurangi biaya jenazah & hutang, lalu batasi wasiat maksimal 1/3.
export function hitungTirkah(data = {}) {
  const hasil = hitungTirkahBersih(data)
  return {
    total: hasil.total,
    catatan: hasil.catatan,
  }
}

function petakanHasil(hasilHitung, data, tirkah, catatanTirkah = []) {
  const bagian = (hasilHitung.penerima_waris ?? []).map((penerima) => {
    const jumlah = Math.max(1, Math.floor(angka(penerima.jumlah_orang)) || 1)
    const porsiHukum = String(penerima.bagian_hukum_waris ?? '').trim()
    const porsiHitung = String(penerima.bagian_terhitung ?? '').trim()
    const porsi = [...new Set([porsiHitung, porsiHukum].filter(Boolean))].join(' · ')
    const dana = Math.max(0, angka(penerima.dana_didapat))

    return {
      nama: `${labelAhliWaris(penerima.nama)}${jumlah > 1 ? ` (${jumlah} orang)` : ''}`,
      porsi: porsi || 'Sesuai ketentuan faraid',
      nominal: rupiah(dana),
    }
  })

  const catatan = [`Tirkah bersih: ${rupiah(tirkah)}.`]
  const catatanKhususMesin = Array.isArray(hasilHitung.catatan_khusus) ? hasilHitung.catatan_khusus : []
  const daftarTerhalang = Array.isArray(hasilHitung.ahli_waris_terhalang)
    ? hasilHitung.ahli_waris_terhalang
    : []
  if (daftarTerhalang.length) {
    const ringkasTerhalang = daftarTerhalang
      .map((t) => `${labelAhliWaris(t.nama)} (${t.alasan})`)
      .join('; ')
    catatan.push(`Ahli waris terhalang (mahjub): ${ringkasTerhalang}.`)
  }
  for (const item of [...catatanKhususMesin, ...(data.asumsi ?? []), ...catatanTirkah]) {
    if (item && !catatan.includes(item)) catatan.push(item)
  }

  return {
    judul: 'Simulasi Pembagian Waris',
    bagian,
    catatan: catatan.join(' '),
  }
}

function responsDiluarKonteks(balasKustom = '') {
  return {
    balas: balasKustom || PESAN_DILUAR_KONTEKS_DEFAULT,
    tanya_lanjutan: [],
    data_saat_ini: null,
    tampilkan_formulir: false,
    hasil: null,
    sumber: null,
    disclaimer: null,
    selesai: false,
    dipakaiMock: false,
    mode: 'out_of_scope',
  }
}

function susunPertanyaanKekurangan(data) {
  const diketahui = data?.sudah_diketahui || {}
  const pertanyaan = []
  if (!diketahui.pasangan) pertanyaan.push('Apakah pasangan pewaris (istri/suami) masih hidup?')
  if (!diketahui.anak) pertanyaan.push('Apakah pewaris memiliki anak laki-laki atau anak perempuan?')
  if (!diketahui.orang_tua) pertanyaan.push('Apakah ayah atau ibu kandung pewaris masih hidup?')
  if (!diketahui.harta) pertanyaan.push('Berapa perkiraan total harta bersih setelah hutang dan wasiat?')
  return pertanyaan.slice(0, 3)
}

function responsBelumCukup(data, { tampilkanFormulir = false } = {}) {
  const pertanyaanTersisa = data.tanya_lanjutan?.length
    ? data.tanya_lanjutan
    : susunPertanyaanKekurangan(data)

  return {
    balas:
      data.balas ||
      (tampilkanFormulir
        ? 'Agar perhitungan waris akurat, silakan lengkapi informasi anggota keluarga, utang, dan wasiat pada formulir di bawah ini.'
        : 'Terima kasih sudah bercerita. Untuk membantu lebih lanjut, boleh dilengkapi beberapa informasi yang belum disebut?'),
    tanya_lanjutan: tampilkanFormulir ? [] : pertanyaanTersisa,
    data_saat_ini: {
      jenis_kelamin_pewaris: data.jenis_kelamin_pewaris || 'tidak_diketahui',
      ahli_waris: data.ahli_waris || {},
      sudah_diketahui: data.sudah_diketahui || {
        pasangan: false,
        anak: false,
        orang_tua: false,
        harta: false,
        hutang: false,
        wasiat: false,
      },
      harta_total: data.harta_total || 0,
      harta_bersama: data.harta_bersama || 0,
      biaya_jenazah: data.biaya_jenazah || 0,
      hutang: data.hutang || 0,
      wasiat: data.wasiat || 0,
    },
    tampilkan_formulir: Boolean(tampilkanFormulir),
    hasil: null,
    sumber: SUMBER_DEFAULT,
    disclaimer: DISCLAIMER_DEFAULT,
    selesai: false,
    dipakaiMock: false,
    mode: tampilkanFormulir ? 'simulasi_form' : 'klarifikasi',
  }
}

function responsMockFaraid(error) {
  const diagnostik = !apakahModeProduksiLlm() && error ? sanitasiTeksLogLlm(error) : ''
  return {
    balas:
      'Data keluarga sudah saya catat. Namun mesin hitung faraid gagal memproses kombinasi ahli waris ini, ' +
      'jadi saya belum bisa menampilkan angka pembagian yang bisa dipertanggungjawabkan. ' +
      'Coba periksa kembali susunan ahli waris, atau konsultasikan kasus ini kepada ahli faraid.',
    tanya_lanjutan: [],
    hasil: null,
    sumber: SUMBER_DEFAULT,
    disclaimer: DISCLAIMER_DEFAULT,
    selesai: false,
    dipakaiMock: true,
    mode: 'mock',
    alasanMock: 'mesin-hitung',
    ...(diagnostik ? { catatanServer: diagnostik } : {}),
  }
}

function validasiDanBersihkanRiwayat(riwayat) {
  if (riwayat === undefined || riwayat === null) return { ok: true, daftar: [] }
  if (!Array.isArray(riwayat)) {
    return { ok: false, status: 400, code: 'INVALID_HISTORY', error: 'Format riwayat percakapan tidak valid.' }
  }
  if (riwayat.length > MAKS_ITEM_RIWAYAT_DITERIMA) {
    return {
      ok: false,
      status: 400,
      code: 'HISTORY_TOO_LONG',
      error: `Jumlah riwayat percakapan melebihi batas maksimal (${MAKS_ITEM_RIWAYAT_DITERIMA} pesan).`,
    }
  }

  const hasil = []
  for (const item of riwayat) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_HISTORY_ITEM',
        error: 'Struktur item riwayat percakapan tidak valid.',
      }
    }
    const peranMentah = String(item.peran ?? item.role ?? '').trim().toLowerCase()
    if (!PERAN_RIWAYAT_VALID.has(peranMentah)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_HISTORY_ITEM',
        error: 'Peran pesan dalam riwayat percakapan tidak valid.',
      }
    }
    if (typeof item.teks !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_HISTORY_ITEM',
        error: 'Teks pesan dalam riwayat percakapan wajib berupa string.',
      }
    }
    if (item.teks.length > MAKS_PANJANG_TEKS_RIWAYAT_INPUT) {
      return {
        ok: false,
        status: 400,
        code: 'HISTORY_ITEM_TOO_LONG',
        error: 'Salah satu pesan dalam riwayat terlalu panjang.',
      }
    }
    const teksBersih = item.teks.trim()
    if (!teksBersih) continue
    hasil.push({
      peran: peranMentah === 'user' ? 'user' : 'bot',
      teks: teksBersih.slice(0, MAKS_PANJANG_TEKS_RIWAYAT_LLM),
      selesai: item.selesai === true,
      hasil: Boolean(item.hasil),
    })
  }

  return { ok: true, daftar: hasil.slice(-MAKS_ITEM_RIWAYAT_LLM) }
}

function narasiFallback(hasil, data, tirkah, catatanTirkah = []) {
  const rincian = hasil.bagian.map((b) => `• ${b.nama}: ${b.porsi} — ${b.nominal}`).join('\n')
  const asumsi = [...(data.asumsi ?? []), ...catatanTirkah].filter(Boolean)

  return [
    'Perhitungan faraid untuk kasus ini sudah selesai.',
    '',
    rincian,
    '',
    `Tirkah bersih: ${rupiah(tirkah)}.`,
    ...(asumsi.length ? [`Catatan: ${asumsi.join(' ')}`] : []),
    '',
    'Ini simulasi edukatif, bukan fatwa atau putusan hukum.',
  ].join('\n')
}

function mulaiResponsSse(res) {
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  if (typeof res.flushHeaders === 'function') res.flushHeaders()
}

function kirimEventSse(res, namaEvent, payload) {
  if (res.writableEnded) return false
  res.write(`event: ${namaEvent}\ndata: ${JSON.stringify(payload)}\n\n`)
  return true
}

export function buatHandlerChat(deps = {}) {
  const hitungFaraidFn = deps.hitungFaraid || hitungFaraid
  const ekstrakDataFn = deps.ekstrakData || ekstrakData
  const jawabQnAFn = deps.jawabQnA || jawabQnA
  const jawabQnAStreamFn = deps.jawabQnAStream || jawabQnAStream
  const jelaskanHasilFn = deps.jelaskanHasil || jelaskanHasil
  const jelaskanHasilStreamFn = deps.jelaskanHasilStream || jelaskanHasilStream
  const queryFn = deps.queryFn || tanya
  const rateLimitFn = deps.cekRateLimit || cekRateLimit
  const ambilPenggunaOpsional = deps.penggunaDariPermintaan || penggunaDariPermintaan
  const batasTotalKonfig = Number(deps.batasTotalMs)

  return async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Gunakan POST' })

    const bodyMentah = req.body ?? {}
    if (!bodyMentah || typeof bodyMentah !== 'object' || Array.isArray(bodyMentah)) {
      return res.status(400).json({ code: 'INVALID_REQUEST', error: 'Format body permintaan tidak valid.' })
    }

    // Batas ukuran payload request (F6-H01)
    let ukuranByte = 0
    try {
      ukuranByte = Buffer.byteLength(JSON.stringify(bodyMentah), 'utf8')
    } catch {
      return res.status(400).json({ code: 'INVALID_REQUEST', error: 'Body permintaan tidak dapat diproses.' })
    }
    if (ukuranByte > MAKS_UKURAN_BODY_CHAT_BYTE) {
      return res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Ukuran permintaan konsultasi melebihi batas maksimal (32 KB).',
      })
    }

    // Rate limiting atomik berbasis database PostgreSQL (F6-H01 — tanpa in-memory fallback di produksi)
    const ip = ipDariPermintaan(req)
    try {
      const limitIp = await rateLimitFn(
        `chat:ip:${ip}`,
        { maks: 20, jendelaDetik: 900, langsungTambah: true },
        queryFn,
      )
      if (!limitIp.boleh) {
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak permintaan konsultasi. Silakan tunggu beberapa saat sebelum mencoba lagi.',
          retryAfterSeconds: limitIp.retryAfterSeconds,
        })
      }

      const pengguna = ambilPenggunaOpsional(req)
      if (pengguna?.id) {
        const limitUser = await rateLimitFn(
          `chat:user:${pengguna.id}`,
          { maks: 30, jendelaDetik: 900, langsungTambah: true },
          queryFn,
        )
        if (!limitUser.boleh) {
          return res.status(429).json({
            code: 'RATE_LIMITED',
            error: 'Batas permintaan konsultasi akun sementara tercapai. Silakan tunggu beberapa saat.',
            retryAfterSeconds: limitUser.retryAfterSeconds,
          })
        }
      }
    } catch (err) {
      if (err instanceof RateLimitUnavailableError || err?.code === 'RATE_LIMIT_UNAVAILABLE') {
        return res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error:
            err.message ||
            'Layanan pembatasan permintaan sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.',
        })
      }
      console.error('[Chat RateLimit Error]', { code: err?.code || 'UNKNOWN' })
      return res.status(503).json({
        code: 'RATE_LIMIT_UNAVAILABLE',
        error: 'Layanan pembatasan permintaan sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.',
      })
    }

    const { pesan = '', riwayat } = bodyMentah
    if (typeof pesan !== 'string') {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Pesan konsultasi harus berupa teks.' })
    }
    const teksPesan = pesan.trim()
    if (!teksPesan) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'pesan kosong' })
    if (teksPesan.length > MAKS_PANJANG_PESAN_CHAT) {
      return res.status(400).json({
        code: 'MESSAGE_TOO_LONG',
        error: `Pesan konsultasi terlalu panjang (maksimal ${MAKS_PANJANG_PESAN_CHAT} karakter).`,
      })
    }

    const cekRiwayat = validasiDanBersihkanRiwayat(riwayat)
    if (!cekRiwayat.ok) {
      return res.status(cekRiwayat.status).json({ code: cekRiwayat.code, error: cekRiwayat.error })
    }
    const riwayatAman = cekRiwayat.daftar

    // Jika klien mengirim data_formulir terstruktur dari formulir pelengkap inline,
    // validasi secara ketat di backend SEBELUM memulai SSE atau perhitungan.
    let dataDariFormulir = null
    if (bodyMentah.data_formulir !== undefined && bodyMentah.data_formulir !== null) {
      const cekForm = validasiDataFormulir(bodyMentah.data_formulir, teksPesan, riwayatAman)
      if (!cekForm.ok) {
        return res.status(cekForm.status).json({ code: cekForm.code, error: cekForm.error })
      }
      dataDariFormulir = cekForm.data
    }

    // Pagu deadline tunggal seluruh alur hybrid AI <= 50 detik (F6-M05)
    const batasEnv = Number(process.env.CHAT_TOTAL_TIMEOUT_MS)
    const batasTotalMs = Math.min(
      Number.isFinite(batasTotalKonfig) && batasTotalKonfig > 0
        ? batasTotalKonfig
        : Number.isFinite(batasEnv) && batasEnv > 0
          ? batasEnv
          : BATAS_DEADLINE_CHAT_MS,
      50_000,
    )
    const tenggat = Date.now() + batasTotalMs
    const sisaWaktu = () => Math.max(0, tenggat - Date.now())

    // Aktifkan SSE streaming nyata hanya bila klien meminta stream dan runtime menyediakan res.write/res.end.
    const acceptHeader = String(req.headers?.accept || req.headers?.Accept || '').toLowerCase()
    const mintaStream =
      (bodyMentah?.stream === true || acceptHeader.includes('text/event-stream')) &&
      typeof res.write === 'function' &&
      typeof res.end === 'function'

    const kendaliKlien = new AbortController()
    const padaPutus = () => {
      if (!res.writableEnded) kendaliKlien.abort()
    }
    if (mintaStream && typeof res.on === 'function') {
      res.on('close', padaPutus)
    }

    let sseAktif = false
    const selesaiKirim = (payload, streamed = false) => {
      if (sseAktif) {
        if (!kendaliKlien.signal.aborted && !res.writableEnded) {
          kirimEventSse(res, 'done', { ...payload, streamed })
        }
        if (!res.writableEnded) res.end()
        return
      }
      return res.status(200).json(payload)
    }

    try {
      if (mintaStream) {
        mulaiResponsSse(res)
        sseAktif = true
      }

      let data
      if (dataDariFormulir) {
        data = dataDariFormulir
        console.log(`[Chat] Menggunakan data formulir tervalidasi (stream: ${sseAktif})`)
      } else {
        // 0. Deteksi Intent: Off-topic vs Q&A Fikih vs Kasus/Simulasi Waris
        // Default aman: pertanyaan di luar konteks & pertanyaan edukasi TIDAK pernah memicu formulir ahli waris.
        const isDiluarKonteks = deteksiDiluarKonteksWaris(teksPesan, riwayatAman)
        if (isDiluarKonteks) {
          console.log(`[Chat] Pesan terdeteksi di luar konteks waris (stream: ${sseAktif})`)
          return selesaiKirim(responsDiluarKonteks(), false)
        }

        const isEdukasi = deteksiPertanyaanEdukasi(teksPesan)
        const adaSinyalKasus = deteksiSinyalKasusWaris(teksPesan, riwayatAman)
        const mintaSimulasiEksplisit = deteksiPermintaanSimulasi(teksPesan)
        const ubahSkenario = deteksiUbahSkenarioWaris(teksPesan, riwayatAman)
        const isSelesai = Boolean(
          bodyMentah?.selesai === true ||
          bodyMentah?.sesi_selesai === true ||
          riwayatAman.some((r) => r?.selesai === true || r?.hasil) ||
          riwayatAman.some(
            (r) =>
              r?.peran === 'bot' &&
              (r?.teks?.includes('Simulasi Pembagian Waris') ||
                r?.teks?.includes('Perhitungan faraid') ||
                r?.teks?.includes('Tirkah bersih')),
          ),
        )

        // Masuk ke Q&A percakapan jika:
        // - pertanyaan edukasi eksplisit, ATAU
        // - tidak ada sinyal kasus/simulasi waris sama sekali, ATAU
        // - sesi sudah selesai dan user tidak sedang meminta simulasi/kasus baru maupun mengubah skenario ahli waris/harta.
        if (isEdukasi || !adaSinyalKasus || (isSelesai && !mintaSimulasiEksplisit && !ubahSkenario)) {
          console.log(
            `[Chat] Menjalankan alur Q&A fikih (isEdukasi: ${isEdukasi}, isSelesai: ${isSelesai}, stream: ${sseAktif})`,
          )

          if (sseAktif) {
            kirimEventSse(res, 'status', {
              tahap: 'menjawab',
              pesan: 'Menyusun penjelasan hukum waris...',
            })

            let terkirimDelta = 0
            const qna = await jawabQnAStreamFn(teksPesan, riwayatAman, {
              paguTotalMs: sisaWaktu(),
              signal: kendaliKlien.signal,
              onDelta(potongan) {
                if (!potongan || kendaliKlien.signal.aborted) return
                terkirimDelta += 1
                kirimEventSse(res, 'delta', { teks: potongan })
              },
            })

            if (kendaliKlien.signal.aborted || qna?.aborted) {
              if (!res.writableEnded) res.end()
              return
            }

            if (!qna.ok) {
              console.error('[Chat] Q&A Stream LLM gagal:', qna.code, sanitasiTeksLogLlm(qna.error))
              if (qna.partial || terkirimDelta > 0) {
                kirimEventSse(res, 'error', {
                  code: qna.code || 'STREAM_INTERRUPTED',
                  error: 'Aliran jawaban terputus sebelum selesai. Silakan coba kirim ulang.',
                  partial: true,
                })
                if (!res.writableEnded) res.end()
                return
              }
              return selesaiKirim(mockQnAResponse(teksPesan, qna.code || 'LLM_UNAVAILABLE'), false)
            }

            let dataQna = qna.data || {}
            let penyediaQna = qna.provider
            let dipakaiStream = terkirimDelta > 0

            if (qna.terpotong && sisaWaktu() >= 4_000 && !kendaliKlien.signal.aborted) {
              console.warn('[Chat] Stream Q&A terpotong sebelum selesai; melengkapi jawaban via jalur non-stream')
              const qnaPenuh = await jawabQnAFn(teksPesan, riwayatAman, {
                paguTotalMs: sisaWaktu(),
                signal: kendaliKlien.signal,
              })
              if (qnaPenuh?.ok && qnaPenuh.data?.balas) {
                dataQna = qnaPenuh.data
                penyediaQna = qnaPenuh.provider || penyediaQna
                dipakaiStream = false
              }
            }

            const offTopic = dataQna.off_topic === true
            return selesaiKirim(
              {
                balas: dataQna.balas || (offTopic ? PESAN_DILUAR_KONTEKS_DEFAULT : 'Berikut penjelasan terkait pertanyaan Anda.'),
                tanya_lanjutan: offTopic ? [] : daftarTeks(dataQna.tanya_lanjutan, 3),
                tampilkan_formulir: false,
                hasil: null,
                sumber: offTopic ? null : dataQna.sumber || SUMBER_DEFAULT,
                disclaimer: offTopic ? null : dataQna.disclaimer || DISCLAIMER_DEFAULT,
                selesai: offTopic ? false : isSelesai,
                dipakaiMock: false,
                mode: offTopic ? 'out_of_scope' : 'qna',
                penyedia: penyediaQna,
              },
              dipakaiStream,
            )
          }

          const qna = await jawabQnAFn(teksPesan, riwayatAman, { paguTotalMs: sisaWaktu() })
          if (!qna.ok) {
            console.error('[Chat] Q&A LLM gagal:', qna.code, sanitasiTeksLogLlm(qna.error))
            return res.status(200).json(mockQnAResponse(teksPesan, qna.code || 'LLM_UNAVAILABLE'))
          }

          const dataQna = qna.data || {}
          const offTopic = dataQna.off_topic === true
          return res.status(200).json({
            balas: dataQna.balas || (offTopic ? PESAN_DILUAR_KONTEKS_DEFAULT : 'Berikut penjelasan fikih terkait pertanyaan Anda.'),
            tanya_lanjutan: offTopic ? [] : daftarTeks(dataQna.tanya_lanjutan, 3),
            tampilkan_formulir: false,
            hasil: null,
            sumber: offTopic ? null : dataQna.sumber || SUMBER_DEFAULT,
            disclaimer: offTopic ? null : dataQna.disclaimer || DISCLAIMER_DEFAULT,
            selesai: offTopic ? false : isSelesai,
            dipakaiMock: false,
            mode: offTopic ? 'out_of_scope' : 'qna',
            penyedia: qna.provider,
          })
        }

        // 1. Ekstraksi fakta oleh LLM (maks 25s dari pagu 48s). Tidak ada perhitungan faraid di sini.
        if (sseAktif) {
          kirimEventSse(res, 'status', {
            tahap: 'ekstraksi',
            pesan: 'Memahami data keluarga dan harta...',
          })
        }

        const ekstraksi = await ekstrakDataFn(teksPesan, riwayatAman, {
          paguTotalMs: Math.min(BATAS_EKSTRAKSI_MS, sisaWaktu()),
          signal: sseAktif ? kendaliKlien.signal : undefined,
        })
        if (sseAktif && (kendaliKlien.signal.aborted || ekstraksi?.aborted)) {
          if (!res.writableEnded) res.end()
          return
        }
        if (!ekstraksi.ok) {
          console.error('[Chat] Ekstraksi LLM gagal:', ekstraksi.code, sanitasiTeksLogLlm(ekstraksi.error))
          return selesaiKirim(mockResponse(teksPesan, ekstraksi.code || 'LLM_UNAVAILABLE'), false)
        }

        data = normalisasiEkstraksi(ekstraksi.data, teksPesan, riwayatAman)
        // Terlihat di log server: penyedia mana yang menjawab (tanpa kunci API).
        console.log(`[Chat] ekstraksi via ${ekstraksi.provider} (${ekstraksi.model})`)

        // Pertahanan lapis kedua: bila LLM menilai pesan di luar konteks waris, tolak sopan tanpa formulir.
        if (data.diluar_konteks) {
          return selesaiKirim(responsDiluarKonteks(data.balas), false)
        }
      }

      // Pada kasus waris yang datanya belum lengkap, tampilkan formulir pelengkap data
      // secara otomatis tepat di bawah jawaban AI (bukan kartu "Pertanyaan Terkait").
      const tampilkanFormulir = true

      if (!data.data_cukup) {
        return selesaiKirim(responsBelumCukup(data, { tampilkanFormulir }), false)
      }

      if (!adaAhliWaris(data.ahli_waris)) {
        return selesaiKirim(
          responsBelumCukup(
            {
              ...data,
              balas:
                data.balas ||
                'Minimal satu ahli waris yang masih hidup perlu dicantumkan agar pembagian waris dapat dihitung. Silakan lengkapi data ahli waris pada formulir di bawah ini.',
              tanya_lanjutan: [],
            },
            { tampilkanFormulir },
          ),
          false,
        )
      }

      // Validasi kontradiksi ahli waris: suami & istri tidak bisa ada bersamaan pada 1 pewaris (BUG-14)
      if (angka(data.ahli_waris?.suami) > 0 && angka(data.ahli_waris?.istri) > 0) {
        return selesaiKirim(
          responsBelumCukup(
            {
              ...data,
              balas:
                'Terdapat ketidaksesuaian data: suami dan istri tidak dapat menjadi ahli waris secara bersamaan untuk satu pewaris. Mohon klarifikasi apakah pewaris yang wafat adalah laki-laki (meninggalkan istri) atau perempuan (meninggalkan suami).',
              tanya_lanjutan: [
                'Apakah pewaris yang wafat laki-laki (meninggalkan istri) atau perempuan (meninggalkan suami)?',
              ],
            },
            { tampilkanFormulir: false },
          ),
          false,
        )
      }

      const tirkah = hitungTirkah(data)
      if (tirkah.total <= 0) {
        const hartaDiketahui = angka(data.harta_total) > 0
        return selesaiKirim(
          responsBelumCukup(
            {
              ...data,
              balas: hartaDiketahui
                ? 'Setelah dikurangi kewajiban (biaya jenazah, utang, atau pemisahan harta bersama), tidak ada harta bersih yang tersisa untuk dibagi. Mohon periksa kembali nominal harta dan utang pada formulir di bawah ini.'
                : data.balas ||
                  'Nominal harta peninggalan belum tersedia. Silakan lengkapi nominal harta pada formulir di bawah ini agar pembagian waris dapat dihitung.',
              tanya_lanjutan: [],
            },
            { tampilkanFormulir },
          ),
          false,
        )
      }

      // 2. Kalkulasi deterministik oleh mesin Faraid terpadu (lib/faraidhLokal.js).
      if (sseAktif) {
        kirimEventSse(res, 'status', {
          tahap: 'menghitung',
          pesan: 'Menghitung pembagian waris sesuai aturan faraid...',
        })
      }

      const hitung = await hitungFaraidFn({
        ahli_waris: data.ahli_waris,
        total_harta: tirkah.total,
      })

      if (!hitung.ok) {
        console.error('[Chat] Mesin hitung Faraid gagal:', hitung.code, sanitasiTeksLogLlm(hitung.error))
        return selesaiKirim(responsMockFaraid(hitung.code || 'FARAID_ERROR'), false)
      }

      const hasil = petakanHasil(hitung.data, data, tirkah.total, tirkah.catatan)

      // Kirim hasil hitung deterministik lebih dulu saat SSE aktif agar rincian angka tampil langsung.
      if (sseAktif) {
        kirimEventSse(res, 'hasil', { hasil })
      }

      // 3. LLM hanya menyusun narasi dalil dari hasil hitung jika sisa waktu >= 3s. Angka tidak diubah.
      const sisaPenjelasan = sisaWaktu()
      let penjelasan
      let terkirimDelta = 0

      if (sisaPenjelasan < SISA_MIN_PENJELASAN_MS) {
        penjelasan = { ok: false, code: 'DEADLINE_EXCEEDED', error: 'Sisa deadline tidak mencukupi untuk narasi LLM' }
      } else if (sseAktif) {
        kirimEventSse(res, 'status', {
          tahap: 'menjelaskan',
          pesan: 'Menuliskan penjelasan dan dasar hukum...',
        })
        penjelasan = await jelaskanHasilStreamFn({
          pesan: teksPesan,
          riwayat: riwayatAman,
          data,
          hasilHitung: hitung.data,
          tirkah: tirkah.total,
          catatanTirkah: tirkah.catatan,
          paguTotalMs: Math.min(BATAS_PENJELASAN_MS, sisaPenjelasan),
          signal: kendaliKlien.signal,
          onDelta(potongan) {
            if (!potongan || kendaliKlien.signal.aborted) return
            terkirimDelta += 1
            kirimEventSse(res, 'delta', { teks: potongan })
          },
        })
        if (penjelasan?.ok && penjelasan.terpotong && sisaWaktu() >= 4_000 && !kendaliKlien.signal.aborted) {
          console.warn('[Chat] Stream penjelasan terpotong; melengkapi narasi via jalur non-stream')
          const penjelasanPenuh = await jelaskanHasilFn({
            pesan: teksPesan,
            riwayat: riwayatAman,
            data,
            hasilHitung: hitung.data,
            tirkah: tirkah.total,
            catatanTirkah: tirkah.catatan,
            paguTotalMs: Math.min(BATAS_PENJELASAN_MS, sisaWaktu()),
            signal: kendaliKlien.signal,
          })
          if (penjelasanPenuh?.ok && penjelasanPenuh.data?.balas) {
            penjelasan = penjelasanPenuh
            terkirimDelta = 0
          }
        }
      } else {
        penjelasan = await jelaskanHasilFn({
          pesan: teksPesan,
          riwayat: riwayatAman,
          data,
          hasilHitung: hitung.data,
          tirkah: tirkah.total,
          catatanTirkah: tirkah.catatan,
          paguTotalMs: Math.min(BATAS_PENJELASAN_MS, sisaPenjelasan),
        })
      }

      if (sseAktif && (kendaliKlien.signal.aborted || penjelasan?.aborted)) {
        if (!res.writableEnded) res.end()
        return
      }

      if (!penjelasan.ok) {
        console.error('[Chat] Penjelasan LLM gagal:', penjelasan.code, sanitasiTeksLogLlm(penjelasan.error))
        if (sseAktif && (penjelasan.partial || terkirimDelta > 0)) {
          kirimEventSse(res, 'error', {
            code: penjelasan.code || 'STREAM_INTERRUPTED',
            error:
              'Penjelasan terputus sebelum selesai, namun angka pembagian sudah dihitung. Silakan coba kirim ulang bila perlu penjelasan lengkap.',
            partial: true,
            hasil,
          })
          if (!res.writableEnded) res.end()
          return
        }
      }

      const narasi =
        penjelasan.ok && typeof penjelasan.data.balas === 'string' && penjelasan.data.balas.trim()
          ? penjelasan.data.balas.trim()
          : narasiFallback(hasil, data, tirkah.total, tirkah.catatan)

      if (penjelasan.ok && typeof penjelasan.data.catatan === 'string' && penjelasan.data.catatan.trim()) {
        hasil.catatan = `${hasil.catatan} ${penjelasan.data.catatan.trim()}`.trim()
      }

      const sumber =
        penjelasan.ok &&
        typeof penjelasan.data.sumber === 'string' &&
        penjelasan.data.sumber.trim()
          ? penjelasan.data.sumber.trim()
          : SUMBER_DEFAULT

      const catatanDiagnostikPenjelasan =
        !penjelasan.ok && !apakahModeProduksiLlm() ? sanitasiTeksLogLlm(penjelasan.code || 'LLM_UNAVAILABLE') : ''

      return selesaiKirim(
        {
          balas: narasi,
          tanya_lanjutan: penjelasan.ok ? daftarTeks(penjelasan.data.tanya_lanjutan, 3) : [],
          tampilkan_formulir: false,
          hasil,
          sumber,
          disclaimer: DISCLAIMER_DEFAULT,
          selesai: true,
          dipakaiMock: false,
          mode: 'hybrid',
          penyedia: penjelasan.ok ? penjelasan.provider : null,
          ...(penjelasan.ok
            ? {}
            : {
                penjelasanMock: true,
                ...(catatanDiagnostikPenjelasan ? { catatanServer: catatanDiagnostikPenjelasan } : {}),
              }),
        },
        sseAktif && terkirimDelta > 0,
      )
    } catch (galat) {
      // Catat error tersanitasi di server tanpa mengekspos galat internal ke klien produksi (F6-M02).
      console.error('[Chat] Error tak terduga:', sanitasiTeksLogLlm(galat?.message || galat?.name || 'Error'))
      if (sseAktif) {
        if (!res.writableEnded) {
          kirimEventSse(res, 'error', {
            code: 'INTERNAL',
            error: 'Terjadi gangguan sementara pada layanan. Silakan coba lagi.',
          })
          res.end()
        }
        return
      }
      return res.status(200).json(mockResponse(teksPesan, 'INTERNAL'))
    } finally {
      if (mintaStream) {
        if (typeof res.off === 'function') res.off('close', padaPutus)
        else if (typeof res.removeListener === 'function') res.removeListener('close', padaPutus)
        if (sseAktif && !res.writableEnded) res.end()
      }
    }
  }
}

export default buatHandlerChat()

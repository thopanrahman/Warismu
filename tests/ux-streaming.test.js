// ============================================================================
// SUITE PENGUJIAN REGRESI UX IMPROVEMENT & TRUE AI STREAMING
// ----------------------------------------------------------------------------
// Memverifikasi 5 area perbaikan secara otomatis:
//   UXS-01: Filter metadata stream [[WARISMU_META]] tanpa kebocoran saat chunk terpecah
//   UXS-02: Multi-provider LLM streaming (Gemini SSE x-goog-api-key & fallback OpenRouter stream:true)
//   UXS-03: Endpoint /api/chat SSE (Q&A streaming, Hybrid hasil deterministik + narasi streaming, & fallback JSON)
//   UXS-04: Penanganan stream terputus di tengah jalan (event: error tanpa mencampur provider)
//   UXS-05: Parser SSE frontend src/lib/chatStream.js & segmen bold aman (tanpa v-html)
//   UXS-06: Regresi struktur UI (HasilPerhitungan tanpa grid-cols-4, Kalkulator kosong awal, Panduan Landing Page)
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { buatHandlerChat } from '../api/chat.js'
import { buatFilterStreamTeks, jawabQnAStream, PEMBATAS_META_STREAM } from '../lib/llmRouter.js'
import { bacaStreamChat, pecahSegmenTeks } from '../src/lib/chatStream.js'

const AKAR = process.cwd()

function buatReadableStreamDariChunk(daftarString) {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const teks of daftarString) {
        controller.enqueue(encoder.encode(teks))
      }
      controller.close()
    },
  })
}

function panggilChatSse(handler, { body = {}, headers = {} } = {}) {
  return new Promise((resolve) => {
    const resEmitter = new EventEmitter()
    const resHeaders = {}
    const potonganTulis = []
    let selesai = false
    let statusCode = 200
    let jsonPayload = null

    const res = Object.assign(resEmitter, {
      get statusCode() {
        return statusCode
      },
      set statusCode(v) {
        statusCode = v
      },
      get writableEnded() {
        return selesai
      },
      setHeader(k, v) {
        resHeaders[k.toLowerCase()] = v
      },
      flushHeaders() {},
      status(code) {
        statusCode = code
        return this
      },
      write(chunk) {
        potonganTulis.push(String(chunk))
        return true
      },
      end(chunk) {
        if (chunk) potonganTulis.push(String(chunk))
        selesai = true
        resolve({
          status: statusCode,
          headers: resHeaders,
          chunks: potonganTulis,
          raw: potonganTulis.join(''),
          json: jsonPayload,
        })
      },
      json(data) {
        jsonPayload = data
        selesai = true
        resolve({
          status: statusCode,
          headers: resHeaders,
          chunks: [],
          raw: '',
          json: data,
        })
      },
    })

    handler({ method: 'POST', url: '/api/chat', headers, body, socket: { remoteAddress: '127.0.0.1' } }, res)
  })
}

function parseSseMentah(raw) {
  const daftar = []
  for (const blok of raw.split(/\r?\n\r?\n/)) {
    if (!blok.trim()) continue
    let event = 'message'
    const dataLines = []
    for (const baris of blok.split(/\r?\n/)) {
      if (baris.startsWith('event:')) event = baris.slice(6).trim()
      else if (baris.startsWith('data:')) dataLines.push(baris.slice(5).trimStart())
    }
    if (dataLines.length) {
      daftar.push({ event, data: JSON.parse(dataLines.join('\n')) })
    }
  }
  return daftar
}

// ============================================================================
// UXS-01: Filter pembatas metadata [[WARISMU_META]]
// ============================================================================
test('UXS-01: buatFilterStreamTeks mengalirkan teks bertahap tanpa membocorkan [[WARISMU_META]] walau terpecah per karakter', () => {
  const terkirim = []
  const filter = buatFilterStreamTeks((chunk) => terkirim.push(chunk))
  const penuh = `Anak angkat [catatan] tidak termasuk ahli waris nasab.\nMereka bisa menerima wasiat wajibah.\n\n${PEMBATAS_META_STREAM}\n{"sumber":"KHI Pasal 209","tanya_lanjutan":["Berapa batas wasiat?"]}`

  for (const ch of penuh) {
    filter.dorong(ch)
  }
  const akhir = filter.selesai()

  assert.ok(terkirim.length > 10, 'Teks harus mengalir bertahap dalam banyak potongan')
  assert.equal(terkirim.join('').includes(PEMBATAS_META_STREAM), false, 'Penanda metadata tidak boleh bocor')
  assert.equal(terkirim.join('').includes('KHI Pasal 209'), false, 'JSON metadata tidak boleh bocor ke teks')
  assert.ok(akhir.teks.includes('Anak angkat [catatan] tidak termasuk ahli waris nasab.'))
  assert.equal(akhir.meta.sumber, 'KHI Pasal 209')
  assert.deepEqual(akhir.meta.tanya_lanjutan, ['Berapa batas wasiat?'])
})

// ============================================================================
// UXS-02: Streaming Gemini (header x-goog-api-key) & Fallback OpenRouter stream:true
// ============================================================================
test('UXS-02: jawabQnAStream mengalirkan SSE Gemini dengan x-goog-api-key & fallback OpenRouter stream:true sebelum token pertama', async () => {
  const envBackup = { ...process.env }
  const fetchAsli = globalThis.fetch

  try {
    // 1. Gemini stream sukses multi-chunk
    process.env.LLM_PROVIDER_ORDER = 'gemini'
    process.env.GEMINI_API_KEY = 'AIzaSyUjiStreamGemini1234567890'
    process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite'
    process.env.GEMINI_MODEL_CADANGAN = ''
    delete process.env.GEMINI_API_URL

    let reqGemini = null
    const deltaGemini = []
    globalThis.fetch = async (url, init) => {
      reqGemini = { url: String(url), headers: init.headers }
      const stream = buatReadableStreamDariChunk([
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Harta waris ' }] } }] })}\n\n`,
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'dibagi setelah hutang lunas.' }] } }] })}\n\n`,
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: `\n${PEMBATAS_META_STREAM}\n{"sumber":"QS. An-Nisa: 11","tanya_lanjutan":["Berapa batas wasiat?"]}` }] } }] })}\n\n`,
      ])
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      })
    }

    const rGem = await jawabQnAStream('Apa syarat pembagian waris?', [], {
      onDelta: (t) => deltaGemini.push(t),
    })
    assert.equal(rGem.ok, true)
    assert.equal(rGem.provider, 'gemini')
    assert.ok(reqGemini.url.includes(':streamGenerateContent'))
    assert.ok(reqGemini.url.includes('alt=sse'))
    assert.equal(reqGemini.url.includes('key='), false, 'URL stream Gemini tidak boleh mengandung ?key=')
    assert.equal(reqGemini.headers['x-goog-api-key'], 'AIzaSyUjiStreamGemini1234567890')
    assert.ok(deltaGemini.length >= 2, 'Harus memancarkan minimal 2 chunk delta dari Gemini')
    assert.equal(rGem.data.balas, 'Harta waris dibagi setelah hutang lunas.')
    assert.equal(rGem.data.sumber, 'QS. An-Nisa: 11')
    assert.deepEqual(rGem.data.tanya_lanjutan, ['Berapa batas wasiat?'])

    // 2. Fallback: Gemini 503 -> OpenRouter stream:true
    process.env.LLM_PROVIDER_ORDER = 'gemini,openrouter'
    process.env.OPENROUTER_API_KEY = 'sk-or-v1-uji-stream'
    let bodyOpenRouter = null
    const deltaOr = []
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      if (u.includes('generativelanguage.googleapis.com')) {
        return new Response('Busy', { status: 503 })
      }
      if (u.includes('openrouter.ai')) {
        bodyOpenRouter = JSON.parse(init.body)
        const stream = buatReadableStreamDariChunk([
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'Wasiat maksimal ' } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: '1/3 harta bersih.' } }] })}\n\n`,
          'data: [DONE]\n\n',
        ])
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        })
      }
      throw new Error('URL tak terduga: ' + u)
    }

    const rOr = await jawabQnAStream('Berapa batas wasiat?', [], {
      onDelta: (t) => deltaOr.push(t),
    })
    assert.equal(rOr.ok, true)
    assert.equal(rOr.provider, 'openrouter')
    assert.equal(bodyOpenRouter.stream, true)
    assert.ok(deltaOr.length >= 2)
    assert.equal(rOr.data.balas, 'Wasiat maksimal 1/3 harta bersih.')
  } finally {
    globalThis.fetch = fetchAsli
    for (const k of Object.keys(process.env)) {
      if (!(k in envBackup)) delete process.env[k]
    }
    Object.assign(process.env, envBackup)
  }
})

// ============================================================================
// UXS-03: Endpoint /api/chat SSE (Q&A & Hybrid) + Kompatibilitas JSON
// ============================================================================
test('UXS-03: /api/chat mendukung SSE Q&A multi-delta, SSE Hybrid (hasil deterministik lalu delta narasi), & tetap kompatibel JSON', async () => {
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    jawabQnAStream: async (_pesan, _riwayat, opsi) => {
      opsi.onDelta('Bagian anak laki-laki ')
      opsi.onDelta('dua kali anak perempuan.')
      return {
        ok: true,
        provider: 'gemini',
        data: {
          balas: 'Bagian anak laki-laki dua kali anak perempuan.',
          sumber: 'QS. An-Nisa: 11',
          tanya_lanjutan: ['Bagaimana jika semua anak perempuan?'],
        },
      }
    },
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Siap dihitung.',
        data_cukup: true,
        ahli_waris: { istri: 1, anak_laki_laki: 1, anak_perempuan: 1 },
        harta_total: 240_000_000,
        harta_bersama: 0,
        hutang: 0,
        wasiat: 0,
        asumsi: [],
        tanya_lanjutan: [],
      },
    }),
    jelaskanHasilStream: async ({ onDelta }) => {
      onDelta('Istri menerima 1/8 sebesar Rp 30.000.000. ')
      onDelta('Sisa dibagi 2:1 untuk anak laki-laki dan perempuan.')
      return {
        ok: true,
        provider: 'gemini',
        data: {
          balas: 'Istri menerima 1/8 sebesar Rp 30.000.000. Sisa dibagi 2:1 untuk anak laki-laki dan perempuan.',
          sumber: 'QS. An-Nisa: 11–12',
          catatan: 'Semua angka dari mesin faraid.',
          tanya_lanjutan: [],
        },
      }
    },
    jawabQnA: async () => ({
      ok: true,
      provider: 'gemini',
      data: { balas: 'Respons JSON lama tetap bekerja.' },
    }),
  })

  // 1. SSE Q&A
  const rQna = await panggilChatSse(handler, {
    body: { pesan: 'Apa itu ashabah?', stream: true },
    headers: { accept: 'text/event-stream' },
  })
  assert.equal(rQna.status, 200)
  assert.ok(rQna.headers['content-type'].includes('text/event-stream'))
  const evQna = parseSseMentah(rQna.raw)
  const deltasQna = evQna.filter((e) => e.event === 'delta')
  const doneQna = evQna.find((e) => e.event === 'done')
  assert.equal(deltasQna.length, 2)
  assert.equal(doneQna.data.streamed, true)
  assert.equal(doneQna.data.mode, 'qna')
  assert.equal(doneQna.data.balas, 'Bagian anak laki-laki dua kali anak perempuan.')

  // 2. SSE Hybrid: event hasil deterministik wajib terkirim SEBELUM delta & done
  const rHyb = await panggilChatSse(handler, {
    body: {
      pesan: 'Suami wafat meninggalkan istri, 1 anak laki-laki, 1 anak perempuan, harta 240 juta bersih.',
      stream: true,
    },
    headers: { accept: 'text/event-stream' },
  })
  const evHyb = parseSseMentah(rHyb.raw)
  const idxHasil = evHyb.findIndex((e) => e.event === 'hasil')
  const idxDeltaPertama = evHyb.findIndex((e) => e.event === 'delta')
  const doneHyb = evHyb.find((e) => e.event === 'done')
  assert.ok(idxHasil >= 0 && idxDeltaPertama > idxHasil, 'Event hasil wajib tiba sebelum delta narasi')
  assert.ok(evHyb[idxHasil].data.hasil.bagian.find((b) => b.nama.includes('Istri')).nominal.includes('30.000.000'))
  assert.equal(doneHyb.data.mode, 'hybrid')
  assert.equal(doneHyb.data.streamed, true)

  // 3. Non-stream JSON backward compatibility
  const rJson = await panggilChatSse(handler, {
    body: { pesan: 'Apa itu aul?' },
  })
  assert.equal(rJson.status, 200)
  assert.equal(rJson.json.balas, 'Respons JSON lama tetap bekerja.')
})

// ============================================================================
// UXS-04: Mid-stream interruption emits event: error cleanly
// ============================================================================
test('UXS-04: Stream terputus di tengah mengirim event error tanpa crash', async () => {
  const errAsli = console.error
  console.error = () => {}
  try {
    const handler = buatHandlerChat({
      cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
      jawabQnAStream: async (_pesan, _riwayat, opsi) => {
        opsi.onDelta('Sebagian teks sudah terkirim ')
        return {
          ok: false,
          partial: true,
          code: 'STREAM_INTERRUPTED',
          error: 'Koneksi upstream putus',
        }
      },
    })

    const r = await panggilChatSse(handler, {
      body: { pesan: 'Apa itu hijab dalam waris?', stream: true },
    })
    const events = parseSseMentah(r.raw)
    assert.equal(events.filter((e) => e.event === 'delta').length, 1)
    const evErr = events.find((e) => e.event === 'error')
    assert.ok(evErr, 'Harus memancarkan event error saat stream putus di tengah')
    assert.equal(evErr.data.partial, true)
    assert.equal(evErr.data.code, 'STREAM_INTERRUPTED')
  } finally {
    console.error = errAsli
  }
})

// ============================================================================
// UXS-05: Frontend SSE Reader (src/lib/chatStream.js) & Safe Bold Segments
// ============================================================================
test('UXS-05: bacaStreamChat mengurai SSE terpecah lintas chunk & pecahSegmenTeks aman tanpa HTML', async () => {
  const stream = buatReadableStreamDariChunk([
    'event: status\ndata: {"pesan":"Menyusun..."}\n\nevent: del',
    'ta\ndata: {"teks":"Halo "}\n\nevent: delta\ndata: {"teks":"dunia!"}\n\n',
    'event: done\ndata: {"balas":"Halo dunia!","streamed":true}\n\n',
  ])
  const res = new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })

  const statusList = []
  const deltas = []
  let doneData = null
  const hasil = await bacaStreamChat(res, {
    onStatus: (d) => statusList.push(d.pesan),
    onDelta: (d) => deltas.push(d.teks),
    onDone: (d) => {
      doneData = d
    },
  })

  assert.equal(hasil.selesai, true)
  assert.equal(hasil.jumlahDelta, 2)
  assert.deepEqual(statusList, ['Menyusun...'])
  assert.deepEqual(deltas, ['Halo ', 'dunia!'])
  assert.equal(doneData.balas, 'Halo dunia!')

  const segmen = pecahSegmenTeks('Bagian **Istri** adalah **1/8** <script>alert(1)</script>')
  assert.deepEqual(segmen, [
    { teks: 'Bagian ', tebal: false },
    { teks: 'Istri', tebal: true },
    { teks: ' adalah ', tebal: false },
    { teks: '1/8', tebal: true },
    { teks: ' <script>alert(1)</script>', tebal: false },
  ])
})

// ============================================================================
// UXS-06: Regresi struktur UI (HasilPerhitungan, Kalkulator Kosong Realtime, Beranda & Panduan)
// ============================================================================
test('UXS-06: Struktur HasilPerhitungan bebas tabrakan, Kalkulator awal kosong realtime tanpa contoh, Beranda & Panduan sesuai', () => {
  const hasilSrc = fs.readFileSync(path.join(AKAR, 'src/components/HasilPerhitungan.vue'), 'utf8')
  assert.equal(
    hasilSrc.includes('sm:grid-cols-4'),
    false,
    'HasilPerhitungan tidak boleh memakai sm:grid-cols-4 yang menyebabkan angka Rupiah bertabrakan',
  )
  assert.ok(hasilSrc.includes('data-testid="rincian-kewajiban"'))
  assert.ok(hasilSrc.includes('tabular-nums'))

  const kalkSrc = fs.readFileSync(path.join(AKAR, 'src/components/KalkulatorFaraid.vue'), 'utf8')
  assert.ok(kalkSrc.includes("const genderPewaris = ref('')"), 'Gender pewaris awal harus kosong')
  assert.ok(kalkSrc.includes("const totalHartaKotor = ref('')"), 'Total harta kotor awal harus kosong (tanpa dummy 250jt)')
  assert.ok(kalkSrc.includes("const biayaJenazah = ref('')"), 'Biaya pemakaman awal harus kosong (tanpa dummy 5jt)')
  assert.equal(/ref\(['"]?250000000['"]?\)/.test(kalkSrc), false, 'KalkulatorFaraid tidak boleh mengisi default dummy 250jt')
  assert.equal(kalkSrc.includes('CONTOH_SKENARIO'), false, 'Bagian rekomendasi contoh kasus tidak boleh muncul di KalkulatorFaraid')
  assert.equal(kalkSrc.includes('Baru pertama kali menghitung waris?'), false)
  assert.equal(kalkSrc.includes('sudahDihitung'), false, 'Kalkulator harus berjalan realtime tanpa perlu klik tombol hitung')
  assert.ok(kalkSrc.includes('data-testid="empty-hasil-kalkulator"'))
  assert.ok(kalkSrc.includes('data-testid="validasi-kalkulator"'))

  const heroSrc = fs.readFileSync(path.join(AKAR, 'src/components/HeroSection.vue'), 'utf8')
  const homeSrc = fs.readFileSync(path.join(AKAR, 'src/pages/HomePage.vue'), 'utf8')
  assert.ok(heroSrc.includes('Memahami Waris Islam dengan Tenang, Adil, dan Berdalil.'))
  assert.ok(heroSrc.includes('Buka Kalkulator Faraid'))
  assert.ok(heroSrc.includes('Konsultasi AI'))
  assert.equal(heroSrc.includes('Baru Pertama Kali? Mulai dari Sini'), false)
  assert.equal(homeSrc.includes('HowItWorks'), false)
  assert.equal(homeSrc.includes('Pilih Cara yang Paling Nyaman'), false)
  assert.equal(homeSrc.includes('Gambaran Hasil di Kalkulator'), false)
  assert.equal(homeSrc.includes('Contoh Pertanyaan untuk AI'), false)

  const panduanSrc = fs.readFileSync(path.join(AKAR, 'src/pages/PanduanPage.vue'), 'utf8')
  assert.ok(panduanSrc.includes('object-cover object-center'))
  assert.ok(panduanSrc.includes('md:h-[310px]'))
})

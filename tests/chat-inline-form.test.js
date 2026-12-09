// ============================================================================
// TEST SUITE — FORMULIR PELENGKAP DATA WARIS OTOMATIS (INLINE FORM)
// Mencakup Test A s/d Test F + validasi keamanan backend & deteksi gender.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

import {
  buatHandlerChat,
  deteksiJenisKelaminPewaris,
  validasiDataFormulir,
} from '../api/chat.js'

const AKAR = process.cwd()
const rateOk = async () => ({ boleh: true, sisa: 19, resetMs: 60_000 })

function panggilJson(handler, body) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      status(c) {
        this.statusCode = c
        return this
      },
      json(data) {
        resolve({ status: this.statusCode, data })
      },
    }
    handler({ method: 'POST', url: '/api/chat', headers: {}, body, socket: { remoteAddress: '127.0.0.1' } }, res)
  })
}

function panggilSse(handler, body) {
  return new Promise((resolve) => {
    const ee = new EventEmitter()
    const chunks = []
    let ended = false
    const res = Object.assign(ee, {
      statusCode: 200,
      get writableEnded() {
        return ended
      },
      setHeader() {},
      flushHeaders() {},
      status(c) {
        this.statusCode = c
        return this
      },
      write(c) {
        chunks.push(String(c))
        return true
      },
      end(c) {
        if (c) chunks.push(String(c))
        ended = true
        const raw = chunks.join('')
        const events = []
        for (const blok of raw.split(/\r?\n\r?\n/)) {
          if (!blok.trim()) continue
          let event = 'message'
          const dataLines = []
          for (const baris of blok.split(/\r?\n/)) {
            if (baris.startsWith('event:')) event = baris.slice(6).trim()
            else if (baris.startsWith('data:')) dataLines.push(baris.slice(5).trimStart())
          }
          if (dataLines.length) events.push({ event, data: JSON.parse(dataLines.join('\n')) })
        }
        resolve({ status: this.statusCode, events, raw })
      },
      json(data) {
        ended = true
        resolve({ status: this.statusCode, events: [], json: data })
      },
    })
    handler(
      {
        method: 'POST',
        url: '/api/chat',
        headers: { accept: 'text/event-stream' },
        body: { ...body, stream: true },
        socket: { remoteAddress: '127.0.0.1' },
      },
      res,
    )
  })
}

// TEST A — Kasus waris belum lengkap memunculkan formulir inline otomatis (bukan Topik 1 / Topik 2)
test('INLINE-A: "Assalamualaikum, ayah saya meninggal dan meninggalkan harta Rp100.000.000." langsung memunculkan formulir tanpa kartu Topik 1/2', async () => {
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas:
          "Innalillahi wa inna ilaihi raji'un. Turut berdukacita atas wafatnya ayah Anda. Saya telah mencatat harta peninggalan sebesar Rp100.000.000. Agar perhitungan waris akurat, silakan lengkapi informasi anggota keluarga yang ditinggalkan.",
        diluar_konteks: false,
        minta_simulasi: false,
        data_cukup: false,
        ahli_waris: {},
        sudah_diketahui: { pasangan: false, anak: false, orang_tua: false, harta: true },
        harta_total: 100_000_000,
        tanya_lanjutan: ['Topik 1 tidak boleh tampil', 'Topik 2 tidak boleh tampil'],
      },
    }),
  })

  const r = await panggilJson(h, {
    pesan: 'Assalamualaikum, ayah saya meninggal dan meninggalkan harta Rp100.000.000.',
  })

  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'simulasi_form')
  assert.equal(r.data.tampilkan_formulir, true)
  assert.deepEqual(r.data.tanya_lanjutan, [], 'tanya_lanjutan harus kosong agar kartu Topik 1/2 tidak muncul')
  assert.equal(r.data.hasil, null)
  assert.equal(r.data.data_saat_ini.harta_total, 100_000_000)
  assert.equal(r.data.data_saat_ini.jenis_kelamin_pewaris, 'laki_laki')
  assert.equal(r.data.data_saat_ini.sudah_diketahui.harta, true)
})

// Deteksi jenis kelamin pewaris (adaptif untuk kartu A. Pasangan)
test('INLINE-A2: deteksiJenisKelaminPewaris mengenali ayah/ibu/almarhum/almarhumah secara akurat', () => {
  assert.equal(
    deteksiJenisKelaminPewaris('Assalamualaikum, ayah saya meninggal dan meninggalkan harta Rp100.000.000.'),
    'laki_laki',
  )
  assert.equal(
    deteksiJenisKelaminPewaris('Ayah saya baru meninggal dan meninggalkan ibu serta dua anak laki-laki.'),
    'laki_laki',
  )
  assert.equal(
    deteksiJenisKelaminPewaris('Ibu saya wafat kemarin meninggalkan harta 200 juta.'),
    'perempuan',
  )
  assert.equal(
    deteksiJenisKelaminPewaris('Saudara sepupu meninggal meninggalkan harta 50 juta.'),
    'tidak_diketahui',
  )
})

// TEST B — Mengisi formulir & menekan "Kirim Data & Hitung Waris" -> validasi backend -> hitung faraid -> hasil tampil
test('INLINE-B: Pengiriman data_formulir tervalidasi di backend, menghitung faraid deterministik, & merender hasil + narasi SSE', async () => {
  let ekstrakCalls = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => {
      ekstrakCalls += 1
      return { ok: true, data: {} }
    },
    jelaskanHasilStream: async ({ onDelta }) => {
      onDelta('Berdasarkan QS. An-Nisa ayat 11–12, ')
      onDelta('pembagian harta bersih sebesar Rp80.000.000 adalah sebagai berikut.')
      return {
        ok: true,
        provider: 'gemini',
        data: {
          balas: 'Berdasarkan QS. An-Nisa ayat 11–12, pembagian harta bersih sebesar Rp80.000.000 adalah sebagai berikut.',
          sumber: 'QS. An-Nisa: 11–12; KHI Buku II',
          tanya_lanjutan: [],
        },
      }
    },
  })

  // Kasus: Harta 100jt, utang 10jt, wasiat 10jt -> tirkah bersih = 80jt
  // Ahli waris: 1 istri (1/8 = 10jt), ibu (1/6 = 13.333.333), 1 anak lk & 1 anak pr (sisa 17/24 -> 2:1)
  // Juga uji bahwa field 'hasil' palsu dari klien DIABAIKAN oleh backend!
  const sse = await panggilSse(h, {
    pesan: 'Data pelengkap waris: istri masih hidup, 1 anak laki-laki dan 1 anak perempuan, ayah sudah wafat, ibu masih hidup, utang Rp10.000.000, wasiat Rp10.000.000, total harta Rp100.000.000.',
    riwayat: [
      { peran: 'user', teks: 'Assalamualaikum, ayah saya meninggal dan meninggalkan harta Rp100.000.000.' },
      { peran: 'bot', teks: 'Silakan lengkapi data ahli waris pada formulir di bawah ini.' },
    ],
    data_formulir: {
      jenis_kelamin_pewaris: 'laki_laki',
      ahli_waris: {
        istri: 1,
        suami: 0,
        anak_laki_laki: 1,
        anak_perempuan: 1,
        ayah: 0,
        ibu: 1,
      },
      harta_total: 100_000_000,
      hutang: 10_000_000,
      wasiat: 10_000_000,
      // Field manipulasi klien yang HARUS diabaikan
      hasil: { bagian: [{ nama: 'Manipulasi', nominal: 'Rp 999.999.999' }] },
    },
  })

  assert.equal(sse.status, 200)
  assert.equal(ekstrakCalls, 0, 'Data formulir terstruktur tidak perlu ekstra roundtrip LLM ekstraksi')

  const evHasil = sse.events.find((e) => e.event === 'hasil')
  const evDeltas = sse.events.filter((e) => e.event === 'delta')
  const evDone = sse.events.find((e) => e.event === 'done')

  assert.ok(evHasil, 'Wajib mengirim event hasil deterministik')
  assert.ok(evDeltas.length >= 2, 'Wajib streaming delta narasi penjelasan')
  assert.ok(evDone, 'Wajib mengirim event done')
  assert.equal(evDone.data.mode, 'hybrid')
  assert.equal(evDone.data.selesai, true)
  assert.equal(evDone.data.tampilkan_formulir, false)

  const peta = Object.fromEntries(evDone.data.hasil.bagian.map((b) => [b.nama, b.nominal]))
  assert.equal(peta['Manipulasi'], undefined, 'Hasil kiriman klien tidak boleh dipercaya')
  assert.ok(peta['Istri']?.includes('10.000.000'), `Istri harus 1/8 dari 80jt = 10jt, aktual: ${peta['Istri']}`)
  assert.ok(peta['Ibu'], 'Ibu harus menerima 1/6')
  assert.ok(peta['Anak laki-laki'], 'Anak laki-laki harus menerima ashabah')
  assert.ok(peta['Anak perempuan'], 'Anak perempuan harus menerima ashabah')
})

// Validasi keamanan backend terhadap data_formulir tidak valid
test('INLINE-B2: validasiDataFormulir menolak input negatif, suami+istri bersamaan, jumlah tidak valid, & nominal ekstrem', async () => {
  assert.equal(
    validasiDataFormulir({ ahli_waris: { suami: 1, istri: 1 }, harta_total: 100_000_000 }).ok,
    false,
  )
  assert.equal(
    validasiDataFormulir({ ahli_waris: { istri: 5 }, harta_total: 100_000_000 }).ok,
    false,
  )
  assert.equal(
    validasiDataFormulir({ ahli_waris: { anak_laki_laki: -1 }, harta_total: 100_000_000 }).ok,
    false,
  )
  assert.equal(
    validasiDataFormulir({ ahli_waris: { istri: 1 }, harta_total: -50_000 }).ok,
    false,
  )
  assert.equal(
    validasiDataFormulir({ ahli_waris: { istri: 1 }, harta_total: 100_000_000, hutang: -1000 }).ok,
    false,
  )

  const h = buatHandlerChat({ cekRateLimit: rateOk })
  const rBad = await panggilJson(h, {
    pesan: 'Data pelengkap waris',
    data_formulir: { ahli_waris: { suami: 1, istri: 1 }, harta_total: 100_000_000 },
  })
  assert.equal(rBad.status, 400)
  assert.equal(rBad.data.code, 'CONFLICTING_SPOUSE')
})

// TEST C — Pertanyaan edukasi biasa TIDAK memunculkan formulir
test('INLINE-C: Pertanyaan edukasi "Apa itu ashabah?" dijawab Q&A normal tanpa formulir dan tetap boleh ada Pertanyaan Terkait', async () => {
  let ekstrakCalls = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    jawabQnA: async () => ({
      ok: true,
      provider: 'gemini',
      data: {
        balas: 'Ashabah adalah ahli waris yang menerima sisa harta setelah bagian ashabul furudh dibagikan.',
        off_topic: false,
        sumber: 'QS. An-Nisa: 11; KHI Buku II',
        tanya_lanjutan: ['Apa perbedaan ashabul furudh dan ashabah?', 'Siapa saja ahli waris ashabah?'],
      },
    }),
    ekstrakData: async () => {
      ekstrakCalls += 1
      return { ok: true, data: {} }
    },
  })

  const r = await panggilJson(h, { pesan: 'Apa itu ashabah?' })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'qna')
  assert.equal(r.data.tampilkan_formulir, false)
  assert.equal(r.data.tanya_lanjutan.length, 2)
  assert.equal(ekstrakCalls, 0)
})

// TEST D — Data kasus sudah lengkap -> langsung hitung tanpa memunculkan formulir
test('INLINE-D: Kasus waris yang datanya sudah lengkap langsung dihitung tanpa menampilkan formulir', async () => {
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Data lengkap.',
        diluar_konteks: false,
        minta_simulasi: true,
        data_cukup: true,
        ahli_waris: { istri: 1, anak_laki_laki: 2, anak_perempuan: 1 },
        harta_total: 240_000_000,
        hutang: 0,
        wasiat: 0,
      },
    }),
    jelaskanHasil: async () => ({
      ok: true,
      provider: 'gemini',
      data: { balas: 'Berikut rincian pembagian warisnya.', tanya_lanjutan: [] },
    }),
  })

  const r = await panggilJson(h, {
    pesan: 'Ayah saya meninggal meninggalkan 1 istri, 2 anak laki-laki, 1 anak perempuan, ayah ibu sudah wafat, tidak ada utang/wasiat, harta bersih Rp240.000.000.',
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'hybrid')
  assert.equal(r.data.tampilkan_formulir, false)
  assert.equal(r.data.selesai, true)
  assert.ok(Array.isArray(r.data.hasil?.bagian) && r.data.hasil.bagian.length === 3)
})

// TEST E & F — Streaming SSE + struktur UI formulir & anti-duplikasi di ChatBubble.vue & ChatPage.vue
test('INLINE-EF: SSE streaming kasus belum lengkap mengirim event done dengan tampilkan_formulir:true & UI anti-duplikat lengkap', async () => {
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Turut berdukacita. Silakan lengkapi data ahli waris pada formulir di bawah ini.',
        diluar_konteks: false,
        data_cukup: false,
        ahli_waris: {},
        harta_total: 100_000_000,
        sudah_diketahui: { pasangan: false, anak: false, orang_tua: false, harta: true },
        tanya_lanjutan: ['Tidak boleh muncul'],
      },
    }),
  })

  const sse = await panggilSse(h, {
    pesan: 'Assalamualaikum, ayah saya meninggal dan meninggalkan harta Rp100.000.000.',
  })
  assert.equal(sse.status, 200)
  const evDone = sse.events.find((e) => e.event === 'done')
  assert.ok(evDone)
  assert.equal(evDone.data.tampilkan_formulir, true)
  assert.deepEqual(evDone.data.tanya_lanjutan, [])

  const bubbleSrc = fs.readFileSync(path.join(AKAR, 'src/components/ChatBubble.vue'), 'utf8')
  const pageSrc = fs.readFileSync(path.join(AKAR, 'src/pages/ChatPage.vue'), 'utf8')

  // Pastikan seluruh bagian A-E dan tombol submit tersedia tanpa tombol perantara
  assert.ok(bubbleSrc.includes('Lengkapi Data Ahli Waris'))
  assert.ok(bubbleSrc.includes('A. Pasangan'))
  assert.ok(bubbleSrc.includes('B. Anak Kandung'))
  assert.ok(bubbleSrc.includes('C. Orang Tua Pewaris'))
  assert.ok(bubbleSrc.includes('D. Utang dan Wasiat'))
  assert.ok(bubbleSrc.includes('E. Data Harta Peninggalan'))
  assert.ok(bubbleSrc.includes('Kirim Data &amp; Hitung Waris'))
  assert.equal(bubbleSrc.includes('Lengkapi Data Waris'), false, 'Tidak boleh ada tombol perantara "Lengkapi Data Waris"')

  // Pastikan anti-duplikasi formulir terhubung antara ChatPage dan ChatBubble
  assert.ok(pageSrc.includes(':adalah-terakhir="idx === daftarPesan.length - 1"'))
  assert.ok(pageSrc.includes('@kirim-formulir="kirimDataFormulir"'))
  assert.ok(bubbleSrc.includes('!props.bubble.formTerkirim'))
  assert.ok(bubbleSrc.includes("if (props.bubble.tampilkan_formulir === true || props.bubble.mode === 'simulasi_form') return []"))
})

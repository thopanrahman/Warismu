// ============================================================================
// DEEP AI CONSULTATION TEST SUITE — WARISMU (17 SKENARIO LENGKAP)
// ----------------------------------------------------------------------------
// Menguji seluruh 17 skenario Tahap C secara menyeluruh, termasuk regresi
// BUG-11, BUG-12, BUG-13, BUG-14, BUG-15, dan BUG-16.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import {
  buatHandlerChat,
  deteksiDiluarKonteksWaris,
  deteksiUbahSkenarioWaris,
} from '../api/chat.js'
import { buatHandlerRiwayat } from '../api/riwayat.js'

const rateOk = async () => ({ boleh: true, sisa: 19, resetMs: 60_000 })

function panggilJson(handler, body, headers = {}) {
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
    handler({ method: 'POST', url: '/api/chat', headers, body, socket: { remoteAddress: '127.0.0.1' } }, res)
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

// 1. Pengguna bertanya tentang hukum waris (tanpa formulir)
test('AI-DEEP-01: Pertanyaan hukum waris umum masuk Q&A edukasi tanpa formulir ahli waris', async () => {
  let ekstrakDipanggil = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    jawabQnA: async () => ({
      ok: true,
      provider: 'gemini',
      data: { balas: 'Hijab adalah terhalangnya ahli waris karena keberadaan ahli waris yang lebih dekat.', off_topic: false, sumber: 'KHI Buku II', tanya_lanjutan: [] },
    }),
    ekstrakData: async () => {
      ekstrakDipanggil += 1
      return { ok: true, data: {} }
    },
  })
  const r = await panggilJson(h, { pesan: 'Apa itu hijab hirman dan hijab nuqshan?' })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'qna')
  assert.equal(r.data.tampilkan_formulir, false)
  assert.equal(ekstrakDipanggil, 0)
})

// 2. Pengguna bertanya di luar topik WarisMu
test('AI-DEEP-02: Pertanyaan di luar topik ditolak sopan tanpa formulir & tanpa memanggil LLM ekstraksi', async () => {
  let llmCalls = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => {
      llmCalls += 1
      return { ok: true, data: {} }
    },
    jawabQnA: async () => {
      llmCalls += 1
      return { ok: true, data: {} }
    },
  })
  const r = await panggilJson(h, { pesan: 'Rekomendasi laptop gaming harga 10 juta dong' })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'out_of_scope')
  assert.equal(r.data.tampilkan_formulir, false)
  assert.equal(r.data.hasil, null)
  assert.equal(llmCalls, 0)
})

// 3. Pengguna memberikan data ahli waris tidak lengkap
test('AI-DEEP-03: Data ahli waris tidak lengkap menampilkan formulir pelengkap otomatis tanpa mengarang angka', async () => {
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Saya catat ada 1 istri dan 2 anak. Silakan lengkapi jenis kelamin anak, status orang tua, utang, wasiat, dan total harta pada formulir di bawah ini.',
        diluar_konteks: false,
        minta_simulasi: false,
        data_cukup: false,
        ahli_waris: { istri: 1 },
        sudah_diketahui: { pasangan: true, anak: false, orang_tua: false, harta: false },
        harta_total: 0,
      },
    }),
  })
  const r = await panggilJson(h, { pesan: 'Ayah saya meninggal, meninggalkan istri dan 2 anak.' })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'simulasi_form')
  assert.equal(r.data.hasil, null)
  assert.equal(r.data.tampilkan_formulir, true)
  assert.deepEqual(r.data.tanya_lanjutan, [])
})

// 4 & 5 & 6. Mengubah jumlah harta, mengubah komposisi ahli waris, & simulasi alternatif (BUG-11, BUG-13, BUG-15)
test('AI-DEEP-04..06: Ubah harta (termasuk format string ribuan "500.000.000"), ubah ahli waris, & simulasi alternatif tetap deterministik', async () => {
  const riwayatSelesai = [
    { peran: 'user', teks: 'Ayah wafat meninggalkan 1 istri, 2 anak laki-laki, 1 anak perempuan, harta bersih 240 juta.' },
    { peran: 'bot', teks: 'Simulasi Pembagian Waris selesai.', selesai: true },
  ]

  // BUG-15: ralat/koreksi harta & jumlah anak pasca-simulasi
  assert.equal(deteksiUbahSkenarioWaris('Ternyata hartanya 500 juta bukan 240 juta', riwayatSelesai), true)
  assert.equal(deteksiUbahSkenarioWaris('Ralat, anak laki-lakinya sebenarnya 3 orang', riwayatSelesai), true)
  assert.equal(deteksiUbahSkenarioWaris('Bagaimana kalau ada tambahan hutang 40 juta?', riwayatSelesai), true)

  let qnaCalls = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    jawabQnA: async () => {
      qnaCalls += 1
      return { ok: true, provider: 'mock-qna', data: { balas: 'SALAH_JALUR' } }
    },
    ekstrakData: async () => ({
      ok: true,
      provider: 'deepseek',
      model: 'mock',
      data: {
        balas: 'Data diperbarui',
        diluar_konteks: false,
        minta_simulasi: true,
        data_cukup: true,
        ahli_waris: { istri: 1, anak_laki_laki: 2, anak_perempuan: 1 },
        // Uji BUG-13: LLM mengirim string format ribuan Indonesia!
        harta_total: 'Rp 400.000.000',
        biaya_jenazah: '10.000.000',
        hutang: '30.000.000',
        wasiat: '0',
        harta_bersama: '0',
      },
    }),
    jelaskanHasil: async () => ({ ok: true, provider: 'gemini', data: { balas: 'Narasi akurat', tanya_lanjutan: [] } }),
  })

  // Tirkah bersih = 400jt - 10jt - 30jt = 360jt -> Istri 1/8=45jt, sisa 315jt -> 2 Anak Lk 4/5=252jt, 1 Anak Pr 1/5=63jt
  const r = await panggilJson(h, { pesan: 'Ternyata hartanya 400 juta dengan biaya jenazah 10 juta dan hutang 30 juta', riwayat: riwayatSelesai })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'hybrid')
  assert.equal(qnaCalls, 0)
  const peta = Object.fromEntries(r.data.hasil.bagian.map((b) => [b.nama, b.nominal]))
  assert.ok(peta['Istri']?.includes('45.000.000'), `Istri harus 45jt, aktual: ${peta['Istri']}`)
  assert.ok(peta['Anak laki-laki (2 orang)']?.includes('252.000.000'), `2 Anak Lk harus 252jt, aktual: ${peta['Anak laki-laki (2 orang)']}`)
  assert.ok(peta['Anak perempuan']?.includes('63.000.000'), `Anak Pr harus 63jt, aktual: ${peta['Anak perempuan']}`)
})

// 7. Pertanyaan lanjutan edukatif setelah simulasi tetap masuk Q&A (tidak memicu form ulang)
test('AI-DEEP-07: Pertanyaan lanjutan edukatif pasca-simulasi masuk Q&A tanpa memicu kalkulasi ulang', async () => {
  const riwayatSelesai = [
    { peran: 'user', teks: 'Ayah wafat meninggalkan istri dan 2 anak laki-laki, harta 200 juta.' },
    { peran: 'bot', teks: 'Simulasi Pembagian Waris selesai.', selesai: true },
  ]
  let qnaCalls = 0
  let ekstrakCalls = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    jawabQnA: async () => {
      qnaCalls += 1
      return { ok: true, provider: 'gemini', data: { balas: 'Berdasarkan QS. An-Nisa: 12, istri mendapat 1/8 bila ada anak.', off_topic: false } }
    },
    ekstrakData: async () => {
      ekstrakCalls += 1
      return { ok: true, data: {} }
    },
  })
  const r = await panggilJson(h, { pesan: 'Kenapa bagian istri 1/8 bukan 1/4?', riwayat: riwayatSelesai })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'qna')
  assert.equal(qnaCalls, 1)
  assert.equal(ekstrakCalls, 0)
})

// 8. Informasi saling bertentangan (Suami & Istri bersamaan) — BUG-14
test('AI-DEEP-08 (BUG-14): Data bertentangan (Suami + Istri bersamaan) meminta klarifikasi, bukan Mock Error', async () => {
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Data lengkap',
        diluar_konteks: false,
        minta_simulasi: true,
        data_cukup: true,
        ahli_waris: { suami: 1, istri: 1, anak_laki_laki: 1 },
        harta_total: 100_000_000,
      },
    }),
  })
  const r = await panggilJson(h, { pesan: 'Pewaris meninggal meninggalkan 1 suami, 1 istri, dan 1 anak laki-laki, harta 100 juta.' })
  assert.equal(r.status, 200)
  assert.equal(r.data.dipakaiMock, false, 'Kontradiksi user bukan gangguan mock server')
  assert.equal(r.data.mode, 'klarifikasi')
  assert.ok(r.data.balas.toLowerCase().includes('suami dan istri tidak dapat'))
})

// 9 & 10. Pesan kosong & pesan sangat panjang (>2000 karakter)
test('AI-DEEP-09..10: Pesan kosong & >2000 karakter ditolak HTTP 400', async () => {
  const h = buatHandlerChat({ cekRateLimit: rateOk })
  const rKosong = await panggilJson(h, { pesan: '   \n\t  ' })
  assert.equal(rKosong.status, 400)
  assert.equal(rKosong.data.code, 'VALIDATION_ERROR')

  const rPanjang = await panggilJson(h, { pesan: 'a'.repeat(2001) })
  assert.equal(rPanjang.status, 400)
  assert.equal(rPanjang.data.code, 'MESSAGE_TOO_LONG')
})

// 11, 12, 13. Provider timeout, respons kosong, format tidak valid -> graceful degradation (no crash)
test('AI-DEEP-11..13: Provider timeout, respons kosong, & format tidak valid ditangani aman tanpa crash 500', async () => {
  for (const skenario of [
    { code: 'TIMEOUT', error: 'Provider timeout' },
    { code: 'EMPTY_RESPONSE', error: 'Respons kosong' },
    { code: 'INVALID_DATA', error: 'Format bukan JSON' },
  ]) {
    const h = buatHandlerChat({
      cekRateLimit: rateOk,
      jawabQnA: async () => ({ ok: false, ...skenario }),
      ekstrakData: async () => ({ ok: false, ...skenario }),
    })
    const rQna = await panggilJson(h, { pesan: 'Apa itu faraid?' })
    assert.equal(rQna.status, 200)
    assert.equal(rQna.data.dipakaiMock, true)

    const rKasus = await panggilJson(h, { pesan: 'Ayah wafat meninggalkan istri dan 1 anak laki-laki, harta 100 juta.' })
    assert.equal(rKasus.status, 200)
    assert.equal(rKasus.data.dipakaiMock, true)
  }
})

// 14. Streaming terputus di tengah respons
test('AI-DEEP-14: Streaming SSE terputus di tengah mengirim event: error (partial: true) dengan bersih', async () => {
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    jawabQnAStream: async (_p, _r, opsi) => {
      opsi?.onDelta?.('Hijab dalam hukum waris adalah ')
      return { ok: false, partial: true, code: 'STREAM_INTERRUPTED', error: 'Koneksi terputus' }
    },
  })
  const r = await panggilSse(h, { pesan: 'Apa itu hijab?' })
  assert.equal(r.status, 200)
  const evErr = r.events.find((e) => e.event === 'error')
  assert.ok(evErr, 'Wajib mengirim event: error saat stream terputus di tengah')
  assert.equal(evErr.data.partial, true)
})

// 15 & 16. Refresh saat percakapan berlangsung & membuka kembali histori konsultasi (/api/riwayat)
test('AI-DEEP-15..16: Persistensi sesi & muat ulang histori konsultasi menjaga hasil & mode percakapan', async () => {
  const dbStore = new Map()
  const UID = '11111111-1111-4111-8111-111111111111'
  const SID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const hRiwayat = buatHandlerRiwayat({
    konfigurasiKurang: () => false,
    verifikasiSesiAktif: async () => ({ id: UID, email: 'qa@example.com' }),
    cekRateLimit: rateOk,
    queryFn: async (sql, params) => {
      if (sql.includes('INSERT INTO sessions')) {
        dbStore.set(SID, { id: SID, user_id: params[0], data_json: JSON.parse(params[1]), created_at: new Date().toISOString() })
        return { rowCount: 1, rows: [{ id: SID }] }
      }
      if (sql.includes('SELECT id, data_json, created_at FROM sessions WHERE id = $1 AND user_id = $2')) {
        const row = dbStore.get(params[0])
        return row && row.user_id === params[1] ? { rowCount: 1, rows: [row] } : { rowCount: 0, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    },
  })

  const saveRes = await new Promise((resolve) => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this }, json(d) { resolve({ status: this.statusCode, data: d }) } }
    hRiwayat({
      method: 'POST',
      url: '/api/riwayat',
      headers: {},
      body: {
        judul: 'Simulasi Ayah 240jt',
        pesan: [
          { peran: 'user', teks: 'Ayah wafat 240jt' },
          { peran: 'bot', teks: 'Hasil siap', mode: 'hybrid', selesai: true, hasil: { judul: 'Simulasi', bagian: [{ nama: 'Istri', porsi: '1/8', nominal: 'Rp 30.000.000' }] } },
        ],
      },
    }, res)
  })
  assert.equal(saveRes.status, 201)

  const loadRes = await new Promise((resolve) => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this }, json(d) { resolve({ status: this.statusCode, data: d }) } }
    hRiwayat({ method: 'GET', url: `/api/riwayat?id=${SID}`, headers: {} }, res)
  })
  assert.equal(loadRes.status, 200)
  assert.equal(loadRes.data.sesi.pesan.length, 2)
  assert.equal(loadRes.data.sesi.pesan[1].mode, 'hybrid')
  assert.equal(loadRes.data.sesi.pesan[1].hasil.bagian[0].nominal, 'Rp 30.000.000')
})

// 17. Pertanyaan di luar konteks SETELAH simulasi faraid (termasuk yg mengandung angka/"orang") — BUG-16
test('AI-DEEP-17 (BUG-16): Pertanyaan di luar konteks pasca-simulasi (meski memuat angka/"orang") tetap ditolak out_of_scope', async () => {
  const riwayatSelesai = [
    { peran: 'user', teks: 'Ayah saya meninggal meninggalkan 1 istri, 2 anak laki-laki, harta bersih 240 juta.' },
    { peran: 'bot', teks: 'Simulasi Pembagian Waris selesai.', selesai: true },
  ]
  for (const offMsg of [
    'resep nasi goreng untuk 5 orang?',
    'rekomendasi laptop harga 10 juta',
    'buatkan kode python untuk 2 tabel',
    'skor sepak bola tadi malam berapa?',
  ]) {
    assert.equal(deteksiDiluarKonteksWaris(offMsg, riwayatSelesai), true, `Harus out_of_scope pasca-simulasi: ${offMsg}`)
  }

  let llmCalls = 0
  const h = buatHandlerChat({
    cekRateLimit: rateOk,
    ekstrakData: async () => { llmCalls += 1; return { ok: true, data: {} } },
    jawabQnA: async () => { llmCalls += 1; return { ok: true, data: {} } },
  })
  const r = await panggilJson(h, { pesan: 'resep nasi goreng untuk 5 orang?', riwayat: riwayatSelesai })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'out_of_scope')
  assert.equal(r.data.tampilkan_formulir, false)
  assert.equal(llmCalls, 0)
})

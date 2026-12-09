// ============================================================================
// SUITE PENGUJIAN PERBAIKAN PERILAKU CHAT AI & DETAIL PANDUAN WARISMU
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  buatHandlerChat,
  deteksiDiluarKonteksWaris,
  deteksiPermintaanSimulasi,
  deteksiPertanyaanEdukasi,
} from '../api/chat.js'
import { daftarPanduan } from '../src/data/panduan.js'

const AKAR = process.cwd()

function panggilChat(handler, { method = 'POST', body = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      status(code) {
        this.statusCode = code
        return this
      },
      json(data) {
        resolve({ status: this.statusCode, data })
      },
    }
    handler({ method, url: '/api/chat', headers: {}, body, socket: { remoteAddress: '127.0.0.1' } }, res)
  })
}

test('CHAT-01: Pertanyaan di luar konteks (resep makanan & teknologi) ditolak sopan tanpa formulir', async () => {
  let ekstrakDipanggil = 0
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    ekstrakData: async () => {
      ekstrakDipanggil += 1
      return { ok: true, data: { balas: 'tidak seharusnya dipanggil', data_cukup: false } }
    },
  })

  for (const pesan of [
    'apa resep makan hari ini?',
    'resep nasi goreng spesial enak',
    'bagaimana cara membuat aplikasi dengan React dan Docker?',
    'rekomendasi film bioskop terbaru',
  ]) {
    assert.equal(deteksiDiluarKonteksWaris(pesan), true, `Harus mendeteksi off-topic: ${pesan}`)
    const r = await panggilChat(handler, { body: { pesan } })
    assert.equal(r.status, 200)
    assert.equal(r.data.mode, 'out_of_scope')
    assert.equal(r.data.tampilkan_formulir, false)
    assert.equal(r.data.data_saat_ini, null)
    assert.equal(r.data.hasil, null)
    assert.deepEqual(r.data.tanya_lanjutan, [])
    assert.ok(r.data.balas.toLowerCase().includes('asisten khusus'))
  }

  assert.equal(ekstrakDipanggil, 0, 'Pertanyaan off-topic tidak boleh masuk ke pipeline ekstraksi formulir')
})

test('CHAT-02: Pertanyaan umum hukum waris (faraid, bagian anak perempuan, kewajiban) dijawab natural tanpa formulir', async () => {
  let qnaDipanggil = 0
  let ekstrakDipanggil = 0
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    jawabQnA: async (pesan) => {
      qnaDipanggil += 1
      return {
        ok: true,
        provider: 'gemini',
        data: {
          balas: `Penjelasan natural untuk: ${pesan}`,
          off_topic: false,
          sumber: 'QS. An-Nisa: 11',
          tanya_lanjutan: ['Apa perbedaan ashabul furudh dan ashabah?'],
        },
      }
    },
    ekstrakData: async () => {
      ekstrakDipanggil += 1
      return { ok: true, data: { balas: 'salah jalur', data_cukup: false } }
    },
  })

  const pertanyaanUmum = [
    'Apa itu faraid?',
    'Bagaimana bagian anak perempuan?',
    'Apa perbedaan ashabul furudh dan ashabah?',
    'Apa yang harus diselesaikan sebelum harta warisan dibagikan?',
  ]

  for (const pesan of pertanyaanUmum) {
    assert.equal(deteksiDiluarKonteksWaris(pesan), false)
    assert.equal(deteksiPertanyaanEdukasi(pesan), true, `Harus masuk Q&A: ${pesan}`)
    const r = await panggilChat(handler, { body: { pesan } })
    assert.equal(r.status, 200)
    assert.equal(r.data.mode, 'qna')
    assert.equal(r.data.tampilkan_formulir, false)
    assert.ok(r.data.balas.includes('Penjelasan natural'))
  }

  assert.equal(qnaDipanggil, pertanyaanUmum.length)
  assert.equal(ekstrakDipanggil, 0)
})

test('CHAT-03: Cerita kondisi keluarga yang belum lengkap otomatis memunculkan formulir inline (tanpa kartu Topik 1/2) & mencatat data sebelumnya', async () => {
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Saya turut berduka. Data ibu dan 2 anak laki-laki sudah saya catat. Silakan lengkapi sisa data keluarga dan harta pada formulir di bawah ini.',
        diluar_konteks: false,
        minta_simulasi: false,
        data_cukup: false,
        ahli_waris: { ibu: 1, anak_laki_laki: 2 },
        sudah_diketahui: { pasangan: false, anak: true, orang_tua: true, harta: false },
        harta_total: 0,
        tanya_lanjutan: ['Apakah istri masih hidup?', 'Berapa total hartanya?'],
      },
    }),
  })

  const pesan = 'Ayah saya baru meninggal dan meninggalkan ibu serta dua anak laki-laki.'
  assert.equal(deteksiPermintaanSimulasi(pesan), false)

  const r = await panggilChat(handler, { body: { pesan } })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'simulasi_form')
  assert.equal(r.data.tampilkan_formulir, true, 'Formulir pelengkap data wajib tampil otomatis pada kasus waris belum lengkap')
  assert.deepEqual(r.data.tanya_lanjutan, [], 'Kartu Pertanyaan Terkait (Topik 1/2) tidak boleh muncul saat formulir aktif')
  assert.equal(r.data.data_saat_ini.jenis_kelamin_pewaris, 'laki_laki')
  assert.equal(r.data.data_saat_ini.ahli_waris.ibu, 1)
  assert.equal(r.data.data_saat_ini.ahli_waris.anak_laki_laki, 2)
  assert.equal(r.data.data_saat_ini.sudah_diketahui.anak, true)
  assert.equal(r.data.data_saat_ini.sudah_diketahui.orang_tua, true)
})

test('CHAT-04: Permintaan simulasi eksplisit memunculkan formulir & menandai data yang sudah diketahui dari riwayat', async () => {
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      data: {
        balas: 'Baik, mari kita lengkapi sisa data untuk menghitung pembagian waris.',
        diluar_konteks: false,
        minta_simulasi: true,
        data_cukup: false,
        ahli_waris: { ibu: 1, anak_laki_laki: 2 },
        sudah_diketahui: { pasangan: false, anak: true, orang_tua: true, harta: false },
        harta_total: 0,
        tanya_lanjutan: [],
      },
    }),
  })

  const riwayat = [
    { peran: 'user', teks: 'Ayah saya baru meninggal dan meninggalkan ibu serta dua anak laki-laki.' },
    { peran: 'bot', teks: 'Data ibu dan 2 anak laki-laki sudah tercatat.' },
  ]
  const r = await panggilChat(handler, {
    body: { pesan: 'Tolong bantu hitung simulasi pembagian warisnya', riwayat },
  })
  assert.equal(r.status, 200)
  assert.equal(r.data.mode, 'simulasi_form')
  assert.equal(r.data.tampilkan_formulir, true, 'Formulir interaktif wajib muncul saat user meminta simulasi')
  assert.equal(r.data.data_saat_ini.sudah_diketahui.anak, true)
  assert.equal(r.data.data_saat_ini.sudah_diketahui.orang_tua, true)
  assert.equal(r.data.data_saat_ini.sudah_diketahui.pasangan, false)
  assert.equal(r.data.data_saat_ini.sudah_diketahui.harta, false)

  // Pastikan ChatBubble.vue meng-gate form pada tampilkan_formulir === true, mencegah duplikat (adalahTerakhir), & pre-fill data
  const bubbleSrc = fs.readFileSync(path.join(AKAR, 'src/components/ChatBubble.vue'), 'utf8')
  assert.ok(bubbleSrc.includes('props.bubble.tampilkan_formulir === true'))
  assert.ok(bubbleSrc.includes('props.adalahTerakhir'))
  assert.ok(bubbleSrc.includes('Lengkapi Data Ahli Waris'))
  assert.ok(bubbleSrc.includes('Kirim Data &amp; Hitung Waris'))
  assert.ok(bubbleSrc.includes('v-if="sudahDiketahui.pasangan"'))
  assert.ok(bubbleSrc.includes('v-if="sudahDiketahui.anak"'))
  assert.ok(bubbleSrc.includes('v-if="sudahDiketahui.orangTua"'))
  assert.ok(bubbleSrc.includes('v-if="sudahDiketahui.harta"'))
})

test('PANDUAN-DETAIL: Halaman detail artikel menghapus penulis, tanggal, waktu baca, & blok profil penulis pada seluruh artikel', () => {
  const detailSrc = fs.readFileSync(path.join(AKAR, 'src/pages/PanduanDetailPage.vue'), 'utf8')

  assert.equal(detailSrc.includes('item.penulis'), false)
  assert.equal(detailSrc.includes('item.tanggal'), false)
  assert.equal(detailSrc.includes('item.estimasi'), false)
  assert.equal(detailSrc.includes('penulisPanduan'), false)
  assert.equal(detailSrc.includes('fa-user-pen'), false)
  assert.equal(detailSrc.includes('fa-calendar'), false)
  assert.equal(detailSrc.includes('fa-clock'), false)
  assert.equal(detailSrc.includes('Penulis Materi'), false)

  // Pastikan konten utama tetap utuh untuk seluruh artikel di daftarPanduan
  assert.ok(detailSrc.includes('item.kategori'))
  assert.ok(detailSrc.includes('item.judul'))
  assert.ok(detailSrc.includes('item.gambarCover'))
  assert.ok(detailSrc.includes('item.ringkasan'))
  assert.ok(detailSrc.includes('item.isi'))
  assert.ok(detailSrc.includes('item.arab'))
  assert.ok(daftarPanduan.length >= 15)
})

test('CHAT-05: Stream Q&A terpotong di tengah kalimat otomatis dilengkapi via jalur non-stream', async () => {
  let nonStreamDipanggil = false
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    jawabQnAStream: async (_pesan, _riwayat, opsi) => {
      opsi?.onDelta?.('Faraid adalah ilmu yang mempelajari tata')
      return {
        ok: true,
        provider: 'gemini',
        terpotong: true,
        data: { balas: 'Faraid adalah ilmu yang mempelajari tata', tanya_lanjutan: [] },
      }
    },
    jawabQnA: async () => {
      nonStreamDipanggil = true
      return {
        ok: true,
        provider: 'gemini',
        data: {
          balas:
            'Faraid adalah ilmu hukum waris dalam Islam yang mengatur pembagian harta peninggalan kepada ahli waris secara adil sesuai Al-Qur\'an dan Hadis.',
          sumber: 'QS. An-Nisa: 11–12, 176',
          tanya_lanjutan: ['Siapa saja ahli waris utama?'],
        },
      }
    },
  })

  const chunks = []
  let ended = false
  await new Promise((resolve) => {
    const res = {
      writableEnded: false,
      status() {
        return this
      },
      setHeader() {
        return this
      },
      flushHeaders() {},
      on() {},
      off() {},
      write(chunk) {
        chunks.push(String(chunk))
        return true
      },
      end() {
        this.writableEnded = true
        ended = true
        resolve()
      },
    }
    handler(
      {
        method: 'POST',
        headers: { accept: 'text/event-stream' },
        body: { pesan: 'Apa itu faraid?', riwayat: [], stream: true },
        socket: { remoteAddress: '127.0.0.1' },
      },
      res,
    )
  })

  assert.equal(ended, true)
  assert.equal(nonStreamDipanggil, true, 'Harus memanggil jalur non-stream saat stream terpotong')
  const raw = chunks.join('')
  assert.ok(raw.includes('event: done'))
  assert.ok(raw.includes('mengatur pembagian harta peninggalan kepada ahli waris secara adil'))
  assert.ok(raw.includes('"tampilkan_formulir":false'))
})

// ============================================================================
// SUITE PENGUJIAN AI CHATBOT, HYBRID ORCHESTRATOR, & MULTI-LLM FALLBACK ROUTER
// ----------------------------------------------------------------------------
// Menguji secara terisolasi (tanpa panggilan jaringan eksternal / API key nyata):
//   1. Deteksi intent Q&A vs Cerita Kasus Waris (termasuk regresi "anak angkat")
//   2. Rantai Fallback Multi-LLM: Gemini -> DeepSeek -> OpenRouter -> NVIDIA (fail-fast) -> Mock
//   3. Guard konfigurasi API key OpenRouter yang tertukar di OPENAI_API_KEY
//   4. Jaminan Hybrid: angka pembagian 100% dari mesin Faraid deterministik
//   5. Fallback narasi (hasil hitung tetap tampil walau LLM narasi gagal)
//   6. Label mode mock eksplisit (tidak pernah disamarkan sebagai respons AI asli)
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import { buatHandlerChat, deteksiPertanyaanEdukasi } from '../api/chat.js'
import { ekstrakData, mockResponse } from '../lib/llmRouter.js'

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
    handler({ method, url: '/api/chat', headers: {}, body }, res)
  })
}

test('AI-01: deteksiPertanyaanEdukasi membedakan Q&A fikih vs cerita kasus yang menyebut "anak angkat"/"aul"/"hijab"', () => {
  // Pertanyaan edukasi murni -> Q&A (true)
  assert.equal(deteksiPertanyaanEdukasi('Apa itu aul dan radd dalam waris Islam?'), true)
  assert.equal(deteksiPertanyaanEdukasi('Jelaskan perbedaan dzawil furudh dan ashabah'), true)
  assert.equal(deteksiPertanyaanEdukasi('Bagaimana hukum anak angkat dalam pembagian waris?'), true)
  assert.equal(
    deteksiPertanyaanEdukasi(
      'Saya ingin berkonsultasi mengenai hasil perhitungan waris berikut: Total Harta Bersih: Rp 245.000.000. Bisakah dijelaskan lebih mendalam rukun dan hikmah pembagian ini?',
    ),
    true,
  )

  // Cerita kasus nyata -> Kalkulasi Faraid (false), SEKALIPUN menyebut anak angkat/hijab/aul
  assert.equal(
    deteksiPertanyaanEdukasi(
      'Ayah saya meninggal meninggalkan istri, 1 anak laki-laki, dan 1 anak angkat, harta 500 juta tanpa hutang.',
    ),
    false,
  )
  assert.equal(
    deteksiPertanyaanEdukasi(
      'Ibu wafat, suami, ibu, ayah, dan 2 anak perempuan masih hidup, harta 120 juta, apakah kena aul?',
    ),
    false,
  )
  assert.equal(
    deteksiPertanyaanEdukasi('Suami wafat harta 240 juta, ahli waris istri dan 2 anak laki-laki'),
    false,
  )
})

test('AI-02: Multi-LLM Fallback berurutan (Gemini 503 -> DeepSeek 500 -> OpenRouter 200)', async () => {
  const envBackup = { ...process.env }
  const fetchAsli = globalThis.fetch
  const urutanDipanggil = []

  try {
    process.env.LLM_PROVIDER_ORDER = 'gemini,deepseek,openrouter,nvidia'
    process.env.GEMINI_API_KEY = 'fake-gemini-key'
    process.env.GEMINI_MODEL = 'gemini-test-1'
    process.env.GEMINI_MODEL_CADANGAN = 'gemini-test-2'
    process.env.DEEPSEEK_API_KEY = 'fake-deepseek-key'
    process.env.OPENROUTER_API_KEY = 'sk-or-v1-fake-openrouter'
    process.env.NVIDIA_API_KEY = 'nvapi-fake-nvidia'
    process.env.LLM_TIMEOUT_MS = '3000'
    process.env.LLM_TOTAL_TIMEOUT_MS = '10000'

    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('generativelanguage.googleapis.com')) {
        const cocokModel = /models\/([^:]+):/.exec(u)
        urutanDipanggil.push(`gemini:${cocokModel ? cocokModel[1] : 'unknown'}`)
        return new Response('Service Unavailable', { status: 503 })
      }
      if (u.includes('zro.moonmath.ai')) {
        urutanDipanggil.push('deepseek')
        return new Response('Internal Server Error', { status: 500 })
      }
      if (u.includes('openrouter.ai')) {
        urutanDipanggil.push('openrouter')
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    balas: 'Data lengkap dan siap dihitung.',
                    data_cukup: true,
                    ahli_waris: { istri: 1, anak_laki_laki: 1 },
                    harta_total: 100000000,
                    hutang: 0,
                    wasiat: 0,
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      throw new Error('URL tidak terduga: ' + u)
    }

    const hasil = await ekstrakData('Suami wafat meninggalkan istri dan 1 anak laki-laki, harta 100 juta bersih')
    assert.equal(hasil.ok, true)
    assert.equal(hasil.provider, 'openrouter')
    assert.deepEqual(urutanDipanggil, ['gemini:gemini-test-1', 'gemini:gemini-test-2', 'deepseek', 'openrouter'])
    assert.equal(hasil.data.data_cukup, true)
  } finally {
    globalThis.fetch = fetchAsli
    for (const k of Object.keys(process.env)) {
      if (!(k in envBackup)) delete process.env[k]
    }
    Object.assign(process.env, envBackup)
  }
})

test('AI-03: NVIDIA fail-fast berhenti setelah 1 model gagal (tidak habiskan pagu waktu ke model lain)', async () => {
  const envBackup = { ...process.env }
  const fetchAsli = globalThis.fetch
  const nvidiaModelsDicoba = []

  try {
    process.env.LLM_PROVIDER_ORDER = 'nvidia'
    process.env.NVIDIA_API_KEY = 'nvapi-fake-key'
    process.env.NVIDIA_MODELS = 'model-nv-1,model-nv-2,model-nv-3'
    process.env.NVIDIA_TIMEOUT_MS = '3000'
    delete process.env.GEMINI_API_KEY
    delete process.env.DEEPSEEK_API_KEY
    delete process.env.OPENROUTER_API_KEY
    delete process.env.OPENAI_API_KEY

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body)
      nvidiaModelsDicoba.push(body.model)
      return new Response('Gateway Timeout', { status: 504 })
    }

    const hasil = await ekstrakData('Tes fail-fast NVIDIA')
    assert.equal(hasil.ok, false)
    assert.deepEqual(nvidiaModelsDicoba, ['model-nv-1']) // Hanya 1 model dicoba!
  } finally {
    globalThis.fetch = fetchAsli
    for (const k of Object.keys(process.env)) {
      if (!(k in envBackup)) delete process.env[k]
    }
    Object.assign(process.env, envBackup)
  }
})

test('AI-04: Guard menolak mengirim API key OpenRouter (sk-or-v1-...) ke endpoint OpenAI resmi', async () => {
  const envBackup = { ...process.env }
  const fetchAsli = globalThis.fetch
  const urlDipanggil = []

  try {
    process.env.LLM_PROVIDER_ORDER = 'openai,openrouter'
    process.env.OPENAI_API_KEY = 'sk-or-v1-key-tertukar'
    delete process.env.OPENROUTER_API_KEY
    delete process.env.GEMINI_API_KEY
    delete process.env.DEEPSEEK_API_KEY
    delete process.env.NVIDIA_API_KEY

    globalThis.fetch = async (url) => {
      urlDipanggil.push(String(url))
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ balas: 'OK via OpenRouter', data_cukup: false }) } }],
        }),
        { status: 200 },
      )
    }

    const hasil = await ekstrakData('Tes key tertukar')
    assert.equal(hasil.ok, true)
    assert.equal(hasil.provider, 'openrouter')
    assert.ok(urlDipanggil.every((u) => !u.includes('api.openai.com')))
    assert.ok(urlDipanggil.some((u) => u.includes('openrouter.ai')))
  } finally {
    globalThis.fetch = fetchAsli
    for (const k of Object.keys(process.env)) {
      if (!(k in envBackup)) delete process.env[k]
    }
    Object.assign(process.env, envBackup)
  }
})

test('AI-05: Hybrid Chat menjaga angka dari mesin Faraid deterministik & tetap tampilkan hasil bila LLM narasi gagal', async () => {
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    ekstrakData: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock-test',
      data: {
        balas: 'Data lengkap.',
        data_cukup: true,
        ahli_waris: { suami: 1, ibu: 1, ayah: 1, anak_perempuan: 2 },
        harta_total: 120_000_000,
        harta_bersama: 0,
        hutang: 0,
        wasiat: 0,
        asumsi: ['Harta bersih tanpa hutang.'],
        tanya_lanjutan: [],
      },
    }),
    // Simulasi LLM narasi gagal total (timeout/503)
    jelaskanHasil: async () => ({
      ok: false,
      code: 'TIMEOUT',
      error: 'Semua provider timeout saat menyusun penjelasan',
    }),
  })

  const res = await panggilChat(handler, {
    body: { pesan: 'Istri wafat meninggalkan suami, ibu, ayah, 2 anak perempuan, harta 120 juta bersih.' },
  })
  assert.equal(res.status, 200)
  assert.equal(res.data.mode, 'hybrid')
  assert.equal(res.data.selesai, true)
  assert.equal(res.data.penjelasanMock, true)
  assert.ok(res.data.hasil, 'Hasil perhitungan deterministik wajib tetap tampil!')
  assert.ok(res.data.disclaimer.includes('bukan fatwa'))
  assert.ok(res.data.sumber.includes('An-Nisa'))

  // Verifikasi hasil Aul 12->15 tepat (Suami 24jt, Ibu 16jt, Ayah 16jt, 2 Anak Pr 64jt)
  const bagian = res.data.hasil.bagian
  assert.equal(bagian.length, 4)
  assert.ok(bagian.find((b) => b.nama.includes('Suami')).nominal.includes('24.000.000'))
  assert.ok(bagian.find((b) => b.nama.includes('Anak perempuan')).nominal.includes('64.000.000'))
})

test('AI-06: Jika seluruh LLM gagal, /api/chat balas HTTP 200 mode mock dengan label jujur (zero-crash)', async () => {
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 19 }),
    ekstrakData: async () => ({
      ok: false,
      code: 'NO_PROVIDER',
      error: 'Semua provider gagal',
    }),
  })

  const res = await panggilChat(handler, {
    body: { pesan: 'Ayah meninggal, harta 200 juta.' },
  })
  assert.equal(res.status, 200)
  assert.equal(res.data.dipakaiMock, true)
  assert.equal(res.data.mode, 'mock')
  assert.equal(res.data.hasil, null)
  assert.ok(res.data.balas.toLowerCase().includes('mode mock'))
  assert.ok(res.data.disclaimer.length > 0)

  // Validasi input kosong & metode salah
  const resKosong = await panggilChat(handler, { body: { pesan: '   ' } })
  assert.equal(resKosong.status, 400)
  const resGet = await panggilChat(handler, { method: 'GET' })
  assert.equal(resGet.status, 405)

  // Pastikan helper mockResponse juga selalu berlabel mock
  const m = mockResponse('tes')
  assert.equal(m.dipakaiMock, true)
  assert.equal(m.mode, 'mock')
})

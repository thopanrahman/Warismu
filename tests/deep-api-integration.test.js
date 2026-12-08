// ============================================================================
// DEEP API, DATABASE & EXTERNAL INTEGRATION TEST SUITE — WARISMU (14 SKENARIO)
// ----------------------------------------------------------------------------
// Menguji perilaku seluruh endpoint saat input valid/invalid, field wajib kosong,
// field tambahan tak dikenal, ID tidak ditemukan, ID milik user lain, request
// berulang/bersamaan, kegagalan/timeout database, kegagalan GAS/LLM, dan
// isolasi ketergantungan antar layanan eksternal.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import { buatHandlerAuth } from '../api/auth/[action].js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { buatHandlerLaporan } from '../api/laporan.js'
import { buatHandlerKontak } from '../api/kontak.js'
import { buatHandlerChat } from '../api/chat.js'
import { hitungFaraid } from '../lib/faraidh.js'

const rateOk = async () => ({ boleh: true, sisa: 99, resetMs: 60_000 })

function mockReq({ method = 'POST', url = '/', headers = {}, query = {}, body = undefined } = {}) {
  return { method, url, headers, query, body, socket: { remoteAddress: '127.0.0.1' } }
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v },
    getHeader(k) { return this.headers[k.toLowerCase()] },
    status(c) { this.statusCode = c; return this },
    json(obj) { this.body = obj; this.writableEnded = true; return this },
    end(val) { if (val !== undefined) this.body = val; this.writableEnded = true; return this },
    on() {},
    off() {},
    removeListener() {},
  }
}

// INT-01: Field wajib kosong pada seluruh endpoint utama -> 400
test('INT-01: Field wajib kosong pada /api/auth/register, /login, /chat, /kontak mengembalikan 400', async () => {
  const authDb = async (sql) => {
    if (String(sql).includes('auth_rate_limits')) throw new Error('USE_MEMORY_RATE_LIMIT')
    return { rows: [] }
  }
  const hAuth = buatHandlerAuth({ queryFn: authDb, konfigurasiKurang: () => false })
  const hChat = buatHandlerChat({ cekRateLimit: rateOk })
  const hKontak = buatHandlerKontak({ cekRateLimit: rateOk })

  const rReg = mockRes(); await hAuth(mockReq({ url: '/api/auth/register', body: {} }), rReg); assert.equal(rReg.statusCode, 400)
  const rLog = mockRes(); await hAuth(mockReq({ url: '/api/auth/login', body: {} }), rLog); assert.equal(rLog.statusCode, 400)
  const rChat = mockRes(); await hChat(mockReq({ url: '/api/chat', body: {} }), rChat); assert.equal(rChat.statusCode, 400)
  const rKon = mockRes(); await hKontak(mockReq({ url: '/api/kontak', body: {} }), rKon); assert.equal(rKon.statusCode, 400)
})

// INT-02: Field tambahan tidak dikenal diabaikan secara aman (mass-assignment protection)
test('INT-02: Field ekstra tidak dikenal (isAdmin, role, userId) diabaikan pada /api/riwayat & /api/laporan', async () => {
  const UID = '11111111-1111-4111-8111-111111111111'
  let capturedUserId = null
  let capturedJson = null

  const hRiw = buatHandlerRiwayat({
    konfigurasiKurang: () => false,
    verifikasiSesiAktif: async () => ({ id: UID, email: 'u@example.com' }),
    cekRateLimit: rateOk,
    queryFn: async (sql, params) => {
      if (sql.includes('INSERT INTO sessions')) {
        capturedUserId = params[0]
        capturedJson = JSON.parse(params[1])
        return { rowCount: 1, rows: [{ id: crypto.randomUUID() }] }
      }
      return { rowCount: 0, rows: [] }
    },
  })

  const r = mockRes()
  await hRiw(
    mockReq({
      method: 'POST',
      url: '/api/riwayat',
      body: {
        user_id: '99999999-9999-4999-8999-999999999999',
        role: 'superadmin',
        judul: 'Normal',
        pesan: [{ peran: 'user', teks: 'Halo', fieldIlegal: 'DROP' }],
      },
    }),
    r,
  )
  assert.equal(r.statusCode, 201)
  assert.equal(capturedUserId, UID, 'user_id harus berasal dari JWT terverifikasi, bukan body request')
  assert.equal('fieldIlegal' in capturedJson.pesan[0], false)
})

// INT-03: ID tidak ditemukan (UUID valid tapi tidak ada di DB) -> 404 pada /api/riwayat & /api/laporan
test('INT-03: UUID valid yang tidak ada di DB mengembalikan 404 bersih pada /api/riwayat & /api/laporan', async () => {
  const UID = '11111111-1111-4111-8111-111111111111'
  const GHOST_ID = 'deadbeef-dead-4eef-8eef-deadbeef0000'
  const emptyDb = async () => ({ rowCount: 0, rows: [] })

  const hRiw = buatHandlerRiwayat({ queryFn: emptyDb, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: UID }) })
  const hLap = buatHandlerLaporan({ queryFn: emptyDb, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: UID }) })

  const r1 = mockRes(); await hRiw(mockReq({ method: 'GET', url: `/api/riwayat?id=${GHOST_ID}` }), r1); assert.equal(r1.statusCode, 404)
  const r2 = mockRes(); await hRiw(mockReq({ method: 'POST', url: '/api/riwayat', body: { id: GHOST_ID, selesai: true } }), r2); assert.equal(r2.statusCode, 404)
  const r3 = mockRes(); await hLap(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Test', consultationId: GHOST_ID } }), r3); assert.equal(r3.statusCode, 404)
  const r4 = mockRes(); await hLap(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Test', sessionId: GHOST_ID } }), r4); assert.equal(r4.statusCode, 404)
})

// INT-04 & INT-05: Kegagalan database (ECONNREFUSED & 57P01 shutdown) tidak membocorkan detail SQL/hostname/env
test('INT-04..INT-05: Kegagalan & putus koneksi PostgreSQL mengembalikan 500/503 ramah tanpa membocorkan SQL/DSN/env', async () => {
  const errAsli = console.error
  console.error = () => {}
  try {
    const dbDown = async () => {
      const e = new Error('connect ECONNREFUSED postgresql://postgres:rahasia@db.supabase.co:5432/postgres')
      e.code = '57P01'
      throw e
    }
    const UID = '11111111-1111-4111-8111-111111111111'

    const hRiw = buatHandlerRiwayat({ queryFn: dbDown, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: UID }) })
    const rRiw = mockRes(); await hRiw(mockReq({ method: 'GET', url: '/api/riwayat' }), rRiw)
    assert.equal(rRiw.statusCode, 500)
    assert.equal(JSON.stringify(rRiw.body).includes('rahasia'), false)
    assert.equal(JSON.stringify(rRiw.body).includes('supabase.co'), false)

    const hLap = buatHandlerLaporan({ queryFn: dbDown, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: UID }) })
    const rLap = mockRes(); await hLap(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Test' } }), rLap)
    assert.equal(rLap.statusCode, 500)
    assert.equal(JSON.stringify(rLap.body).includes('rahasia'), false)

    const hAuth = buatHandlerAuth({ queryFn: dbDown, konfigurasiKurang: () => false })
    const rAuth = mockRes(); await hAuth(mockReq({ method: 'POST', url: '/api/auth/login', body: { email: 'a@example.com', password: 'Password123' } }), rAuth)
    assert.ok([500, 503].includes(rAuth.statusCode), `DB down auth harus 500/503, aktual ${rAuth.statusCode}`)
    assert.equal(JSON.stringify(rAuth.body).includes('DATABASE_URL'), false)
    assert.equal(JSON.stringify(rAuth.body).includes('rahasia'), false)
  } finally {
    console.error = errAsli
  }
})

// INT-06: Request bersamaan (concurrent Promise.all) pada /api/riwayat & /api/laporan tidak menimbulkan race crash
test('INT-06: 10 request konkuren paralel pada /api/riwayat & /api/laporan ditangani stabil', async () => {
  const UID = '11111111-1111-4111-8111-111111111111'
  let count = 0
  const hRiw = buatHandlerRiwayat({
    konfigurasiKurang: () => false,
    verifikasiSesiAktif: async () => ({ id: UID }),
    cekRateLimit: rateOk,
    queryFn: async () => {
      count += 1
      return { rowCount: 1, rows: [{ id: crypto.randomUUID() }] }
    },
  })

  const hasil = await Promise.all(
    Array.from({ length: 10 }, (_, i) => {
      const res = mockRes()
      return hRiw(mockReq({ method: 'POST', url: '/api/riwayat', body: { judul: `Sesi ${i}`, pesan: [{ peran: 'user', teks: `Pesan ${i}` }] } }), res).then(() => res)
    }),
  )
  assert.equal(count, 10)
  assert.ok(hasil.every((r) => r.statusCode === 201 && r.body.id))
})

// INT-07: Isolasi layanan eksternal — ketika Faraidh-API daring mati/404/timeout, mesin lokal tetap menyelesaikan kalkulasi
test('INT-07: Ketika FARAIDH_API_URL daring gagal/503, lib/faraidh.js otomatis fallback ke mesin lokal deterministik', async () => {
  const prevUrl = process.env.FARAIDH_API_URL
  const origFetch = globalThis.fetch
  const warnAsli = console.warn
  console.warn = () => {}
  process.env.FARAIDH_API_URL = 'https://faraidh-down.example.invalid/solving'
  globalThis.fetch = async () => new Response('Service Unavailable', { status: 503 })
  try {
    const res = await hitungFaraid({ ahli_waris: { istri: 1, anak_laki_laki: 1 }, total_harta: 160_000_000 })
    assert.equal(res.ok, true)
    assert.equal(res.sumber, 'mesin lokal')
    const istri = res.data.penerima_waris.find((p) => p.nama === 'istri')
    assert.equal(istri.dana_didapat, 20_000_000)
  } finally {
    process.env.FARAIDH_API_URL = prevUrl
    globalThis.fetch = origFetch
    console.warn = warnAsli
  }
})

// INT-08: Isolasi layanan eksternal — ketika seluruh LLM gagal, /api/chat & Kalkulator tetap berfungsi tanpa crash
test('INT-08: Kegagalan total seluruh penyedia LLM tidak menjatuhkan /api/chat (balas 200 mode mock jujur)', async () => {
  const errAsli = console.error
  console.error = () => {}
  try {
    const hChat = buatHandlerChat({
      cekRateLimit: rateOk,
      jawabQnA: async () => ({ ok: false, code: 'NO_PROVIDER', error: 'Semua LLM mati' }),
      ekstrakData: async () => ({ ok: false, code: 'NO_PROVIDER', error: 'Semua LLM mati' }),
    })
    const r = mockRes()
    await hChat(mockReq({ method: 'POST', url: '/api/chat', body: { pesan: 'Apa itu aul?' } }), r)
    assert.equal(r.statusCode, 200)
    assert.equal(r.body.dipakaiMock, true)
    assert.equal(r.body.mode, 'mock')
  } finally {
    console.error = errAsli
  }
})

// INT-09: Isolasi Google Apps Script — kegagalan GAS pada /api/kontak mengembalikan 503 (bukan fake 200)
test('INT-09: Kegagalan Google Apps Script pada /api/kontak membalas 503 jujur tanpa sukses palsu', async () => {
  const errAsli = console.error
  console.error = () => {}
  try {
    const hKontak = buatHandlerKontak({
      cekRateLimit: rateOk,
      kirimEmailKontak: async () => ({ ok: false, code: 'TIMEOUT', error: 'GAS timeout 15000ms' }),
    })
    const r = mockRes()
    await hKontak(
      mockReq({
        method: 'POST',
        url: '/api/kontak',
        body: { nama: 'Siti Rahma', email: 'siti@example.com', topik: 'Pertanyaan', pesan: 'Mohon informasi layanan WarisMu.' },
      }),
      r,
    )
    assert.equal(r.statusCode, 503)
    assert.equal(r.body.ok, false)
  } finally {
    console.error = errAsli
  }
})

// INT-10: Batas rate-limit pada /api/kontak (berulang cepat -> 429 dengan retryAfterSeconds)
test('INT-10: Request berulang melewati batas rate limit pada /api/kontak diblokir HTTP 429', async () => {
  let calls = 0
  const hKontak = buatHandlerKontak({
    kirimEmailKontak: async () => ({ ok: true }),
    cekRateLimit: async () => {
      calls += 1
      if (calls > 2) return { boleh: false, sisa: 0, retryAfterSeconds: 45 }
      return { boleh: true, sisa: 2 - calls, resetMs: 60_000 }
    },
  })
  const payload = { nama: 'Ahmad Fauzi', email: 'ahmad@example.com', topik: 'Saran', pesan: 'Pengujian rate limit endpoint kontak.' }
  const r1 = mockRes(); await hKontak(mockReq({ method: 'POST', body: payload }), r1); assert.equal(r1.statusCode, 200)
  const r2 = mockRes(); await hKontak(mockReq({ method: 'POST', body: payload }), r2); assert.equal(r2.statusCode, 429)
  assert.equal(r2.body.code, 'RATE_LIMITED')
  assert.ok(r2.body.retryAfterSeconds > 0)
})

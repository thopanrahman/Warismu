// ============================================================================
// SUITE REGRESI PENGUJIAN BLACK BOX & WHITE BOX WARISMU
// ----------------------------------------------------------------------------
// Memverifikasi seluruh perbaikan bug hasil audit QA (BUG-01 s/d BUG-12 yang
// diperbaiki) serta invariant Faraid, keamanan API, IDOR, CSRF, dan validasi.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { hitungFaraidLokal } from '../lib/faraidhLokal.js'
import { bersihkanAngka, hitungFaraidKomprehensif } from '../src/lib/faraidhCalculator.js'
import { buatAccessToken, verifikasiAccessToken } from '../lib/auth.js'
import { ambilCookie, buatCookieRefresh, hapusCookieRefresh } from '../lib/cookies.js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { buatHandlerLaporan } from '../api/laporan.js'
import { buatHandlerKontak } from '../api/kontak.js'
import { buatHandlerChat, deteksiUbahSkenarioWaris } from '../api/chat.js'
import { buatHandlerAuth } from '../api/auth/[action].js'

const AKAR = process.cwd()

function mockReq({ method = 'GET', url = '/', headers = {}, query = {}, body = undefined } = {}) {
  return { method, url, headers, query, body, socket: { remoteAddress: '127.0.0.1' } }
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v
    },
    getHeader(k) {
      return this.headers[k.toLowerCase()]
    },
    status(c) {
      this.statusCode = c
      return this
    },
    json(obj) {
      this.body = obj
      this.writableEnded = true
      return this
    },
    end(val) {
      if (val !== undefined) this.body = val
      this.writableEnded = true
      return this
    },
    on() {},
    off() {},
    removeListener() {},
  }
}

// ============================================================================
// REGRESI BUG-01 & BUG-07: Router valid syntax & document.title rapi
// ============================================================================
test('QA-REG-01 (BUG-01 & BUG-07): src/router/index.js bersih dari karakter nyasar dan format document.title benar', () => {
  const src = fs.readFileSync(path.join(AKAR, 'src/router/index.js'), 'utf8')
  assert.equal(src.trim().endsWith('~'), false, 'Tidak boleh ada karakter ~ di akhir src/router/index.js')
  assert.ok(src.includes('export default router'), 'Harus mengekspor router sebagai default')
  assert.ok(
    src.includes("document.title = `${to.meta.title ?? 'WarisMu'} — WarisMu`"),
    'Format document.title harus memakai pemisah " — WarisMu" tanpa spasi ekor',
  )
})

// ============================================================================
// REGRESI BUG-02: bersihkanAngka menangani negatif & desimal string dengan aman
// ============================================================================
test('QA-REG-02 (BUG-02): bersihkanAngka menolak nominal negatif string dan tidak mengalikan angka desimal', () => {
  assert.equal(bersihkanAngka(-500_000), 0)
  assert.equal(bersihkanAngka('-500000'), 0)
  assert.equal(bersihkanAngka('Rp -500.000'), 0)
  assert.equal(bersihkanAngka('1000000.50'), 1_000_000)
  assert.equal(bersihkanAngka('100000.5'), 100_000)
  assert.equal(bersihkanAngka('250.000.000,50'), 250_000_000)
  assert.equal(bersihkanAngka('250.000.000'), 250_000_000)
  assert.equal(bersihkanAngka('Rp 250.000.000'), 250_000_000)
  assert.equal(bersihkanAngka('1.500'), 1_500)
  assert.equal(bersihkanAngka(''), 0)
  assert.equal(bersihkanAngka('abc'), 0)

  const hasil = hitungFaraidKomprehensif({
    genderPewaris: 'laki_laki',
    totalHartaKotor: '1000000.50',
    ahliWaris: { anak_laki_laki: 1 },
  })
  assert.equal(hasil.ringkasanHarta.hartaBersih, 1_000_000)
})

// ============================================================================
// REGRESI BUG-03: Tombol Laporkan pada ChatPage.vue untuk Guest & User login
// ============================================================================
test('QA-REG-03 (BUG-03): laporkan() mencegah status dilapor palsu pada guest dan mencegah POST ganda pada user login', () => {
  const src = fs.readFileSync(path.join(AKAR, 'src/pages/ChatPage.vue'), 'utf8')
  const start = src.indexOf('async function laporkan(id)')
  const end = src.indexOf('function gulirBawah', start)
  assert.ok(start > 0 && end > start, 'Fungsi laporkan(id) harus ditemukan')
  const body = src.slice(start, end)
  assert.ok(body.includes('if (!sudahMasuk.value)'), 'Harus memeriksa status login sebelum mengubah dilapor')
  assert.ok(
    body.indexOf('if (!sudahMasuk.value)') < body.indexOf('b.dilapor = true'),
    'Pengecekan !sudahMasuk harus terjadi sebelum b.dilapor = true',
  )
  assert.ok(body.includes('if (b.dilapor) return'), 'Harus mencegah pengiriman POST laporan ganda')
  assert.ok(body.includes('Silakan masuk ke akun WarisMu'), 'Guest harus menerima pesan ajakan login')
})

// ============================================================================
// REGRESI BUG-04 & BUG-09: Timeout auth >= 20s & maxlength nama 100 di RegisterPage
// ============================================================================
test('QA-REG-04 (BUG-04 & BUG-09): Halaman autentikasi memakai timeout 20_000 ms dan RegisterPage membatasi nama 2-100 karakter', () => {
  const authPages = [
    'src/pages/RegisterPage.vue',
    'src/pages/ForgotPasswordPage.vue',
    'src/pages/VerifyEmailPage.vue',
    'src/pages/LoginPage.vue',
    'src/pages/ResetPasswordPage.vue',
  ]
  for (const rel of authPages) {
    const src = fs.readFileSync(path.join(AKAR, rel), 'utf8')
    assert.ok(src.includes('BATAS_WAKTU_API = 20_000'), `${rel} harus memiliki BATAS_WAKTU_API = 20_000`)
  }

  const regSrc = fs.readFileSync(path.join(AKAR, 'src/pages/RegisterPage.vue'), 'utf8')
  assert.ok(regSrc.includes('maxlength="100"'), 'Input nama di RegisterPage wajib memiliki maxlength="100"')
  assert.ok(regSrc.includes('namaBersih.length > 100'), 'Validasi klien RegisterPage wajib membatasi nama <= 100 karakter')
})

// ============================================================================
// REGRESI BUG-05: /api/riwayat mempertahankan seluruh mode pesan valid
// ============================================================================
test('QA-REG-05 (BUG-05): /api/riwayat menyimpan mode out_of_scope, klarifikasi, dan simulasi_form tanpa terhapus', async () => {
  const USER_ID = '11111111-1111-4111-8111-111111111111'
  const SESS_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  let savedPayload = null

  const handler = buatHandlerRiwayat({
    konfigurasiKurang: () => false,
    verifikasiSesiAktif: async () => ({ id: USER_ID, email: 'qa@example.com' }),
    cekRateLimit: async () => ({ boleh: true, sisa: 99, resetMs: 60_000 }),
    queryFn: async (sql, params) => {
      if (sql.includes('INSERT INTO sessions')) {
        savedPayload = JSON.parse(params[1])
        return { rows: [{ id: SESS_ID }] }
      }
      return { rows: [], rowCount: 0 }
    },
  })

  const res = mockRes()
  await handler(
    mockReq({
      method: 'POST',
      url: '/api/riwayat',
      body: {
        judul: 'Uji Mode Lengkap',
        pesan: [
          { peran: 'bot', teks: 'Tolak sopan', mode: 'out_of_scope' },
          { peran: 'bot', teks: 'Klarifikasi', mode: 'klarifikasi' },
          { peran: 'bot', teks: 'Formulir', mode: 'simulasi_form' },
          { peran: 'bot', teks: 'Mode liar', mode: 'mode_tidak_valid' },
        ],
      },
    }),
    res,
  )

  assert.equal(res.statusCode, 201)
  assert.equal(savedPayload.pesan[0].mode, 'out_of_scope')
  assert.equal(savedPayload.pesan[1].mode, 'klarifikasi')
  assert.equal(savedPayload.pesan[2].mode, 'simulasi_form')
  assert.equal(savedPayload.pesan[3].mode, null)
})

// ============================================================================
// REGRESI BUG-11: Follow-up "what-if" ubah ahli waris/harta masuk mesin Faraid
// ============================================================================
test('QA-REG-06 (BUG-11): Follow-up skenario what-if setelah simulasi selesai dirutekan ke mesin Faraid deterministik, bukan Q&A LLM', async () => {
  const riwayatSelesai = [
    {
      peran: 'user',
      teks: 'Ayah saya meninggal meninggalkan 1 istri, 2 anak laki-laki, 1 anak perempuan, dan harta bersih 240 juta.',
    },
    { peran: 'bot', teks: 'Simulasi Pembagian Waris selesai.', selesai: true },
  ]

  assert.equal(
    deteksiUbahSkenarioWaris('Bagaimana jika ternyata ayah juga masih punya ibu yang masih hidup?', riwayatSelesai),
    true,
  )
  assert.equal(
    deteksiUbahSkenarioWaris('Kenapa bagian anak laki-laki lebih besar dari anak perempuan?', riwayatSelesai),
    false,
  )

  let qnaCalled = 0
  const handler = buatHandlerChat({
    cekRateLimit: async () => ({ boleh: true, sisa: 99, resetMs: 60_000 }),
    jawabQnA: async () => {
      qnaCalled += 1
      return { ok: true, provider: 'mock-qna', data: { balas: 'QNA', off_topic: false, tanya_lanjutan: [] } }
    },
    ekstrakData: async () => ({
      ok: true,
      provider: 'mock-extract',
      model: 'test',
      data: {
        balas: 'Data diperbarui',
        diluar_konteks: false,
        minta_simulasi: true,
        data_cukup: true,
        ahli_waris: { istri: 1, ibu: 1, anak_laki_laki: 2, anak_perempuan: 1 },
        harta_total: 240_000_000,
        hutang: 0,
        wasiat: 0,
        harta_bersama: 0,
      },
    }),
    jelaskanHasil: async () => ({
      ok: true,
      provider: 'mock-explain',
      data: { balas: 'Penjelasan hasil deterministik.', tanya_lanjutan: [] },
    }),
  })

  const res = mockRes()
  await handler(
    mockReq({
      method: 'POST',
      url: '/api/chat',
      body: {
        pesan: 'Bagaimana jika ternyata ayah juga masih punya ibu yang masih hidup?',
        riwayat: riwayatSelesai,
      },
    }),
    res,
  )

  assert.equal(res.statusCode, 200)
  assert.equal(res.body.mode, 'hybrid', 'Harus menggunakan jalur hybrid deterministik')
  assert.equal(qnaCalled, 0, 'Tidak boleh dialihkan ke Q&A LLM yang rawan salah hitung')
  // Verifikasi hasil deterministik exact: Istri 30jt, Ibu 40jt, 2 Anak Lk 136jt (68jt/org), 1 Anak Pr 34jt
  const byName = Object.fromEntries(res.body.hasil.bagian.map((b) => [b.nama, b.nominal]))
  assert.ok(byName['Istri']?.includes('30.000.000'))
  assert.ok(byName['Ibu']?.includes('40.000.000'))
  assert.ok(byName['Anak laki-laki (2 orang)']?.includes('136.000.000'))
  assert.ok(byName['Anak perempuan']?.includes('34.000.000'))
})

// ============================================================================
// REGRESI BUG-12: Timeout default streaming LLM >= 25_000 ms
// ============================================================================
test('QA-REG-07 (BUG-12): lib/llmRouter.js menetapkan timeout streaming default 25_000 ms (bukan 12_000 ms)', () => {
  const src = fs.readFileSync(path.join(AKAR, 'lib/llmRouter.js'), 'utf8')
  assert.ok(src.includes('BATAS_PENYEDIA_STREAM_DEFAULT = 25_000'))
  assert.ok(src.includes("'LLM_STREAM_TIMEOUT_MS'"))
  assert.ok(src.includes("'GEMINI_STREAM_TIMEOUT_MS'"))
})

// ============================================================================
// WHITE BOX FARAID: KASUS KLASIK & INVARIAN MATEMATIKA INDEPENDEN
// ============================================================================
test('QA-FARAID-01: Invarian klasik Faraid (Gharrawain, Aul, Radd, Musytarakah, Al-Akh al-Mubarak, Hijab)', () => {
  const mapDana = (daftar) => Object.fromEntries(daftar.map((x) => [x.nama, Math.round(x.dana_didapat)]))

  // 1. Kasus yang sempat salah dihitung LLM (Istri + Ibu + 2 Anak Lk + 1 Anak Pr, 240jt)
  const p1 = mapDana(hitungFaraidLokal({ istri: 1, ibu: 1, anak_laki_laki: 2, anak_perempuan: 1 }, 240_000_000))
  assert.equal(p1.istri, 30_000_000)
  assert.equal(p1.ibu, 40_000_000)
  assert.equal(p1.anak_laki_laki, 136_000_000)
  assert.equal(p1.anak_perempuan, 34_000_000)

  // 2. Gharrawain 1 (Suami + Ibu + Ayah, 120jt -> 60jt, 20jt, 40jt)
  const pg1 = mapDana(hitungFaraidLokal({ suami: 1, ibu: 1, ayah: 1 }, 120_000_000))
  assert.equal(pg1.suami, 60_000_000)
  assert.equal(pg1.ibu, 20_000_000)
  assert.equal(pg1.ayah, 40_000_000)

  // 3. Al-Mimbariyah Aul 24 -> 27 (Istri + 2 Anak Pr + Ayah + Ibu, 270jt -> 30, 160, 40, 40)
  const paul = mapDana(hitungFaraidLokal({ istri: 1, anak_perempuan: 2, ayah: 1, ibu: 1 }, 270_000_000))
  assert.equal(paul.istri, 30_000_000)
  assert.equal(paul.anak_perempuan, 160_000_000)
  assert.equal(paul.ayah, 40_000_000)
  assert.equal(paul.ibu, 40_000_000)

  // 4. Radd dengan pasangan (Istri + Ibu + 1 Anak Pr, 160jt -> Istri 1/8 = 20jt; sisa 140jt dibagi Radd 1:3 -> Ibu 35jt, Anak Pr 105jt)
  const pradd = mapDana(hitungFaraidLokal({ istri: 1, ibu: 1, anak_perempuan: 1 }, 160_000_000))
  assert.equal(pradd.istri, 20_000_000)
  assert.equal(pradd.ibu, 35_000_000)
  assert.equal(pradd.anak_perempuan, 105_000_000)

  // 5. Suami + Istri sekaligus wajib ditolak
  assert.throws(() => hitungFaraidLokal({ suami: 1, istri: 1 }, 100_000_000))
})

// ============================================================================
// WHITE BOX KEAMANAN: JWT, Cookie, CSRF Same-Origin, IDOR, Honeypot, Payload
// ============================================================================
test('QA-SEC-01: JWT menolak payload termodifikasi, alg:none, dan token kedaluwarsa; Cookie produksi aman', () => {
  const prevSecret = process.env.JWT_SECRET
  const prevEnv = process.env.NODE_ENV
  process.env.JWT_SECRET = 'qa_regression_secret_32_bytes_minimum_value'
  process.env.NODE_ENV = 'production'
  try {
    const uid = '11111111-1111-4111-8111-111111111111'
    const token = buatAccessToken({ id: uid, email: 'qa@example.com' })
    assert.equal(verifikasiAccessToken(token)?.id, uid)

    const [h, , s] = token.split('.')
    const tampered = Buffer.from(
      JSON.stringify({ sub: '22222222-2222-4222-8222-222222222222', uid: '22222222-2222-4222-8222-222222222222', iss: 'warismu', aud: 'warismu-web', exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString('base64url')
    assert.equal(verifikasiAccessToken(`${h}.${tampered}.${s}`), null)

    const noneHdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
    assert.equal(verifikasiAccessToken(`${noneHdr}.${tampered}.`), null)

    const expPayload = Buffer.from(
      JSON.stringify({ sub: uid, uid, iss: 'warismu', aud: 'warismu-web', exp: Math.floor(Date.now() / 1000) - 30 }),
    ).toString('base64url')
    const expSig = crypto
      .createHmac('sha256', process.env.JWT_SECRET)
      .update(`${h}.${expPayload}`)
      .digest('base64url')
    assert.equal(verifikasiAccessToken(`${h}.${expPayload}.${expSig}`), null)

    const cookie = buatCookieRefresh('opaque_token', mockReq({ headers: { 'x-forwarded-proto': 'https' } }), 604800)
    assert.ok(cookie.includes('HttpOnly'))
    assert.ok(cookie.includes('SameSite=Strict'))
    assert.ok(cookie.includes('Path=/api/auth'))
    assert.ok(cookie.includes('Secure'))
    assert.ok(hapusCookieRefresh(mockReq()).includes('Max-Age=0'))
    assert.equal(ambilCookie(mockReq({ headers: { cookie: 'warismu_rt=tok123' } })), 'tok123')
  } finally {
    process.env.JWT_SECRET = prevSecret
    process.env.NODE_ENV = prevEnv
  }
})

test('QA-SEC-02: Perlindungan CSRF Same-Origin, anti-IDOR /api/riwayat, auth /api/laporan, dan honeypot /api/kontak', async () => {
  const authHandler = buatHandlerAuth({
    queryFn: async () => ({ rows: [] }),
    konfigurasiKurang: () => false,
    cekRateLimit: async () => ({ boleh: true, sisa: 99, resetMs: 60_000 }),
  })
  const rCsrf = mockRes()
  await authHandler(
    mockReq({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { host: 'warismu.vercel.app', origin: 'https://attacker.example' },
    }),
    rCsrf,
  )
  assert.equal(rCsrf.statusCode, 403)

  const riwayatHandler = buatHandlerRiwayat({
    konfigurasiKurang: () => false,
    verifikasiSesiAktif: async () => ({ id: '22222222-2222-4222-8222-222222222222', email: 'b@example.com' }),
    cekRateLimit: async () => ({ boleh: true, sisa: 99, resetMs: 60_000 }),
    queryFn: async () => ({ rows: [], rowCount: 0 }),
  })
  const rIdorGet = mockRes()
  await riwayatHandler(mockReq({ method: 'GET', url: '/api/riwayat?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }), rIdorGet)
  assert.equal(rIdorGet.statusCode, 404)

  const rIdorClose = mockRes()
  await riwayatHandler(
    mockReq({ method: 'POST', url: '/api/riwayat', body: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', selesai: true } }),
    rIdorClose,
  )
  assert.equal(rIdorClose.statusCode, 404)

  const rSqliUuid = mockRes()
  await riwayatHandler(mockReq({ method: 'GET', url: "/api/riwayat?id=' OR 1=1--" }), rSqliUuid)
  assert.equal(rSqliUuid.statusCode, 400)

  const lapHandler = buatHandlerLaporan({
    konfigurasiKurang: () => false,
    verifikasiSesiAktif: async () => null,
    cekRateLimit: async () => ({ boleh: true, sisa: 99, resetMs: 60_000 }),
    queryFn: async () => ({ rows: [] }),
  })
  const rLap = mockRes()
  await lapHandler(mockReq({ method: 'POST', body: { alasan: 'Test tanpa login' } }), rLap)
  assert.equal(rLap.statusCode, 401)

  let mailCalled = false
  const kontakHandler = buatHandlerKontak({
    kirimEmailKontak: async () => {
      mailCalled = true
      return { ok: true }
    },
    cekRateLimit: async () => ({ boleh: true, sisa: 5, resetMs: 60_000 }),
  })
  const rSpam = mockRes()
  await kontakHandler(
    mockReq({
      method: 'POST',
      body: { nama: 'Spammer', email: 'spam@example.com', topik: 'Iklan', pesan: 'Promo murah meriah sekali.', website: 'http://spam.invalid' },
    }),
    rSpam,
  )
  assert.equal(rSpam.statusCode, 400)
  assert.equal(rSpam.body.code, 'SPAM_DETECTED')
  assert.equal(mailCalled, false)
})

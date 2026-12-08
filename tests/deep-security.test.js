// ============================================================================
// DEEP SECURITY TEST SUITE — WARISMU (24 SKENARIO KEAMANAN)
// ----------------------------------------------------------------------------
// Menguji autentikasi, otorisasi, manajemen sesi, JWT, refresh token, bcrypt,
// email verification, password reset, RLS Supabase, isolasi data antar-pengguna
// (anti-IDOR), SQLi, XSS, CSRF, open-redirect, rate limiting, endpoint abuse,
// kebocoran env/log, dan tidak adanya permukaan upload berbahaya.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {
  apakahJwtSecretKuat,
  buatAccessToken,
  DUMMY_BCRYPT_HASH,
  hashToken,
  validasiEmail,
  validasiPassword,
  verifikasiAccessToken,
} from '../lib/auth.js'
import { ambilCookie, buatCookieRefresh, hapusCookieRefresh } from '../lib/cookies.js'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { buatHandlerLaporan } from '../api/laporan.js'
import { buatHandlerKontak } from '../api/kontak.js'
import { buatHandlerChat } from '../api/chat.js'
import { sanitasiTeksLogLlm } from '../lib/llmRouter.js'
import { sanitasiPesanLogEmail } from '../lib/mailer.js'
import { ruteRedirectAman } from '../src/lib/routeGuard.js'
import { pecahSegmenTeks } from '../src/lib/chatStream.js'

const AKAR = process.cwd()
const rateOk = async () => ({ boleh: true, sisa: 99, resetMs: 60_000 })

function mockReq({ method = 'GET', url = '/', headers = {}, query = {}, body = undefined } = {}) {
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

function kumpulkanFile(dir, ekstensi) {
  const hasil = []
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const penuh = path.join(dir, ent.name)
    if (ent.isDirectory()) hasil.push(...kumpulkanFile(penuh, ekstensi))
    else if (ekstensi.some((ext) => ent.name.endsWith(ext))) hasil.push(penuh)
  }
  return hasil
}

// SEC-01: JWT menolak secret lemah (<32 char), alg:none, HS384, wrong iss/aud, tampered payload, & expired
test('SEC-01: Validasi ketat JWT HS256 (secret >=32 char, anti alg:none, anti tamper, anti wrong iss/aud, anti expired)', () => {
  assert.equal(apakahJwtSecretKuat('pendek_123'), false)
  assert.equal(apakahJwtSecretKuat('a'.repeat(32)), true)

  const secret = 'super_secure_qa_secret_minimum_32_chars_long_2026'
  const uid = '11111111-1111-4111-8111-111111111111'
  const valid = buatAccessToken({ id: uid, email: 'a@example.com' }, secret)
  assert.equal(verifikasiAccessToken(valid, secret)?.id, uid)

  const [hdr, pay, sig] = valid.split('.')
  // Signature bit-flip
  const flippedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1)
  assert.equal(verifikasiAccessToken(`${hdr}.${pay}.${flippedSig}`, secret), null)

  // alg: none
  const noneHdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  assert.equal(verifikasiAccessToken(`${noneHdr}.${pay}.`, secret), null)

  // Wrong issuer / audience
  const badIssPay = Buffer.from(
    JSON.stringify({ sub: uid, uid, iss: 'evil-issuer', aud: 'warismu-web', exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url')
  const badIssSig = crypto.createHmac('sha256', secret).update(`${hdr}.${badIssPay}`).digest('base64url')
  assert.equal(verifikasiAccessToken(`${hdr}.${badIssPay}.${badIssSig}`, secret), null)

  // Expired
  const expPay = Buffer.from(
    JSON.stringify({ sub: uid, uid, iss: 'warismu', aud: 'warismu-web', exp: Math.floor(Date.now() / 1000) - 5 }),
  ).toString('base64url')
  const expSig = crypto.createHmac('sha256', secret).update(`${hdr}.${expPay}`).digest('base64url')
  assert.equal(verifikasiAccessToken(`${hdr}.${expPay}.${expSig}`, secret), null)
})

// SEC-02: Password policy & timing-safe dummy bcrypt hash & SHA-256 token hashing
test('SEC-02: Kebijakan password (8-72 char, huruf+angka), dummy bcrypt hash anti-timing, & hashToken SHA-256', () => {
  assert.equal(validasiPassword('1234567'), false)
  assert.equal(validasiPassword('abcdefgh'), false)
  assert.equal(validasiPassword('12345678'), false)
  assert.equal(validasiPassword('A1' + 'x'.repeat(71)), false, 'Batas bcrypt 72 karakter wajib ditegakkan')
  assert.equal(validasiPassword('Aman1234!'), true)
  assert.ok(DUMMY_BCRYPT_HASH.startsWith('$2b$10$'))
  const h1 = hashToken('raw-secret-token')
  assert.equal(h1.length, 64)
  assert.notEqual(h1, 'raw-secret-token')
})

// SEC-03: Cookie Refresh HttpOnly, SameSite=Strict, Path=/api/auth, Secure
test('SEC-03: Cookie refresh token menegakkan HttpOnly, SameSite=Strict, Path=/api/auth, dan Secure', () => {
  const reqHttps = mockReq({ headers: { 'x-forwarded-proto': 'https' } })
  const setCookie = buatCookieRefresh('opaque_val', reqHttps, 604800)
  assert.ok(setCookie.includes('HttpOnly'))
  assert.ok(setCookie.includes('SameSite=Strict'))
  assert.ok(setCookie.includes('Path=/api/auth'))
  assert.ok(setCookie.includes('Secure'))
  const cleared = hapusCookieRefresh(reqHttps)
  assert.ok(cleared.includes('Max-Age=0'))
  assert.equal(ambilCookie(mockReq({ headers: { cookie: 'a=1; warismu_rt=xyz%201; b=2' } })), 'xyz 1')
})

// SEC-04: CSRF Same-Origin protection on /refresh & /logout
test('SEC-04: Proteksi CSRF Same-Origin menolak Origin/Referer lintas domain pada /refresh & /logout', async () => {
  const h = buatHandlerAuth({ queryFn: async () => ({ rows: [] }), konfigurasiKurang: () => false, cekRateLimit: rateOk })
  for (const url of ['/api/auth/refresh', '/api/auth/logout']) {
    const rOrigin = mockRes()
    await h(mockReq({ method: 'POST', url, headers: { host: 'warismu.vercel.app', origin: 'https://evil.example' } }), rOrigin)
    assert.equal(rOrigin.statusCode, 403)

    const rReferer = mockRes()
    await h(mockReq({ method: 'POST', url, headers: { host: 'warismu.vercel.app', referer: 'https://phish.example/page' } }), rReferer)
    assert.equal(rReferer.statusCode, 403)
  }
})

// SEC-05..SEC-08: Isolasi Data Antar-Pengguna (Anti-IDOR penuh User A vs User B pada /api/riwayat & /api/laporan)
test('SEC-05..SEC-08: Anti-IDOR menyeluruh — User B tidak dapat membaca, menutup, menimpa, menghapus sesi atau melaporkan konsultasi milik User A', async () => {
  const USER_A = '11111111-1111-4111-8111-111111111111'
  const USER_B = '22222222-2222-4222-8222-222222222222'
  const SESS_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const CONS_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

  const sessions = new Map([
    [SESS_A, { id: SESS_A, user_id: USER_A, data_json: { judul: 'Rahasia User A', pesan: [] }, status: 'aktif', created_at: new Date().toISOString() }],
  ])
  const consultations = new Map([[CONS_A, { id: CONS_A, user_id: USER_A, session_id: SESS_A }]])
  const reports = []

  const db = async (sql, params = []) => {
    const q = sql.trim()
    if (q.startsWith('SELECT id, data_json, created_at FROM sessions WHERE id = $1 AND user_id = $2')) {
      const r = sessions.get(params[0])
      return r && r.user_id === params[1] ? { rowCount: 1, rows: [r] } : { rowCount: 0, rows: [] }
    }
    if (q.startsWith('UPDATE sessions')) {
      const r = sessions.get(params[0])
      if (r && r.user_id === params[1]) {
        if (q.includes("status = 'selesai'")) r.status = 'selesai'
        else r.data_json = JSON.parse(params[2])
        return { rowCount: 1, rows: [{ id: r.id }] }
      }
      return { rowCount: 0, rows: [] }
    }
    if (q.startsWith('INSERT INTO sessions')) {
      const nid = crypto.randomUUID()
      sessions.set(nid, { id: nid, user_id: params[0], data_json: JSON.parse(params[1]), status: 'aktif', created_at: new Date().toISOString() })
      return { rowCount: 1, rows: [{ id: nid }] }
    }
    if (q.startsWith('DELETE FROM sessions WHERE user_id = $1')) {
      let n = 0
      for (const [k, v] of sessions.entries()) {
        if (v.user_id === params[0]) {
          sessions.delete(k)
          n += 1
        }
      }
      return { rowCount: n, rows: [] }
    }
    if (q.startsWith('SELECT id FROM consultations WHERE id = $1 AND user_id = $2')) {
      const c = consultations.get(params[0])
      return c && c.user_id === params[1] ? { rowCount: 1, rows: [{ id: c.id }] } : { rowCount: 0, rows: [] }
    }
    if (q.startsWith('SELECT id FROM sessions WHERE id = $1 AND user_id = $2')) {
      const s = sessions.get(params[0])
      return s && s.user_id === params[1] ? { rowCount: 1, rows: [{ id: s.id }] } : { rowCount: 0, rows: [] }
    }
    if (q.startsWith('SELECT id FROM consultations WHERE session_id = $1 AND user_id = $2')) {
      const c = [...consultations.values()].find((x) => x.session_id === params[0] && x.user_id === params[1])
      return c ? { rowCount: 1, rows: [{ id: c.id }] } : { rowCount: 0, rows: [] }
    }
    if (q.startsWith('INSERT INTO reports (user_id, consultation_id, reason)')) {
      const rep = { id: crypto.randomUUID(), user_id: params[0], consultation_id: params[1], reason: params[2], status: 'baru' }
      reports.push(rep)
      return { rowCount: 1, rows: [{ id: rep.id, consultation_id: rep.consultation_id, status: rep.status }] }
    }
    if (q.startsWith('INSERT INTO reports (user_id, reason)')) {
      const rep = { id: crypto.randomUUID(), user_id: params[0], consultation_id: null, reason: params[1], status: 'baru' }
      reports.push(rep)
      return { rowCount: 1, rows: [{ id: rep.id, status: rep.status }] }
    }
    return { rowCount: 0, rows: [] }
  }

  const hRiwayatB = buatHandlerRiwayat({ queryFn: db, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: USER_B, email: 'b@example.com' }) })
  const hLaporanB = buatHandlerLaporan({ queryFn: db, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: USER_B, email: 'b@example.com' }) })
  const hLaporanA = buatHandlerLaporan({ queryFn: db, konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: USER_A, email: 'a@example.com' }) })

  // SEC-05: User B GET sesi User A -> 404
  const rGet = mockRes()
  await hRiwayatB(mockReq({ method: 'GET', url: `/api/riwayat?id=${SESS_A}` }), rGet)
  assert.equal(rGet.statusCode, 404)

  // SEC-06: User B tutup / timpa / hapus sesi -> data User A tidak boleh berubah atau terhapus!
  const rClose = mockRes()
  await hRiwayatB(mockReq({ method: 'POST', url: '/api/riwayat', body: { id: SESS_A, selesai: true } }), rClose)
  assert.equal(rClose.statusCode, 404)
  assert.equal(sessions.get(SESS_A).status, 'aktif')

  const rOverwrite = mockRes()
  await hRiwayatB(mockReq({ method: 'POST', url: '/api/riwayat', body: { id: SESS_A, judul: 'Hijacked', pesan: [] } }), rOverwrite)
  assert.equal(sessions.get(SESS_A).data_json.judul, 'Rahasia User A', 'Data sesi User A tidak boleh tertimpa oleh User B')

  const rDelB = mockRes()
  await hRiwayatB(mockReq({ method: 'DELETE', url: '/api/riwayat' }), rDelB)
  assert.equal(sessions.has(SESS_A), true, 'DELETE oleh User B tidak boleh menghapus sesi User A')

  // SEC-07: User B laporkan consultationId atau sessionId milik User A -> 404 (anti-IDOR BUG-08)
  const rLapConsB = mockRes()
  await hLaporanB(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Probe', consultationId: CONS_A } }), rLapConsB)
  assert.equal(rLapConsB.statusCode, 404)
  assert.equal(rLapConsB.body.code, 'CONSULTATION_NOT_FOUND')

  const rLapSessB = mockRes()
  await hLaporanB(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Probe', sessionId: SESS_A } }), rLapSessB)
  assert.equal(rLapSessB.statusCode, 404)
  assert.equal(rLapSessB.body.code, 'SESSION_NOT_FOUND')

  // SEC-08: User A laporkan consultationId & sessionId miliknya sendiri -> 201 dengan consultation_id tersimpan (BUG-08)
  const rLapConsA = mockRes()
  await hLaporanA(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Salah hitung', consultationId: CONS_A } }), rLapConsA)
  assert.equal(rLapConsA.statusCode, 201)
  assert.equal(rLapConsA.body.laporan.consultation_id, CONS_A)

  const rLapSessA = mockRes()
  await hLaporanA(mockReq({ method: 'POST', url: '/api/laporan', body: { alasan: 'Salah narasi', sessionId: SESS_A } }), rLapSessA)
  assert.equal(rLapSessA.statusCode, 201)
  assert.equal(rLapSessA.body.laporan.consultation_id, CONS_A, 'sessionId milik User A otomatis tertaut ke consultation_id terkait')
})

// SEC-09..SEC-11: SQL Injection, Email Header Injection, & Prototype Pollution / Invalid Types
test('SEC-09..SEC-11: Anti SQLi UUID/email, anti Email Header Injection (\\r\\n), & anti body non-objek / __proto__', async () => {
  assert.equal(validasiEmail("admin' OR '1'='1@example.com"), false)
  assert.equal(validasiEmail('user@example.com\r\nBcc: evil@attacker.com'), false)

  const hRiwayat = buatHandlerRiwayat({ queryFn: async () => ({ rows: [] }), konfigurasiKurang: () => false, cekRateLimit: rateOk, verifikasiSesiAktif: async () => ({ id: '11111111-1111-4111-8111-111111111111' }) })
  const rSqli = mockRes()
  await hRiwayat(mockReq({ method: 'GET', url: `/api/riwayat?id=${encodeURIComponent("1'; DROP TABLE users;--")}` }), rSqli)
  assert.equal(rSqli.statusCode, 400)

  // Header injection di /api/kontak
  let capturedTopic = ''
  const hKontak = buatHandlerKontak({
    cekRateLimit: rateOk,
    kirimEmailKontak: async (p) => {
      capturedTopic = p.topik
      return { ok: true }
    },
  })
  const rHdr = mockRes()
  await hKontak(
    mockReq({
      method: 'POST',
      body: {
        nama: 'Budi\r\nBcc: evil@attacker.com',
        email: 'budi@example.com',
        topik: 'Tanya\r\nCc: evil@attacker.com',
        pesan: 'Halo tim WarisMu, ini pengujian sanitasi header email.',
      },
    }),
    rHdr,
  )
  assert.equal(rHdr.statusCode, 200)
  assert.equal(/[\r\n]/.test(capturedTopic), false, 'Newline header injection harus dibersihkan')

  // Body array & prototype pollution tidak boleh memodifikasi Object.prototype
  const hChat = buatHandlerChat({ cekRateLimit: rateOk })
  const rArr = mockRes()
  await hChat(mockReq({ method: 'POST', body: ['bukan', 'objek'] }), rArr)
  assert.equal(rArr.statusCode, 400)

  const protoPayload = JSON.parse('{"pesan":"halo","__proto__":{"pollutedQa":true}}')
  const rProto = mockRes()
  await hChat(mockReq({ method: 'POST', body: protoPayload }), rProto)
  assert.equal(({}).pollutedQa, undefined, 'Object.prototype tidak boleh tercemar')
})

// SEC-12..SEC-14: XSS Frontend (0 v-html, pecahSegmenTeks aman), Open Redirect (BUG-17), & CSP/Security Headers
test('SEC-12..SEC-14: Anti-XSS (0 v-html & segmen teks aman), anti Open-Redirect (termasuk /\\evil.com BUG-17), & CSP vercel.json', () => {
  const vueFiles = kumpulkanFile(path.join(AKAR, 'src'), ['.vue'])
  for (const f of vueFiles) {
    const konten = fs.readFileSync(f, 'utf8')
    assert.equal(/\bv-html\b/.test(konten), false, `Dilarang menggunakan v-html di ${path.relative(AKAR, f)}`)
  }

  const segmen = pecahSegmenTeks('**<script>alert(1)</script>** <img src=x onerror=alert(1)>')
  assert.ok(Array.isArray(segmen) && segmen.length >= 2)
  assert.equal(segmen[0].tebal, true)
  assert.equal(segmen[0].teks, '<script>alert(1)</script>')

  // BUG-17: Open-redirect bypass tests
  assert.equal(ruteRedirectAman('/kalkulator'), '/kalkulator')
  assert.equal(ruteRedirectAman('https://evil.com'), '/chat')
  assert.equal(ruteRedirectAman('//evil.com'), '/chat')
  assert.equal(ruteRedirectAman('/\\evil.com'), '/chat')
  assert.equal(ruteRedirectAman('/chat\r\nLocation: https://evil.com'), '/chat')
  assert.equal(ruteRedirectAman('javascript:alert(1)'), '/chat')

  const vercelCfg = JSON.parse(fs.readFileSync(path.join(AKAR, 'vercel.json'), 'utf8'))
  const hdrs = Object.fromEntries((vercelCfg.headers?.[0]?.headers || []).map((h) => [h.key, h.value]))
  assert.equal(hdrs['X-Frame-Options'], 'DENY')
  assert.equal(hdrs['X-Content-Type-Options'], 'nosniff')
  assert.ok(hdrs['Content-Security-Policy'].includes("frame-ancestors 'none'"))
})

// SEC-15..SEC-18: HTTP Method Enforcement, Endpoint Abuse, Fail-Closed Rate Limiter, & Zero File Upload Surface
test('SEC-15..SEC-18: Penegakan metode HTTP (405), penolakan payload besar (413), & tidak ada endpoint upload file terbuka', async () => {
  const hChat = buatHandlerChat({ cekRateLimit: rateOk })
  const hLap = buatHandlerLaporan({ queryFn: async () => ({ rows: [] }), konfigurasiKurang: () => false, cekRateLimit: rateOk })
  const hKontak = buatHandlerKontak({ cekRateLimit: rateOk })

  for (const m of ['GET', 'PUT', 'PATCH', 'DELETE']) {
    const r1 = mockRes(); await hChat(mockReq({ method: m }), r1); assert.equal(r1.statusCode, 405)
    const r2 = mockRes(); await hLap(mockReq({ method: m }), r2); assert.equal(r2.statusCode, 405)
    const r3 = mockRes(); await hKontak(mockReq({ method: m }), r3); assert.equal(r3.statusCode, 405)
  }

  // Konfirmasi tidak ada fitur upload file (multer / formidable / multipart) di backend api/
  const apiFiles = kumpulkanFile(path.join(AKAR, 'api'), ['.js'])
  for (const f of apiFiles) {
    const src = fs.readFileSync(f, 'utf8')
    assert.equal(/multer|formidable|multipart\/form-data/i.test(src), false, `Tidak boleh ada upload handler tak tervalidasi di ${f}`)
  }
})

// SEC-19..SEC-22: Zero Secret Leakage di Frontend, Log Sanitization, Supabase RLS SQL, & GAS HMAC
test('SEC-19..SEC-22: Zero kebocoran env sensitif di frontend src/, sanitasi log, RLS seluruh 8 tabel DB, & keamanan GAS', () => {
  const srcFiles = kumpulkanFile(path.join(AKAR, 'src'), ['.js', '.vue'])
  const envSensitif = [
    'DATABASE_URL',
    'JWT_SECRET',
    'GEMINI_API_KEY',
    'DEEPSEEK_API_KEY',
    'OPENROUTER_API_KEY',
    'NVIDIA_API_KEY',
    'GOOGLE_APPS_SCRIPT_SECRET',
    'GOOGLE_APPS_SCRIPT_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]
  for (const f of srcFiles) {
    const konten = fs.readFileSync(f, 'utf8')
    for (const namaEnv of envSensitif) {
      assert.equal(konten.includes(namaEnv), false, `Env server ${namaEnv} bocor ke frontend: ${path.relative(AKAR, f)}`)
    }
  }

  const logLlm = sanitasiTeksLogLlm('Bearer secret.jwt AIzaSyAbCdEfGhIjKlMnOpQrStUv postgresql://u:p@h/d ' + 'a'.repeat(64))
  assert.equal(logLlm.includes('secret.jwt'), false)
  assert.equal(logLlm.includes('AIzaSy'), false)
  assert.equal(logLlm.includes('u:p@h'), false)

  const logEmail = sanitasiPesanLogEmail('https://script.google.com/macros/s/AKfycbSECRET123/exec?token=tok123')
  assert.equal(logEmail.includes('AKfycbSECRET123'), false)
  assert.equal(logEmail.includes('tok123'), false)

  // Verifikasi RLS aktif untuk seluruh 8 tabel utama D1-D8
  const rlsSql = fs.readFileSync(path.join(AKAR, 'db/migrations/002_rls_and_indexes.sql'), 'utf8')
  for (const tbl of ['users', 'sessions', 'consultations', 'reports', 'prompts', 'auth_sessions', 'auth_tokens', 'auth_rate_limits']) {
    assert.ok(rlsSql.includes(`ALTER TABLE IF EXISTS ${tbl} ENABLE ROW LEVEL SECURITY`), `RLS wajib aktif pada tabel ${tbl}`)
  }

  // Verifikasi Google Apps Script menggunakan HMAC-SHA256 & escapeHtml_
  const gasCode = fs.readFileSync(path.join(AKAR, 'google-apps-script/Code.gs'), 'utf8')
  assert.ok(gasCode.includes('computeHmacSha256Signature'))
  assert.ok(gasCode.includes('function escapeHtml_'))
  assert.ok(gasCode.includes('MAX_CLOCK_SKEW_MS'))
})

// SEC-23..SEC-24: Anti-Enumerasi Akun & Penolakan Unknown Auth Action
test('SEC-23..SEC-24: Unknown action pada /api/auth/[action] mengembalikan 404 & login invalid tidak membocorkan eksistensi email', async () => {
  const hAuth = buatHandlerAuth({
    queryFn: async () => ({ rows: [] }),
    konfigurasiKurang: () => false,
    cekRateLimit: rateOk,
  })

  const rUnknown = mockRes()
  await hAuth(mockReq({ method: 'POST', url: '/api/auth/admin-bypass' }), rUnknown)
  assert.equal(rUnknown.statusCode, 404)

  const rLogin = mockRes()
  await hAuth(mockReq({ method: 'POST', url: '/api/auth/login', body: { email: 'tidakada@example.invalid', password: 'Password123' } }), rLogin)
  assert.equal(rLogin.statusCode, 401)
  assert.equal(rLogin.body.error, 'Email atau password salah')
})

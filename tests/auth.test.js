// Suite Pengujian Otomatis Black Box (BB-AUTH-01 s/d BB-AUTH-21) & White Box (WB-AUTH-01 s/d WB-AUTH-09)
// Dijalankan menggunakan Node.js Built-in Test Runner: node --test tests/auth.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import {
  buatAccessToken,
  buatTokenAcak,
  hashToken,
  normalisasiEmail,
  penggunaDariPermintaan,
  validasiEmail,
  validasiPassword,
  verifikasiAccessToken,
} from '../lib/auth.js'
import { ambilCookie, buatCookieRefresh, hapusCookieRefresh } from '../lib/cookies.js'
import { bersihkanMemoriRateLimit } from '../lib/rateLimit.js'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { buatHandlerLaporan } from '../api/laporan.js'
import { bersihkanSesiLokal, panggilApi, simpanLogin } from '../src/lib/akun.js'

process.env.JWT_SECRET = 'rahasia-uji-otomatis-warismu-minimal-32-byte-2026'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:6543/warismu'

// Simulator In-Memory PostgreSQL untuk menguji seluruh cabang SQL di api/auth/[action].js
function buatDatabaseTiruan() {
  const users = new Map() // id -> user
  const authTokens = new Map() // id -> token row
  const authSessions = new Map() // id -> session row
  const authRateLimits = new Map() // key -> rate limit row

  let terakhirDikirimVerifikasi = null
  let terakhirDikirimReset = null

  async function queryFn(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim()

    // Rate limit tableThrow чтобы fallback ke in-memory rateLimit atau tangani langsung
    if (q.includes('FROM auth_rate_limits') || q.includes('INTO auth_rate_limits') || q.includes('UPDATE auth_rate_limits') || q.includes('DELETE FROM auth_rate_limits')) {
      throw new Error('USE_MEMORY_RATE_LIMIT')
    }

    // 1. SELECT user by email (case-insensitive via lower(email))
    if (q.startsWith('SELECT') && q.includes('FROM users WHERE lower(email) = $1')) {
      const email = String(params[0] ?? '').toLowerCase()
      for (const u of users.values()) {
        if (String(u.email ?? '').toLowerCase() === email) return { rowCount: 1, rows: [{ ...u }] }
      }
      return { rowCount: 0, rows: [] }
    }

    // 1b. SELECT user by id (mis. lock FOR UPDATE di resend-verification)
    if (q.startsWith('SELECT') && q.includes('FROM users WHERE id = $1')) {
      const u = users.get(params[0])
      return u ? { rowCount: 1, rows: [{ ...u }] } : { rowCount: 0, rows: [] }
    }

    // 2. INSERT INTO users
    if (q.startsWith('INSERT INTO users')) {
      const [nama, email, password_hash] = params
      for (const u of users.values()) {
        if (u.email === email) {
          const err = new Error('duplicate key value violates unique constraint')
          err.code = '23505'
          throw err
        }
      }
      const user = {
        id: crypto.randomUUID(),
        nama,
        email,
        password_hash,
        status: 'pending_verification',
        email_verified_at: null,
        password_changed_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      users.set(user.id, user)
      return { rowCount: 1, rows: [{ ...user }] }
    }

    // 3. INSERT INTO auth_tokens
    if (q.startsWith('INSERT INTO auth_tokens')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      const [user_id, token_hash, expires_at, created_ip] = params
      const baris = {
        id: crypto.randomUUID(),
        user_id,
        purpose,
        token_hash,
        expires_at,
        used_at: null,
        created_ip,
        created_at: new Date().toISOString(),
      }
      authTokens.set(baris.id, baris)
      return { rowCount: 1, rows: [baris] }
    }

    // 4. SELECT FROM auth_tokens (dengan atau tanpa JOIN users)
    if (q.includes('FROM auth_tokens') && (q.includes('token_hash = $1'))) {
      const tokenHash = params[0]
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      for (const t of authTokens.values()) {
        if (t.token_hash === tokenHash && t.purpose === purpose) {
          if (q.includes('JOIN users')) {
            const u = users.get(t.user_id)
            if (!u) return { rowCount: 0, rows: [] }
            return {
              rowCount: 1,
              rows: [{ ...t, status: u.status, email_verified_at: u.email_verified_at }],
            }
          }
          return { rowCount: 1, rows: [{ ...t }] }
        }
      }
      return { rowCount: 0, rows: [] }
    }

    // 5. UPDATE auth_tokens SET used_at = now() (per id, token_hash, atau user_id)
    if (q.startsWith('UPDATE auth_tokens SET used_at = now()')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      if (q.includes('WHERE id = $1')) {
        const tokenId = params[0]
        const t = authTokens.get(tokenId)
        if (t && t.purpose === purpose && !t.used_at) {
          t.used_at = new Date().toISOString()
          return { rowCount: 1, rows: [{ id: t.id }] }
        }
        return { rowCount: 0, rows: [] }
      }
      if (q.includes('WHERE token_hash = $1')) {
        const tokenHash = params[0]
        let count = 0
        for (const t of authTokens.values()) {
          if (t.token_hash === tokenHash && t.purpose === purpose && !t.used_at) {
            t.used_at = new Date().toISOString()
            count++
          }
        }
        return { rowCount: count, rows: [] }
      }
      const userId = params[0]
      let count = 0
      for (const t of authTokens.values()) {
        if (t.user_id === userId && t.purpose === purpose && !t.used_at) {
          t.used_at = new Date().toISOString()
          count++
        }
      }
      return { rowCount: count, rows: [] }
    }

    // 6. UPDATE users SET status = 'active' (verifikasi email — tolak akun suspended)
    if (q.startsWith("UPDATE users SET status = 'active'")) {
      const userId = params[0]
      const u = users.get(userId)
      if (!u || u.status === 'suspended') return { rowCount: 0, rows: [] }
      u.status = 'active'
      u.email_verified_at = u.email_verified_at || new Date().toISOString()
      u.updated_at = new Date().toISOString()
      return { rowCount: 1, rows: [{ id: u.id }] }
    }

    // 7. UPDATE users SET password_hash = $2 (reset password — wajib akun active & terverifikasi)
    if (q.startsWith('UPDATE users SET password_hash = $2')) {
      const [userId, hashBaru] = params
      const u = users.get(userId)
      if (!u || u.status !== 'active' || !u.email_verified_at) return { rowCount: 0, rows: [] }
      u.password_hash = hashBaru
      u.password_changed_at = new Date().toISOString()
      u.updated_at = new Date().toISOString()
      return { rowCount: 1, rows: [{ id: u.id }] }
    }

    // 8. INSERT INTO auth_sessions
    if (q.startsWith('INSERT INTO auth_sessions')) {
      const [user_id, family_id, token_hash, user_agent, ip_address, expires_at] = params
      const s = {
        id: crypto.randomUUID(),
        user_id,
        family_id,
        token_hash,
        user_agent,
        ip_address,
        expires_at,
        revoked_at: null,
        revoke_reason: null,
        replaced_by_id: null,
        created_at: new Date().toISOString(),
        last_used_at: new Date().toISOString(),
      }
      authSessions.set(s.id, s)
      return { rowCount: 1, rows: [{ id: s.id }] }
    }

    // 9. SELECT session JOIN users by token_hash
    if (q.includes('FROM auth_sessions s JOIN users u')) {
      const tokenHash = params[0]
      for (const s of authSessions.values()) {
        if (s.token_hash === tokenHash) {
          const u = users.get(s.user_id)
          if (!u) return { rowCount: 0, rows: [] }
          return {
            rowCount: 1,
            rows: [
              {
                ...s,
                nama: u.nama,
                email: u.email,
                status: u.status,
                email_verified_at: u.email_verified_at,
              },
            ],
          }
        }
      }
      return { rowCount: 0, rows: [] }
    }

    // 10. UPDATE auth_sessions (reuse_detected by family_id)
    if (q.includes("revoke_reason = 'reuse_detected'")) {
      const familyId = params[0]
      let count = 0
      for (const s of authSessions.values()) {
        if (s.family_id === familyId && !s.revoked_at) {
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'reuse_detected'
          count++
        }
      }
      return { rowCount: count, rows: [] }
    }

    // 11. UPDATE auth_sessions (rotation kondisional by id AND revoked_at IS NULL)
    if (q.includes("revoke_reason = 'rotation'")) {
      const [sessionId, replacedById] = params
      const s = authSessions.get(sessionId)
      if (s && !s.revoked_at) {
        s.revoked_at = new Date().toISOString()
        s.revoke_reason = 'rotation'
        s.replaced_by_id = replacedById
        return { rowCount: 1, rows: [{ id: s.id }] }
      }
      return { rowCount: 0, rows: [] }
    }

    // 12. UPDATE auth_sessions (expired by id)
    if (q.includes("revoke_reason = 'expired'")) {
      const sessionId = params[0]
      const s = authSessions.get(sessionId)
      if (s) {
        s.revoked_at = new Date().toISOString()
        s.revoke_reason = 'expired'
      }
      return { rowCount: s ? 1 : 0, rows: [] }
    }

    // 13. UPDATE auth_sessions (logout by token_hash atau sid+user_id)
    if (q.includes('WHERE token_hash = $1')) {
      const tokenHash = params[0]
      let count = 0
      for (const s of authSessions.values()) {
        if (s.token_hash === tokenHash) {
          s.revoked_at = s.revoked_at || new Date().toISOString()
          s.revoke_reason = s.revoke_reason || 'logout'
          count++
        }
      }
      return { rowCount: count, rows: [] }
    }
    if (q.startsWith('UPDATE auth_sessions') && q.includes('WHERE id = $1 AND user_id = $2')) {
      const [sid, uid] = params
      const s = authSessions.get(sid)
      if (s && s.user_id === uid) {
        s.revoked_at = s.revoked_at || new Date().toISOString()
        s.revoke_reason = s.revoke_reason || 'logout'
        return { rowCount: 1, rows: [] }
      }
      return { rowCount: 0, rows: [] }
    }

    // 14. UPDATE auth_sessions (password_reset by user_id)
    if (q.includes("revoke_reason = 'password_reset'")) {
      const userId = params[0]
      let count = 0
      for (const s of authSessions.values()) {
        if (s.user_id === userId && !s.revoked_at) {
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'password_reset'
          count++
        }
      }
      return { rowCount: count, rows: [] }
    }

    throw new Error('SQL belum ditangani di mock: ' + q)
  }

  const handler = buatHandlerAuth({
    queryFn,
    konfigurasiKurang: () => false,
    kirimEmailVerifikasi: async (payload) => {
      terakhirDikirimVerifikasi = payload
      return { ok: true, provider: 'mock' }
    },
    kirimEmailResetPassword: async (payload) => {
      terakhirDikirimReset = payload
      return { ok: true, provider: 'mock' }
    },
  })

  return {
    users,
    authTokens,
    authSessions,
    authRateLimits,
    handler,
    ambilEmailVerifikasiTerakhir: () => terakhirDikirimVerifikasi,
    ambilEmailResetTerakhir: () => terakhirDikirimReset,
  }
}

function panggilEndpoint(handler, action, { method = 'POST', body = {}, headers = {} } = {}) {
  return new Promise((resolve) => {
    const resHeaders = {}
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        resHeaders[k.toLowerCase()] = v
      },
      status(code) {
        this.statusCode = code
        return this
      },
      json(data) {
        resolve({ status: this.statusCode, data, headers: resHeaders })
      },
    }
    handler({ method, url: `/api/auth/${action}`, headers, body }, res, action)
  })
}

function ekstrakCookieRefreshDariHeader(setCookieHeader) {
  if (!setCookieHeader) return ''
  const cocok = /warismu_rt=([^;]*)/.exec(setCookieHeader)
  return cocok ? decodeURIComponent(cocok[1]) : ''
}

// ============================================================================
// BAGIAN 1: WHITE BOX UNIT TESTS (WB-AUTH-01 s/d WB-AUTH-06)
// ============================================================================

test('WB-AUTH-01: Normalisasi email menghapus spasi dan mengubah huruf kapital menjadi huruf kecil', () => {
  assert.equal(normalisasiEmail('  Ahmad.Fauzan+Waris@GMAIL.COM \n'), 'ahmad.fauzan+waris@gmail.com')
  assert.equal(normalisasiEmail(null), '')
  assert.equal(normalisasiEmail(undefined), '')
  assert.equal(normalisasiEmail(12345), '')
  assert.equal(validasiEmail('  user@outlook.com '), true)
  assert.equal(validasiEmail('invalid-email'), false)
})

test('WB-AUTH-02: Validasi batas panjang password (8-72 karakter) mencegah bcrypt DoS', () => {
  assert.equal(validasiPassword('Pendek1'), false) // 7 karakter
  assert.equal(validasiPassword('tanpaangka'), false)
  assert.equal(validasiPassword('1234567890'), false)
  assert.equal(validasiPassword('SandiValid2026'), true)
  const terlaluPanjang = 'A1' + 'a'.repeat(71) // 73 karakter
  assert.equal(validasiPassword(terlaluPanjang), false)
})

test('WB-AUTH-03: Generator token 256-bit dan hashing SHA-256 tidak pernah menyimpan raw token', () => {
  const raw = buatTokenAcak(32)
  assert.equal(raw.length, 64)
  const digest = hashToken(raw)
  assert.equal(digest.length, 64)
  assert.notEqual(raw, digest)
  assert.equal(digest, hashToken(raw))
})

test('WB-AUTH-06: Verifikasi JWT menolak algoritma non-HS256 dan token kedaluwarsa', () => {
  const tokenValid = buatAccessToken({ id: 'u-1', email: 'a@b.com', sid: 's-1' })
  const hasil = verifikasiAccessToken(tokenValid)
  assert.equal(hasil.id, 'u-1')
  assert.equal(hasil.sid, 's-1')

  // Token dengan algoritma HS384 harus ditolak karena kita membatasi algorithms: ['HS256']
  const tokenHs384 = jwt.sign({ uid: 'u-1', email: 'a@b.com' }, process.env.JWT_SECRET, {
    algorithm: 'HS384',
  })
  assert.equal(verifikasiAccessToken(tokenHs384), null)

  // Token JWT kedaluwarsa (exp di masa lalu) wajib ditolak (M-06)
  const tokenExpired = jwt.sign({ uid: 'u-1', email: 'a@b.com', sid: 's-1' }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '-5s',
  })
  assert.equal(verifikasiAccessToken(tokenExpired), null)

  // Header Authorization Bearer
  const dariReq = penggunaDariPermintaan({
    headers: { authorization: `Bearer ${tokenValid}` },
  })
  assert.equal(dariReq.id, 'u-1')
})

test('WB-AUTH-05b: Helper Cookie HttpOnly menyertakan atribut keamanan yang tepat', () => {
  const reqProd = { headers: { 'x-forwarded-proto': 'https', cookie: 'warismu_rt=abc123hex' } }
  assert.equal(ambilCookie(reqProd), 'abc123hex')

  const setCookie = buatCookieRefresh('tokenbaru', reqProd, 604800)
  assert.ok(setCookie.includes('HttpOnly'))
  assert.ok(setCookie.includes('SameSite=Strict'))
  assert.ok(setCookie.includes('Path=/api/auth'))
  assert.ok(setCookie.includes('Secure'))

  const clearCookie = hapusCookieRefresh(reqProd)
  assert.ok(clearCookie.includes('Max-Age=0'))
})

// ============================================================================
// BAGIAN 2: BLACK BOX & WHITE BOX INTEGRATION FLOWS (BB-AUTH-01 s/d BB-AUTH-21)
// ============================================================================

test('Siklus Penuh Autentikasi (BB-AUTH-01 s/d BB-AUTH-21 & WB-AUTH-04, WB-AUTH-09)', async () => {
  bersihkanMemoriRateLimit()
  const db = buatDatabaseTiruan()

  // BB-AUTH-03 & BB-AUTH-04: Registrasi format email tidak valid & password lemah / konfirmasi tidak cocok
  {
    const r1 = await panggilEndpoint(db.handler, 'register', {
      body: { nama: 'Ahmad', email: 'bukan-email', password: 'Password123', confirmPassword: 'Password123' },
    })
    assert.equal(r1.status, 400)

    const r2 = await panggilEndpoint(db.handler, 'register', {
      body: { nama: 'Ahmad', email: 'ahmad@gmail.com', password: '123', confirmPassword: '123' },
    })
    assert.equal(r2.status, 400)

    const r3 = await panggilEndpoint(db.handler, 'register', {
      body: { nama: 'Ahmad', email: 'ahmad@gmail.com', password: 'Password123', confirmPassword: 'PasswordBeda123' },
    })
    assert.equal(r3.status, 400)
  }

  // BB-AUTH-01: Registrasi dengan email valid (dinormalisasi)
  let tokenVerifikasiAwal = ''
  {
    const res = await panggilEndpoint(db.handler, 'register', {
      body: {
        nama: 'Ahmad Fauzan',
        email: '  Ahmad.Fauzan@Gmail.com ',
        password: 'Password123',
        confirmPassword: 'Password123',
      },
    })
    assert.equal(res.status, 201)
    assert.equal(res.data.requiresVerification, true)
    assert.equal(res.data.email, 'ahmad.fauzan@gmail.com')
    assert.equal(res.data.token, undefined) // Tidak boleh langsung menerbitkan token login!

    const emailTerkirim = db.ambilEmailVerifikasiTerakhir()
    assert.ok(emailTerkirim)
    assert.equal(emailTerkirim.email, 'ahmad.fauzan@gmail.com')
    tokenVerifikasiAwal = emailTerkirim.token

    // Pastikan di DB yang disimpan adalah SHA-256 hash, bukan raw token (WB-AUTH-03)
    const daftarTokenDb = [...db.authTokens.values()]
    assert.equal(daftarTokenDb.length, 1)
    assert.notEqual(daftarTokenDb[0].token_hash, tokenVerifikasiAwal)
    assert.equal(daftarTokenDb[0].token_hash, hashToken(tokenVerifikasiAwal))
  }

  // BB-AUTH-08: Login sebelum verifikasi email harus ditolak (403 EMAIL_NOT_VERIFIED)
  {
    const res = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'Password123' },
    })
    assert.equal(res.status, 403)
    assert.equal(res.data.code, 'EMAIL_NOT_VERIFIED')
    assert.equal(res.headers['set-cookie'], undefined)
  }

  // BB-AUTH-06: Token verifikasi kedaluwarsa (> 24 jam) harus ditolak (410 TOKEN_EXPIRED)
  {
    const barisToken = [...db.authTokens.values()][0]
    barisToken.expires_at = new Date(Date.now() - 10_000).toISOString()

    const res = await panggilEndpoint(db.handler, 'verify-email', {
      body: { token: tokenVerifikasiAwal },
    })
    assert.equal(res.status, 410)
    assert.equal(res.data.code, 'TOKEN_EXPIRED')
  }

  // Pengiriman ulang verifikasi (resend-verification) + pembatasan cooldown (BB-AUTH-21)
  let tokenVerifikasiBaru = ''
  {
    const res = await panggilEndpoint(db.handler, 'resend-verification', {
      body: { email: 'ahmad.fauzan@gmail.com' },
    })
    assert.equal(res.status, 200)
    tokenVerifikasiBaru = db.ambilEmailVerifikasiTerakhir().token
    assert.notEqual(tokenVerifikasiBaru, tokenVerifikasiAwal)

    // Permintaan resend kedua dalam < 60 detik harus kena Rate Limit 429
    const res2 = await panggilEndpoint(db.handler, 'resend-verification', {
      body: { email: 'ahmad.fauzan@gmail.com' },
    })
    assert.equal(res2.status, 429)
    assert.equal(res2.data.code, 'RATE_LIMITED')
  }

  // BB-AUTH-05: Verifikasi email berhasil dengan token baru
  {
    const res = await panggilEndpoint(db.handler, 'verify-email', {
      body: { token: tokenVerifikasiBaru },
    })
    assert.equal(res.status, 200)
    const userDb = [...db.users.values()][0]
    assert.equal(userDb.status, 'active')
    assert.ok(userDb.email_verified_at)
  }

  // BB-AUTH-07: Token verifikasi digunakan dua kali harus ditolak (400 TOKEN_ALREADY_USED)
  {
    const res = await panggilEndpoint(db.handler, 'verify-email', {
      body: { token: tokenVerifikasiBaru },
    })
    assert.equal(res.status, 400)
    assert.equal(res.data.code, 'TOKEN_ALREADY_USED')
  }

  // BB-AUTH-02: Registrasi ulang dengan email duplikat yang sudah aktif harus ditolak (409 EMAIL_TAKEN)
  {
    bersihkanMemoriRateLimit()
    const res = await panggilEndpoint(db.handler, 'register', {
      body: {
        nama: 'Ahmad Duplikat',
        email: 'AHMAD.FAUZAN@GMAIL.COM',
        password: 'Password123',
        confirmPassword: 'Password123',
      },
    })
    assert.equal(res.status, 409)
    assert.equal(res.data.code, 'EMAIL_TAKEN')
  }

  // BB-AUTH-09: Login dengan password salah & email tidak terdaftar menghasilkan pesan 401 identik
  {
    const rSalahSandi = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'SandiSalah999' },
    })
    const rEmailTakAda = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'tidakada@gmail.com', password: 'SandiSalah999' },
    })
    assert.equal(rSalahSandi.status, 401)
    assert.equal(rEmailTakAda.status, 401)
    assert.equal(rSalahSandi.data.error, rEmailTakAda.data.error)
  }

  // BB-AUTH-10: Login dengan akun valid menerbitkan Access Token & Cookie HttpOnly warismu_rt
  let rtPerangkat1 = ''
  {
    const res = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'Password123' },
    })
    assert.equal(res.status, 200)
    assert.ok(res.data.accessToken)
    assert.equal(res.data.user.email, 'ahmad.fauzan@gmail.com')
    rtPerangkat1 = ekstrakCookieRefreshDariHeader(res.headers['set-cookie'])
    assert.equal(rtPerangkat1.length, 64)
  }

  // BB-AUTH-16 & BB-AUTH-17: Rotasi Refresh Token & Deteksi Token Reuse
  let rtPerangkat1Rotasi = ''
  {
    // Refresh pertama dengan rtPerangkat1 berhasil dan menerbitkan rtPerangkat1Rotasi
    const res1 = await panggilEndpoint(db.handler, 'refresh', {
      headers: { cookie: `warismu_rt=${rtPerangkat1}` },
    })
    assert.equal(res1.status, 200)
    assert.ok(res1.data.accessToken)
    rtPerangkat1Rotasi = ekstrakCookieRefreshDariHeader(res1.headers['set-cookie'])
    assert.equal(rtPerangkat1Rotasi.length, 64)
    assert.notEqual(rtPerangkat1Rotasi, rtPerangkat1)

    // BB-AUTH-17: Jika penyerang mencoba memakai kembali rtPerangkat1 (yang sudah dirotasi),
    // sistem harus mendeteksi TOKEN_REUSE_DETECTED dan mencabut seluruh family_id (termasuk rtPerangkat1Rotasi!)
    const resReuse = await panggilEndpoint(db.handler, 'refresh', {
      headers: { cookie: `warismu_rt=${rtPerangkat1}` },
    })
    assert.equal(resReuse.status, 401)
    assert.equal(resReuse.data.code, 'TOKEN_REUSE_DETECTED')

    // Sekarang rtPerangkat1Rotasi pun harus ikut tertolak karena satu family_id telah dicabut
    const resSetelahReuse = await panggilEndpoint(db.handler, 'refresh', {
      headers: { cookie: `warismu_rt=${rtPerangkat1Rotasi}` },
    })
    assert.equal(resSetelahReuse.status, 401)
  }

  // BB-AUTH-18: Login ulang lalu Logout mencabut refresh token
  {
    const loginRes = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'Password123' },
    })
    const rtLogout = ekstrakCookieRefreshDariHeader(loginRes.headers['set-cookie'])

    const logoutRes = await panggilEndpoint(db.handler, 'logout', {
      headers: { cookie: `warismu_rt=${rtLogout}` },
    })
    assert.equal(logoutRes.status, 200)
    assert.ok(logoutRes.headers['set-cookie'].includes('Max-Age=0'))

    const refreshSetelahLogout = await panggilEndpoint(db.handler, 'refresh', {
      headers: { cookie: `warismu_rt=${rtLogout}` },
    })
    assert.equal(refreshSetelahLogout.status, 401)
  }

  // BB-AUTH-11 s/d BB-AUTH-15 & BB-AUTH-19: Lupa Password, Reset Password, dan Pencabutan Seluruh Sesi Aktif
  {
    bersihkanMemoriRateLimit()
    // Buat 2 sesi aktif (Perangkat A dan Perangkat B)
    const loginA = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'Password123' },
    })
    const rtA = ekstrakCookieRefreshDariHeader(loginA.headers['set-cookie'])

    const loginB = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'Password123' },
    })
    const rtB = ekstrakCookieRefreshDariHeader(loginB.headers['set-cookie'])

    // BB-AUTH-11: Permintaan forgot-password untuk email tidak terdaftar vs terdaftar (Anti-Enumerasi)
    const fTakAda = await panggilEndpoint(db.handler, 'forgot-password', {
      body: { email: 'oranglain@gmail.com' },
    })
    const fTerdaftar = await panggilEndpoint(db.handler, 'forgot-password', {
      body: { email: 'ahmad.fauzan@gmail.com' },
    })
    assert.equal(fTakAda.status, 200)
    assert.equal(fTerdaftar.status, 200)
    assert.equal(fTakAda.data.message, fTerdaftar.data.message)

    const tokenReset = db.ambilEmailResetTerakhir().token
    assert.equal(tokenReset.length, 64)

    // BB-AUTH-12: Reset password dengan token valid
    const resetRes = await panggilEndpoint(db.handler, 'reset-password', {
      body: {
        token: tokenReset,
        password: 'PasswordBaru2026',
        confirmPassword: 'PasswordBaru2026',
      },
    })
    assert.equal(resetRes.status, 200)
    assert.equal(resetRes.data.accessToken, undefined) // Tidak ada auto-login!

    // BB-AUTH-14: Penggunaan ulang token reset harus ditolak (400 TOKEN_ALREADY_USED)
    const resetUlang = await panggilEndpoint(db.handler, 'reset-password', {
      body: {
        token: tokenReset,
        password: 'PasswordLain2026',
        confirmPassword: 'PasswordLain2026',
      },
    })
    assert.equal(resetUlang.status, 400)
    assert.equal(resetUlang.data.code, 'TOKEN_ALREADY_USED')

    // BB-AUTH-19: Seluruh sesi perangkat lama (Perangkat A & Perangkat B) wajib telah dicabut!
    const refreshA = await panggilEndpoint(db.handler, 'refresh', {
      headers: { cookie: `warismu_rt=${rtA}` },
    })
    const refreshB = await panggilEndpoint(db.handler, 'refresh', {
      headers: { cookie: `warismu_rt=${rtB}` },
    })
    assert.equal(refreshA.status, 401)
    assert.equal(refreshB.status, 401)

    // BB-AUTH-15: Login dengan password lama ditolak (401), login dengan password baru diterima (200)
    const loginSandiLama = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'Password123' },
    })
    assert.equal(loginSandiLama.status, 401)

    const loginSandiBaru = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'PasswordBaru2026' },
    })
    assert.equal(loginSandiBaru.status, 200)
  }

  // BB-AUTH-21: Rate limit login setelah 5 kali gagal berturut-turut
  {
    bersihkanMemoriRateLimit()
    for (let i = 1; i <= 5; i++) {
      const r = await panggilEndpoint(db.handler, 'login', {
        body: { email: 'ahmad.fauzan@gmail.com', password: 'SalahPassword99' },
      })
      assert.equal(r.status, 401)
    }
    const rKe6 = await panggilEndpoint(db.handler, 'login', {
      body: { email: 'ahmad.fauzan@gmail.com', password: 'PasswordBaru2026' },
    })
    assert.equal(rKe6.status, 429)
    assert.equal(rKe6.data.code, 'RATE_LIMITED')
    assert.ok(rKe6.data.retryAfterSeconds > 0)
  }

  // BB-AUTH-13: Reset password dengan token kedaluwarsa (> 45 menit) ditolak (410 TOKEN_EXPIRED)
  {
    bersihkanMemoriRateLimit()
    const userAwal = [...db.users.values()][0]
    const hashSebelum = userAwal.password_hash

    await panggilEndpoint(db.handler, 'forgot-password', {
      body: { email: 'ahmad.fauzan@gmail.com' },
    })
    const tokenResetExp = db.ambilEmailResetTerakhir().token
    // Paksa token reset terbaru menjadi kedaluwarsa
    for (const t of db.authTokens.values()) {
      if (t.token_hash === hashToken(tokenResetExp)) {
        t.expires_at = new Date(Date.now() - 60_000).toISOString()
      }
    }

    const resExp = await panggilEndpoint(db.handler, 'reset-password', {
      body: {
        token: tokenResetExp,
        password: 'PasswordGagal2026',
        confirmPassword: 'PasswordGagal2026',
      },
    })
    assert.equal(resExp.status, 410)
    assert.equal(resExp.data.code, 'TOKEN_EXPIRED')
    assert.equal(userAwal.password_hash, hashSebelum)
  }
})

// ============================================================================
// BAGIAN 3: WHITE BOX LANJUTAN & PROTEKSI API (WB-AUTH-05, 07, 08, 09, BB-AUTH-20)
// ============================================================================

test('WB-AUTH-05: Atomisitas transaksi SQL rotasi refresh token melakukan ROLLBACK saat UPDATE gagal', async () => {
  bersihkanMemoriRateLimit()
  const db = buatDatabaseTiruan()

  // Siapkan user aktif + 1 sesi awal
  await panggilEndpoint(db.handler, 'register', {
    body: { nama: 'Budi', email: 'budi@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
  })
  await panggilEndpoint(db.handler, 'verify-email', {
    body: { token: db.ambilEmailVerifikasiTerakhir().token },
  })
  const loginRes = await panggilEndpoint(db.handler, 'login', {
    body: { email: 'budi@gmail.com', password: 'Password123' },
  })
  const rtAwal = ekstrakCookieRefreshDariHeader(loginRes.headers['set-cookie'])
  const jumlahSesiSebelum = db.authSessions.size

  // Buat handler dengan withTransaction yang melakukan ROLLBACK snapshot bila UPDATE gagal
  let rollbackDipanggil = false
  const handlerAtomik = buatHandlerAuth({
    queryFn: async (sql, params) => {
      // Delegasikan query read biasa ke simulator melalui handler internal tidak langsung; pakai map langsung
      const q = sql.replace(/\s+/g, ' ').trim()
      if (q.includes('auth_rate_limits')) throw new Error('USE_MEMORY_RATE_LIMIT')
      if (q.includes('FROM auth_sessions s JOIN users u')) {
        const tokenHash = params[0]
        for (const s of db.authSessions.values()) {
          if (s.token_hash === tokenHash) {
            const u = db.users.get(s.user_id)
            return { rowCount: 1, rows: [{ ...s, nama: u.nama, email: u.email, status: u.status, email_verified_at: u.email_verified_at }] }
          }
        }
        return { rowCount: 0, rows: [] }
      }
      throw new Error('Unexpected query: ' + q)
    },
    withTransaction: async (fn) => {
      const snapshot = new Map([...db.authSessions.entries()].map(([k, v]) => [k, { ...v }]))
      try {
        return await fn(async (sql, params) => {
          const q = sql.replace(/\s+/g, ' ').trim()
          if (q.includes('FROM auth_sessions s JOIN users u')) {
            const tokenHash = params[0]
            for (const s of db.authSessions.values()) {
              if (s.token_hash === tokenHash) {
                const u = db.users.get(s.user_id)
                return {
                  rowCount: 1,
                  rows: [
                    {
                      ...s,
                      nama: u.nama,
                      email: u.email,
                      status: u.status,
                      email_verified_at: u.email_verified_at,
                    },
                  ],
                }
              }
            }
            return { rowCount: 0, rows: [] }
          }
          if (q.startsWith('INSERT INTO auth_sessions')) {
            const id = crypto.randomUUID()
            db.authSessions.set(id, { id, user_id: params[0], family_id: params[1], token_hash: params[2] })
            return { rowCount: 1, rows: [{ id }] }
          }
          if (q.startsWith('UPDATE auth_sessions')) {
            throw new Error('SIMULASI_DB_DISCONNECT_TENGAH_ROTASI')
          }
          return { rowCount: 0, rows: [] }
        })
      } catch (err) {
        rollbackDipanggil = true
        db.authSessions.clear()
        for (const [k, v] of snapshot.entries()) db.authSessions.set(k, v)
        throw err
      }
    },
    konfigurasiKurang: () => false,
  })

  const res = await panggilEndpoint(handlerAtomik, 'refresh', {
    headers: { cookie: `warismu_rt=${rtAwal}` },
  })
  assert.equal(res.status, 500)
  assert.equal(rollbackDipanggil, true)
  assert.equal(db.authSessions.size, jumlahSesiSebelum, 'Tidak boleh ada sesi yatim (orphan session) setelah rollback')
})

test('WB-AUTH-05c: Proteksi CSRF same-origin menolak Origin lintas-situs pada /refresh dan /logout', async () => {
  bersihkanMemoriRateLimit()
  const db = buatDatabaseTiruan()

  const rRefresh = await panggilEndpoint(db.handler, 'refresh', {
    headers: {
      host: 'warismu.vercel.app',
      origin: 'https://situs-jahat.example',
      cookie: `warismu_rt=${'a'.repeat(64)}`,
    },
  })
  assert.equal(rRefresh.status, 403)
  assert.equal(rRefresh.data.code, 'INVALID_ORIGIN')

  const rLogout = await panggilEndpoint(db.handler, 'logout', {
    headers: {
      host: 'warismu.vercel.app',
      origin: 'https://situs-jahat.example',
    },
  })
  assert.equal(rLogout.status, 403)
  assert.equal(rLogout.data.code, 'INVALID_ORIGIN')
})

test('BB-AUTH-20 & WB-AUTH-08 & WB-AUTH-09: Proteksi 401, isolasi data antar-pengguna /api/riwayat, & preservasi metadata Q&A', async () => {
  const tabelSessions = new Map()
  const tabelReports = []
  const uidA = crypto.randomUUID()
  const uidB = crypto.randomUUID()
  const authSessionsAktif = new Map([
    [
      'sA',
      {
        id: 'sA',
        user_id: uidA,
        revoked_at: null,
        expires_at: new Date(Date.now() + 86400_000).toISOString(),
        status: 'active',
        email_verified_at: new Date().toISOString(),
        password_changed_at: null,
      },
    ],
    [
      'sB',
      {
        id: 'sB',
        user_id: uidB,
        revoked_at: null,
        expires_at: new Date(Date.now() + 86400_000).toISOString(),
        status: 'active',
        email_verified_at: new Date().toISOString(),
        password_changed_at: null,
      },
    ],
  ])

  const mockQuery = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim()
    if (q.includes('auth_rate_limits')) throw new Error('USE_MEMORY_RATE_LIMIT')
    if (q.includes('FROM auth_sessions s JOIN users u') && q.includes('WHERE s.id = $1 AND s.user_id = $2')) {
      const [sid, uid] = params
      const baris = authSessionsAktif.get(sid)
      if (baris && baris.user_id === uid) return { rowCount: 1, rows: [baris] }
      return { rowCount: 0, rows: [] }
    }
    if (q.startsWith('INSERT INTO sessions')) {
      const [userId, dataStr] = params
      const id = crypto.randomUUID()
      const row = { id, user_id: userId, data_json: JSON.parse(dataStr), status: 'aktif', created_at: new Date().toISOString() }
      tabelSessions.set(id, row)
      return { rowCount: 1, rows: [{ id }] }
    }
    if (q.startsWith('SELECT id, data_json, created_at FROM sessions WHERE id = $1 AND user_id = $2')) {
      const [id, userId] = params
      const row = tabelSessions.get(id)
      if (row && row.user_id === userId) return { rowCount: 1, rows: [row] }
      return { rowCount: 0, rows: [] }
    }
    if (q.startsWith('SELECT id, data_json, created_at FROM sessions WHERE user_id = $1')) {
      const [userId] = params
      const rows = [...tabelSessions.values()].filter((r) => r.user_id === userId)
      return { rowCount: rows.length, rows }
    }
    if (q.startsWith('UPDATE sessions SET data_json')) {
      const [id, userId, dataStr] = params
      const row = tabelSessions.get(id)
      if (row && row.user_id === userId) {
        row.data_json = JSON.parse(dataStr)
        return { rowCount: 1, rows: [{ id }] }
      }
      return { rowCount: 0, rows: [] }
    }
    if (q.startsWith('DELETE FROM sessions WHERE user_id = $1')) {
      const [userId] = params
      let n = 0
      for (const [id, r] of tabelSessions.entries()) {
        if (r.user_id === userId) {
          tabelSessions.delete(id)
          n++
        }
      }
      return { rowCount: n, rows: [] }
    }
    if (q.startsWith('INSERT INTO reports')) {
      const [userId, reason] = params
      const rep = { id: crypto.randomUUID(), user_id: userId, reason, status: 'baru' }
      tabelReports.push(rep)
      return { rowCount: 1, rows: [{ id: rep.id, status: rep.status }] }
    }
    throw new Error('SQL riwayat/laporan belum ditangani: ' + q)
  }

  const handlerRiwayat = buatHandlerRiwayat({ queryFn: mockQuery, konfigurasiKurang: () => false })
  const handlerLaporan = buatHandlerLaporan({ queryFn: mockQuery, konfigurasiKurang: () => false })

  const panggil = (h, req) =>
    new Promise((resolve) => {
      const res = {
        statusCode: 200,
        status(c) {
          this.statusCode = c
          return this
        },
        json(d) {
          resolve({ status: this.statusCode, data: d })
        },
      }
      h(req, res)
    })

  // BB-AUTH-20: Tanpa header Authorization & token palsu ditolak 401
  assert.equal((await panggil(handlerRiwayat, { method: 'GET', url: '/api/riwayat', headers: {} })).status, 401)
  assert.equal(
    (await panggil(handlerRiwayat, { method: 'GET', url: '/api/riwayat', headers: { authorization: 'Bearer palsu.123.abc' } })).status,
    401,
  )
  assert.equal((await panggil(handlerLaporan, { method: 'POST', url: '/api/laporan', headers: {}, body: {} })).status, 401)

  const tokenA = buatAccessToken({ id: uidA, email: 'usera@gmail.com', sid: 'sA' })
  const tokenB = buatAccessToken({ id: uidB, email: 'userb@gmail.com', sid: 'sB' })

  // User B menyimpan riwayat Q&A (cek metadata mode & selesai tersimpan!)
  const simpanB = await panggil(handlerRiwayat, {
    method: 'POST',
    url: '/api/riwayat',
    headers: { authorization: `Bearer ${tokenB}` },
    body: {
      judul: 'Tanya Aul',
      pesan: [
        { peran: 'user', teks: 'Apa itu aul?' },
        { peran: 'bot', teks: 'Aul adalah...', mode: 'qna', selesai: false, tanya_lanjutan: ['Contoh aul?'] },
      ],
    },
  })
  assert.equal(simpanB.status, 201)
  const sesiIdB = simpanB.data.id

  // WB-AUTH-08: User A mencoba membaca sesi milik User B -> 404 (terisolasi!)
  const bacaA = await panggil(handlerRiwayat, {
    method: 'GET',
    url: `/api/riwayat?id=${sesiIdB}`,
    headers: { authorization: `Bearer ${tokenA}` },
  })
  assert.equal(bacaA.status, 404)

  // User B membaca sesinya sendiri -> 200 dan field mode/tanya_lanjutan utuh
  const bacaB = await panggil(handlerRiwayat, {
    method: 'GET',
    url: `/api/riwayat?id=${sesiIdB}`,
    headers: { authorization: `Bearer ${tokenB}` },
  })
  assert.equal(bacaB.status, 200)
  assert.equal(bacaB.data.sesi.pesan[1].mode, 'qna')
  assert.deepEqual(bacaB.data.sesi.pesan[1].tanya_lanjutan, ['Contoh aul?'])

  // User A menghapus semua miliknya tidak boleh menghapus sesi User B
  const hapusA = await panggil(handlerRiwayat, {
    method: 'DELETE',
    url: '/api/riwayat',
    headers: { authorization: `Bearer ${tokenA}` },
  })
  assert.equal(hapusA.status, 200)
  assert.equal(tabelSessions.has(sesiIdB), true, 'Riwayat User B wajib tetap utuh')

  // Laporan dengan token valid -> 201
  const laporB = await panggil(handlerLaporan, {
    method: 'POST',
    url: '/api/laporan',
    headers: { authorization: `Bearer ${tokenB}` },
    body: { alasan: 'Cek dalil ayat' },
  })
  assert.equal(laporB.status, 201)
  assert.equal(tabelReports.length, 1)
})

test('WB-AUTH-07: Interceptor panggilApi() melakukan silent refresh 1x saat 401 tanpa infinite loop', async () => {
  const fetchAsli = globalThis.fetch
  const store = new Map()
  const localStorageAsli = globalThis.localStorage
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }

  let jumlahCallRiwayat = 0
  let jumlahCallRefresh = 0

  try {
    simpanLogin('token-kadaluarsa', { id: 'u1', nama: 'Tester', email: 't@mail.com' })

    // Skenario 1: /api/riwayat balas 401 -> refresh sukses -> retry /api/riwayat dengan token baru -> 200
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/refresh') {
        jumlahCallRefresh++
        return new Response(
          JSON.stringify({ accessToken: 'token-segar', user: { id: 'u1', nama: 'Tester', email: 't@mail.com' } }),
          { status: 200 },
        )
      }
      if (url === '/api/riwayat') {
        jumlahCallRiwayat++
        const auth = init?.headers?.Authorization || ''
        if (auth === 'Bearer token-segar') {
          return new Response(JSON.stringify({ daftar: [] }), { status: 200 })
        }
        return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 })
      }
      throw new Error('Unexpected fetch: ' + url)
    }

    const r1 = await panggilApi('/api/riwayat')
    assert.equal(r1.ok, true)
    assert.equal(r1.status, 200)
    assert.equal(jumlahCallRefresh, 1)
    assert.equal(jumlahCallRiwayat, 2)

    // Skenario 2: jika /api/auth/refresh juga gagal 401 -> berhenti (tidak infinite loop!)
    jumlahCallRiwayat = 0
    jumlahCallRefresh = 0
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/refresh') {
        jumlahCallRefresh++
        return new Response(JSON.stringify({ error: 'Revoked' }), { status: 401 })
      }
      jumlahCallRiwayat++
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
    }

    const r2 = await panggilApi('/api/riwayat')
    assert.equal(r2.ok, false)
    assert.equal(r2.status, 401)
    assert.equal(jumlahCallRefresh, 1)
    assert.equal(jumlahCallRiwayat, 1)
  } finally {
    bersihkanSesiLokal()
    globalThis.fetch = fetchAsli
    if (localStorageAsli === undefined) delete globalThis.localStorage
    else globalThis.localStorage = localStorageAsli
  }
})

// ============================================================================
// SUITE PENGUJIAN KHUSUS FITUR FORGOT PASSWORD & RESET PASSWORD (15 SKENARIO)
// ----------------------------------------------------------------------------
// Menguji secara menyeluruh dan terisolasi (tanpa email sungguhan):
//   FP-01: Permintaan reset menggunakan email terdaftar
//   FP-02: Permintaan reset menggunakan email tidak terdaftar (anti-enumerasi)
//   FP-03: Format email tidak valid
//   FP-04: Validasi token valid (POST /api/auth/validate-reset-token)
//   FP-05: Validasi token tidak valid / tidak ditemukan
//   FP-06: Token kedaluwarsa (410 TOKEN_EXPIRED)
//   FP-07: Token digunakan kembali (400 TOKEN_ALREADY_USED)
//   FP-08: Password baru berhasil disimpan secara atomik
//   FP-09: Password baru dapat digunakan untuk login
//   FP-10: Password lama tidak lagi dapat digunakan
//   FP-11: Password dan konfirmasi tidak cocok / kosong
//   FP-12: Rate limiting pada forgot-password, validate-reset-token, & reset-password
//   FP-13: Email provider (Brevo & Resend mock) berhasil + tautan HTTPS di production
//   FP-14: Email provider gagal / API key kosong -> 503 (TIDAK ada Console Fallback / sukses palsu)
//   FP-15: Invalidasi seluruh sesi lama + proteksi akun belum terverifikasi + rollback atomik
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { hashToken } from '../lib/auth.js'
import {
  kirimEmailResetPassword,
  kirimEmailTransaksional,
  urlDasarAplikasi,
} from '../lib/mailer.js'
import { bersihkanMemoriRateLimit } from '../lib/rateLimit.js'

process.env.JWT_SECRET = 'rahasia-uji-forgot-password-warismu-32-byte-2026'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:6543/warismu'

function buatSimulatorDb(opsi = {}) {
  const users = new Map()
  const authTokens = new Map()
  const authSessions = new Map()
  const emailTerkirim = []

  async function queryFn(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim()

    if (q.includes('auth_rate_limits')) throw new Error('USE_MEMORY_RATE_LIMIT')

    if (q.startsWith('SELECT') && q.includes('FROM users WHERE lower(email) = $1')) {
      const target = String(params[0] ?? '').toLowerCase()
      for (const u of users.values()) {
        if (String(u.email ?? '').toLowerCase() === target) return { rowCount: 1, rows: [{ ...u }] }
      }
      return { rowCount: 0, rows: [] }
    }

    if (q.startsWith('INSERT INTO users')) {
      const [nama, email, password_hash] = params
      const u = {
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
      users.set(u.id, u)
      return { rowCount: 1, rows: [{ ...u }] }
    }

    if (q.startsWith("UPDATE users SET status = 'active'")) {
      const u = users.get(params[0])
      if (!u || u.status === 'suspended') return { rowCount: 0, rows: [] }
      u.status = 'active'
      u.email_verified_at = u.email_verified_at || new Date().toISOString()
      u.updated_at = new Date().toISOString()
      return { rowCount: 1, rows: [{ id: u.id }] }
    }

    if (q.startsWith('UPDATE users SET password_hash = $2')) {
      if (opsi.gagalUpdateUser) throw new Error('SIMULASI_GAGAL_UPDATE_PASSWORD')
      const [userId, hashBaru] = params
      const u = users.get(userId)
      if (!u || u.status !== 'active' || !u.email_verified_at) return { rowCount: 0, rows: [] }
      u.password_hash = hashBaru
      u.password_changed_at = new Date().toISOString()
      u.updated_at = new Date().toISOString()
      return { rowCount: 1, rows: [{ id: u.id }] }
    }

    if (q.startsWith('INSERT INTO auth_tokens')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      const [user_id, token_hash, expires_at, created_ip] = params
      const row = {
        id: crypto.randomUUID(),
        user_id,
        purpose,
        token_hash,
        expires_at,
        used_at: null,
        created_ip,
      }
      authTokens.set(row.id, row)
      return { rowCount: 1, rows: [row] }
    }

    if (q.startsWith('SELECT') && q.includes('FROM users WHERE id = $1')) {
      const u = users.get(params[0])
      return u ? { rowCount: 1, rows: [{ ...u }] } : { rowCount: 0, rows: [] }
    }

    if (q.includes('FROM auth_tokens') && q.includes('token_hash = $1')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      for (const t of authTokens.values()) {
        if (t.token_hash === params[0] && t.purpose === purpose) {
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

    if (q.startsWith('UPDATE auth_tokens SET used_at = now()')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      if (q.includes('WHERE id = $1')) {
        const t = authTokens.get(params[0])
        if (t && t.purpose === purpose && !t.used_at) {
          t.used_at = new Date().toISOString()
          return { rowCount: 1, rows: [{ id: t.id }] }
        }
        return { rowCount: 0, rows: [] }
      }
      if (q.includes('WHERE token_hash = $1')) {
        let n = 0
        for (const t of authTokens.values()) {
          if (t.token_hash === params[0] && t.purpose === purpose && !t.used_at) {
            t.used_at = new Date().toISOString()
            n++
          }
        }
        return { rowCount: n, rows: [] }
      }
      let n = 0
      for (const t of authTokens.values()) {
        if (t.user_id === params[0] && t.purpose === purpose && !t.used_at) {
          t.used_at = new Date().toISOString()
          n++
        }
      }
      return { rowCount: n, rows: [] }
    }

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
      }
      authSessions.set(s.id, s)
      return { rowCount: 1, rows: [{ id: s.id }] }
    }

    if (q.includes('FROM auth_sessions s JOIN users u')) {
      for (const s of authSessions.values()) {
        if (s.token_hash === params[0]) {
          const u = users.get(s.user_id)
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

    if (q.includes("revoke_reason = 'password_reset'")) {
      let n = 0
      for (const s of authSessions.values()) {
        if (s.user_id === params[0] && !s.revoked_at) {
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'password_reset'
          n++
        }
      }
      return { rowCount: n, rows: [] }
    }

    if (q.includes("revoke_reason = 'reuse_detected'")) {
      let n = 0
      for (const s of authSessions.values()) {
        if (s.family_id === params[0] && !s.revoked_at) {
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'reuse_detected'
          n++
        }
      }
      return { rowCount: n, rows: [] }
    }

    throw new Error('SQL tidak ditangani simulator: ' + q)
  }

  // Transaksi dengan snapshot rollback sungguhan untuk menguji atomisitas DB
  async function withTransaction(fn) {
    const snapUsers = new Map([...users.entries()].map(([k, v]) => [k, { ...v }]))
    const snapTokens = new Map([...authTokens.entries()].map(([k, v]) => [k, { ...v }]))
    const snapSessions = new Map([...authSessions.entries()].map(([k, v]) => [k, { ...v }]))
    try {
      return await fn(queryFn)
    } catch (err) {
      users.clear()
      for (const [k, v] of snapUsers) users.set(k, v)
      authTokens.clear()
      for (const [k, v] of snapTokens) authTokens.set(k, v)
      authSessions.clear()
      for (const [k, v] of snapSessions) authSessions.set(k, v)
      throw err
    }
  }

  const handler = buatHandlerAuth({
    queryFn,
    withTransaction,
    konfigurasiKurang: () => false,
    apakahProviderEmailSiap: opsi.emailSiap ?? (() => true),
    kirimEmailVerifikasi: async (p) => {
      emailTerkirim.push({ jenis: 'verify', ...p })
      return { ok: true, provider: 'mock' }
    },
    kirimEmailResetPassword:
      opsi.kirimReset ||
      (async (p) => {
        emailTerkirim.push({ jenis: 'reset', ...p })
        return { ok: true, provider: 'mock' }
      }),
  })

  return { users, authTokens, authSessions, emailTerkirim, handler }
}

function panggil(handler, action, { body = {}, headers = {} } = {}) {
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
    handler({ method: 'POST', url: `/api/auth/${action}`, headers, body }, res, action)
  })
}

function ambilRtCookie(setCookie) {
  const m = /warismu_rt=([^;]*)/.exec(setCookie || '')
  return m ? decodeURIComponent(m[1]) : ''
}

async function buatUserAktif(sim, email = 'salma@gmail.com', password = 'SandiAwal2026') {
  await panggil(sim.handler, 'register', {
    body: { nama: 'Salma Azzahra', email, password, confirmPassword: password },
  })
  const verif = sim.emailTerkirim.find((e) => e.jenis === 'verify' && e.email === email)
  await panggil(sim.handler, 'verify-email', { body: { token: verif.token } })
}

test('FP-01, FP-02, FP-03: Forgot password (terdaftar vs tidak terdaftar anti-enumerasi & email tidak valid)', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorDb()
  await buatUserAktif(sim, 'salma@gmail.com')

  // FP-03: Format email tidak valid -> 400
  const rInvalid = await panggil(sim.handler, 'forgot-password', { body: { email: 'bukan-email' } })
  assert.equal(rInvalid.status, 400)
  assert.equal(rInvalid.data.code, 'VALIDATION_ERROR')

  // FP-01: Email terdaftar -> 200, token hash tersimpan di DB, email reset terkirim, token TIDAK ada di body respons
  const rTerdaftar = await panggil(sim.handler, 'forgot-password', {
    body: { email: '  SALMA@Gmail.com ' },
  })
  assert.equal(rTerdaftar.status, 200)
  assert.equal(rTerdaftar.data.ok, true)
  assert.equal(rTerdaftar.data.token, undefined)

  const resetEmail = sim.emailTerkirim.find((e) => e.jenis === 'reset')
  assert.ok(resetEmail)
  assert.equal(resetEmail.token.length, 64)

  const tokenDb = [...sim.authTokens.values()].find((t) => t.purpose === 'password_reset')
  assert.ok(tokenDb)
  assert.notEqual(tokenDb.token_hash, resetEmail.token)
  assert.equal(tokenDb.token_hash, hashToken(resetEmail.token))

  // FP-02: Email tidak terdaftar -> 200 dengan pesan identik (anti-enumerasi) dan TIDAK mengirim email
  const jumlahSebelum = sim.emailTerkirim.length
  const rTakAda = await panggil(sim.handler, 'forgot-password', {
    body: { email: 'tidak.terdaftar@gmail.com' },
  })
  assert.equal(rTakAda.status, 200)
  assert.equal(rTakAda.data.message, rTerdaftar.data.message)
  assert.equal(sim.emailTerkirim.length, jumlahSebelum)
})

test('FP-04, FP-05, FP-06, FP-07: Validasi token (valid, tidak valid, kedaluwarsa, & sudah digunakan)', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorDb()
  await buatUserAktif(sim, 'salma@gmail.com')
  await panggil(sim.handler, 'forgot-password', { body: { email: 'salma@gmail.com' } })
  const tokenValid = sim.emailTerkirim.find((e) => e.jenis === 'reset').token

  // FP-04: validate-reset-token pada token valid -> 200 valid:true tanpa menandai terpakai
  const rValid = await panggil(sim.handler, 'validate-reset-token', { body: { token: tokenValid } })
  assert.equal(rValid.status, 200)
  assert.equal(rValid.data.valid, true)
  assert.ok(rValid.data.expiresAt)

  // FP-05: Token format salah & token hex acak tak terdaftar -> 400 INVALID_TOKEN
  const rFormatSalah = await panggil(sim.handler, 'validate-reset-token', { body: { token: 'pendek' } })
  assert.equal(rFormatSalah.status, 400)
  assert.equal(rFormatSalah.data.code, 'INVALID_TOKEN')

  const rTakAda = await panggil(sim.handler, 'validate-reset-token', { body: { token: 'a'.repeat(64) } })
  assert.equal(rTakAda.status, 400)
  assert.equal(rTakAda.data.code, 'INVALID_TOKEN')

  // FP-06: Token kedaluwarsa -> 410 TOKEN_EXPIRED (baik pada validate maupun reset)
  const barisToken = [...sim.authTokens.values()].find((t) => t.purpose === 'password_reset')
  const expiresAsli = barisToken.expires_at
  barisToken.expires_at = new Date(Date.now() - 5_000).toISOString()

  const rValExp = await panggil(sim.handler, 'validate-reset-token', { body: { token: tokenValid } })
  assert.equal(rValExp.status, 410)
  assert.equal(rValExp.data.code, 'TOKEN_EXPIRED')

  const rResetExp = await panggil(sim.handler, 'reset-password', {
    body: { token: tokenValid, password: 'PasswordBaru2026', confirmPassword: 'PasswordBaru2026' },
  })
  assert.equal(rResetExp.status, 410)
  assert.equal(rResetExp.data.code, 'TOKEN_EXPIRED')

  // Pulihkan expires_at, pakai token sekali, lalu uji FP-07 (digunakan kembali)
  barisToken.expires_at = expiresAsli
  const rPakai1 = await panggil(sim.handler, 'reset-password', {
    body: { token: tokenValid, password: 'PasswordBaru2026', confirmPassword: 'PasswordBaru2026' },
  })
  assert.equal(rPakai1.status, 200)

  const rValUlang = await panggil(sim.handler, 'validate-reset-token', { body: { token: tokenValid } })
  assert.equal(rValUlang.status, 400)
  assert.equal(rValUlang.data.code, 'TOKEN_ALREADY_USED')

  const rResetUlang = await panggil(sim.handler, 'reset-password', {
    body: { token: tokenValid, password: 'PasswordLain2026', confirmPassword: 'PasswordLain2026' },
  })
  assert.equal(rResetUlang.status, 400)
  assert.equal(rResetUlang.data.code, 'TOKEN_ALREADY_USED')
})

test('FP-08, FP-09, FP-10, FP-11, FP-15: Reset password atomik, login baru vs lama, konfirmasi wajib, invalidasi sesi lama, & rollback', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorDb()
  await buatUserAktif(sim, 'salma@gmail.com', 'SandiAwal2026')

  // Login di 2 perangkat sebelum reset
  const loginA = await panggil(sim.handler, 'login', {
    body: { email: 'salma@gmail.com', password: 'SandiAwal2026' },
  })
  const loginB = await panggil(sim.handler, 'login', {
    body: { email: 'salma@gmail.com', password: 'SandiAwal2026' },
  })
  const rtA = ambilRtCookie(loginA.headers['set-cookie'])
  const rtB = ambilRtCookie(loginB.headers['set-cookie'])

  await panggil(sim.handler, 'forgot-password', { body: { email: 'salma@gmail.com' } })
  const token = sim.emailTerkirim.find((e) => e.jenis === 'reset').token

  // FP-11: Konfirmasi tidak cocok & konfirmasi tidak dikirim -> 400 VALIDATION_ERROR
  const rMismatch = await panggil(sim.handler, 'reset-password', {
    body: { token, password: 'SandiBaru2026', confirmPassword: 'SandiBeda2026' },
  })
  assert.equal(rMismatch.status, 400)
  assert.equal(rMismatch.data.code, 'VALIDATION_ERROR')

  const rNoConfirm = await panggil(sim.handler, 'reset-password', {
    body: { token, password: 'SandiBaru2026' },
  })
  assert.equal(rNoConfirm.status, 400)
  assert.equal(rNoConfirm.data.code, 'VALIDATION_ERROR')

  // FP-08: Reset berhasil (tanpa auto-login, cookie dihapus)
  const rOk = await panggil(sim.handler, 'reset-password', {
    body: { token, password: 'SandiBaru2026', confirmPassword: 'SandiBaru2026' },
  })
  assert.equal(rOk.status, 200)
  assert.equal(rOk.data.accessToken, undefined)
  assert.ok(rOk.headers['set-cookie'].includes('Max-Age=0'))

  // FP-15: Seluruh sesi lama (Perangkat A & B) langsung tertolak saat refresh
  assert.equal(
    (await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtA}` } })).status,
    401,
  )
  assert.equal(
    (await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtB}` } })).status,
    401,
  )

  // FP-10: Password lama ditolak (401)
  assert.equal(
    (await panggil(sim.handler, 'login', { body: { email: 'salma@gmail.com', password: 'SandiAwal2026' } })).status,
    401,
  )

  // FP-09: Password baru berhasil login (200)
  assert.equal(
    (await panggil(sim.handler, 'login', { body: { email: 'salma@gmail.com', password: 'SandiBaru2026' } })).status,
    200,
  )

  // FP-15b: Akun belum terverifikasi email TIDAK bisa bypass verifikasi lewat forgot-password
  bersihkanMemoriRateLimit()
  await panggil(sim.handler, 'register', {
    body: {
      nama: 'Belum Verif',
      email: 'pending@gmail.com',
      password: 'Password123',
      confirmPassword: 'Password123',
    },
  })
  const jumlahResetSebelum = sim.emailTerkirim.filter((e) => e.jenis === 'reset').length
  const rPending = await panggil(sim.handler, 'forgot-password', {
    body: { email: 'pending@gmail.com' },
  })
  assert.equal(rPending.status, 200) // Anti-enumerasi tetap 200
  assert.equal(
    sim.emailTerkirim.filter((e) => e.jenis === 'reset').length,
    jumlahResetSebelum,
    'Akun pending_verification tidak boleh menerima token reset password',
  )

  // FP-15c: Rollback atomik bila UPDATE users gagal di tengah transaksi reset
  bersihkanMemoriRateLimit()
  const simGagal = buatSimulatorDb({ gagalUpdateUser: true })
  await buatUserAktif(simGagal, 'atomic@gmail.com', 'SandiAwal2026')
  await panggil(simGagal.handler, 'forgot-password', { body: { email: 'atomic@gmail.com' } })
  const tokAtomic = simGagal.emailTerkirim.find((e) => e.jenis === 'reset').token
  const barisSebelum = [...simGagal.authTokens.values()].find((t) => t.purpose === 'password_reset')
  assert.equal(barisSebelum.used_at, null)

  const rFailTx = await panggil(simGagal.handler, 'reset-password', {
    body: { token: tokAtomic, password: 'SandiBaru2026', confirmPassword: 'SandiBaru2026' },
  })
  assert.equal(rFailTx.status, 500)
  const barisSesudah = [...simGagal.authTokens.values()].find((t) => t.purpose === 'password_reset')
  assert.equal(barisSesudah.used_at, null, 'Token reset harus di-rollback bila UPDATE users gagal')
})

test('FP-12: Rate limiting bekerja pada forgot-password (cooldown & IP) dan reset-password', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorDb()
  await buatUserAktif(sim, 'limit@gmail.com')

  // Permintaan 1 lolos, permintaan 2 langsung kena cooldown 60 detik (429)
  const f1 = await panggil(sim.handler, 'forgot-password', { body: { email: 'limit@gmail.com' } })
  assert.equal(f1.status, 200)
  const f2 = await panggil(sim.handler, 'forgot-password', { body: { email: 'limit@gmail.com' } })
  assert.equal(f2.status, 429)
  assert.equal(f2.data.code, 'RATE_LIMITED')
  assert.ok(f2.data.retryAfterSeconds > 0)

  // Reset password > 5x per IP -> 429 RATE_LIMITED
  for (let i = 0; i < 5; i++) {
    const r = await panggil(sim.handler, 'reset-password', {
      body: { token: 'b'.repeat(64), password: 'Password123', confirmPassword: 'Password123' },
    })
    assert.equal(r.status, 400)
  }
  const rKe6 = await panggil(sim.handler, 'reset-password', {
    body: { token: 'b'.repeat(64), password: 'Password123', confirmPassword: 'Password123' },
  })
  assert.equal(rKe6.status, 429)
  assert.equal(rKe6.data.code, 'RATE_LIMITED')
})

test('FP-13 & FP-14: Email Google Apps Script berhasil (HTTPS prod) & gagal/kosong TANPA Console Fallback atau kebocoran token', async () => {
  const envBackup = { ...process.env }
  const fetchAsli = globalThis.fetch
  const logAsli = console.log
  const errAsli = console.error
  const rekamanLog = []

  console.log = (...args) => rekamanLog.push(args.join(' '))
  console.error = (...args) => rekamanLog.push(args.join(' '))

  try {
    // Cek pemaksaan HTTPS pada production dari APP_BASE_URL (tanpa hardcode domain)
    process.env.NODE_ENV = 'production'
    process.env.APP_BASE_URL = 'http://warismu.example.id'
    assert.equal(urlDasarAplikasi({}), 'https://warismu.example.id')
    process.env.APP_BASE_URL = 'http://localhost:5173'
    assert.equal(urlDasarAplikasi({}), 'http://localhost:5173')

    // FP-13: Google Apps Script mock berhasil & mengirim payload bertanda tangan HMAC
    process.env.APP_BASE_URL = 'https://warismu.example.id'
    process.env.EMAIL_PROVIDER = 'google_apps_script'
    process.env.GOOGLE_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbFpTestWarisMu/exec'
    process.env.GOOGLE_APPS_SCRIPT_SECRET = 'rahasia-fp13-gas-warismu-minimal-32-karakter-2026'

    let payloadTerkirim = null
    globalThis.fetch = async (url, init) => {
      assert.equal(url, 'https://script.google.com/macros/s/AKfycbFpTestWarisMu/exec')
      payloadTerkirim = JSON.parse(init.body)
      return new Response(JSON.stringify({ ok: true, messageId: 'gas-msg-123' }), { status: 200 })
    }

    const tokenRahasia = 'f'.repeat(64)
    const hasilOk = await kirimEmailResetPassword({
      email: 'salma@gmail.com',
      nama: 'Salma',
      token: tokenRahasia,
    })
    assert.equal(hasilOk.ok, true)
    assert.equal(hasilOk.provider, 'google_apps_script')
    assert.equal(payloadTerkirim.type, 'password_reset')
    assert.equal(payloadTerkirim.to, 'salma@gmail.com')
    assert.equal(payloadTerkirim.token, tokenRahasia)
    assert.equal(payloadTerkirim.ttlMinutes, 30)

    // FP-14a: Provider gagal HTTP 500 -> ok:false (TIDAK fallback ke console success!)
    globalThis.fetch = async () => new Response('Provider Down', { status: 500 })
    const hasilGagalHttp = await kirimEmailResetPassword({
      email: 'salma@gmail.com',
      nama: 'Salma',
      token: tokenRahasia,
    })
    assert.equal(hasilGagalHttp.ok, false)
    assert.equal(hasilGagalHttp.code, 'EMAIL_PROVIDER_HTTP_ERROR')

    // FP-14b: Secret kosong -> ok:false EMAIL_PROVIDER_NOT_CONFIGURED (NO Console Fallback!)
    delete process.env.GOOGLE_APPS_SCRIPT_SECRET
    const hasilTanpaKey = await kirimEmailTransaksional({
      type: 'password_reset',
      kepadaEmail: 'salma@gmail.com',
      kepadaNama: 'Salma',
      token: tokenRahasia,
    })
    assert.equal(hasilTanpaKey.ok, false)
    assert.equal(hasilTanpaKey.code, 'EMAIL_PROVIDER_NOT_CONFIGURED')

    // Pastikan TIDAK ADA raw token yang tercetak ke console.log atau console.error!
    const semuaLog = rekamanLog.join('\n')
    assert.equal(semuaLog.includes(tokenRahasia), false, 'Raw reset token dilarang keras muncul di log!')

    // Pulihkan NODE_ENV sebelum menjalankan simulator DB in-memory (mode produksi menolak fallback memori rateLimit)
    if (envBackup.NODE_ENV === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = envBackup.NODE_ENV

    // FP-14c: End-to-end forgot-password saat provider email gagal -> 503 & token langsung diinvalidasi
    bersihkanMemoriRateLimit()
    const simGagalEmail = buatSimulatorDb({
      kirimReset: async () => ({ ok: false, code: 'BREVO_HTTP_ERROR', error: 'Brevo 500' }),
    })
    await buatUserAktif(simGagalEmail, 'salma@gmail.com')

    const r503 = await panggil(simGagalEmail.handler, 'forgot-password', {
      body: { email: 'salma@gmail.com' },
    })
    assert.equal(r503.status, 503)
    assert.equal(r503.data.code, 'EMAIL_SERVICE_UNAVAILABLE')

    const tokenTersisaAktif = [...simGagalEmail.authTokens.values()].filter(
      (t) => t.purpose === 'password_reset' && !t.used_at,
    )
    assert.equal(
      tokenTersisaAktif.length,
      0,
      'Token reset yang gagal dikirim melalui email harus langsung diinvalidasi di database',
    )

    // FP-14d: Jika provider email belum dikonfigurasi sama sekali -> 503 konsisten untuk email terdaftar & tak terdaftar (anti-enumerasi)
    bersihkanMemoriRateLimit()
    const simTanpaProvider = buatSimulatorDb({ emailSiap: () => false })
    await buatUserAktif(simTanpaProvider, 'salma@gmail.com')

    const rUnconf1 = await panggil(simTanpaProvider.handler, 'forgot-password', {
      body: { email: 'salma@gmail.com' },
    })
    const rUnconf2 = await panggil(simTanpaProvider.handler, 'forgot-password', {
      body: { email: 'tidakada@gmail.com' },
    })
    assert.equal(rUnconf1.status, 503)
    assert.equal(rUnconf2.status, 503)
    assert.equal(rUnconf1.data.code, 'EMAIL_SERVICE_UNAVAILABLE')
    assert.equal(rUnconf2.data.code, 'EMAIL_SERVICE_UNAVAILABLE')
  } finally {
    console.log = logAsli
    console.error = errAsli
    globalThis.fetch = fetchAsli
    for (const k of Object.keys(process.env)) {
      if (!(k in envBackup)) delete process.env[k]
    }
    Object.assign(process.env, envBackup)
  }
})

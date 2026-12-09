// ============================================================================
// SUITE PENGUJIAN MIGRASI EMAIL AUTH WARISMU KE GOOGLE APPS SCRIPT (MailApp)
// ----------------------------------------------------------------------------
// Mengeksekusi `google-apps-script/Code.gs` secara langsung di sandbox VM Node.js
// bersama backend `api/auth/[action].js`, `api/kontak.js`, dan `lib/mailer.js`
// untuk memverifikasi protokol HMAC-SHA256, multi-penerima, token lifecycle,
// rate limiting, kuota, dan nol kebocoran rahasia.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { buatHandlerKontak } from '../api/kontak.js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { hashToken } from '../lib/auth.js'
import {
  buatTandaTanganAppsScript,
  kirimEmailKontak,
  kirimEmailResetPassword,
  kirimEmailVerifikasi,
  validasiKonfigurasiEmail,
} from '../lib/mailer.js'
import { bersihkanMemoriRateLimit } from '../lib/rateLimit.js'

const AKAR = process.cwd()
const GAS_URL_UJI = 'https://script.google.com/macros/s/AKfycbTestDeploymentIdWarisMu123456/exec'
const GAS_SECRET_UJI = 'rahasia-shared-secret-gas-warismu-minimal-32-karakter-2026'

process.env.JWT_SECRET = 'rahasia-jwt-uji-gas-warismu-minimal-32-karakter-2026'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:6543/warismu'

function denganEnvSementara(patch, fn) {
  const backup = { ...process.env }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const k of Object.keys(process.env)) {
        if (!(k in backup)) delete process.env[k]
      }
      Object.assign(process.env, backup)
    })
}

/**
 * Memuat dan menjalankan source code nyata `google-apps-script/Code.gs`
 * dengan mock API bawaan Apps Script (PropertiesService, CacheService, Utilities,
 * MailApp, ContentService, Logger) agar seluruh logika Code.gs teruji nyata.
 */
function buatRuntimeAppsScript(propsAwal = {}, opsi = {}) {
  const codeSrc = fs.readFileSync(path.join(AKAR, 'google-apps-script/Code.gs'), 'utf8')
  const props = new Map(Object.entries(propsAwal))
  const cache = new Map()
  const terkirim = []
  const logs = []
  let sisaKuota = opsi.initialQuota ?? 100
  const effectiveUserEmail = opsi.effectiveUserEmail ?? 'warisanmu12@gmail.com'

  function bufKeSignedBytes(buf) {
    return Array.from(buf, (b) => (b > 127 ? b - 256 : b))
  }

  const sandbox = {
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    Error,
    isFinite,
    encodeURIComponent,
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(k) {
            return props.has(k) ? props.get(k) : null
          },
          setProperty(k, v) {
            props.set(k, String(v))
          },
        }
      },
    },
    CacheService: {
      getScriptCache() {
        return {
          get(k) {
            const item = cache.get(k)
            if (!item) return null
            if (Date.now() > item.exp) {
              cache.delete(k)
              return null
            }
            return item.val
          },
          put(k, v, ttlSec) {
            cache.set(k, { val: String(v), exp: Date.now() + Number(ttlSec || 600) * 1000 })
          },
        }
      },
    },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeHmacSha256Signature(msg, secret) {
        const digest = crypto.createHmac('sha256', String(secret)).update(String(msg), 'utf8').digest()
        return bufKeSignedBytes(digest)
      },
      computeDigest(_alg, value) {
        const digest = crypto.createHash('sha256').update(String(value), 'utf8').digest()
        return bufKeSignedBytes(digest)
      },
    },
    Session: {
      getEffectiveUser() {
        return {
          getEmail() {
            return effectiveUserEmail
          },
        }
      },
    },
    MailApp: {
      getRemainingDailyQuota() {
        return sisaKuota
      },
      sendEmail(opts) {
        if (sisaKuota <= 0) throw new Error('Quota exceeded')
        sisaKuota -= 1
        terkirim.push({ ...opts })
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          _text: String(text),
          _mime: 'text/plain',
          setMimeType(m) {
            this._mime = m
            return this
          },
          getContent() {
            return this._text
          },
        }
      },
    },
    Logger: {
      log(msg) {
        logs.push(String(msg))
      },
    },
  }

  vm.createContext(sandbox)
  vm.runInContext(codeSrc, sandbox, { filename: 'google-apps-script/Code.gs' })

  return {
    doGet: () => JSON.parse(sandbox.doGet().getContent()),
    doPostRaw: (contents) => JSON.parse(sandbox.doPost({ postData: { contents } }).getContent()),
    checkEmailQuota: () => sandbox.checkEmailQuota(),
    terkirim,
    logs,
    setQuota(n) {
      sisaKuota = n
    },
    buatFetchBridge() {
      return async (url, init) => {
        assert.equal(url, GAS_URL_UJI)
        assert.equal(init.method, 'POST')
        assert.equal(init.redirect, 'follow')
        const out = sandbox.doPost({ postData: { contents: init.body } })
        // Google Apps Script Web App selalu mengembalikan HTTP 200 dengan JSON payload
        return new Response(out.getContent(), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })
      }
    },
  }
}

function buatSimulatorDbAuth() {
  const users = new Map()
  const authTokens = new Map()
  const authSessions = new Map()
  const rateLimits = new Map()

  async function queryFn(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim()
    if (q.includes('auth_rate_limits')) {
      const key = params[0]
      if (q.startsWith('DELETE FROM auth_rate_limits')) {
        rateLimits.delete(key)
        return { rowCount: 1, rows: [] }
      }
      if (q.startsWith('SELECT')) {
        const row = rateLimits.get(key)
        return row ? { rowCount: 1, rows: [{ ...row }] } : { rowCount: 0, rows: [] }
      }
      const prev = rateLimits.get(key)
      const nowIso = new Date().toISOString()
      const next = {
        key,
        attempts: (prev?.attempts || 0) + 1,
        first_attempt_at: prev?.first_attempt_at || nowIso,
        last_attempt_at: nowIso,
        blocked_until: null,
      }
      rateLimits.set(key, next)
      return { rowCount: 1, rows: [{ ...next }] }
    }

    if (q.startsWith('SELECT') && q.includes('FROM users WHERE lower(email) = $1')) {
      const target = String(params[0] ?? '').toLowerCase()
      for (const u of users.values()) {
        if (String(u.email ?? '').toLowerCase() === target) return { rowCount: 1, rows: [{ ...u }] }
      }
      return { rowCount: 0, rows: [] }
    }
    if (q.startsWith('SELECT') && q.includes('FROM users WHERE id = $1')) {
      const u = users.get(params[0])
      return u ? { rowCount: 1, rows: [{ ...u }] } : { rowCount: 0, rows: [] }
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
      return { rowCount: 1, rows: [{ id: u.id }] }
    }
    if (q.startsWith('UPDATE users SET password_hash = $2')) {
      const [uid, hashBaru] = params
      const u = users.get(uid)
      if (!u || u.status !== 'active' || !u.email_verified_at) return { rowCount: 0, rows: [] }
      u.password_hash = hashBaru
      u.password_changed_at = new Date().toISOString()
      return { rowCount: 1, rows: [{ id: u.id }] }
    }
    if (q.startsWith('INSERT INTO auth_tokens')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      const [user_id, token_hash, expires_at, created_ip] = params
      const t = { id: crypto.randomUUID(), user_id, purpose, token_hash, expires_at, used_at: null, created_ip }
      authTokens.set(t.id, t)
      return { rowCount: 1, rows: [{ ...t }] }
    }
    if (q.includes('FROM auth_tokens') && q.includes('token_hash = $1')) {
      const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
      for (const t of authTokens.values()) {
        if (t.token_hash === params[0] && t.purpose === purpose) {
          if (q.includes('JOIN users')) {
            const u = users.get(t.user_id)
            if (!u) return { rowCount: 0, rows: [] }
            return { rowCount: 1, rows: [{ ...t, status: u.status, email_verified_at: u.email_verified_at }] }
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
    if (q.includes('FROM auth_sessions s JOIN users u') && q.includes('WHERE s.id = $1 AND s.user_id = $2')) {
      const s = authSessions.get(params[0])
      if (!s || s.user_id !== params[1]) return { rowCount: 0, rows: [] }
      const u = users.get(s.user_id)
      return {
        rowCount: 1,
        rows: [
          {
            id: s.id,
            revoked_at: s.revoked_at,
            expires_at: s.expires_at,
            status: u.status,
            email_verified_at: u.email_verified_at,
            password_changed_at: u.password_changed_at,
          },
        ],
      }
    }
    if (q.includes('FROM auth_sessions s JOIN users u') && q.includes('WHERE s.token_hash = $1')) {
      for (const s of authSessions.values()) {
        if (s.token_hash === params[0]) {
          const u = users.get(s.user_id)
          return {
            rowCount: 1,
            rows: [{ ...s, nama: u.nama, email: u.email, status: u.status, email_verified_at: u.email_verified_at }],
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
    if (q.startsWith('SELECT id, data_json, created_at FROM sessions WHERE user_id = $1')) {
      return { rowCount: 0, rows: [] }
    }
    throw new Error('SQL tidak ditangani simulator GAS: ' + q)
  }

  return {
    users,
    authTokens,
    authSessions,
    authHandler: buatHandlerAuth({ queryFn, konfigurasiKurang: () => false }),
    riwayatHandler: buatHandlerRiwayat({ queryFn, konfigurasiKurang: () => false }),
  }
}

function panggil(handler, { method = 'POST', url = '/api/auth/register', headers = {}, body = {} }, aksi) {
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
    handler({ method, url, headers, body, socket: { remoteAddress: '127.0.0.1' } }, res, aksi)
  })
}

function ekstrakToken(teks) {
  const m = /[?&]token=([a-f0-9]{64})/i.exec(String(teks || ''))
  return m ? m[1] : ''
}

// ============================================================================
// GAS-01: Registrasi & Verifikasi 2 Email Berbeda (End-to-End Backend <-> Code.gs)
// ============================================================================
test('GAS-01: Registrasi & verifikasi akun berjalan penuh untuk dua email berbeda via Google Apps Script', async () => {
  const fetchAsli = globalThis.fetch
  const gas = buatRuntimeAppsScript({
    GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
    APP_BASE_URL: 'https://warismu.vercel.app',
    SENDER_NAME: 'WarisMu',
  })

  try {
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        APP_BASE_URL: 'https://warismu.vercel.app',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_UJI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
      },
      async () => {
        bersihkanMemoriRateLimit()
        globalThis.fetch = gas.buatFetchBridge()
        const sim = buatSimulatorDbAuth()

        // 1. Registrasi email pertama
        const reg1 = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/register',
            body: {
              nama: 'Aisyah Rahma',
              email: 'pengguna.pertama@gmail.com',
              password: 'PasswordSatu1',
              confirmPassword: 'PasswordSatu1',
            },
          },
          'register',
        )
        assert.equal(reg1.status, 201)
        assert.equal(reg1.data.emailSent, true)
        assert.equal(gas.terkirim.length, 1)
        assert.equal(gas.terkirim[0].to, 'pengguna.pertama@gmail.com')
        assert.ok(gas.terkirim[0].htmlBody.includes('WARISMU — ASISTEN WARIS ISLAM'))
        assert.ok(gas.terkirim[0].htmlBody.includes('24 jam'))
        assert.ok(gas.terkirim[0].htmlBody.includes('abaikan pesan email ini'))
        const tok1 = ekstrakToken(gas.terkirim[0].body)
        assert.equal(tok1.length, 64)

        // 2. Registrasi email kedua yang berbeda (bukan Gmail pemilik)
        const reg2 = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/register',
            body: {
              nama: 'Budi Pratama',
              email: 'pengguna.kedua@yahoo.co.id',
              password: 'PasswordDua2',
              confirmPassword: 'PasswordDua2',
            },
          },
          'register',
        )
        assert.equal(reg2.status, 201)
        assert.equal(reg2.data.emailSent, true)
        assert.equal(gas.terkirim.length, 2)
        assert.equal(gas.terkirim[1].to, 'pengguna.kedua@yahoo.co.id')
        const tok2 = ekstrakToken(gas.terkirim[1].body)
        assert.equal(tok2.length, 64)
        assert.notEqual(tok1, tok2)

        // 3. Akun belum terverifikasi TIDAK bisa login (403 EMAIL_NOT_VERIFIED)
        const loginBelumVerif = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/login',
            body: { email: 'pengguna.pertama@gmail.com', password: 'PasswordSatu1' },
          },
          'login',
        )
        assert.equal(loginBelumVerif.status, 403)
        assert.equal(loginBelumVerif.data.code, 'EMAIL_NOT_VERIFIED')

        // 4. Token kedaluwarsa ditolak (410 TOKEN_EXPIRED)
        const recTok1 = [...sim.authTokens.values()].find((t) => t.token_hash === hashToken(tok1))
        const expAsli = recTok1.expires_at
        recTok1.expires_at = new Date(Date.now() - 60_000).toISOString()
        const verifExp = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tok1 } },
          'verify-email',
        )
        assert.equal(verifExp.status, 410)
        assert.equal(verifExp.data.code, 'TOKEN_EXPIRED')

        // 5. Verifikasi akun pertama & kedua berhasil
        recTok1.expires_at = expAsli
        const verif1 = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tok1 } },
          'verify-email',
        )
        assert.equal(verif1.status, 200)

        const verif2 = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tok2 } },
          'verify-email',
        )
        assert.equal(verif2.status, 200)

        // 6. Token yang sudah digunakan ditolak (400 TOKEN_ALREADY_USED)
        const verifUlang = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tok1 } },
          'verify-email',
        )
        assert.equal(verifUlang.status, 400)
        assert.equal(verifUlang.data.code, 'TOKEN_ALREADY_USED')

        // 7. Kedua akun sekarang bisa login
        const login1 = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/login',
            body: { email: 'pengguna.pertama@gmail.com', password: 'PasswordSatu1' },
          },
          'login',
        )
        assert.equal(login1.status, 200)
        assert.ok(login1.data.accessToken)

        const login2 = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/login',
            body: { email: 'pengguna.kedua@yahoo.co.id', password: 'PasswordDua2' },
          },
          'login',
        )
        assert.equal(login2.status, 200)
        assert.ok(login2.data.accessToken)

        // 8. Pastikan tidak ada raw token atau secret di log Code.gs
        const semuaLogGas = gas.logs.join('\n')
        assert.equal(semuaLogGas.includes(tok1), false)
        assert.equal(semuaLogGas.includes(tok2), false)
        assert.equal(semuaLogGas.includes(GAS_SECRET_UJI), false)
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
  }
})

// ============================================================================
// GAS-02: Lupa Password & Reset Password 2 Email Berbeda + Anti-Enumerasi
// ============================================================================
test('GAS-02: Lupa password & reset password berjalan untuk dua email berbeda, anti-enumerasi, & matikan password lama', async () => {
  const fetchAsli = globalThis.fetch
  const gas = buatRuntimeAppsScript({
    GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
    APP_BASE_URL: 'https://warismu.vercel.app',
  })

  try {
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        APP_BASE_URL: 'https://warismu.vercel.app',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_UJI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
      },
      async () => {
        bersihkanMemoriRateLimit()
        globalThis.fetch = gas.buatFetchBridge()
        const sim = buatSimulatorDbAuth()

        // Siapkan 2 pengguna terverifikasi
        for (const [nama, email, password] of [
          ['User Satu', 'reset.satu@gmail.com', 'SandiLama1'],
          ['User Dua', 'reset.dua@outlook.com', 'SandiLama2'],
        ]) {
          await panggil(
            sim.authHandler,
            { url: '/api/auth/register', body: { nama, email, password, confirmPassword: password } },
            'register',
          )
          const tokVerif = ekstrakToken(gas.terkirim[gas.terkirim.length - 1].body)
          const rV = await panggil(
            sim.authHandler,
            { url: '/api/auth/verify-email', body: { token: tokVerif } },
            'verify-email',
          )
          assert.equal(rV.status, 200)
        }
        const jumlahSebelumForgot = gas.terkirim.length

        // 1. Anti-enumerasi: email tidak terdaftar -> respons 200 identik & 0 email terkirim
        const rTakAda = await panggil(
          sim.authHandler,
          { url: '/api/auth/forgot-password', body: { email: 'tidak.terdaftar@example.org' } },
          'forgot-password',
        )
        assert.equal(rTakAda.status, 200)
        assert.equal(gas.terkirim.length, jumlahSebelumForgot)

        // 2. Permintaan reset email pertama & kedua -> masing-masing terima email reset sendiri
        const rF1 = await panggil(
          sim.authHandler,
          { url: '/api/auth/forgot-password', body: { email: 'reset.satu@gmail.com' } },
          'forgot-password',
        )
        const rF2 = await panggil(
          sim.authHandler,
          { url: '/api/auth/forgot-password', body: { email: 'reset.dua@outlook.com' } },
          'forgot-password',
        )
        assert.equal(rF1.status, 200)
        assert.equal(rF2.status, 200)
        assert.equal(rF1.data.message, rTakAda.data.message)
        assert.equal(gas.terkirim.length, jumlahSebelumForgot + 2)

        const emailReset1 = gas.terkirim[jumlahSebelumForgot]
        const emailReset2 = gas.terkirim[jumlahSebelumForgot + 1]
        assert.equal(emailReset1.to, 'reset.satu@gmail.com')
        assert.equal(emailReset2.to, 'reset.dua@outlook.com')
        assert.ok(emailReset1.htmlBody.includes('30 menit'))
        assert.ok(emailReset1.htmlBody.includes('#/reset-password?token='))

        const tokReset1 = ekstrakToken(emailReset1.body)
        const tokReset2 = ekstrakToken(emailReset2.body)
        assert.equal(tokReset1.length, 64)
        assert.equal(tokReset2.length, 64)
        assert.notEqual(tokReset1, tokReset2)

        // 3. Token reset kedaluwarsa ditolak (410)
        const recR2 = [...sim.authTokens.values()].find((t) => t.token_hash === hashToken(tokReset2))
        recR2.expires_at = new Date(Date.now() - 10_000).toISOString()
        const rExp = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/reset-password',
            body: { token: tokReset2, password: 'SandiBaru22', confirmPassword: 'SandiBaru22' },
          },
          'reset-password',
        )
        assert.equal(rExp.status, 410)
        assert.equal(rExp.data.code, 'TOKEN_EXPIRED')

        // 4. Token reset valid dapat digunakan -> langsung nonaktif setelah dipakai
        const rOk = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/reset-password',
            body: { token: tokReset1, password: 'SandiBaru11', confirmPassword: 'SandiBaru11' },
          },
          'reset-password',
        )
        assert.equal(rOk.status, 200)

        // Pakai ulang token reset -> 400 TOKEN_ALREADY_USED
        const rReuse = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/reset-password',
            body: { token: tokReset1, password: 'SandiLain99', confirmPassword: 'SandiLain99' },
          },
          'reset-password',
        )
        assert.equal(rReuse.status, 400)
        assert.equal(rReuse.data.code, 'TOKEN_ALREADY_USED')

        // 5. Password lama tidak lagi berlaku, password baru berhasil login
        const loginLama = await panggil(
          sim.authHandler,
          { url: '/api/auth/login', body: { email: 'reset.satu@gmail.com', password: 'SandiLama1' } },
          'login',
        )
        assert.equal(loginLama.status, 401)
        assert.equal(loginLama.data.code, 'INVALID_CREDENTIALS')

        const loginBaru = await panggil(
          sim.authHandler,
          { url: '/api/auth/login', body: { email: 'reset.satu@gmail.com', password: 'SandiBaru11' } },
          'login',
        )
        assert.equal(loginBaru.status, 200)
        assert.ok(loginBaru.data.accessToken)
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
  }
})

// ============================================================================
// GAS-03: Keamanan Endpoint Code.gs (Auth, Secret Salah, Replay, Rate Limit, Kuota, Phishing URL, Zero Leak)
// ============================================================================
test('GAS-03: Keamanan endpoint Google Apps Script menolak akses tak terautentikasi, secret salah, replay, rate limit, & zero leak', async () => {
  const gas = buatRuntimeAppsScript(
    {
      GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
      APP_BASE_URL: 'https://warismu.vercel.app',
      RATE_LIMIT_PER_RECIPIENT_PER_15M: '2',
      RATE_LIMIT_GLOBAL_PER_MINUTE: '10',
    },
    { initialQuota: 5 },
  )

  // 1. GET ditolak 405
  const rGet = gas.doGet()
  assert.equal(rGet.ok, false)
  assert.equal(rGet.status, 405)

  // 2. Tanpa autentikasi ditolak 401
  const rNoAuth = gas.doPostRaw(
    JSON.stringify({ type: 'verification', to: 'user@example.com', token: 'a'.repeat(64) }),
  )
  assert.equal(rNoAuth.ok, false)
  assert.equal(rNoAuth.status, 401)
  assert.equal(rNoAuth.code, 'UNAUTHORIZED')

  // 3. Shared secret salah ditolak 401 INVALID_SIGNATURE
  const basePayload = {
    type: 'verification',
    to: 'user@example.com',
    recipientName: 'Pengguna',
    token: 'a'.repeat(64),
    appBaseUrl: 'https://warismu.vercel.app',
  }
  const authSalah = buatTandaTanganAppsScript(basePayload, 'secret-yang-salah-minimal-32-karakter-xyz')
  const rWrongSecret = gas.doPostRaw(JSON.stringify({ ...basePayload, auth: authSalah }))
  assert.equal(rWrongSecret.ok, false)
  assert.equal(rWrongSecret.status, 401)
  assert.equal(rWrongSecret.code, 'INVALID_SIGNATURE')

  // 4. Timestamp kedaluwarsa (> 5 menit) ditolak 401 REQUEST_EXPIRED
  const authExp = buatTandaTanganAppsScript(basePayload, GAS_SECRET_UJI, {
    timestamp: Date.now() - 10 * 60 * 1000,
  })
  const rExp = gas.doPostRaw(JSON.stringify({ ...basePayload, auth: authExp }))
  assert.equal(rExp.ok, false)
  assert.equal(rExp.code, 'REQUEST_EXPIRED')

  // 5. Jenis email tidak diizinkan ditolak 400 INVALID_EMAIL_TYPE
  const payloadTipeSalah = { type: 'broadcast_spam', to: 'user@example.com' }
  const rTipe = gas.doPostRaw(
    JSON.stringify({ ...payloadTipeSalah, auth: buatTandaTanganAppsScript(payloadTipeSalah, GAS_SECRET_UJI) }),
  )
  assert.equal(rTipe.ok, false)
  assert.equal(rTipe.code, 'INVALID_EMAIL_TYPE')

  // 6. Format email tidak valid ditolak 400 INVALID_RECIPIENT
  const payloadEmailSalah = { type: 'verification', to: 'bukan-email', token: 'a'.repeat(64) }
  const rEmail = gas.doPostRaw(
    JSON.stringify({ ...payloadEmailSalah, auth: buatTandaTanganAppsScript(payloadEmailSalah, GAS_SECRET_UJI) }),
  )
  assert.equal(rEmail.ok, false)
  assert.equal(rEmail.code, 'INVALID_RECIPIENT')

  // 7. Replay attack (nonce sama dipakai ulang) ditolak 401 REPLAY_DETECTED
  // Sekaligus uji proteksi phishing URL: appBaseUrl tak terdaftar diabaikan & tetap pakai Script Properties APP_BASE_URL
  const payloadPhish = {
    type: 'verification',
    to: 'target@example.com',
    recipientName: 'Target',
    token: 'b'.repeat(64),
    appBaseUrl: 'https://phishing.evil.example',
  }
  const authValid = buatTandaTanganAppsScript(payloadPhish, GAS_SECRET_UJI)
  const rFirst = gas.doPostRaw(JSON.stringify({ ...payloadPhish, auth: authValid }))
  assert.equal(rFirst.ok, true)
  assert.ok(gas.terkirim[0].htmlBody.includes('https://warismu.vercel.app/#/verifikasi-email?token='))
  assert.equal(gas.terkirim[0].htmlBody.includes('phishing.evil.example'), false)

  const rReplay = gas.doPostRaw(JSON.stringify({ ...payloadPhish, auth: authValid }))
  assert.equal(rReplay.ok, false)
  assert.equal(rReplay.code, 'REPLAY_DETECTED')

  // 8. Rate limit per penerima (batas = 2 dalam 15 menit): kirim ke-2 sukses, ke-3 ditolak 429
  const r2 = gas.doPostRaw(
    JSON.stringify({ ...payloadPhish, auth: buatTandaTanganAppsScript(payloadPhish, GAS_SECRET_UJI) }),
  )
  assert.equal(r2.ok, true)
  const r3 = gas.doPostRaw(
    JSON.stringify({ ...payloadPhish, auth: buatTandaTanganAppsScript(payloadPhish, GAS_SECRET_UJI) }),
  )
  assert.equal(r3.ok, false)
  assert.equal(r3.status, 429)
  assert.equal(r3.code, 'EMAIL_PROVIDER_RATE_LIMITED')

  // 9. Kuota habis ditolak 429 EMAIL_QUOTA_EXCEEDED
  gas.setQuota(0)
  const payloadBaru = { type: 'verification', to: 'baru@example.com', token: 'c'.repeat(64) }
  const rQuota = gas.doPostRaw(
    JSON.stringify({ ...payloadBaru, auth: buatTandaTanganAppsScript(payloadBaru, GAS_SECRET_UJI) }),
  )
  assert.equal(rQuota.ok, false)
  assert.equal(rQuota.status, 429)
  assert.equal(rQuota.code, 'EMAIL_QUOTA_EXCEEDED')

  // 10. checkEmailQuota() tidak pernah membocorkan nilai secret
  const infoKuota = gas.checkEmailQuota()
  assert.equal(infoKuota.configured, true)
  assert.equal(infoKuota.hasSecret, true)
  assert.equal(JSON.stringify(infoKuota).includes(GAS_SECRET_UJI), false)

  // 11. Zero secret atau raw token di seluruh log
  const logGabungan = gas.logs.join('\n')
  assert.equal(logGabungan.includes(GAS_SECRET_UJI), false)
  assert.equal(logGabungan.includes('b'.repeat(64)), false)
  assert.equal(logGabungan.includes('a'.repeat(64)), false)

  // 12. Pastikan tidak ada secret / URL rahasia / Resend key di source frontend src/
  function bacaSemuaSrc(dir) {
    let gabungan = ''
    for (const entri of fs.readdirSync(dir, { withFileTypes: true })) {
      const penuh = path.join(dir, entri.name)
      if (entri.isDirectory()) gabungan += bacaSemuaSrc(penuh)
      else if (/\.(js|vue|ts|css|html)$/.test(entri.name)) gabungan += fs.readFileSync(penuh, 'utf8') + '\n'
    }
    return gabungan
  }
  const srcFrontend = bacaSemuaSrc(path.join(AKAR, 'src'))
  assert.equal(srcFrontend.includes('GOOGLE_APPS_SCRIPT_SECRET'), false)
  assert.equal(srcFrontend.includes('GOOGLE_APPS_SCRIPT_URL'), false)
  assert.equal(srcFrontend.includes('RESEND_API_KEY'), false)
  assert.equal(srcFrontend.includes('script.google.com/macros'), false)
})

// ============================================================================
// GAS-04: Formulir Kontak (/api/kontak) & Guard HTML Login Redirect Web App
// ============================================================================
test('GAS-04: /api/kontak mengirim ke warisanmu12@gmail.com via Google Apps Script & menolak respons HTML login', async () => {
  const fetchAsli = globalThis.fetch
  const errAsli = console.error
  console.error = () => {}

  const gas = buatRuntimeAppsScript({
    GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
    APP_BASE_URL: 'https://warismu.vercel.app',
    CONTACT_RECIPIENT_EMAIL: 'warisanmu12@gmail.com',
  })

  try {
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        APP_BASE_URL: 'https://warismu.vercel.app',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_UJI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
        CONTACT_RECIPIENT_EMAIL: undefined,
      },
      async () => {
        globalThis.fetch = gas.buatFetchBridge()
        const handler = buatHandlerKontak({
          cekRateLimit: async () => ({ boleh: true, sisa: 4 }),
          kirimEmailKontak,
        })

        const r = await panggil(handler, {
          url: '/api/kontak',
          body: {
            nama: 'Siti Aminah',
            email: 'siti.aminah@example.com',
            topik: 'Keluhan fitur konsultasi',
            pesan: 'Halo tim WarisMu, terima kasih atas layanannya.',
            website: '',
          },
        })
        assert.equal(r.status, 200)
        assert.equal(r.data.ok, true)
        assert.equal(gas.terkirim.length, 1)
        assert.equal(gas.terkirim[0].to, 'warisanmu12@gmail.com')
        assert.equal(gas.terkirim[0].replyTo, 'siti.aminah@example.com')

        // Simulasi Web App belum diset "Anyone" -> Google balas halaman login HTML 200 OK
        globalThis.fetch = async () =>
          new Response('<!DOCTYPE html><html><body>accounts.google.com ServiceLogin</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          })
        const rHtml = await kirimEmailVerifikasi({
          email: 'user@example.com',
          nama: 'User',
          token: 'd'.repeat(64),
          req: {},
        })
        assert.equal(rHtml.ok, false)
        assert.equal(rHtml.code, 'EMAIL_AUTH_ERROR')
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
    console.error = errAsli
  }
})

// ============================================================================
// GAS-05: Penegakan Akun Pengirim Resmi warisanmu12@gmail.com
// ============================================================================
test('GAS-05: Apps Script & backend menolak akun pengembang pribadi dan memastikan pengirim resmi warisanmu12@gmail.com', async () => {
  const fetchAsli = globalThis.fetch
  const errAsli = console.error
  console.error = () => {}

  try {
    // 1. Jika Code.gs tidak sengaja dideploy dengan Gmail pribadi pengembang -> WAJIB DITOLAK (403 WRONG_SENDER_ACCOUNT, 0 email terkirim)
    const gasAkunSalah = buatRuntimeAppsScript(
      {
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
        APP_BASE_URL: 'https://warismu.vercel.app',
      },
      { effectiveUserEmail: 'developer.pribadi@gmail.com' },
    )

    const quotaSalah = gasAkunSalah.checkEmailQuota()
    assert.equal(quotaSalah.expectedOfficialSender, 'warisanmu12@gmail.com')
    assert.equal(quotaSalah.effectiveSenderEmail, 'developer.pribadi@gmail.com')
    assert.equal(quotaSalah.senderAccountMatches, false)

    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        APP_BASE_URL: 'https://warismu.vercel.app',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_UJI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
      },
      async () => {
        globalThis.fetch = gasAkunSalah.buatFetchBridge()
        const rBlokir = await kirimEmailVerifikasi({
          email: 'pengguna@example.com',
          nama: 'Pengguna',
          token: 'e'.repeat(64),
          req: {},
        })
        assert.equal(rBlokir.ok, false)
        assert.equal(rBlokir.code, 'EMAIL_WRONG_SENDER_ACCOUNT')
        assert.equal(gasAkunSalah.terkirim.length, 0, 'Tidak boleh mengirim email dari akun Gmail pengembang')

        // 2. Jika dideploy dengan akun resmi warisanmu12@gmail.com -> sukses & senderEmail terverifikasi
        const gasResmi = buatRuntimeAppsScript(
          {
            GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_UJI,
            APP_BASE_URL: 'https://warismu.vercel.app',
          },
          { effectiveUserEmail: 'warisanmu12@gmail.com' },
        )
        const quotaResmi = gasResmi.checkEmailQuota()
        assert.equal(quotaResmi.senderAccountMatches, true)
        assert.equal(quotaResmi.effectiveSenderEmail, 'warisanmu12@gmail.com')

        globalThis.fetch = gasResmi.buatFetchBridge()
        const rOk = await kirimEmailResetPassword({
          email: 'pengguna@example.com',
          nama: 'Pengguna',
          token: 'f'.repeat(64),
          req: {},
        })
        assert.equal(rOk.ok, true)
        assert.equal(rOk.senderEmail, 'warisanmu12@gmail.com')
        assert.equal(gasResmi.terkirim.length, 1)
      },
    )

    // 3. Validasi manifest google-apps-script/appsscript.json (least-privilege OAuth scopes & konfigurasi Web App)
    const manifest = JSON.parse(
      fs.readFileSync(path.join(AKAR, 'google-apps-script/appsscript.json'), 'utf8'),
    )
    assert.equal(manifest.runtimeVersion, 'V8')
    assert.equal(manifest.webapp?.executeAs, 'USER_DEPLOYING')
    assert.equal(manifest.webapp?.access, 'ANYONE_ANONYMOUS')
    assert.ok(Array.isArray(manifest.oauthScopes))
    assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail'))
    assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/userinfo.email'))
    assert.equal(manifest.oauthScopes.length, 2, 'OAuth scopes wajib minimal (least-privilege)')
  } finally {
    globalThis.fetch = fetchAsli
    console.error = errAsli
  }
})

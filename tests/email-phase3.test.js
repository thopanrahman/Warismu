// ============================================================================
// SUITE PENGUJIAN FASE 3 — INTEGRASI EMAIL TRANSAKSIONAL WARISMU (C-01)
// ----------------------------------------------------------------------------
// CATATAN KETERBATASAN LINGKUNGAN UJI (TRANSPARANSI):
//   - Pengujian otomatis ini menggunakan mock HTTP provider (`globalThis.fetch`)
//     dan simulator PostgreSQL in-memory agar deterministik tanpa mengirim email
//     sungguhan setiap kali `npm test` dijalankan.
//   - Pengiriman email nyata melalui Brevo/Resend ke kotak masuk asli tetap
//     berstatus integrasi eksternal (dijalankan manual dengan
//     `node tests/integration/email-real.integration.mjs <email>` setelah API key
//     & sender terverifikasi dikonfigurasi oleh pemilik proyek).
//
// CAKUPAN 16 SKENARIO WAJIB FASE 3:
//   E3-01: Pengiriman email verifikasi & reset password berhasil (Brevo & Resend, HTML + teks, 1x send)
//   E3-02: API key tidak tersedia & penolakan auto-switch diam-diam antar provider
//   E3-03: API key salah (HTTP 401/403 -> EMAIL_AUTH_ERROR), HTTP error (500/429), timeout, & unreachable
//   E3-04: Keamanan URL produksi (tolak localhost, paksa HTTPS) & validasi pengirim (tolak vercel.app, onboarding@resend.dev prod)
//   E3-05: Alur end-to-end verifikasi email (daftar, resend batalkan token lama, expired, reuse, invalid)
//   E3-06: Alur end-to-end forgot/reset password (anti-enumerasi, expired, reuse, ubah sandi, cabut semua sesi RT+AT)
//   E3-07: Kegagalan provider tidak menghasilkan sukses palsu, menginvalidasi token DB, & zero secret leak di log
//   E3-08: Perlindungan referrer policy, URL token scrubbing, & timeout frontend pada halaman verifikasi/reset
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  apakahProviderEmailSiap,
  kirimEmailResetPassword,
  kirimEmailTransaksional,
  kirimEmailVerifikasi,
  validasiKonfigurasiEmail,
  validasiUrlAplikasi,
} from '../lib/mailer.js'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { hashToken } from '../lib/auth.js'
import { bersihkanMemoriRateLimit } from '../lib/rateLimit.js'

process.env.JWT_SECRET = 'rahasia-uji-fase3-email-warismu-minimal-32-byte-2026'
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

function buatSimulatorAuthEmail() {
  const users = new Map()
  const authTokens = new Map()
  const authSessions = new Map()
  const sessionsChat = new Map()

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
    if (q.startsWith('SELECT id, data_json, created_at FROM sessions WHERE user_id = $1')) {
      return { rowCount: 0, rows: [...sessionsChat.values()] }
    }
    throw new Error('SQL tidak ditangani simulator Fase 3: ' + q)
  }

  // Menggunakan REAL mailer (`kirimEmailVerifikasi`, `kirimEmailResetPassword`, `apakahProviderEmailSiap`)
  // agar jalur auth -> mailer -> fetch benar-benar teruji end-to-end!
  const authHandler = buatHandlerAuth({
    queryFn,
    konfigurasiKurang: () => false,
  })
  const riwayatHandler = buatHandlerRiwayat({ queryFn, konfigurasiKurang: () => false })
  return { users, authTokens, authSessions, authHandler, riwayatHandler }
}

function panggil(handler, { method = 'POST', url = '/api/auth/login', headers = {}, body = {} }, aksi) {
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
    handler({ method, url, headers, body }, res, aksi)
  })
}

function ekstrakTokenDariTautan(teks) {
  const m = /[?&]token=([a-f0-9]{64})/i.exec(String(teks || ''))
  return m ? m[1] : ''
}

function ambilRtCookie(setCookie) {
  const m = /warismu_rt=([^;]*)/.exec(setCookie || '')
  return m ? decodeURIComponent(m[1]) : ''
}

// ============================================================================
// E3-01: Pengiriman Email Verifikasi & Reset Berhasil (Brevo & Resend, HTML+Text, 1x Send)
// ============================================================================
test('E3-01: Pengiriman email verifikasi & reset password berhasil via Brevo & Resend (HTML + plain text + 1x call)', async () => {
  const fetchAsli = globalThis.fetch
  const tokenVerif = 'a'.repeat(64)
  const tokenReset = 'b'.repeat(64)

  try {
    // 1. Provider Brevo (email verifikasi)
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://warismu.example.id',
        EMAIL_PROVIDER: 'brevo',
        EMAIL_FROM_NAME: 'WarisMu',
        EMAIL_FROM_ADDRESS: 'noreply@warismu.example.id',
        BREVO_API_KEY: 'xkeysib-rahasia-brevo-test',
        RESEND_API_KEY: undefined,
      },
      async () => {
        let panggilan = 0
        let payload = null
        globalThis.fetch = async (url, init) => {
          panggilan += 1
          assert.equal(url, 'https://api.brevo.com/v3/smtp/email')
          assert.equal(init.headers['api-key'], 'xkeysib-rahasia-brevo-test')
          payload = JSON.parse(init.body)
          return new Response(JSON.stringify({ messageId: '<brevo-1>' }), { status: 201 })
        }

        const r = await kirimEmailVerifikasi({
          email: 'fatimah@gmail.com',
          nama: 'Fatimah <script>',
          token: tokenVerif,
          req: {},
        })
        assert.equal(r.ok, true)
        assert.equal(r.provider, 'brevo')
        assert.equal(r.messageId, '<brevo-1>')
        assert.equal(panggilan, 1, 'Harus mengirim tepat 1 kali tanpa retry ganda')
        assert.equal(payload.sender.name, 'WarisMu')
        assert.equal(payload.sender.email, 'noreply@warismu.example.id')
        assert.ok(payload.htmlContent.includes('WARISMU — ASISTEN WARIS ISLAM'))
        assert.ok(payload.htmlContent.includes(`https://warismu.example.id/#/verifikasi-email?token=${tokenVerif}`))
        assert.equal(payload.htmlContent.includes('<script>'), false, 'Nama pengguna wajib di-escape HTML')
        assert.ok(payload.textContent.includes(`https://warismu.example.id/#/verifikasi-email?token=${tokenVerif}`))
      },
    )

    // 2. Provider Resend (email reset password)
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://warismu.example.id',
        EMAIL_PROVIDER: 'resend',
        EMAIL_FROM_NAME: 'WarisMu',
        EMAIL_FROM_ADDRESS: 'noreply@warismu.example.id',
        RESEND_API_KEY: 're_rahasia_resend_test',
        BREVO_API_KEY: undefined,
      },
      async () => {
        let panggilan = 0
        let payload = null
        globalThis.fetch = async (url, init) => {
          panggilan += 1
          assert.equal(url, 'https://api.resend.com/emails')
          assert.equal(init.headers.Authorization, 'Bearer re_rahasia_resend_test')
          payload = JSON.parse(init.body)
          return new Response(JSON.stringify({ id: 're_msg_99' }), { status: 200 })
        }

        const r = await kirimEmailResetPassword({
          email: 'fatimah@gmail.com',
          nama: 'Fatimah',
          token: tokenReset,
          req: {},
        })
        assert.equal(r.ok, true)
        assert.equal(r.provider, 'resend')
        assert.equal(r.messageId, 're_msg_99')
        assert.equal(panggilan, 1)
        assert.equal(payload.from, 'WarisMu <noreply@warismu.example.id>')
        assert.ok(payload.html.includes(`https://warismu.example.id/#/reset-password?token=${tokenReset}`))
        assert.ok(payload.text.includes(`https://warismu.example.id/#/reset-password?token=${tokenReset}`))
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
  }
})

// ============================================================================
// E3-02: API Key Tidak Tersedia & Larangan Auto-Switch Provider Diam-Diam
// ============================================================================
test('E3-02: API key kosong ditolak & memilih EMAIL_PROVIDER=brevo tidak diam-diam berpindah ke Resend', async () => {
  const errAsli = console.error
  const fetchAsli = globalThis.fetch
  console.error = () => {}

  try {
    let fetchDipanggil = 0
    globalThis.fetch = async () => {
      fetchDipanggil += 1
      return new Response('{}', { status: 200 })
    }

    // 1. Provider brevo dipilih, BREVO_API_KEY kosong, walau RESEND_API_KEY ada -> WAJIB GAGAL, TIDAK pindah ke Resend!
    await denganEnvSementara(
      {
        NODE_ENV: 'development',
        EMAIL_PROVIDER: 'brevo',
        EMAIL_FROM_ADDRESS: 'noreply@warismu.example.id',
        BREVO_API_KEY: undefined,
        RESEND_API_KEY: 're_ada_tapi_tidak_dipilih',
      },
      async () => {
        assert.equal(apakahProviderEmailSiap(), false)
        const r = await kirimEmailTransaksional({
          kepadaEmail: 'u@mail.com',
          kepadaNama: 'U',
          subjek: 'Uji',
          html: '<p>Uji</p>',
          teks: 'Uji',
        })
        assert.equal(r.ok, false)
        assert.equal(r.code, 'EMAIL_PROVIDER_NOT_CONFIGURED')
        assert.equal(fetchDipanggil, 0, 'Tidak boleh diam-diam memanggil provider lain')
      },
    )

    // 2. EMAIL_PROVIDER tidak dikenal (mis. "console") -> ditolak INVALID_EMAIL_PROVIDER
    await denganEnvSementara(
      {
        EMAIL_PROVIDER: 'console',
        EMAIL_FROM_ADDRESS: 'noreply@warismu.example.id',
        BREVO_API_KEY: 'xkeysib-test',
      },
      async () => {
        const cek = validasiKonfigurasiEmail()
        assert.equal(cek.ok, false)
        assert.equal(cek.code, 'INVALID_EMAIL_PROVIDER')
      },
    )
  } finally {
    console.error = errAsli
    globalThis.fetch = fetchAsli
  }
})

// ============================================================================
// E3-03: API Key Salah (401/403), HTTP Error (500/429), Timeout, Unreachable, & Sanitasi Log
// ============================================================================
test('E3-03: Error provider (API key salah, HTTP 500/429, timeout, jaringan) ditangani jelas tanpa retry ganda & tanpa bocor rahasia', async () => {
  const fetchAsli = globalThis.fetch
  const errAsli = console.error
  const logAsli = console.log
  const rekaman = []
  console.error = (...args) => rekaman.push(JSON.stringify(args))
  console.log = (...args) => rekaman.push(JSON.stringify(args))

  const apiKeyRahasia = 'xkeysib-SUPER-RAHASIA-123456789'
  const tokenRahasia = 'c'.repeat(64)

  try {
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://warismu.example.id',
        EMAIL_PROVIDER: 'brevo',
        EMAIL_FROM_ADDRESS: 'noreply@warismu.example.id',
        BREVO_API_KEY: apiKeyRahasia,
        EMAIL_TIMEOUT_MS: '120',
      },
      async () => {
        // 1. API key salah (HTTP 401) -> EMAIL_AUTH_ERROR
        let jumlahCall = 0
        globalThis.fetch = async () => {
          jumlahCall += 1
          return new Response(`Unauthorized key ${apiKeyRahasia}`, { status: 401 })
        }
        const r401 = await kirimEmailResetPassword({ email: 'a@mail.com', nama: 'A', token: tokenRahasia, req: {} })
        assert.equal(r401.ok, false)
        assert.equal(r401.code, 'EMAIL_AUTH_ERROR')
        assert.equal(r401.status, 401)
        assert.equal(jumlahCall, 1)

        // 2. HTTP 429 rate limited provider -> EMAIL_PROVIDER_RATE_LIMITED
        globalThis.fetch = async () => new Response('Too Many Requests', { status: 429 })
        const r429 = await kirimEmailResetPassword({ email: 'a@mail.com', nama: 'A', token: tokenRahasia, req: {} })
        assert.equal(r429.ok, false)
        assert.equal(r429.code, 'EMAIL_PROVIDER_RATE_LIMITED')

        // 3. HTTP 500 server provider error -> EMAIL_PROVIDER_HTTP_ERROR
        globalThis.fetch = async () => new Response('Internal Server Error', { status: 500 })
        const r500 = await kirimEmailResetPassword({ email: 'a@mail.com', nama: 'A', token: tokenRahasia, req: {} })
        assert.equal(r500.ok, false)
        assert.equal(r500.code, 'EMAIL_PROVIDER_HTTP_ERROR')

        // 4. Timeout (AbortError) -> EMAIL_PROVIDER_TIMEOUT, tepat 1 percobaan (tanpa retry ganda!)
        let callTimeout = 0
        globalThis.fetch = (_url, init) => {
          callTimeout += 1
          return new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => {
              const e = new Error('The operation was aborted')
              e.name = 'AbortError'
              reject(e)
            })
          })
        }
        const rTimeout = await kirimEmailResetPassword({ email: 'a@mail.com', nama: 'A', token: tokenRahasia, req: {} })
        assert.equal(rTimeout.ok, false)
        assert.equal(rTimeout.code, 'EMAIL_PROVIDER_TIMEOUT')
        assert.equal(callTimeout, 1, 'Timeout tidak boleh memicu retry otomatis yang berisiko email ganda')

        // 5. Provider tidak dapat dihubungi (network failure) -> EMAIL_PROVIDER_NETWORK_ERROR
        globalThis.fetch = async () => {
          throw new TypeError(`fetch failed for ${tokenRahasia} with ${apiKeyRahasia}`)
        }
        const rNet = await kirimEmailResetPassword({ email: 'a@mail.com', nama: 'A', token: tokenRahasia, req: {} })
        assert.equal(rNet.ok, false)
        assert.equal(rNet.code, 'EMAIL_PROVIDER_NETWORK_ERROR')

        // Pastikan ZERO kebocoran API key atau raw token di seluruh log!
        const semuaLog = rekaman.join('\n')
        assert.equal(semuaLog.includes(apiKeyRahasia), false, 'API key dilarang muncul di log!')
        assert.equal(semuaLog.includes(tokenRahasia), false, 'Raw token dilarang muncul di log!')
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
    console.error = errAsli
    console.log = logAsli
  }
})

// ============================================================================
// E3-04: Keamanan URL Produksi & Validasi Domain Pengirim (Section 7)
// ============================================================================
test('E3-04: Produksi menolak URL localhost, memaksa HTTPS, menolak sender *.vercel.app & onboarding@resend.dev', async () => {
  // 1. Localhost ditolak pada produksi, tetapi diizinkan pada development
  await denganEnvSementara({ NODE_ENV: 'production', APP_BASE_URL: 'http://localhost:5173' }, () => {
    const r = validasiUrlAplikasi({})
    assert.equal(r.ok, false)
    assert.equal(r.code, 'INVALID_APP_BASE_URL')
  })

  await denganEnvSementara({ NODE_ENV: 'development', VERCEL: undefined, APP_BASE_URL: 'http://localhost:5173' }, () => {
    const r = validasiUrlAplikasi({})
    assert.equal(r.ok, true)
    assert.equal(r.baseUrl, 'http://localhost:5173')
  })

  // 2. Domain produksi http:// otomatis dinaikkan ke https://
  await denganEnvSementara({ NODE_ENV: 'production', APP_BASE_URL: 'http://warismu.example.id' }, () => {
    const r = validasiUrlAplikasi({})
    assert.equal(r.ok, true)
    assert.equal(r.baseUrl, 'https://warismu.example.id')
  })

  // 3. Domain pengirim *.vercel.app selalu ditolak
  await denganEnvSementara(
    {
      NODE_ENV: 'production',
      EMAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: 'xkeysib-test',
      EMAIL_FROM_ADDRESS: 'noreply@warismu.vercel.app',
    },
    () => {
      const r = validasiKonfigurasiEmail()
      assert.equal(r.ok, false)
      assert.equal(r.code, 'INVALID_EMAIL_SENDER_DOMAIN')
    },
  )

  // 4. onboarding@resend.dev diizinkan pada development/local, namun DITOLAK pada produksi!
  await denganEnvSementara(
    {
      NODE_ENV: 'development',
      VERCEL: undefined,
      APP_BASE_URL: 'http://localhost:5173',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM_NAME: 'WarisMu',
      EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
    },
    () => {
      const rDev = validasiKonfigurasiEmail({})
      assert.equal(rDev.ok, true, 'onboarding@resend.dev harus diizinkan pada lingkungan development/local')
      assert.equal(rDev.provider, 'resend')
      assert.equal(rDev.fromAddress, 'onboarding@resend.dev')
      assert.equal(rDev.baseUrl, 'http://localhost:5173')
    },
  )

  await denganEnvSementara(
    {
      NODE_ENV: 'production',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
    },
    () => {
      const r = validasiKonfigurasiEmail()
      assert.equal(r.ok, false)
      assert.equal(r.code, 'INVALID_EMAIL_SENDER_PRODUCTION')
    },
  )

  // 5. Resend di produksi menolak webmail gratis (@gmail.com) karena butuh domain DNS terverifikasi
  await denganEnvSementara(
    {
      NODE_ENV: 'production',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_test_key',
      EMAIL_FROM_ADDRESS: 'warismu@gmail.com',
    },
    () => {
      const r = validasiKonfigurasiEmail()
      assert.equal(r.ok, false)
      assert.equal(r.code, 'INVALID_EMAIL_SENDER_DOMAIN')
    },
  )
})

// ============================================================================
// E3-05, E3-06, E3-07: End-to-End Auth + Real Mailer (Verifikasi, Resend, Forgot, Reset, Failure)
// ============================================================================
test('E3-05, E3-06, E3-07: Siklus lengkap Auth + Real Mailer (verifikasi, resend, forgot/reset, & gagal tanpa sukses palsu)', async () => {
  const fetchAsli = globalThis.fetch
  const errAsli = console.error
  console.error = () => {}

  try {
    await denganEnvSementara(
      {
        NODE_ENV: 'development',
        VERCEL: undefined,
        APP_BASE_URL: 'https://warismu.example.id',
        EMAIL_PROVIDER: 'brevo',
        EMAIL_FROM_NAME: 'WarisMu',
        EMAIL_FROM_ADDRESS: 'noreply@warismu.example.id',
        BREVO_API_KEY: 'xkeysib-e2e-mock-key',
      },
      async () => {
        bersihkanMemoriRateLimit()
        const sim = buatSimulatorAuthEmail()
        const kotakMasuk = []

        globalThis.fetch = async (url, init) => {
          assert.equal(url, 'https://api.brevo.com/v3/smtp/email')
          kotakMasuk.push(JSON.parse(init.body))
          return new Response(JSON.stringify({ messageId: `<msg-${kotakMasuk.length}>` }), { status: 201 })
        }

        // 1. Registrasi mengirim email verifikasi nyata (via mock Brevo HTTP)
        const rReg = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/register',
            body: {
              nama: 'Amina',
              email: 'amina@gmail.com',
              password: 'Password123',
              confirmPassword: 'Password123',
            },
          },
          'register',
        )
        assert.equal(rReg.status, 201)
        assert.equal(rReg.data.emailSent, true)
        assert.equal(kotakMasuk.length, 1)
        const tokenVerif1 = ekstrakTokenDariTautan(kotakMasuk[0].textContent)
        assert.equal(tokenVerif1.length, 64)

        // 2. Resend verification membatalkan token verifikasi lama sehingga token lama tidak bisa dipakai
        const rResend = await panggil(
          sim.authHandler,
          { url: '/api/auth/resend-verification', body: { email: 'amina@gmail.com' } },
          'resend-verification',
        )
        assert.equal(rResend.status, 200)
        assert.equal(kotakMasuk.length, 2)
        const tokenVerif2 = ekstrakTokenDariTautan(kotakMasuk[1].textContent)
        assert.notEqual(tokenVerif2, tokenVerif1)

        // Token lama harus ditolak 400 TOKEN_ALREADY_USED
        const rPakaiLama = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tokenVerif1 } },
          'verify-email',
        )
        assert.equal(rPakaiLama.status, 400)
        assert.equal(rPakaiLama.data.code, 'TOKEN_ALREADY_USED')

        // Token invalid ditolak 400 INVALID_TOKEN
        const rInvalid = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: '0'.repeat(64) } },
          'verify-email',
        )
        assert.equal(rInvalid.status, 400)
        assert.equal(rInvalid.data.code, 'INVALID_TOKEN')

        // Token baru yang dipaksa kedaluwarsa -> 410 TOKEN_EXPIRED
        const barisV2 = [...sim.authTokens.values()].find((t) => t.token_hash === hashToken(tokenVerif2))
        const expAsli = barisV2.expires_at
        barisV2.expires_at = new Date(Date.now() - 10_000).toISOString()
        const rVExp = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tokenVerif2 } },
          'verify-email',
        )
        assert.equal(rVExp.status, 410)
        assert.equal(rVExp.data.code, 'TOKEN_EXPIRED')

        // Pulihkan expiry -> verifikasi berhasil (200), lalu pakai ulang ditolak (400)
        barisV2.expires_at = expAsli
        const rVOk = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tokenVerif2 } },
          'verify-email',
        )
        assert.equal(rVOk.status, 200)
        assert.equal([...sim.users.values()][0].status, 'active')

        const rVReuse = await panggil(
          sim.authHandler,
          { url: '/api/auth/verify-email', body: { token: tokenVerif2 } },
          'verify-email',
        )
        assert.equal(rVReuse.status, 400)
        assert.equal(rVReuse.data.code, 'TOKEN_ALREADY_USED')

        // 3. Login menghasilkan sesi aktif (AT + RT)
        const rLogin = await panggil(
          sim.authHandler,
          { url: '/api/auth/login', body: { email: 'amina@gmail.com', password: 'Password123' } },
          'login',
        )
        assert.equal(rLogin.status, 200)
        const atLama = rLogin.data.accessToken
        const rtLama = ambilRtCookie(rLogin.headers['set-cookie'])

        // 4. Forgot password email tidak terdaftar vs terdaftar -> anti-enumerasi identik
        const rForgotTakAda = await panggil(
          sim.authHandler,
          { url: '/api/auth/forgot-password', body: { email: 'tidak.ada@gmail.com' } },
          'forgot-password',
        )
        assert.equal(rForgotTakAda.status, 200)
        assert.equal(kotakMasuk.length, 2, 'Email tidak terdaftar tidak boleh mengirim email')

        const rForgotAda = await panggil(
          sim.authHandler,
          { url: '/api/auth/forgot-password', body: { email: 'amina@gmail.com' } },
          'forgot-password',
        )
        assert.equal(rForgotAda.status, 200)
        assert.equal(rForgotAda.data.message, rForgotTakAda.data.message)
        assert.equal(kotakMasuk.length, 3)
        const tokenReset = ekstrakTokenDariTautan(kotakMasuk[2].textContent)
        assert.equal(tokenReset.length, 64)

        // 5. Reset password sukses -> ubah sandi, tolak reuse, cabut RT & AT lama sekaligus!
        const rResetOk = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/reset-password',
            body: { token: tokenReset, password: 'PasswordBaru2026', confirmPassword: 'PasswordBaru2026' },
          },
          'reset-password',
        )
        assert.equal(rResetOk.status, 200)

        // Token reset dipakai ulang -> 400 TOKEN_ALREADY_USED
        const rResetReuse = await panggil(
          sim.authHandler,
          {
            url: '/api/auth/reset-password',
            body: { token: tokenReset, password: 'PasswordLain2026', confirmPassword: 'PasswordLain2026' },
          },
          'reset-password',
        )
        assert.equal(rResetReuse.status, 400)
        assert.equal(rResetReuse.data.code, 'TOKEN_ALREADY_USED')

        // Sesi lama (RT & AT) langsung tertolak 401
        assert.equal(
          (await panggil(sim.authHandler, { url: '/api/auth/refresh', headers: { cookie: `warismu_rt=${rtLama}` } }, 'refresh')).status,
          401,
        )
        assert.equal(
          (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${atLama}` } })).status,
          401,
        )

        // Login dengan password baru berhasil
        assert.equal(
          (await panggil(sim.authHandler, { url: '/api/auth/login', body: { email: 'amina@gmail.com', password: 'PasswordBaru2026' } }, 'login')).status,
          200,
        )

        // 6. Kegagalan provider pada forgot-password (HTTP 500) -> 503 (bukan sukses palsu) & token diinvalidasi!
        bersihkanMemoriRateLimit()
        globalThis.fetch = async () => new Response('Provider Down', { status: 500 })
        const rFailForgot = await panggil(
          sim.authHandler,
          { url: '/api/auth/forgot-password', body: { email: 'amina@gmail.com' } },
          'forgot-password',
        )
        assert.equal(rFailForgot.status, 503)
        assert.equal(rFailForgot.data.code, 'EMAIL_SERVICE_UNAVAILABLE')
        const resetAktif = [...sim.authTokens.values()].filter((t) => t.purpose === 'password_reset' && !t.used_at)
        assert.equal(resetAktif.length, 0, 'Token reset gagal kirim wajib langsung diinvalidasi')
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
    console.error = errAsli
  }
})

// ============================================================================
// E3-08: Perlindungan Kebocoran Referrer, URL Token Scrubbing, & Timeout Halaman Email
// ============================================================================
test('E3-08: Referrer-Policy no-referrer, token URL scrubbing, & timeout fetch terpasang di frontend dan Vercel', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8')
  const vercelJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'))
  const verifyPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/VerifyEmailPage.vue'), 'utf8')
  const resetPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/ResetPasswordPage.vue'), 'utf8')
  const loginPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/LoginPage.vue'), 'utf8')
  const registerPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/RegisterPage.vue'), 'utf8')

  assert.ok(indexHtml.includes('name="referrer" content="no-referrer"'), 'index.html wajib meta referrer no-referrer')
  const headerReferrer = (vercelJson.headers || [])
    .flatMap((h) => h.headers || [])
    .find((h) => h.key === 'Referrer-Policy')
  assert.equal(headerReferrer?.value, 'no-referrer', 'vercel.json wajib header Referrer-Policy: no-referrer')

  const urlTokenLib = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/urlToken.js'), 'utf8')
  assert.ok(verifyPage.includes('bersihkanTokenDariUrl'), 'VerifyEmailPage wajib hapus token dari URL hash')
  assert.ok(verifyPage.includes('fetchJsonDenganTimeout'), 'VerifyEmailPage wajib memakai helper timeout fetch')
  assert.ok(urlTokenLib.includes('new AbortController()'), 'urlToken.js wajib memakai AbortController untuk timeout')
  assert.ok(resetPage.includes('bersihkanTokenDariUrl'), 'ResetPasswordPage wajib hapus token dari URL hash')
  assert.ok(resetPage.includes('new AbortController()'), 'ResetPasswordPage wajib memiliki timeout fetch')
  assert.ok(loginPage.includes('signal: kendali.signal'), 'LoginPage resend wajib memakai AbortController')
  assert.ok(registerPage.includes('signal: kendali.signal'), 'RegisterPage resend wajib memakai AbortController')
})

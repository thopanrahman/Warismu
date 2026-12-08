// ============================================================================
// SUITE PENGUJIAN FASE 4 — AUDIT & PENYELESAIAN TEMUAN L-01 SAMPAI L-07 WARISMU
// ----------------------------------------------------------------------------
// Cakupan seluruh 7 temuan Low:
//   L4-01: Fetch timeout & penanganan error jaringan (VerifyEmail, Login/Register resend, urlToken)
//   L4-02: Pembersihan token dari URL & state memori (VerifyEmailPage & ResetPasswordPage)
//   L4-03: Konsistensi logout Navbar.vue & ChatSidebar.vue
//   L4-04: Konsistensi JWT expiresIn, TTL dinamis, issuer (iss), audience (aud), & kekuatan secret
//   L4-05: Konfigurasi cookie SameSite=Strict, Secure, Path=/api/auth, & kompatibilitas alur SPA
//   L4-06: Default sender email, validasi EMAIL_FROM_ADDRESS, dev onboarding@resend.dev vs prod block
//   L4-07: Vite development proxy meneruskan req.socket & penanganan berbagai kondisi IP
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import jwt from 'jsonwebtoken'
import {
  apakahJwtSecretKuat,
  buatAccessToken,
  ipDariPermintaan,
  JWT_AUDIENCE,
  JWT_ISSUER,
  parseTtlDetik,
  ttlAccessDetik,
  ttlRefreshDetik,
  verifikasiAccessToken,
} from '../lib/auth.js'
import {
  apakahHttps,
  buatCookieRefresh,
  hapusCookieRefresh,
  kebijakanSameSite,
} from '../lib/cookies.js'
import { buatRequestApiLokal } from '../lib/devProxy.js'
import { validasiKonfigurasiEmail } from '../lib/mailer.js'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { bersihkanMemoriRateLimit } from '../lib/rateLimit.js'
import {
  bersihkanTokenDariRoute,
  buatLokasiTanpaToken,
  fetchJsonDenganTimeout,
} from '../src/lib/urlToken.js'

process.env.JWT_SECRET = 'rahasia-uji-fase4-warismu-minimal-32-byte-2026'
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

// ============================================================================
// L4-01: Fetch Timeout & Penanganan Error Jaringan (L-01)
// ============================================================================
test('L4-01: fetchJsonDenganTimeout membedakan timeout (AbortError), network error, HTTP error, & sukses', async () => {
  const fetchAsli = globalThis.fetch
  try {
    // 1. Timeout nyata via AbortController
    globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted')
          err.name = 'AbortError'
          reject(err)
        })
      })
    const rTimeout = await fetchJsonDenganTimeout('/api/auth/verify-email', { token: 'a'.repeat(64) }, { timeoutMs: 40 })
    assert.equal(rTimeout.ok, false)
    assert.equal(rTimeout.isTimeout, true)
    assert.equal(rTimeout.isNetworkError, false)

    // 2. Network error (offline / DNS gagal)
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch')
    }
    const rNet = await fetchJsonDenganTimeout('/api/auth/resend-verification', { email: 'a@b.com' }, { timeoutMs: 500 })
    assert.equal(rNet.ok, false)
    assert.equal(rNet.isTimeout, false)
    assert.equal(rNet.isNetworkError, true)

    // 3. HTTP error 429 dengan JSON payload
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ code: 'RATE_LIMITED', retryAfterSeconds: 45 }), { status: 429 })
    const r429 = await fetchJsonDenganTimeout('/api/auth/resend-verification', { email: 'a@b.com' }, { timeoutMs: 500 })
    assert.equal(r429.ok, false)
    assert.equal(r429.status, 429)
    assert.equal(r429.data.retryAfterSeconds, 45)
    assert.equal(r429.isTimeout, false)
    assert.equal(r429.isNetworkError, false)

    // 4. HTTP 200 sukses
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
    const rOk = await fetchJsonDenganTimeout('/api/auth/verify-email', { token: 'a'.repeat(64) }, { timeoutMs: 500 })
    assert.equal(rOk.ok, true)
    assert.equal(rOk.status, 200)
    assert.equal(rOk.data.ok, true)
  } finally {
    globalThis.fetch = fetchAsli
  }
})

// ============================================================================
// L4-02: Pembersihan Token dari URL & Memori Komponen (L-02)
// ============================================================================
test('L4-02: buatLokasiTanpaToken & bersihkanTokenDariRoute menghapus query token dan menjaga query lain', () => {
  // 1. Menghapus token sambil mempertahankan query lain seperti email
  const lokasi = buatLokasiTanpaToken({
    path: '/verifikasi-email',
    query: { token: 'f'.repeat(64), email: 'user@mail.com' },
  })
  assert.deepEqual(lokasi, {
    path: '/verifikasi-email',
    query: { email: 'user@mail.com' },
  })
  assert.equal('token' in lokasi.query, false)

  // 2. Jika tidak ada query token -> mengembalikan null & tidak memanggil router.replace
  assert.equal(buatLokasiTanpaToken({ path: '/reset-password', query: {} }), null)
  let dipanggil = 0
  const routerMock = {
    replace: async (arg) => {
      dipanggil += 1
      return arg
    },
  }
  assert.equal(bersihkanTokenDariRoute({ path: '/reset-password', query: {} }, routerMock), false)
  assert.equal(dipanggil, 0)

  // 3. Jika ada query token -> memanggil router.replace dengan lokasi bersih
  let argumenTerakhir = null
  const routerTrack = {
    replace: async (arg) => {
      argumenTerakhir = arg
    },
  }
  assert.equal(
    bersihkanTokenDariRoute({ path: '/reset-password', query: { token: 'a'.repeat(64) } }, routerTrack),
    true,
  )
  assert.deepEqual(argumenTerakhir, { path: '/reset-password', query: {} })

  // 4. Pastikan kedua halaman (VerifyEmailPage & ResetPasswordPage) mengosongkan state token setelah sukses
  const verifySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/VerifyEmailPage.vue'), 'utf8')
  const resetSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/ResetPasswordPage.vue'), 'utf8')
  assert.ok(verifySrc.includes('bersihkanTokenDariRoute(route, router)'))
  assert.ok(verifySrc.includes("tokenAktif.value = ''"))
  assert.ok(resetSrc.includes('bersihkanTokenDariRoute(route, router)'))
  assert.ok(resetSrc.includes("token.value = ''"))
})

// ============================================================================
// L4-03: Konsistensi Logout Navbar.vue & ChatSidebar.vue (L-03)
// ============================================================================
test('L4-03: Navbar.vue dan ChatSidebar.vue memiliki alur logout SPA yang konsisten tanpa location.reload()', () => {
  const navbarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Navbar.vue'), 'utf8')
  const sidebarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ChatSidebar.vue'), 'utf8')

  for (const [nama, src] of [
    ['Navbar.vue', navbarSrc],
    ['ChatSidebar.vue', sidebarSrc],
  ]) {
    assert.ok(src.includes('await keluarAkun()'), `${nama} wajib memanggil await keluarAkun()`)
    assert.ok(src.includes('pengguna.value = null'), `${nama} wajib mereset pengguna.value = null`)
    assert.ok(src.includes("router.push('/')"), `${nama} wajib menavigasi SPA ke '/'`)
    assert.equal(src.includes('location.reload'), false, `${nama} tidak boleh memakai location.reload()`)
    assert.ok(src.includes("warismu:auth-changed"), `${nama} wajib mendengarkan sinkronisasi auth`)
  }
  assert.ok(navbarSrc.includes('menuBuka.value = false'), 'Navbar menutup menu mobile saat logout')
  assert.ok(sidebarSrc.includes("emit('tutup')"), 'ChatSidebar menutup drawer mobile saat logout')
})

// ============================================================================
// L4-04: Konsistensi JWT expiresIn, TTL Dinamis, iss, aud, & Kekuatan Secret (L-04)
// ============================================================================
test('L4-04: JWT menyertakan & memvalidasi iss/aud, serta TTL & JSON expiresIn sinkron dinamis', async () => {
  // 1. Parser TTL detik
  assert.equal(parseTtlDetik('15m'), 900)
  assert.equal(parseTtlDetik('10m'), 600)
  assert.equal(parseTtlDetik('1h'), 3600)
  assert.equal(parseTtlDetik('2d'), 172800)
  assert.equal(parseTtlDetik('300'), 300)
  assert.equal(parseTtlDetik('tidak-valid', 900), 900)
  assert.equal(parseTtlDetik('-5m', 900), 900)

  // 2. Cek kekuatan secret
  assert.equal(apakahJwtSecretKuat('pendek-sekali'), false)
  assert.equal(apakahJwtSecretKuat('a'.repeat(32)), true)

  // 3. iss, aud, dan exp - iat sinkron dengan JWT_ACCESS_EXPIRES_IN & REFRESH_TOKEN_TTL_DAYS dinamis
  await denganEnvSementara({ JWT_ACCESS_EXPIRES_IN: '10m', REFRESH_TOKEN_TTL_DAYS: '3' }, async () => {
    assert.equal(ttlAccessDetik(), 600)
    assert.equal(ttlRefreshDetik(), 3 * 24 * 3600)

    const token = buatAccessToken({ id: 'u-4', email: 'uji@mail.com', sid: 's-4' })
    const hasil = verifikasiAccessToken(token)
    assert.ok(hasil)
    assert.equal(hasil.iss, JWT_ISSUER)
    assert.equal(hasil.aud, JWT_AUDIENCE)
    assert.equal(hasil.exp - hasil.iat, 600, 'Selisih exp-iat JWT wajib tepat 600 detik sesuai env 10m')

    // Token dengan iss atau aud salah wajib ditolak!
    const tokenIssSalah = jwt.sign({ uid: 'u-4', email: 'uji@mail.com' }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: 600,
      issuer: 'aplikasi-lain',
      audience: JWT_AUDIENCE,
    })
    assert.equal(verifikasiAccessToken(tokenIssSalah), null)

    const tokenAudSalah = jwt.sign({ uid: 'u-4', email: 'uji@mail.com' }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: 600,
      issuer: JWT_ISSUER,
      audience: 'audience-lain',
    })
    assert.equal(verifikasiAccessToken(tokenAudSalah), null)

    const tokenTanpaIssAud = jwt.sign({ uid: 'u-4', email: 'uji@mail.com' }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: 600,
    })
    assert.equal(verifikasiAccessToken(tokenTanpaIssAud), null)

    // Verifikasi end-to-end endpoint login & refresh mengembalikan expiresIn=600 & Max-Age=259200
    bersihkanMemoriRateLimit()
    const users = new Map()
    const tokens = new Map()
    const sessions = new Map()
    const queryFn = async (sql, params = []) => {
      const q = sql.replace(/\s+/g, ' ').trim()
      if (q.includes('auth_rate_limits')) throw new Error('USE_MEMORY_RATE_LIMIT')
      if (q.startsWith('SELECT') && q.includes('FROM users WHERE lower(email) = $1')) {
        for (const u of users.values()) if (u.email === params[0]) return { rowCount: 1, rows: [{ ...u }] }
        return { rowCount: 0, rows: [] }
      }
      if (q.startsWith('INSERT INTO users')) {
        const u = { id: crypto.randomUUID(), nama: params[0], email: params[1], password_hash: params[2], status: 'active', email_verified_at: new Date().toISOString() }
        users.set(u.id, u)
        return { rowCount: 1, rows: [{ ...u }] }
      }
      if (q.startsWith('INSERT INTO auth_tokens')) {
        const t = { id: crypto.randomUUID(), user_id: params[0], purpose: 'email_verification', token_hash: params[1], expires_at: params[2], used_at: null }
        tokens.set(t.id, t)
        return { rowCount: 1, rows: [t] }
      }
      if (q.startsWith('INSERT INTO auth_sessions')) {
        const s = { id: crypto.randomUUID(), user_id: params[0], family_id: params[1], token_hash: params[2], expires_at: params[5], revoked_at: null, revoke_reason: null }
        sessions.set(s.id, s)
        return { rowCount: 1, rows: [{ id: s.id }] }
      }
      if (q.includes('FROM auth_sessions s JOIN users u')) {
        for (const s of sessions.values()) {
          if (s.token_hash === params[0]) {
            const u = users.get(s.user_id)
            return { rowCount: 1, rows: [{ ...s, nama: u.nama, email: u.email, status: u.status, email_verified_at: u.email_verified_at }] }
          }
        }
        return { rowCount: 0, rows: [] }
      }
      if (q.includes("revoke_reason = 'rotation'")) {
        const s = sessions.get(params[0])
        if (s && !s.revoked_at) {
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'rotation'
          s.replaced_by_id = params[1]
          return { rowCount: 1, rows: [{ id: s.id }] }
        }
        return { rowCount: 0, rows: [] }
      }
      throw new Error('Unhandled SQL: ' + q)
    }

    const handler = buatHandlerAuth({
      queryFn,
      konfigurasiKurang: () => false,
      kirimEmailVerifikasi: async () => ({ ok: true }),
    })
    const call = (action, body, headers = {}) =>
      new Promise((resolve) => {
        const resHeaders = {}
        const res = {
          statusCode: 200,
          setHeader: (k, v) => (resHeaders[k.toLowerCase()] = v),
          status(c) {
            this.statusCode = c
            return this
          },
          json: (data) => resolve({ status: res.statusCode, data, headers: resHeaders }),
        }
        handler({ method: 'POST', url: `/api/auth/${action}`, headers, body }, res, action)
      })

    await call('register', { nama: 'Dinamis', email: 'dinamis@mail.com', password: 'Password123', confirmPassword: 'Password123' })
    const rLogin = await call('login', { email: 'dinamis@mail.com', password: 'Password123' })
    assert.equal(rLogin.status, 200)
    assert.equal(rLogin.data.expiresIn, 600, 'JSON expiresIn login wajib 600 detik sesuai env 10m')
    assert.ok(rLogin.headers['set-cookie'].includes('Max-Age=259200'), 'Cookie Max-Age wajib 3 hari (259200s)')
    assert.ok(rLogin.headers['set-cookie'].includes('SameSite=Strict'))

    const rt = /warismu_rt=([^;]*)/.exec(rLogin.headers['set-cookie'])[1]
    const rRef = await call('refresh', {}, { cookie: `warismu_rt=${rt}` })
    assert.equal(rRef.status, 200)
    assert.equal(rRef.data.expiresIn, 600, 'JSON expiresIn refresh wajib 600 detik sesuai env 10m')
    assert.ok(rRef.headers['set-cookie'].includes('Max-Age=259200'))
    assert.ok(rRef.headers['set-cookie'].includes('SameSite=Strict'))
  })
})

// ============================================================================
// L4-05: Konfigurasi Cookie SameSite=Strict & Secure (L-05)
// ============================================================================
test('L4-05: Cookie refresh default SameSite=Strict, Path=/api/auth, HttpOnly, & Secure di HTTPS/Vercel', async () => {
  await denganEnvSementara({ COOKIE_SAMESITE: undefined, NODE_ENV: 'development', VERCEL: undefined }, () => {
    assert.equal(kebijakanSameSite(), 'Strict')
    const devCookie = buatCookieRefresh('abc123', { headers: {} }, 3600)
    assert.ok(devCookie.includes('HttpOnly'))
    assert.ok(devCookie.includes('SameSite=Strict'))
    assert.ok(devCookie.includes('Path=/api/auth'))
    assert.ok(devCookie.includes('Max-Age=3600'))
    assert.equal(devCookie.includes('Secure'), false, 'HTTP localhost dev tidak boleh menyertakan Secure')

    const clearDev = hapusCookieRefresh({ headers: {} })
    assert.ok(clearDev.includes('SameSite=Strict'))
    assert.ok(clearDev.includes('Max-Age=0'))
  })

  await denganEnvSementara({ VERCEL: '1', NODE_ENV: 'development', COOKIE_SAMESITE: 'invalid-val' }, () => {
    assert.equal(kebijakanSameSite(), 'Strict', 'Nilai COOKIE_SAMESITE tidak valid wajib fallback ke Strict')
    assert.equal(apakahHttps({ headers: {} }), true)
    assert.ok(buatCookieRefresh('abc123', { headers: {} }, 3600).includes('Secure'))
  })

  await denganEnvSementara({ COOKIE_SAMESITE: 'Lax' }, () => {
    assert.equal(kebijakanSameSite(), 'Lax')
    assert.ok(buatCookieRefresh('abc123', { headers: {} }, 3600).includes('SameSite=Lax'))
  })
})

// ============================================================================
// L4-06: Validasi Google Apps Script Endpoint & Secret Dev vs Production (L-06)
// ============================================================================
test('L4-06: Google Apps Script menolak URL/secret kosong & membedakan validasi dev vs production', async () => {
  // 1. GOOGLE_APPS_SCRIPT_URL kosong -> selalu ditolak EMAIL_PROVIDER_NOT_CONFIGURED
  await denganEnvSementara(
    {
      NODE_ENV: 'development',
      VERCEL: undefined,
      EMAIL_PROVIDER: 'google_apps_script',
      GOOGLE_APPS_SCRIPT_URL: '',
      GOOGLE_APPS_SCRIPT_SECRET: 'rahasia-l4-gas-warismu-minimal-32-karakter-2026',
    },
    () => {
      const r = validasiKonfigurasiEmail()
      assert.equal(r.ok, false)
      assert.equal(r.code, 'EMAIL_PROVIDER_NOT_CONFIGURED')
    },
  )

  // 2. Local development + http://localhost:5173 + URL /exec resmi -> DIIZINKAN
  await denganEnvSementara(
    {
      NODE_ENV: 'development',
      VERCEL: undefined,
      APP_BASE_URL: 'http://localhost:5173',
      EMAIL_PROVIDER: 'google_apps_script',
      GOOGLE_APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbL4Dev/exec',
      GOOGLE_APPS_SCRIPT_SECRET: 'rahasia-l4-gas-warismu-minimal-32-karakter-2026',
    },
    () => {
      const r = validasiKonfigurasiEmail({})
      assert.equal(r.ok, true)
      assert.equal(r.provider, 'google_apps_script')
    },
  )

  // 3. Production (VERCEL=1) + URL /dev atau localhost -> DITOLAK
  await denganEnvSementara(
    {
      NODE_ENV: 'development',
      VERCEL: '1',
      APP_BASE_URL: 'https://warismu.example.id',
      EMAIL_PROVIDER: 'google_apps_script',
      GOOGLE_APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbL4Prod/dev',
      GOOGLE_APPS_SCRIPT_SECRET: 'rahasia-l4-gas-warismu-minimal-32-karakter-2026',
    },
    () => {
      const r = validasiKonfigurasiEmail({})
      assert.equal(r.ok, false)
      assert.equal(r.code, 'INVALID_EMAIL_ENDPOINT_URL')
    },
  )
})

// ============================================================================
// L4-07: Vite Dev Proxy meneruskan req.socket & Penanganan Berbagai Kondisi IP (L-07)
// ============================================================================
test('L4-07: buatRequestApiLokal meneruskan socket.remoteAddress sehingga ipDariPermintaan akurat & anti-spoof di dev', async () => {
  await denganEnvSementara({ VERCEL: undefined, TRUST_PROXY: undefined }, () => {
    // 1. IPv4 LAN nyata + header XFF palsu -> memakai IP socket nyata (menolak spoofing!)
    const reqLan = buatRequestApiLokal(
      {
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'x-forwarded-for': '9.9.9.9', 'x-real-ip': '8.8.8.8' },
        socket: { remoteAddress: '192.168.1.25' },
      },
      { email: 'a@b.com' },
    )
    assert.equal(reqLan.socket.remoteAddress, '192.168.1.25')
    assert.equal(ipDariPermintaan(reqLan), '192.168.1.25')

    // 2. IPv4-mapped IPv6 (::ffff:127.0.0.1) -> dinormalisasi menjadi 127.0.0.1
    const reqMapped = buatRequestApiLokal({
      method: 'POST',
      url: '/api/auth/login',
      headers: {},
      socket: { remoteAddress: '::ffff:127.0.0.1' },
    })
    assert.equal(ipDariPermintaan(reqMapped), '127.0.0.1')

    // 3. IPv6 loopback (::1) -> tetap ::1
    const reqIpv6 = buatRequestApiLokal({
      method: 'POST',
      url: '/api/auth/login',
      headers: {},
      socket: { remoteAddress: '::1' },
    })
    assert.equal(ipDariPermintaan(reqIpv6), '::1')

    // 4. Fallback ke req.connection.remoteAddress bila req.socket tidak ada
    const reqConn = buatRequestApiLokal({
      method: 'POST',
      url: '/api/auth/login',
      headers: {},
      connection: { remoteAddress: '10.0.0.5' },
    })
    assert.equal(ipDariPermintaan(reqConn), '10.0.0.5')

    // 5. Fallback default 127.0.0.1 bila keduanya tidak tersedia
    const reqKosong = buatRequestApiLokal({ method: 'POST', url: '/api/auth/login', headers: {} })
    assert.equal(ipDariPermintaan(reqKosong), '127.0.0.1')
  })

  // 6. Saat TRUST_PROXY=1 aktif -> tetap menghormati header proxy (entri terakhir XFF)
  await denganEnvSementara({ VERCEL: undefined, TRUST_PROXY: '1' }, () => {
    const reqProxy = buatRequestApiLokal({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.88' },
      socket: { remoteAddress: '127.0.0.1' },
    })
    assert.equal(ipDariPermintaan(reqProxy), '203.0.113.88')
  })

  // 7. Pastikan vite.config.js benar-benar menggunakan buatRequestApiLokal(req, body)
  const viteSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.js'), 'utf8')
  assert.ok(viteSrc.includes('buatRequestApiLokal(req, body)'), 'vite.config.js wajib meneruskan req.socket lewat buatRequestApiLokal')
})

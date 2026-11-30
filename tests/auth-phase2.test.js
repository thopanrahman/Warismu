// ============================================================================
// SUITE PENGUJIAN FASE 2 — SECURITY HARDENING AUTENTIKASI WARISMU (M-01 s/d M-10)
// ----------------------------------------------------------------------------
// CATATAN KETERBATASAN LINGKUNGAN UJI (TRANSPARANSI):
//   - Seluruh test di berkas ini dijalankan secara terisolasi di Node.js menggunakan
//     simulator PostgreSQL in-memory (termasuk jalur SQL atomik tabel `auth_rate_limits`
//     dan transaksi/rollback) serta mock browser storage/window/fetch.
//   - Pengujian terhadap instance PostgreSQL Supabase nyata, pengiriman email Brevo/Resend
//     nyata, dan E2E browser multi-tab nyata tetap berstatus integrasi eksternal (NOT TESTED).
//
// CAKUPAN 12 SKENARIO WAJIB FASE 2:
//   P2-01: Rate limiter SQL atomik (race condition paralel) & anti-spoofing IP proxy (M-01)
//   P2-02: Kegagalan DB rate limiter -> fail-closed HTTP 503, TIDAK diam-diam ke memori (M-01)
//   P2-03: Rate limit login 3 lapis (IP+Akun, IP global spraying, Akun global) (M-02)
//   P2-04: Validasi Access Token pasca logout, reset password, suspend, rotasi, & JWT expired (M-03, M-06)
//   P2-05: Registrasi confirmPassword tidak cocok/kosong, rollback atomik, & email gagal (M-04)
//   P2-06: Registrasi & resend-verification bersamaan + blokir suspended + invalidasi token (M-04)
//   P2-07: Reset token untuk akun tidak aktif (validate 403, reset 403 + rollback) (M-05)
//   P2-08: Dua request refresh token bersamaan dengan rate limiter SQL aktif (H-02 regresi)
//   P2-09: Route guard router.beforeEach & sinkronisasi sesi antar-tab + logout penuh (M-07)
//   P2-10: Beberapa request API paralel memerlukan refresh token & anti double-refresh (M-08)
//   P2-11: Kegagalan migrasi chat tamu menjaga data sessionStorage hingga retry sukses (M-09)
//   P2-12: Tampilan error galatRiwayat & wiring sinkronisasi sesi di ChatPage/Router (M-10, M-07)
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import jwt from 'jsonwebtoken'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { buatHandlerRiwayat } from '../api/riwayat.js'
import { buatHandlerLaporan } from '../api/laporan.js'
import { ipDariPermintaan } from '../lib/auth.js'
import { cekRateLimit, RateLimitUnavailableError } from '../lib/rateLimit.js'
import {
  adaMigrasiChatTertunda,
  ambilPengguna,
  ambilToken,
  bersihkanSesiLokal,
  keluarAkun,
  lepaskanSinkronisasiAntarTab,
  migrasiSesiTamu,
  panggilApi,
  pasangSinkronisasiAntarTab,
  simpanLogin,
  tanganiPerubahanAntarTab,
} from '../src/lib/akun.js'
import { evaluasiPenjagaRute, ruteRedirectAman } from '../src/lib/routeGuard.js'

process.env.JWT_SECRET = 'rahasia-uji-fase2-warismu-minimal-32-byte-2026'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:6543/warismu'

function buatBarrier(target) {
  let tiba = 0
  let lepas = null
  const janji = new Promise((resolve) => {
    lepas = resolve
  })
  return async () => {
    tiba += 1
    if (tiba >= target) lepas()
    await janji
  }
}

// Simulator PostgreSQL lengkap yang MENJALANKAN jalur SQL `auth_rate_limits` secara nyata
// (tidak melempar USE_MEMORY_RATE_LIMIT) sehingga jalur produksi rateLimit.js benar-benar teruji!
function buatSimulatorFase2(opsi = {}) {
  const users = new Map()
  const authTokens = new Map()
  const authSessions = new Map()
  const authRateLimits = new Map()
  const sessionsChat = new Map()
  const reports = []
  const emailTerkirim = []
  const metrik = { rollback: 0, rateLimitSqlCalls: 0 }

  function buatExecutor(txKonteks = null) {
    return async function exec(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim()

      // ---- Jalur SQL `auth_rate_limits` (atomik single-statement upsert) ----
      if (q.includes('auth_rate_limits')) {
        metrik.rateLimitSqlCalls += 1
        if (opsi.gagalDbRateLimit) {
          throw new Error(opsi.gagalDbRateLimit)
        }

        if (q.startsWith('DELETE FROM auth_rate_limits WHERE key = $1')) {
          authRateLimits.delete(params[0])
          return { rowCount: 1, rows: [] }
        }

        if (q.startsWith('SELECT') && q.includes('FROM auth_rate_limits WHERE key = $1')) {
          const baris = authRateLimits.get(params[0])
          return baris ? { rowCount: 1, rows: [{ ...baris }] } : { rowCount: 0, rows: [] }
        }

        if (q.startsWith('INSERT INTO auth_rate_limits')) {
          const [key, maks, jendelaDetik, cooldownDetik] = params
          const sekarang = Date.now()
          const jendelaMs = jendelaDetik * 1000
          const cooldownMs = cooldownDetik * 1000
          const existing = authRateLimits.get(key)

          if (!existing) {
            let lockedUntil = null
            if (1 >= maks) {
              lockedUntil = new Date(sekarang + Math.max(jendelaMs, cooldownMs)).toISOString()
            } else if (cooldownMs > 0) {
              lockedUntil = new Date(sekarang + cooldownMs).toISOString()
            }
            const baru = {
              key,
              count: 1,
              window_start: new Date(sekarang).toISOString(),
              locked_until: lockedUntil,
            }
            authRateLimits.set(key, baru)
            return { rowCount: 1, rows: [{ ...baru }] }
          }

          const lockedMs = existing.locked_until ? new Date(existing.locked_until).getTime() : 0
          const windowStartMs = new Date(existing.window_start).getTime()
          const sedangTerkunci = lockedMs > sekarang
          const jendelaBaru = windowStartMs + jendelaMs <= sekarang

          // Mencerminkan klausa WHERE atomik pada ON CONFLICT (key) DO UPDATE
          if (sedangTerkunci || (!jendelaBaru && existing.count >= maks)) {
            return { rowCount: 0, rows: [] }
          }

          if (jendelaBaru) {
            existing.window_start = new Date(sekarang).toISOString()
            existing.count = 1
            if (1 >= maks) {
              existing.locked_until = new Date(sekarang + Math.max(jendelaMs, cooldownMs)).toISOString()
            } else if (cooldownMs > 0) {
              existing.locked_until = new Date(sekarang + cooldownMs).toISOString()
            } else {
              existing.locked_until = null
            }
          } else {
            existing.count += 1
            if (existing.count >= maks) {
              existing.locked_until = new Date(
                Math.max(windowStartMs + jendelaMs, sekarang + cooldownMs),
              ).toISOString()
            } else if (cooldownMs > 0) {
              existing.locked_until = new Date(sekarang + cooldownMs).toISOString()
            } else {
              existing.locked_until = null
            }
          }
          return { rowCount: 1, rows: [{ ...existing }] }
        }
      }

      // ---- Tabel `users` ----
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
        if (opsi.barrierSebelumInsertUser) await opsi.barrierSebelumInsertUser()
        const [nama, email, password_hash] = params
        const target = String(email ?? '').toLowerCase()
        for (const u of users.values()) {
          if (String(u.email ?? '').toLowerCase() === target) {
            const err = new Error('duplicate key value violates unique constraint')
            err.code = '23505'
            throw err
          }
        }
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
        if (txKonteks) txKonteks.rollback.push(() => users.delete(u.id))
        return { rowCount: 1, rows: [{ ...u }] }
      }

      if (q.startsWith("UPDATE users SET status = 'active'")) {
        const u = users.get(params[0])
        if (!u || u.status === 'suspended') return { rowCount: 0, rows: [] }
        const old = { status: u.status, email_verified_at: u.email_verified_at }
        if (txKonteks) {
          txKonteks.rollback.push(() => {
            u.status = old.status
            u.email_verified_at = old.email_verified_at
          })
        }
        u.status = 'active'
        u.email_verified_at = u.email_verified_at || new Date().toISOString()
        u.updated_at = new Date().toISOString()
        return { rowCount: 1, rows: [{ id: u.id }] }
      }

      if (q.startsWith('UPDATE users SET password_hash = $2')) {
        const [userId, hashBaru] = params
        const u = users.get(userId)
        if (!u || u.status !== 'active' || !u.email_verified_at) return { rowCount: 0, rows: [] }
        const old = { password_hash: u.password_hash, password_changed_at: u.password_changed_at }
        if (txKonteks) {
          txKonteks.rollback.push(() => {
            u.password_hash = old.password_hash
            u.password_changed_at = old.password_changed_at
          })
        }
        u.password_hash = hashBaru
        u.password_changed_at = new Date().toISOString()
        u.updated_at = new Date().toISOString()
        return { rowCount: 1, rows: [{ id: u.id }] }
      }

      // ---- Tabel `auth_tokens` ----
      if (q.startsWith('INSERT INTO auth_tokens')) {
        if (opsi.gagalInsertAuthToken) throw new Error('SIMULASI_GAGAL_INSERT_TOKEN')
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
        if (txKonteks) txKonteks.rollback.push(() => authTokens.delete(baris.id))
        return { rowCount: 1, rows: [{ ...baris }] }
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
            if (txKonteks) txKonteks.rollback.push(() => (t.used_at = null))
            t.used_at = new Date().toISOString()
            return { rowCount: 1, rows: [{ id: t.id }] }
          }
          return { rowCount: 0, rows: [] }
        }
        if (q.includes('WHERE token_hash = $1')) {
          let n = 0
          for (const t of authTokens.values()) {
            if (t.token_hash === params[0] && t.purpose === purpose && !t.used_at) {
              if (txKonteks) txKonteks.rollback.push(() => (t.used_at = null))
              t.used_at = new Date().toISOString()
              n++
            }
          }
          return { rowCount: n, rows: [] }
        }
        let n = 0
        for (const t of authTokens.values()) {
          if (t.user_id === params[0] && t.purpose === purpose && !t.used_at) {
            if (txKonteks) txKonteks.rollback.push(() => (t.used_at = null))
            t.used_at = new Date().toISOString()
            n++
          }
        }
        return { rowCount: n, rows: [] }
      }

      // ---- Tabel `auth_sessions` ----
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
        if (txKonteks) txKonteks.rollback.push(() => authSessions.delete(s.id))
        return { rowCount: 1, rows: [{ id: s.id }] }
      }

      if (q.includes('FROM auth_sessions s JOIN users u') && q.includes('WHERE s.id = $1 AND s.user_id = $2')) {
        const [sid, uid] = params
        const s = authSessions.get(sid)
        if (!s || s.user_id !== uid) return { rowCount: 0, rows: [] }
        const u = users.get(uid)
        if (!u) return { rowCount: 0, rows: [] }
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
        let ditemukan = null
        for (const s of authSessions.values()) {
          if (s.token_hash === params[0]) {
            const u = users.get(s.user_id)
            if (u) {
              ditemukan = {
                ...s,
                nama: u.nama,
                email: u.email,
                status: u.status,
                email_verified_at: u.email_verified_at,
              }
            }
            break
          }
        }
        if (opsi.barrierSetelahSelectSession) await opsi.barrierSetelahSelectSession()
        return ditemukan ? { rowCount: 1, rows: [ditemukan] } : { rowCount: 0, rows: [] }
      }

      if (q.includes("revoke_reason = 'rotation'")) {
        const [sessionId, replacedById] = params
        const s = authSessions.get(sessionId)
        if (s && !s.revoked_at) {
          if (txKonteks) {
            txKonteks.rollback.push(() => {
              s.revoked_at = null
              s.revoke_reason = null
              s.replaced_by_id = null
            })
          }
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'rotation'
          s.replaced_by_id = replacedById
          return { rowCount: 1, rows: [{ id: s.id }] }
        }
        return { rowCount: 0, rows: [] }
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

      if (q.includes("revoke_reason = 'password_reset'")) {
        let n = 0
        for (const s of authSessions.values()) {
          if (s.user_id === params[0] && !s.revoked_at) {
            if (txKonteks) {
              txKonteks.rollback.push(() => {
                s.revoked_at = null
                s.revoke_reason = null
              })
            }
            s.revoked_at = new Date().toISOString()
            s.revoke_reason = 'password_reset'
            n++
          }
        }
        return { rowCount: n, rows: [] }
      }

      if (q.startsWith('UPDATE auth_sessions') && q.includes('WHERE token_hash = $1')) {
        let n = 0
        for (const s of authSessions.values()) {
          if (s.token_hash === params[0]) {
            s.revoked_at = s.revoked_at || new Date().toISOString()
            s.revoke_reason = s.revoke_reason || 'logout'
            n++
          }
        }
        return { rowCount: n, rows: [] }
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

      // ---- Tabel bisnis `sessions` (riwayat) & `reports` ----
      if (q.startsWith('SELECT id, data_json, created_at FROM sessions WHERE user_id = $1')) {
        const rows = [...sessionsChat.values()].filter((r) => r.user_id === params[0])
        return { rowCount: rows.length, rows }
      }
      if (q.startsWith('INSERT INTO sessions')) {
        const id = crypto.randomUUID()
        const row = { id, user_id: params[0], data_json: JSON.parse(params[1]), created_at: new Date().toISOString() }
        sessionsChat.set(id, row)
        return { rowCount: 1, rows: [{ id }] }
      }
      if (q.startsWith('INSERT INTO reports')) {
        const rep = { id: crypto.randomUUID(), user_id: params[0], reason: params[1], status: 'baru' }
        reports.push(rep)
        return { rowCount: 1, rows: [{ id: rep.id, status: rep.status }] }
      }

      throw new Error('SQL tidak ditangani simulator Fase 2: ' + q)
    }
  }

  const queryFn = buatExecutor(null)

  async function withTransaction(fn) {
    const txKonteks = { rollback: [] }
    const txQuery = buatExecutor(txKonteks)
    try {
      return await fn(txQuery)
    } catch (err) {
      metrik.rollback += 1
      for (let i = txKonteks.rollback.length - 1; i >= 0; i--) {
        txKonteks.rollback[i]()
      }
      throw err
    }
  }

  const authHandler = buatHandlerAuth({
    queryFn,
    withTransaction,
    konfigurasiKurang: () => false,
    apakahProviderEmailSiap: () => true,
    kirimEmailVerifikasi:
      opsi.kirimEmailVerifikasi ||
      (async (p) => {
        emailTerkirim.push({ jenis: 'verify', ...p })
        return { ok: true, provider: 'mock' }
      }),
    kirimEmailResetPassword:
      opsi.kirimEmailResetPassword ||
      (async (p) => {
        emailTerkirim.push({ jenis: 'reset', ...p })
        return { ok: true, provider: 'mock' }
      }),
  })

  const riwayatHandler = buatHandlerRiwayat({ queryFn, konfigurasiKurang: () => false })
  const laporanHandler = buatHandlerLaporan({ queryFn, konfigurasiKurang: () => false })

  return {
    users,
    authTokens,
    authSessions,
    authRateLimits,
    sessionsChat,
    reports,
    emailTerkirim,
    metrik,
    queryFn,
    authHandler,
    riwayatHandler,
    laporanHandler,
  }
}

function panggil(handler, { method = 'POST', url = '/api/auth/login', headers = {}, body = {}, socket = null }, aksi) {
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
    handler({ method, url, headers, body, ...(socket ? { socket } : {}) }, res, aksi)
  })
}

function ambilRtCookie(setCookie) {
  const m = /warismu_rt=([^;]*)/.exec(setCookie || '')
  return m ? decodeURIComponent(m[1]) : ''
}

async function daftarDanAktifkan(sim, email, password = 'Password123', ip = '10.0.0.1') {
  const rReg = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/register',
      headers: { 'x-vercel-forwarded-for': ip },
      body: { nama: 'Pengguna Uji', email, password, confirmPassword: password },
    },
    'register',
  )
  assert.equal(rReg.status, 201)
  const tok = [...sim.emailTerkirim].reverse().find((e) => e.jenis === 'verify' && e.email === email.toLowerCase()).token
  const rVer = await panggil(
    sim.authHandler,
    { url: '/api/auth/verify-email', headers: { 'x-vercel-forwarded-for': ip }, body: { token: tok } },
    'verify-email',
  )
  assert.equal(rVer.status, 200)
}

// ============================================================================
// P2-01: Rate Limiter Jalur SQL Atomik Paralel & Keamanan IP Proxy (M-01)
// ============================================================================
test('P2-01: Rate limiter SQL atomik tahan race condition paralel & ipDariPermintaan cegah spoofing XFF', async () => {
  const sim = buatSimulatorFase2()

  // 10 permintaan paralel untuk kuota maks = 5 -> tepat 5 boleh, 5 ditolak (0 race bypass)
  const hasil = await Promise.all(
    Array.from({ length: 10 }, () =>
      cekRateLimit('paralel:key', { maks: 5, jendelaDetik: 900, langsungTambah: true }, sim.queryFn),
    ),
  )
  const lolos = hasil.filter((h) => h.boleh)
  const ditolak = hasil.filter((h) => !h.boleh)
  assert.equal(lolos.length, 5, 'Tepat 5 dari 10 request paralel yang boleh lolos')
  assert.equal(ditolak.length, 5, 'Tepat 5 request paralel berlebih harus ditolak')
  assert.ok(ditolak.every((d) => d.retryAfterSeconds > 0))
  assert.ok(sim.metrik.rateLimitSqlCalls >= 10, 'Jalur SQL auth_rate_limits wajib benar-benar dieksekusi')

  // Uji keamanan proxy IP (M-01)
  const envBackup = { VERCEL: process.env.VERCEL, TRUST_PROXY: process.env.TRUST_PROXY }
  try {
    delete process.env.VERCEL
    delete process.env.TRUST_PROXY

    // 1. x-vercel-forwarded-for selalu mengalahkan x-forwarded-for palsu
    assert.equal(
      ipDariPermintaan({
        headers: {
          'x-forwarded-for': '1.2.3.4',
          'x-vercel-forwarded-for': '203.0.113.55',
        },
        socket: { remoteAddress: '10.0.0.1' },
      }),
      '203.0.113.55',
    )

    // 2. Tanpa TRUST_PROXY & ada req.socket.remoteAddress -> abaikan header XFF spoofing
    assert.equal(
      ipDariPermintaan({
        headers: { 'x-forwarded-for': '9.9.9.9', 'x-real-ip': '8.8.8.8' },
        socket: { remoteAddress: '::ffff:198.51.100.7' },
      }),
      '198.51.100.7',
    )

    // 3. Di belakang proxy terpercaya (VERCEL=1) dengan rantai XFF -> ambil entri paling kanan (non-spoofed)
    process.env.VERCEL = '1'
    assert.equal(
      ipDariPermintaan({
        headers: { 'x-forwarded-for': '1.1.1.1, 198.51.100.99' },
        socket: { remoteAddress: '10.0.0.1' },
      }),
      '198.51.100.99',
    )
  } finally {
    if (envBackup.VERCEL === undefined) delete process.env.VERCEL
    else process.env.VERCEL = envBackup.VERCEL
    if (envBackup.TRUST_PROXY === undefined) delete process.env.TRUST_PROXY
    else process.env.TRUST_PROXY = envBackup.TRUST_PROXY
  }
})

// ============================================================================
// P2-02: Kegagalan DB Rate Limiter -> Fail-Closed 503 (NO Silent In-Memory Fallback!)
// ============================================================================
test('P2-02: Kegagalan database rate limiter membalas 503 RATE_LIMIT_UNAVAILABLE dan tidak diam-diam ke memori', async () => {
  const errAsli = console.error
  const logError = []
  console.error = (...args) => logError.push(args)
  const envBackup = { NODE_ENV: process.env.NODE_ENV, VERCEL: process.env.VERCEL }

  try {
    const simDbDown = buatSimulatorFase2({ gagalDbRateLimit: 'connect ECONNREFUSED 127.0.0.1:6543' })

    // 1. Panggilan langsung cekRateLimit melempar RateLimitUnavailableError
    await assert.rejects(
      () => cekRateLimit('login:ip:1.2.3.4', { maks: 5, jendelaDetik: 900 }, simDbDown.queryFn),
      (err) => err instanceof RateLimitUnavailableError && err.status === 503 && err.code === 'RATE_LIMIT_UNAVAILABLE',
    )
    assert.ok(logError.length >= 1, 'Error database rate limiter wajib dicatat di log server')

    // 2. Endpoint login saat DB rate limit gagal -> HTTP 503 (bukan lolos diam-diam!)
    const rLogin503 = await panggil(
      simDbDown.authHandler,
      {
        url: '/api/auth/login',
        body: { email: 'user@gmail.com', password: 'Password123' },
      },
      'login',
    )
    assert.equal(rLogin503.status, 503)
    assert.equal(rLogin503.data.code, 'RATE_LIMIT_UNAVAILABLE')

    // 3. Pada lingkungan production/Vercel, bahkan sentinel USE_MEMORY_RATE_LIMIT tetap ditolak 503!
    process.env.NODE_ENV = 'production'
    const simSentinelProd = buatSimulatorFase2({ gagalDbRateLimit: 'USE_MEMORY_RATE_LIMIT' })
    const rProd503 = await panggil(
      simSentinelProd.authHandler,
      {
        url: '/api/auth/forgot-password',
        body: { email: 'user@gmail.com' },
      },
      'forgot-password',
    )
    assert.equal(rProd503.status, 503)
    assert.equal(rProd503.data.code, 'RATE_LIMIT_UNAVAILABLE')
  } finally {
    console.error = errAsli
    if (envBackup.NODE_ENV === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = envBackup.NODE_ENV
    if (envBackup.VERCEL === undefined) delete process.env.VERCEL
    else process.env.VERCEL = envBackup.VERCEL
  }
})

// ============================================================================
// P2-03: Rate Limit Login 3 Lapis (IP+Akun, IP Global Spraying, Akun Global) (M-02)
// ============================================================================
test('P2-03: Rate limit login melindungi dari brute-force per IP+akun, IP spraying lintas akun, & distributed per akun', async () => {
  const sim = buatSimulatorFase2()
  await daftarDanAktifkan(sim, 'korban@gmail.com', 'SandiBenar2026', '10.1.0.1')
  await daftarDanAktifkan(sim, 'penyerang@gmail.com', 'SandiPenyerang1', '10.1.0.2')

  // Layer 1: 5 gagal pada pasangan IP+Email yang sama -> ke-6 429
  for (let i = 0; i < 5; i++) {
    const r = await panggil(
      sim.authHandler,
      {
        url: '/api/auth/login',
        headers: { 'x-vercel-forwarded-for': '203.0.113.1' },
        body: { email: 'korban@gmail.com', password: 'SalahPassword1' },
      },
      'login',
    )
    assert.equal(r.status, 401)
  }
  const rBlokirPair = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/login',
      headers: { 'x-vercel-forwarded-for': '203.0.113.1' },
      body: { email: 'korban@gmail.com', password: 'SandiBenar2026' },
    },
    'login',
  )
  assert.equal(rBlokirPair.status, 429)
  assert.equal(rBlokirPair.data.code, 'RATE_LIMITED')

  // Layer 3: Distributed brute force ke 1 akun dari banyak IP berbeda (total 15 gagal -> ke-16 dari IP baru 429)
  // Sudah ada 5 gagal dari 203.0.113.1; tambahkan 10 gagal dari 10 IP berbeda
  for (let i = 2; i <= 11; i++) {
    const r = await panggil(
      sim.authHandler,
      {
        url: '/api/auth/login',
        headers: { 'x-vercel-forwarded-for': `203.0.113.${i}` },
        body: { email: 'korban@gmail.com', password: 'SalahPassword1' },
      },
      'login',
    )
    assert.equal(r.status, 401)
  }
  const rBlokirEmailGlobal = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/login',
      headers: { 'x-vercel-forwarded-for': '203.0.113.99' },
      body: { email: 'korban@gmail.com', password: 'SandiBenar2026' },
    },
    'login',
  )
  assert.equal(rBlokirEmailGlobal.status, 429, 'Akun wajib diblokir setelah 15 gagal lintas IP')
  assert.equal(rBlokirEmailGlobal.data.code, 'RATE_LIMITED')

  // Layer 2: Password spraying dari 1 IP ke 20 email berbeda (tiap email hanya 1x gagal, jauh di bawah batas 5!)
  const ipSpray = '198.51.100.77'
  for (let i = 1; i <= 19; i++) {
    const r = await panggil(
      sim.authHandler,
      {
        url: '/api/auth/login',
        headers: { 'x-vercel-forwarded-for': ipSpray },
        body: { email: `target${i}@gmail.com`, password: 'SalahPassword1' },
      },
      'login',
    )
    assert.equal(r.status, 401)
  }

  // Penyerang mencoba login sukses ke akunnya sendiri dari IP yang sama -> TIDAK boleh mereset counter IP!
  const rLoginSendiri = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/login',
      headers: { 'x-vercel-forwarded-for': ipSpray },
      body: { email: 'penyerang@gmail.com', password: 'SandiPenyerang1' },
    },
    'login',
  )
  assert.equal(rLoginSendiri.status, 200)

  // Percobaan gagal ke-20 dari ipSpray -> mengisi kuota IP, lalu ke-21 wajib 429!
  const rKe20 = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/login',
      headers: { 'x-vercel-forwarded-for': ipSpray },
      body: { email: 'target20@gmail.com', password: 'SalahPassword1' },
    },
    'login',
  )
  assert.equal(rKe20.status, 401)

  const rBlokirIpSpray = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/login',
      headers: { 'x-vercel-forwarded-for': ipSpray },
      body: { email: 'target21@gmail.com', password: 'SalahPassword1' },
    },
    'login',
  )
  assert.equal(rBlokirIpSpray.status, 429, 'IP spraying lintas akun wajib diblokir pada percobaan ke-21')
  assert.equal(rBlokirIpSpray.data.code, 'RATE_LIMITED')
})

// ============================================================================
// P2-04: Validasi Access Token Aktif Pasca Logout, Reset Password, Rotasi, Suspend, & Expired (M-03)
// ============================================================================
test('P2-04: Access Token langsung ditolak (401) pada /api/riwayat & /api/laporan pasca logout, reset password, rotasi, suspend, & expired', async () => {
  const sim = buatSimulatorFase2()
  await daftarDanAktifkan(sim, 'salman@gmail.com', 'Password123')

  // 1. Login -> Access Token diterima di /api/riwayat & /api/laporan
  const login1 = await panggil(
    sim.authHandler,
    { url: '/api/auth/login', body: { email: 'salman@gmail.com', password: 'Password123' } },
    'login',
  )
  const at1 = login1.data.accessToken
  const rt1 = ambilRtCookie(login1.headers['set-cookie'])

  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${at1}` } })).status,
    200,
  )
  assert.equal(
    (await panggil(sim.laporanHandler, { method: 'POST', url: '/api/laporan', headers: { authorization: `Bearer ${at1}` }, body: { alasan: 'Cek' } })).status,
    201,
  )

  // 2. Logout (via Bearer header bahkan tanpa cookie) -> AT1 LANGSUNG 401 meski exp masih 15 menit!
  const rLogout = await panggil(
    sim.authHandler,
    { url: '/api/auth/logout', headers: { authorization: `Bearer ${at1}` } },
    'logout',
  )
  assert.equal(rLogout.status, 200)
  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${at1}` } })).status,
    401,
    'Access Token pasca logout wajib langsung ditolak 401 tanpa menunggu 15 menit',
  )
  assert.equal(
    (await panggil(sim.laporanHandler, { method: 'POST', url: '/api/laporan', headers: { authorization: `Bearer ${at1}` }, body: {} })).status,
    401,
  )
  // Refresh token lama juga tertolak
  assert.equal(
    (await panggil(sim.authHandler, { url: '/api/auth/refresh', headers: { cookie: `warismu_rt=${rt1}` } }, 'refresh')).status,
    401,
  )

  // 3. Login di 2 perangkat lalu reset password -> kedua Access Token LANGSUNG 401!
  const loginA = await panggil(
    sim.authHandler,
    { url: '/api/auth/login', body: { email: 'salman@gmail.com', password: 'Password123' } },
    'login',
  )
  const loginB = await panggil(
    sim.authHandler,
    { url: '/api/auth/login', body: { email: 'salman@gmail.com', password: 'Password123' } },
    'login',
  )
  const atA = loginA.data.accessToken
  const atB = loginB.data.accessToken

  await panggil(sim.authHandler, { url: '/api/auth/forgot-password', body: { email: 'salman@gmail.com' } }, 'forgot-password')
  const tokReset = sim.emailTerkirim.find((e) => e.jenis === 'reset').token
  const rReset = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/reset-password',
      body: { token: tokReset, password: 'PasswordBaru2026', confirmPassword: 'PasswordBaru2026' },
    },
    'reset-password',
  )
  assert.equal(rReset.status, 200)

  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${atA}` } })).status,
    401,
    'Access Token Perangkat A pasca reset password wajib langsung 401',
  )
  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${atB}` } })).status,
    401,
    'Access Token Perangkat B pasca reset password wajib langsung 401',
  )

  // 4. Rotasi refresh token -> AT lama (sid lama) 401, AT baru (sid baru) 200; lalu suspend -> AT baru 401!
  const loginC = await panggil(
    sim.authHandler,
    { url: '/api/auth/login', body: { email: 'salman@gmail.com', password: 'PasswordBaru2026' } },
    'login',
  )
  const atC1 = loginC.data.accessToken
  const rtC1 = ambilRtCookie(loginC.headers['set-cookie'])
  const rRot = await panggil(
    sim.authHandler,
    { url: '/api/auth/refresh', headers: { cookie: `warismu_rt=${rtC1}` } },
    'refresh',
  )
  assert.equal(rRot.status, 200)
  const atC2 = rRot.data.accessToken

  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${atC1}` } })).status,
    401,
  )
  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${atC2}` } })).status,
    200,
  )

  // Suspend user -> AT aktif langsung ditolak 401
  ;[...sim.users.values()][0].status = 'suspended'
  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${atC2}` } })).status,
    401,
  )

  // 5. JWT kedaluwarsa -> langsung ditolak 401
  const jwtExp = jwt.sign({ uid: [...sim.users.values()][0].id, email: 'salman@gmail.com' }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '-10s',
  })
  assert.equal(
    (await panggil(sim.riwayatHandler, { method: 'GET', url: '/api/riwayat', headers: { authorization: `Bearer ${jwtExp}` } })).status,
    401,
  )
})

// ============================================================================
// P2-05 & P2-06: Registrasi confirmPassword, Atomisitas, Concurrency Register & Resend (M-04)
// ============================================================================
test('P2-05 & P2-06: Registrasi (confirmPassword wajib, rollback atomik, paralel) & resend-verification (atomik, suspended, email gagal)', async () => {
  // P2-05a: confirmPassword tidak cocok & tidak dikirim -> 400 VALIDATION_ERROR
  {
    const sim = buatSimulatorFase2()
    const rMismatch = await panggil(
      sim.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'Rina', email: 'rina@gmail.com', password: 'Password123', confirmPassword: 'Password999' },
      },
      'register',
    )
    assert.equal(rMismatch.status, 400)
    assert.equal(rMismatch.data.code, 'VALIDATION_ERROR')

    const rMissing = await panggil(
      sim.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'Rina', email: 'rina@gmail.com', password: 'Password123' },
      },
      'register',
    )
    assert.equal(rMissing.status, 400)
    assert.equal(rMissing.data.code, 'VALIDATION_ERROR')
    assert.equal(sim.users.size, 0)
  }

  // P2-05b: Rollback atomik jika INSERT auth_tokens gagal -> tidak boleh ada user parsial tersisa!
  {
    const simGagalTok = buatSimulatorFase2({ gagalInsertAuthToken: true })
    const r500 = await panggil(
      simGagalTok.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'Parsial', email: 'parsial@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
      },
      'register',
    )
    assert.equal(r500.status, 500)
    assert.equal(simGagalTok.metrik.rollback, 1)
    assert.equal(simGagalTok.users.size, 0, 'User baru wajib di-rollback bila pembuatan token verifikasi gagal')
  }

  // P2-05c: Jika pengiriman email verifikasi gagal saat register -> token verifikasi langsung diinvalidasi!
  {
    const simEmailDown = buatSimulatorFase2({
      kirimEmailVerifikasi: async () => ({ ok: false, code: 'BREVO_HTTP_ERROR' }),
    })
    const r201 = await panggil(
      simEmailDown.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'FailMail', email: 'failmail@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
      },
      'register',
    )
    assert.equal(r201.status, 201)
    assert.equal(r201.data.emailSent, false)
    const tokenAktif = [...simEmailDown.authTokens.values()].filter((t) => !t.used_at)
    assert.equal(tokenAktif.length, 0, 'Token verifikasi yang gagal terkirim tidak boleh menggantung aktif di DB')
  }

  // P2-06a: Dua permintaan register bersamaan untuk email sama -> tepat 1 sukses (201) & 1 konflik (409)
  {
    const barrier = buatBarrier(2)
    const sim = buatSimulatorFase2({ barrierSebelumInsertUser: barrier })
    const [r1, r2] = await Promise.all([
      panggil(
        sim.authHandler,
        {
          url: '/api/auth/register',
          headers: { 'x-vercel-forwarded-for': '10.9.0.1' },
          body: { nama: 'Paralel', email: 'paralel@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
        },
        'register',
      ),
      panggil(
        sim.authHandler,
        {
          url: '/api/auth/register',
          headers: { 'x-vercel-forwarded-for': '10.9.0.2' },
          body: { nama: 'Paralel', email: 'PARALEL@GMAIL.COM', password: 'Password123', confirmPassword: 'Password123' },
        },
        'register',
      ),
    ])
    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [201, 409])
    assert.equal(sim.users.size, 1)
    assert.equal([...sim.authTokens.values()].filter((t) => !t.used_at).length, 1)
  }

  // P2-06b: Resend-verification bersamaan -> tepat 1 lolos & 1 kena cooldown 429, tetap hanya 1 token aktif
  {
    const sim = buatSimulatorFase2()
    await panggil(
      sim.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'Resend', email: 'resend@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
      },
      'register',
    )
    const [r1, r2] = await Promise.all([
      panggil(sim.authHandler, { url: '/api/auth/resend-verification', body: { email: 'resend@gmail.com' } }, 'resend-verification'),
      panggil(sim.authHandler, { url: '/api/auth/resend-verification', body: { email: 'resend@gmail.com' } }, 'resend-verification'),
    ])
    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 429])
    const aktif = [...sim.authTokens.values()].filter((t) => t.purpose === 'email_verification' && !t.used_at)
    assert.equal(aktif.length, 1, 'Harus selalu paling banyak 1 token verifikasi aktif')
  }

  // P2-06c: Resend untuk akun suspended -> 200 generik tanpa kirim email; resend saat mailer gagal -> 503 & token diinvalidasi
  {
    const sim = buatSimulatorFase2()
    await panggil(
      sim.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'SuspUser', email: 'suspuser@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
      },
      'register',
    )
    ;[...sim.users.values()][0].status = 'suspended'
    const jumlahSebelum = sim.emailTerkirim.length
    const rSusp = await panggil(
      sim.authHandler,
      { url: '/api/auth/resend-verification', body: { email: 'suspuser@gmail.com' } },
      'resend-verification',
    )
    assert.equal(rSusp.status, 200)
    assert.equal(sim.emailTerkirim.length, jumlahSebelum, 'Akun suspended tidak boleh dikirimi email verifikasi')

    const simResendDown = buatSimulatorFase2({
      kirimEmailVerifikasi: async () => ({ ok: false, code: 'BREVO_HTTP_ERROR' }),
    })
    await panggil(
      simResendDown.authHandler,
      {
        url: '/api/auth/register',
        body: { nama: 'Down', email: 'down@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
      },
      'register',
    )
    const r503 = await panggil(
      simResendDown.authHandler,
      { url: '/api/auth/resend-verification', body: { email: 'down@gmail.com' } },
      'resend-verification',
    )
    assert.equal(r503.status, 503)
    assert.equal(
      [...simResendDown.authTokens.values()].filter((t) => !t.used_at).length,
      0,
      'Token hasil resend yang gagal terkirim wajib langsung diinvalidasi',
    )
  }
})

// ============================================================================
// P2-07: Reset Token untuk Akun Tidak Aktif (M-05)
// ============================================================================
test('P2-07: validate-reset-token & reset-password menolak akun tidak aktif (403 + rollback), forgot-password konsisten', async () => {
  const sim = buatSimulatorFase2()
  await daftarDanAktifkan(sim, 'yusuf@gmail.com', 'Password123')

  // Minta token reset saat akun masih aktif
  const rForgot = await panggil(
    sim.authHandler,
    { url: '/api/auth/forgot-password', body: { email: 'yusuf@gmail.com' } },
    'forgot-password',
  )
  assert.equal(rForgot.status, 200)
  const tokReset = sim.emailTerkirim.find((e) => e.jenis === 'reset').token

  // Akun di-suspend sebelum pengguna sempat memakai tautan reset
  const user = [...sim.users.values()][0]
  user.status = 'suspended'

  // 1. validate-reset-token wajib menolak 403 ACCOUNT_NOT_ELIGIBLE (bukan 200 valid:true!)
  const rVal = await panggil(
    sim.authHandler,
    { url: '/api/auth/validate-reset-token', body: { token: tokReset } },
    'validate-reset-token',
  )
  assert.equal(rVal.status, 403)
  assert.equal(rVal.data.valid, false)
  assert.equal(rVal.data.code, 'ACCOUNT_NOT_ELIGIBLE')

  // 2. reset-password wajib menolak 403 ACCOUNT_NOT_ELIGIBLE DAN melakukan ROLLBACK penuh
  const rReset = await panggil(
    sim.authHandler,
    {
      url: '/api/auth/reset-password',
      body: { token: tokReset, password: 'PasswordBaru2026', confirmPassword: 'PasswordBaru2026' },
    },
    'reset-password',
  )
  assert.equal(rReset.status, 403)
  assert.equal(rReset.data.code, 'ACCOUNT_NOT_ELIGIBLE')
  assert.equal(sim.metrik.rollback, 1, 'Transaksi reset untuk akun tidak layak wajib ROLLBACK')
  const tokBaris = [...sim.authTokens.values()].find((t) => t.purpose === 'password_reset')
  assert.equal(tokBaris.used_at, null, 'Rollback harus menjaga konsistensi tanpa commit parsial')

  // 3. Akun dengan status='active' tetapi email_verified_at=null tidak boleh menerima reset token (konsisten AND)
  user.status = 'active'
  user.email_verified_at = null
  const jumlahResetSebelum = sim.emailTerkirim.filter((e) => e.jenis === 'reset').length
  sim.authRateLimits.clear()
  const rForgotUnverif = await panggil(
    sim.authHandler,
    { url: '/api/auth/forgot-password', body: { email: 'yusuf@gmail.com' } },
    'forgot-password',
  )
  assert.equal(rForgotUnverif.status, 200)
  assert.equal(sim.emailTerkirim.filter((e) => e.jenis === 'reset').length, jumlahResetSebelum)
})

// ============================================================================
// P2-08: Regresi Fase 1 — Dua Request Refresh Token Bersamaan dengan Rate Limiter SQL Aktif
// ============================================================================
test('P2-08: Dua request refresh token bersamaan (Promise.all) tetap aman dengan rate limiter SQL Fase 2', async () => {
  const barrier = buatBarrier(2)
  const sim = buatSimulatorFase2({ barrierSetelahSelectSession: barrier })
  await daftarDanAktifkan(sim, 'zaki@gmail.com', 'Password123')

  const rLogin = await panggil(
    sim.authHandler,
    { url: '/api/auth/login', body: { email: 'zaki@gmail.com', password: 'Password123' } },
    'login',
  )
  const rt0 = ambilRtCookie(rLogin.headers['set-cookie'])

  const [r1, r2] = await Promise.all([
    panggil(sim.authHandler, { url: '/api/auth/refresh', headers: { cookie: `warismu_rt=${rt0}` } }, 'refresh'),
    panggil(sim.authHandler, { url: '/api/auth/refresh', headers: { cookie: `warismu_rt=${rt0}` } }, 'refresh'),
  ])

  const statuses = [r1.status, r2.status].sort((a, b) => a - b)
  assert.deepEqual(statuses, [200, 401])
  assert.equal((r1.status === 401 ? r1 : r2).data.code, 'TOKEN_REUSE_DETECTED')
  assert.equal(sim.authSessions.size, 2, 'Zero orphan sessions setelah rollback')
})

// ============================================================================
// P2-09: Route Guard (router.beforeEach), Sinkronisasi Antar-Tab, & Logout Penuh (M-07)
// ============================================================================
test('P2-09: Route guard beforeEach (requiresAuth/guestOnly/open-redirect) & sinkronisasi sesi antar-tab + logout', async () => {
  // 1. Evaluasi route guard murni
  assert.deepEqual(
    evaluasiPenjagaRute({ path: '/profil', fullPath: '/profil', meta: { requiresAuth: true } }, () => null),
    { name: 'masuk', query: { redirect: '/profil' } },
  )
  assert.equal(
    evaluasiPenjagaRute({ path: '/profil', fullPath: '/profil', meta: { requiresAuth: true } }, () => ({ id: 'u1' })),
    true,
  )
  assert.deepEqual(
    evaluasiPenjagaRute({ path: '/masuk', meta: { guestOnly: true } }, () => ({ id: 'u1' })),
    { name: 'chat' },
  )
  assert.equal(
    evaluasiPenjagaRute({ path: '/masuk', meta: { guestOnly: true } }, () => null),
    true,
  )
  // Mode tamu (/chat & /kalkulator) tetap publik tanpa login
  assert.equal(evaluasiPenjagaRute({ path: '/chat', meta: {} }, () => null), true)
  assert.equal(evaluasiPenjagaRute({ path: '/kalkulator', meta: {} }, () => null), true)

  // Anti open-redirect
  assert.equal(ruteRedirectAman('/chat'), '/chat')
  assert.equal(ruteRedirectAman('/kalkulator?tab=1'), '/kalkulator?tab=1')
  assert.equal(ruteRedirectAman('https://situs-jahat.example'), '/chat')
  assert.equal(ruteRedirectAman('//situs-jahat.example'), '/chat')

  // 2. Sinkronisasi sesi antar-tab (storage event + BroadcastChannel) & logout kirim Bearer
  const store = new Map()
  const listeners = new Map()
  let jumlahAuthChanged = 0
  let headerLogoutTerkirim = null

  const localStorageAsli = globalThis.localStorage
  const windowAsli = globalThis.window
  const fetchAsli = globalThis.fetch

  try {
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    }
    globalThis.window = {
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set())
        listeners.get(ev).add(fn)
      },
      removeEventListener: (ev, fn) => listeners.get(ev)?.delete(fn),
      dispatchEvent: (evt) => {
        if (evt?.type === 'warismu:auth-changed') jumlahAuthChanged += 1
        for (const fn of listeners.get(evt?.type) || []) fn(evt)
      },
    }

    lepaskanSinkronisasiAntarTab()
    pasangSinkronisasiAntarTab()

    // Tab B sedang login dengan token di RAM
    simpanLogin('jwt-aktif-tab-b', { id: 'u1', nama: 'Tab B', email: 'b@mail.com' })
    assert.equal(ambilToken(), 'jwt-aktif-tab-b')

    // Simulasi Tab A melakukan logout -> browser memicu storage event (newValue: null) di Tab B
    const sebelumEvent = jumlahAuthChanged
    store.delete('warismu_user')
    tanganiPerubahanAntarTab({ key: 'warismu_user', oldValue: JSON.stringify({ id: 'u1' }), newValue: null })
    assert.equal(ambilToken(), '', 'Access token di RAM Tab B wajib langsung dibersihkan saat Tab A logout')
    assert.equal(ambilPengguna(), null)
    assert.ok(jumlahAuthChanged > sebelumEvent, 'Event warismu:auth-changed wajib dipicu untuk menyegarkan UI Tab B')

    // Simulasi Tab A berganti akun (user u1 -> user u2) -> RAM token u1 wajib dibersihkan
    simpanLogin('jwt-user-1', { id: 'u1', nama: 'User 1', email: '1@mail.com' })
    tanganiPerubahanAntarTab({
      key: 'warismu_user',
      oldValue: JSON.stringify({ id: 'u1' }),
      newValue: JSON.stringify({ id: 'u2', nama: 'User 2', email: '2@mail.com' }),
    })
    assert.equal(ambilToken(), '', 'Token user lama wajib dihapus saat akun berganti di tab lain')

    // Simulasi logout via BroadcastChannel
    simpanLogin('jwt-bc', { id: 'u2', nama: 'User 2', email: '2@mail.com' })
    tanganiPerubahanAntarTab({ data: { type: 'logout' } })
    assert.equal(ambilToken(), '')

    // Simulasi keluarAkun(): mengirim Authorization Bearer ke /api/auth/logout & membersihkan seluruh state
    simpanLogin('jwt-sebelum-keluar', { id: 'u2', nama: 'User 2', email: '2@mail.com' })
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/logout') {
        headerLogoutTerkirim = init?.headers?.Authorization || ''
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      throw new Error('Unexpected fetch: ' + url)
    }
    await keluarAkun()
    assert.equal(headerLogoutTerkirim, 'Bearer jwt-sebelum-keluar')
    assert.equal(ambilToken(), '')
    assert.equal(ambilPengguna(), null)
  } finally {
    bersihkanSesiLokal()
    lepaskanSinkronisasiAntarTab()
    globalThis.fetch = fetchAsli
    if (localStorageAsli === undefined) delete globalThis.localStorage
    else globalThis.localStorage = localStorageAsli
    if (windowAsli === undefined) delete globalThis.window
    else globalThis.window = windowAsli
  }
})

// ============================================================================
// P2-10: Beberapa Request API Paralel Memerlukan Refresh Token & Anti Double-Refresh (M-08)
// ============================================================================
test('P2-10: 3 request panggilApi() paralel berbagi tepat 1 refresh & tidak terjadi double-refresh saat sesi habis', async () => {
  const store = new Map()
  const localStorageAsli = globalThis.localStorage
  const fetchAsli = globalThis.fetch

  try {
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    }

    // Skenario A: Memori kosong setelah F5 (localStorage ada user), 3 request API paralel -> TEPAT 1x /refresh!
    bersihkanSesiLokal()
    store.set('warismu_user', JSON.stringify({ id: 'u1', nama: 'Nadia', email: 'nadia@mail.com' }))
    let jumlahRefresh = 0
    let jumlahApi = 0
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/refresh') {
        jumlahRefresh += 1
        await new Promise((r) => setTimeout(r, 15))
        return new Response(
          JSON.stringify({ accessToken: 'token-segar-f5', user: { id: 'u1', nama: 'Nadia', email: 'nadia@mail.com' } }),
          { status: 200 },
        )
      }
      jumlahApi += 1
      assert.equal(init?.headers?.Authorization, 'Bearer token-segar-f5')
      assert.equal('_sudahRefresh' in (init || {}), false, 'Properti internal tidak boleh bocor ke fetch()')
      return new Response(JSON.stringify({ ok: true, jalur: url }), { status: 200 })
    }

    const hasilF5 = await Promise.all([
      panggilApi('/api/riwayat'),
      panggilApi('/api/riwayat?id=1'),
      panggilApi('/api/laporan', { method: 'POST', body: '{}' }),
    ])
    assert.ok(hasilF5.every((r) => r.ok && r.status === 200))
    assert.equal(jumlahRefresh, 1, 'Tiga request paralel pasca F5 hanya boleh memicu tepat 1 /api/auth/refresh')
    assert.equal(jumlahApi, 3)

    // Skenario B: Access Token di memori kedaluwarsa (401) pada 3 request paralel -> TEPAT 1x /refresh lalu semua sukses!
    simpanLogin('token-lama-exp', { id: 'u1', nama: 'Nadia', email: 'nadia@mail.com' })
    jumlahRefresh = 0
    globalThis.fetch = async (url, init) => {
      if (url === '/api/auth/refresh') {
        jumlahRefresh += 1
        await new Promise((r) => setTimeout(r, 15))
        return new Response(
          JSON.stringify({ accessToken: 'token-baru-401', user: { id: 'u1', nama: 'Nadia', email: 'nadia@mail.com' } }),
          { status: 200 },
        )
      }
      if (init?.headers?.Authorization === 'Bearer token-baru-401') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 })
    }

    const hasil401 = await Promise.all([
      panggilApi('/api/riwayat'),
      panggilApi('/api/riwayat?id=2'),
      panggilApi('/api/laporan', { method: 'POST', body: '{}' }),
    ])
    assert.ok(hasil401.every((r) => r.ok && r.status === 200))
    assert.equal(jumlahRefresh, 1, 'Tiga request paralel 401 hanya boleh memicu tepat 1 /api/auth/refresh')

    // Skenario C (fix M-08): Memori kosong + refresh gagal 401 -> 1x /refresh, 0x API call (anti double-refresh!)
    bersihkanSesiLokal()
    store.set('warismu_user', JSON.stringify({ id: 'u1', nama: 'Nadia', email: 'nadia@mail.com' }))
    jumlahRefresh = 0
    jumlahApi = 0
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/refresh') {
        jumlahRefresh += 1
        return new Response(JSON.stringify({ error: 'Revoked' }), { status: 401 })
      }
      jumlahApi += 1
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
    }

    const hasilGagal = await panggilApi('/api/riwayat')
    assert.equal(hasilGagal.ok, false)
    assert.equal(hasilGagal.status, 401)
    assert.equal(jumlahRefresh, 1, 'Tidak boleh terjadi double-refresh saat pra-refresh gagal')
    assert.equal(jumlahApi, 0, 'Tidak boleh mengirim request API tanpa token saat pra-refresh sudah gagal')
  } finally {
    bersihkanSesiLokal()
    globalThis.fetch = fetchAsli
    if (localStorageAsli === undefined) delete globalThis.localStorage
    else globalThis.localStorage = localStorageAsli
  }
})

// ============================================================================
// P2-11: Kegagalan Migrasi Chat Tamu Tidak Menghilangkan Data (M-09)
// ============================================================================
test('P2-11: migrasiSesiTamu() mempertahankan sessionStorage saat API 500/offline dan menghapusnya hanya setelah sukses', async () => {
  const sessStore = new Map()
  const sessionStorageAsli = globalThis.sessionStorage
  const fetchAsli = globalThis.fetch
  const errAsli = console.error
  console.error = () => {}

  try {
    globalThis.sessionStorage = {
      getItem: (k) => (sessStore.has(k) ? sessStore.get(k) : null),
      setItem: (k, v) => sessStore.set(k, String(v)),
      removeItem: (k) => sessStore.delete(k),
    }

    const payloadTamu = JSON.stringify([
      { peran: 'user', teks: 'Ayah wafat meninggalkan istri dan 2 anak laki-laki, harta 300 juta.' },
      { peran: 'bot', teks: 'Hasil simulasi pembagian waris...' },
    ])
    sessStore.set('migrasi_chat', payloadTamu)
    assert.equal(adaMigrasiChatTertunda(), true)

    // 1. Server balas HTTP 500 -> ok:false DAN data sessionStorage WAJIB TETAP UTUH!
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'DB Busy' }), { status: 500 })
    const r500 = await migrasiSesiTamu('token-valid')
    assert.equal(r500.ok, false)
    assert.equal(r500.dimigrasi, false)
    assert.equal(r500.status, 500)
    assert.equal(adaMigrasiChatTertunda(), true, 'Data migrasi_chat tidak boleh dihapus saat API gagal 500')
    assert.equal(sessStore.get('migrasi_chat'), payloadTamu)

    // 2. Network error (fetch throws) -> ok:false DAN data tetap utuh!
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch')
    }
    const rNet = await migrasiSesiTamu('token-valid')
    assert.equal(rNet.ok, false)
    assert.equal(rNet.dimigrasi, false)
    assert.equal(adaMigrasiChatTertunda(), true, 'Data migrasi_chat tidak boleh dihapus saat offline')

    // 3. Retry berhasil (201) -> ok:true, dimigrasi:true, barulah sessionStorage dibersihkan!
    globalThis.fetch = async () => new Response(JSON.stringify({ id: 'sesi-baru-1' }), { status: 201 })
    const rOk = await migrasiSesiTamu('token-valid')
    assert.equal(rOk.ok, true)
    assert.equal(rOk.dimigrasi, true)
    assert.equal(adaMigrasiChatTertunda(), false, 'Data migrasi_chat dihapus setelah tersimpan di server')
  } finally {
    console.error = errAsli
    globalThis.fetch = fetchAsli
    if (sessionStorageAsli === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = sessionStorageAsli
  }
})

// ============================================================================
// P2-12: Verifikasi Tampilan Error galatRiwayat & Wiring Frontend (M-10 & M-07)
// ============================================================================
test('P2-12: ChatPage.vue merender galatRiwayat & sinkronisasi auth, ChatSidebar SPA logout, Router pasang beforeEach', () => {
  const chatPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/ChatPage.vue'), 'utf8')
  const chatSidebar = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ChatSidebar.vue'), 'utf8')
  const routerFile = fs.readFileSync(path.resolve(process.cwd(), 'src/router/index.js'), 'utf8')

  // M-10: galatRiwayat benar-benar ditampilkan di template ChatPage.vue dengan role="alert"
  const templateChat = chatPage.slice(chatPage.indexOf('<template>'))
  assert.ok(templateChat.includes('v-if="galatRiwayat"'), 'Template ChatPage.vue wajib merender banner galatRiwayat')
  assert.ok(templateChat.includes('{{ galatRiwayat }}'), 'Pesan teks galatRiwayat wajib ditampilkan ke pengguna')
  assert.ok(templateChat.includes('data-testid="galat-riwayat"'), 'Elemen banner galatRiwayat wajib memiliki pengenal jelas')
  assert.ok(templateChat.includes('cobaMigrasiTertunda'), 'Banner harus menyediakan tombol retry migrasi chat tertunda')
  assert.ok(templateChat.includes('muatRiwayatServer'), 'Banner harus menyediakan tombol muat ulang riwayat')

  // M-07: ChatPage mendengarkan & membersihkan event warismu:auth-changed; ChatSidebar tidak reload paksa
  assert.ok(chatPage.includes("window.addEventListener('warismu:auth-changed', sinkronStatusAuth)"))
  assert.ok(chatPage.includes("window.removeEventListener('warismu:auth-changed', sinkronStatusAuth)"))
  assert.ok(chatPage.includes('cobaMigrasiTertunda()'))
  assert.equal(chatSidebar.includes('location.reload()'), false, 'ChatSidebar logout sebaiknya SPA tanpa full reload')

  // M-07: Vue Router memasang beforeEach guard dan guestOnly pada halaman auth
  assert.ok(routerFile.includes('router.beforeEach'))
  assert.ok(routerFile.includes('evaluasiPenjagaRute'))
  assert.ok(routerFile.includes('guestOnly: true'))
})

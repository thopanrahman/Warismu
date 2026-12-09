// ============================================================================
// SUITE PENGUJIAN FASE 1 — PERBAIKAN INTI AUTENTIKASI WARISMU (H-01 s/d H-04)
// ----------------------------------------------------------------------------
// Mencakup seluruh 9 skenario pengujian wajib termasuk race condition paralel nyata:
//   P1-01: Verifikasi email dengan token valid (+ rollback atomik & blokir suspended)
//   P1-02: Token verifikasi yang sudah digunakan (400 TOKEN_ALREADY_USED)
//   P1-03: Dua permintaan verifikasi BERSAMAAN (Promise.all + barrier & row-lock)
//   P1-04: Refresh token valid (rotasi atomik dalam transaksi)
//   P1-05: Dua permintaan refresh BERSAMAAN dengan token sama (Promise.all —
//          Mode Interleaved Conditional UPDATE + Rollback & Mode FOR UPDATE Lock)
//   P1-06: Refresh token yang sudah dicabut (logout, password_reset, rotation, expired)
//   P1-07: Login dengan variasi huruf besar & kecil pada email (termasuk akun legacy)
//   P1-08: Registrasi email duplikat berbeda kapitalisasi (aktif, legacy, & pending)
//   P1-09: Migrasi 001_auth_enhancement.sql dijalankan berulang tanpa ubah akun pending
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import { buatHandlerAuth } from '../api/auth/[action].js'
import { hashToken, verifikasiAccessToken } from '../lib/auth.js'
import { bersihkanMemoriRateLimit } from '../lib/rateLimit.js'

process.env.JWT_SECRET = 'rahasia-uji-fase1-warismu-minimal-32-byte-2026'
process.env.DATABASE_URL = 'postgresql://mock:mock@localhost:6543/warismu'

// Barrier asinkron: menahan N permintaan paralel agar benar-benar tiba di titik kritis bersamaan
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

// Per-row mutex untuk mensimulasikan SELECT ... FOR UPDATE PostgreSQL secara akurat
function buatKunciBaris() {
  const antrean = new Map()
  return async function kunci(key) {
    const sebelum = antrean.get(key) || Promise.resolve()
    let lepaskan
    const sekarang = new Promise((resolve) => {
      lepaskan = resolve
    })
    antrean.set(key, sebelum.then(() => sekarang))
    await sebelum
    return () => {
      lepaskan()
      if (antrean.get(key) === sekarang) antrean.delete(key)
    }
  }
}

function buatSimulatorKonkuren(opsi = {}) {
  const users = new Map()
  const authTokens = new Map()
  const authSessions = new Map()
  const emailTerkirim = []
  const metrik = {
    updateUsersAktif: 0,
    rollbackTransaksi: 0,
    querySql: [],
  }
  const kunciBaris = buatKunciBaris()

  function buatExecutor(txKonteks = null) {
    return async function exec(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim()
      metrik.querySql.push(q)

      if (q.includes('auth_rate_limits')) throw new Error('USE_MEMORY_RATE_LIMIT')

      // SELECT user case-insensitive via lower(email)
      if (q.startsWith('SELECT') && q.includes('FROM users WHERE lower(email) = $1')) {
        const target = String(params[0] ?? '').toLowerCase()
        for (const u of users.values()) {
          if (String(u.email ?? '').toLowerCase() === target) {
            return { rowCount: 1, rows: [{ ...u }] }
          }
        }
        return { rowCount: 0, rows: [] }
      }

      // INSERT INTO users
      if (q.startsWith('INSERT INTO users')) {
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
        return { rowCount: 1, rows: [{ ...u }] }
      }

      // INSERT INTO auth_tokens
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
        return { rowCount: 1, rows: [{ ...baris }] }
      }

      // SELECT user by id (mis. lock FOR UPDATE di resend-verification)
      if (q.startsWith('SELECT') && q.includes('FROM users WHERE id = $1')) {
        const u = users.get(params[0])
        return u ? { rowCount: 1, rows: [{ ...u }] } : { rowCount: 0, rows: [] }
      }

      // SELECT FROM auth_tokens (dengan atau tanpa JOIN users)
      if (q.includes('FROM auth_tokens') && q.includes('token_hash = $1')) {
        const tokenHash = params[0]
        const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
        if (opsi.pakaiRowLock && txKonteks && q.includes('FOR UPDATE')) {
          const lepas = await kunciBaris(`token:${tokenHash}`)
          txKonteks.lepasKunci.push(lepas)
        }
        let ditemukan = null
        for (const t of authTokens.values()) {
          if (t.token_hash === tokenHash && t.purpose === purpose) {
            if (q.includes('JOIN users')) {
              const u = users.get(t.user_id)
              if (u) ditemukan = { ...t, status: u.status, email_verified_at: u.email_verified_at }
            } else {
              ditemukan = { ...t }
            }
            break
          }
        }
        if (opsi.barrierSetelahSelectToken) {
          await opsi.barrierSetelahSelectToken()
        }
        if (opsi.jedaSetelahSelectMs) {
          await new Promise((r) => setTimeout(r, opsi.jedaSetelahSelectMs))
        }
        return ditemukan ? { rowCount: 1, rows: [ditemukan] } : { rowCount: 0, rows: [] }
      }

      // UPDATE auth_tokens SET used_at = now()
      if (q.startsWith('UPDATE auth_tokens SET used_at = now()')) {
        const purpose = q.includes("'email_verification'") ? 'email_verification' : 'password_reset'
        if (q.includes('WHERE id = $1')) {
          const tokenId = params[0]
          const t = authTokens.get(tokenId)
          if (t && t.purpose === purpose && !t.used_at) {
            if (txKonteks) {
              txKonteks.rollbackAksi.push(() => {
                t.used_at = null
              })
            }
            t.used_at = new Date().toISOString()
            return { rowCount: 1, rows: [{ id: t.id }] }
          }
          return { rowCount: 0, rows: [] }
        }
        if (q.includes('WHERE token_hash = $1')) {
          let n = 0
          for (const t of authTokens.values()) {
            if (t.token_hash === params[0] && t.purpose === purpose && !t.used_at) {
              if (txKonteks) {
                txKonteks.rollbackAksi.push(() => {
                  t.used_at = null
                })
              }
              t.used_at = new Date().toISOString()
              n++
            }
          }
          return { rowCount: n, rows: [] }
        }
        let n = 0
        for (const t of authTokens.values()) {
          if (t.user_id === params[0] && t.purpose === purpose && !t.used_at) {
            if (txKonteks) {
              txKonteks.rollbackAksi.push(() => {
                t.used_at = null
              })
            }
            t.used_at = new Date().toISOString()
            n++
          }
        }
        return { rowCount: n, rows: [] }
      }

      // UPDATE users SET status = 'active' (verifikasi email)
      if (q.startsWith("UPDATE users SET status = 'active'")) {
        if (opsi.gagalUpdateAktivasiUser) {
          throw new Error('SIMULASI_GAGAL_AKTIVASI_USER')
        }
        const u = users.get(params[0])
        if (!u || u.status === 'suspended') return { rowCount: 0, rows: [] }
        const statusLama = u.status
        const verifiedLama = u.email_verified_at
        if (txKonteks) {
          txKonteks.rollbackAksi.push(() => {
            u.status = statusLama
            u.email_verified_at = verifiedLama
          })
        }
        u.status = 'active'
        u.email_verified_at = u.email_verified_at || new Date().toISOString()
        u.updated_at = new Date().toISOString()
        metrik.updateUsersAktif += 1
        return { rowCount: 1, rows: [{ id: u.id }] }
      }

      // UPDATE users SET password_hash = $2
      if (q.startsWith('UPDATE users SET password_hash = $2')) {
        const [userId, hashBaru] = params
        const u = users.get(userId)
        if (!u || u.status !== 'active' || !u.email_verified_at) return { rowCount: 0, rows: [] }
        u.password_hash = hashBaru
        u.password_changed_at = new Date().toISOString()
        u.updated_at = new Date().toISOString()
        return { rowCount: 1, rows: [{ id: u.id }] }
      }

      // INSERT INTO auth_sessions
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
        if (txKonteks) {
          txKonteks.rollbackAksi.push(() => {
            authSessions.delete(s.id)
          })
        }
        return { rowCount: 1, rows: [{ id: s.id }] }
      }

      // SELECT auth_sessions JOIN users
      if (q.includes('FROM auth_sessions s JOIN users u')) {
        const tokenHash = params[0]
        if (opsi.pakaiRowLock && txKonteks && q.includes('FOR UPDATE')) {
          const lepas = await kunciBaris(`session:${tokenHash}`)
          txKonteks.lepasKunci.push(lepas)
        }
        let hasil = null
        for (const s of authSessions.values()) {
          if (s.token_hash === tokenHash) {
            const u = users.get(s.user_id)
            if (u) {
              hasil = {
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
        if (opsi.barrierSetelahSelectSession) {
          await opsi.barrierSetelahSelectSession()
        }
        if (opsi.jedaSetelahSelectMs) {
          await new Promise((r) => setTimeout(r, opsi.jedaSetelahSelectMs))
        }
        return hasil ? { rowCount: 1, rows: [hasil] } : { rowCount: 0, rows: [] }
      }

      // UPDATE auth_sessions (rotation kondisional AND revoked_at IS NULL)
      if (q.includes("revoke_reason = 'rotation'")) {
        const [sessionId, replacedById] = params
        const s = authSessions.get(sessionId)
        if (s && !s.revoked_at) {
          if (txKonteks) {
            txKonteks.rollbackAksi.push(() => {
              s.revoked_at = null
              s.revoke_reason = null
              s.replaced_by_id = null
            })
          }
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'rotation'
          s.replaced_by_id = replacedById
          s.last_used_at = new Date().toISOString()
          return { rowCount: 1, rows: [{ id: s.id }] }
        }
        return { rowCount: 0, rows: [] }
      }

      // UPDATE auth_sessions (reuse_detected by family_id)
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

      // UPDATE auth_sessions (expired by id)
      if (q.includes("revoke_reason = 'expired'")) {
        const s = authSessions.get(params[0])
        if (s && !s.revoked_at) {
          s.revoked_at = new Date().toISOString()
          s.revoke_reason = 'expired'
          return { rowCount: 1, rows: [] }
        }
        return { rowCount: 0, rows: [] }
      }

      // UPDATE auth_sessions (password_reset by user_id)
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

      // UPDATE auth_sessions (logout by token_hash atau sid+user_id)
      if (q.includes('WHERE token_hash = $1')) {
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

      throw new Error('SQL belum ditangani simulator Fase 1: ' + q)
    }
  }

  const queryFn = buatExecutor(null)

  // Transaksi terisolasi per panggilan: hanya me-rollback aksi milik transaksi yang gagal
  async function withTransaction(fn) {
    const txKonteks = { rollbackAksi: [], lepasKunci: [] }
    const txQuery = buatExecutor(txKonteks)
    try {
      return await fn(txQuery)
    } catch (err) {
      metrik.rollbackTransaksi += 1
      for (let i = txKonteks.rollbackAksi.length - 1; i >= 0; i--) {
        txKonteks.rollbackAksi[i]()
      }
      throw err
    } finally {
      while (txKonteks.lepasKunci.length) {
        const lepas = txKonteks.lepasKunci.pop()
        lepas()
      }
    }
  }

  const handler = buatHandlerAuth({
    queryFn,
    withTransaction,
    konfigurasiKurang: () => false,
    apakahProviderEmailSiap: () => true,
    kirimEmailVerifikasi: async (p) => {
      emailTerkirim.push({ jenis: 'verify', ...p })
      return { ok: true, provider: 'mock' }
    },
    kirimEmailResetPassword: async (p) => {
      emailTerkirim.push({ jenis: 'reset', ...p })
      return { ok: true, provider: 'mock' }
    },
  })

  return { users, authTokens, authSessions, emailTerkirim, metrik, handler }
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

// ============================================================================
// P1-01 & P1-02: Verifikasi Email Token Valid, Token Sudah Digunakan, Rollback & Suspended
// ============================================================================
test('P1-01 & P1-02: Verifikasi email atomik (token valid, sudah digunakan, rollback gagal, & blokir suspended)', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorKonkuren()

  const rReg = await panggil(sim.handler, 'register', {
    body: { nama: 'Aisyah', email: 'aisyah@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
  })
  assert.equal(rReg.status, 201)
  const token = sim.emailTerkirim[0].token

  // P1-01: Token valid -> 200 OK, status active, email_verified_at & used_at terisi
  const rOk = await panggil(sim.handler, 'verify-email', { body: { token } })
  assert.equal(rOk.status, 200)
  assert.equal(rOk.data.ok, true)

  const user = [...sim.users.values()][0]
  const tokRow = [...sim.authTokens.values()][0]
  assert.equal(user.status, 'active')
  assert.ok(user.email_verified_at)
  assert.ok(tokRow.used_at)

  // P1-02: Token yang sama dipakai lagi -> 400 TOKEN_ALREADY_USED, tidak update users lagi
  const sebelum = sim.metrik.updateUsersAktif
  const rUlang = await panggil(sim.handler, 'verify-email', { body: { token } })
  assert.equal(rUlang.status, 400)
  assert.equal(rUlang.data.code, 'TOKEN_ALREADY_USED')
  assert.equal(sim.metrik.updateUsersAktif, sebelum)

  // Rollback atomik: jika UPDATE users gagal, auth_tokens.used_at harus di-rollback tetap NULL
  bersihkanMemoriRateLimit()
  const simGagal = buatSimulatorKonkuren({ gagalUpdateAktivasiUser: true })
  await panggil(simGagal.handler, 'register', {
    body: { nama: 'GagalTx', email: 'gagaltx@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
  })
  const tokGagal = simGagal.emailTerkirim[0].token
  const r500 = await panggil(simGagal.handler, 'verify-email', { body: { token: tokGagal } })
  assert.equal(r500.status, 500)
  assert.equal(simGagal.metrik.rollbackTransaksi, 1)
  assert.equal([...simGagal.authTokens.values()][0].used_at, null)

  // Akun suspended tidak boleh diaktifkan lewat token verifikasi lama
  bersihkanMemoriRateLimit()
  const simSusp = buatSimulatorKonkuren()
  await panggil(simSusp.handler, 'register', {
    body: { nama: 'Susp', email: 'susp@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
  })
  const uSusp = [...simSusp.users.values()][0]
  uSusp.status = 'suspended'
  const tokSusp = simSusp.emailTerkirim[0].token
  const rSusp = await panggil(simSusp.handler, 'verify-email', { body: { token: tokSusp } })
  assert.equal(rSusp.status, 403)
  assert.equal(rSusp.data.code, 'ACCOUNT_SUSPENDED')
  assert.equal(uSusp.status, 'suspended')
  assert.equal(simSusp.metrik.rollbackTransaksi, 1)
})

// ============================================================================
// P1-03: Dua Permintaan Verifikasi BERSAMAAN (True Parallel Race Condition)
// ============================================================================
test('P1-03: Dua permintaan verify-email bersamaan (Promise.all + barrier & row-lock) hanya 1 yang berhasil', async () => {
  // Mode A: Barrier memaksa kedua request membaca used_at === NULL pada saat bersamaan
  // lalu berlomba pada conditional UPDATE ... WHERE id = $1 AND used_at IS NULL RETURNING id
  {
    bersihkanMemoriRateLimit()
    const barrier = buatBarrier(2)
    const sim = buatSimulatorKonkuren({ barrierSetelahSelectToken: barrier })

    await panggil(sim.handler, 'register', {
      body: { nama: 'Zaid', email: 'zaid@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
    })
    const token = sim.emailTerkirim[0].token

    const [r1, r2] = await Promise.all([
      panggil(sim.handler, 'verify-email', { body: { token } }),
      panggil(sim.handler, 'verify-email', { body: { token } }),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 400], 'Tepat 1 request verifikasi harus 200 dan 1 lainnya 400')

    const gagal = r1.status === 400 ? r1 : r2
    assert.equal(gagal.data.code, 'TOKEN_ALREADY_USED')
    assert.equal(sim.metrik.updateUsersAktif, 1, 'UPDATE aktivasi user hanya boleh berjalan tepat 1 kali')
    assert.equal([...sim.users.values()][0].status, 'active')
  }

  // Mode B: Row-lock FOR UPDATE menserialisasi 2 permintaan bersamaan
  {
    bersihkanMemoriRateLimit()
    const sim = buatSimulatorKonkuren({ pakaiRowLock: true, jedaSetelahSelectMs: 15 })

    await panggil(sim.handler, 'register', {
      body: { nama: 'Umar', email: 'umar@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
    })
    const token = sim.emailTerkirim[0].token

    const [r1, r2] = await Promise.all([
      panggil(sim.handler, 'verify-email', { body: { token } }),
      panggil(sim.handler, 'verify-email', { body: { token } }),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 400])
    assert.equal((r1.status === 400 ? r1 : r2).data.code, 'TOKEN_ALREADY_USED')
    assert.equal(sim.metrik.updateUsersAktif, 1)
  }
})

// ============================================================================
// P1-04 & P1-05: Refresh Token Valid & Dua Permintaan Refresh BERSAMAAN
// ============================================================================
test('P1-04 & P1-05: Refresh token valid & 2 permintaan refresh bersamaan (interleaved rollback & FOR UPDATE lock)', async () => {
  // P1-04: Refresh token valid melakukan rotasi atomik dengan tepat
  {
    bersihkanMemoriRateLimit()
    const sim = buatSimulatorKonkuren()
    await panggil(sim.handler, 'register', {
      body: { nama: 'Hafiz', email: 'hafiz@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
    })
    await panggil(sim.handler, 'verify-email', { body: { token: sim.emailTerkirim[0].token } })
    const login = await panggil(sim.handler, 'login', {
      body: { email: 'hafiz@gmail.com', password: 'Password123' },
    })
    const rt0 = ambilRtCookie(login.headers['set-cookie'])

    const rRef = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rt0}` } })
    assert.equal(rRef.status, 200)
    assert.ok(rRef.data.accessToken)
    const rt1 = ambilRtCookie(rRef.headers['set-cookie'])
    assert.equal(rt1.length, 64)
    assert.notEqual(rt1, rt0)
    assert.equal(sim.authSessions.size, 2)

    const sesiLama = [...sim.authSessions.values()].find((s) => s.token_hash === hashToken(rt0))
    const sesiBaru = [...sim.authSessions.values()].find((s) => s.token_hash === hashToken(rt1))
    assert.equal(sesiLama.revoke_reason, 'rotation')
    assert.equal(sesiLama.replaced_by_id, sesiBaru.id)
    assert.equal(sesiBaru.revoked_at, null)
  }

  // P1-05 Mode A: Interleaved Race Barrier — kedua request membaca revoked_at === NULL bersamaan!
  // Conditional UPDATE ... AND revoked_at IS NULL RETURNING id + ROLLBACK transaksi kalah
  {
    bersihkanMemoriRateLimit()
    const barrier = buatBarrier(2)
    const sim = buatSimulatorKonkuren({ barrierSetelahSelectSession: barrier })

    await panggil(sim.handler, 'register', {
      body: { nama: 'Nadia', email: 'nadia@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
    })
    await panggil(sim.handler, 'verify-email', { body: { token: sim.emailTerkirim[0].token } })
    const login = await panggil(sim.handler, 'login', {
      body: { email: 'nadia@gmail.com', password: 'Password123' },
    })
    const rt0 = ambilRtCookie(login.headers['set-cookie'])
    assert.equal(sim.authSessions.size, 1)

    const [r1, r2] = await Promise.all([
      panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rt0}` } }),
      panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rt0}` } }),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 401], 'Tepat 1 request refresh harus 200 dan 1 lainnya 401')

    const kalah = r1.status === 401 ? r1 : r2
    assert.equal(kalah.data.code, 'TOKEN_REUSE_DETECTED')
    assert.ok(kalah.headers['set-cookie'].includes('Max-Age=0'))
    assert.equal(sim.metrik.rollbackTransaksi, 1, 'Transaksi kalah wajib ROLLBACK agar 0 orphan session')
    assert.equal(
      sim.authSessions.size,
      2,
      'Total baris auth_sessions harus tepat 2 (rt0 + 1 hasil rotasi), tidak boleh ada sesi yatim ke-3',
    )
  }

  // P1-05 Mode B: Simulasi FOR UPDATE OF s Row-Lock pada 2 permintaan bersamaan
  {
    bersihkanMemoriRateLimit()
    const sim = buatSimulatorKonkuren({ pakaiRowLock: true, jedaSetelahSelectMs: 15 })

    await panggil(sim.handler, 'register', {
      body: { nama: 'Farah', email: 'farah@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
    })
    await panggil(sim.handler, 'verify-email', { body: { token: sim.emailTerkirim[0].token } })
    const login = await panggil(sim.handler, 'login', {
      body: { email: 'farah@gmail.com', password: 'Password123' },
    })
    const rt0 = ambilRtCookie(login.headers['set-cookie'])

    const [r1, r2] = await Promise.all([
      panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rt0}` } }),
      panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rt0}` } }),
    ])

    const statuses = [r1.status, r2.status].sort((a, b) => a - b)
    assert.deepEqual(statuses, [200, 401])
    assert.equal((r1.status === 401 ? r1 : r2).data.code, 'TOKEN_REUSE_DETECTED')
    assert.equal(sim.authSessions.size, 2, 'Tidak boleh ada sesi yatim saat FOR UPDATE menserialisasi race')
  }
})

// ============================================================================
// P1-06: Refresh Token yang Sudah Dicabut (Logout, Reset Password, Rotasi, Expired)
// ============================================================================
test('P1-06: Refresh token yang sudah dicabut (logout, password_reset, rotation, & expired) selalu ditolak 401', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorKonkuren()

  await panggil(sim.handler, 'register', {
    body: { nama: 'Bilal', email: 'bilal@gmail.com', password: 'Password123', confirmPassword: 'Password123' },
  })
  await panggil(sim.handler, 'verify-email', { body: { token: sim.emailTerkirim[0].token } })

  // 1. Dicabut via logout -> 401 SESSION_REVOKED
  const login1 = await panggil(sim.handler, 'login', {
    body: { email: 'bilal@gmail.com', password: 'Password123' },
  })
  const rtLogout = ambilRtCookie(login1.headers['set-cookie'])
  await panggil(sim.handler, 'logout', { headers: { cookie: `warismu_rt=${rtLogout}` } })

  const sesiSebelum = sim.authSessions.size
  const rAfterLogout = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtLogout}` } })
  assert.equal(rAfterLogout.status, 401)
  assert.equal(rAfterLogout.data.code, 'SESSION_REVOKED')
  assert.ok(rAfterLogout.headers['set-cookie'].includes('Max-Age=0'))
  assert.equal(sim.authSessions.size, sesiSebelum, 'Refresh token dicabut tidak boleh membuat sesi baru')

  // 2. Dicabut via password_reset -> 401 SESSION_REVOKED
  const login2 = await panggil(sim.handler, 'login', {
    body: { email: 'bilal@gmail.com', password: 'Password123' },
  })
  const rtReset = ambilRtCookie(login2.headers['set-cookie'])
  await panggil(sim.handler, 'forgot-password', { body: { email: 'bilal@gmail.com' } })
  const resetTok = sim.emailTerkirim.find((e) => e.jenis === 'reset').token
  await panggil(sim.handler, 'reset-password', {
    body: { token: resetTok, password: 'PasswordBaru2026', confirmPassword: 'PasswordBaru2026' },
  })

  const rAfterReset = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtReset}` } })
  assert.equal(rAfterReset.status, 401)
  assert.equal(rAfterReset.data.code, 'SESSION_REVOKED')

  // 3. Dicabut via rotasi (reuse attack) -> 401 TOKEN_REUSE_DETECTED & cabut sesi anak
  const login3 = await panggil(sim.handler, 'login', {
    body: { email: 'bilal@gmail.com', password: 'PasswordBaru2026' },
  })
  const rtLama = ambilRtCookie(login3.headers['set-cookie'])
  const refOk = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtLama}` } })
  const rtAnak = ambilRtCookie(refOk.headers['set-cookie'])

  const rReuse = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtLama}` } })
  assert.equal(rReuse.status, 401)
  assert.equal(rReuse.data.code, 'TOKEN_REUSE_DETECTED')

  const rAnak = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtAnak}` } })
  assert.equal(rAnak.status, 401)

  // 4. Refresh token kedaluwarsa -> 401 SESSION_EXPIRED
  const login4 = await panggil(sim.handler, 'login', {
    body: { email: 'bilal@gmail.com', password: 'PasswordBaru2026' },
  })
  const rtExp = ambilRtCookie(login4.headers['set-cookie'])
  for (const s of sim.authSessions.values()) {
    if (s.token_hash === hashToken(rtExp)) {
      s.expires_at = new Date(Date.now() - 60_000).toISOString()
    }
  }
  const rExp = await panggil(sim.handler, 'refresh', { headers: { cookie: `warismu_rt=${rtExp}` } })
  assert.equal(rExp.status, 401)
  assert.equal(rExp.data.code, 'SESSION_EXPIRED')
})

// ============================================================================
// P1-07 & P1-08: Konsistensi Email Case-Insensitive (Login, Register Duplikat, Legacy Row)
// ============================================================================
test('P1-07 & P1-08: Login variasi kapitalisasi & registrasi duplikat beda kapitalisasi (termasuk data legacy)', async () => {
  bersihkanMemoriRateLimit()
  const sim = buatSimulatorKonkuren()

  // Seed akun legacy yang tersimpan dengan huruf besar campuran di database sebelum normalisasi
  const legacyId = crypto.randomUUID()
  const legacyHash = await bcrypt.hash('LegacyPass2026', 10)
  sim.users.set(legacyId, {
    id: legacyId,
    nama: 'Pengguna Legacy',
    email: 'Legacy.Waris@Gmail.COM',
    password_hash: legacyHash,
    status: 'active',
    email_verified_at: new Date('2025-01-01T00:00:00Z').toISOString(),
    password_changed_at: null,
    created_at: new Date('2025-01-01T00:00:00Z').toISOString(),
    updated_at: new Date('2025-01-01T00:00:00Z').toISOString(),
  })

  // P1-07a: Login akun legacy dengan variasi kapitalisasi & spasi
  for (const variasi of [
    'legacy.waris@gmail.com',
    'LEGACY.WARIS@GMAIL.COM',
    '  LeGaCy.WaRiS@gMaIl.CoM  ',
  ]) {
    const rLogin = await panggil(sim.handler, 'login', {
      body: { email: variasi, password: 'LegacyPass2026' },
    })
    assert.equal(rLogin.status, 200, `Login seharusnya berhasil untuk variasi: ${variasi}`)
    assert.equal(rLogin.data.user.email, 'legacy.waris@gmail.com')
    const klaim = verifikasiAccessToken(rLogin.data.accessToken)
    assert.equal(klaim.email, 'legacy.waris@gmail.com')
  }

  // Pastikan seluruh query pencarian user benar-benar memakai lower(email)
  assert.ok(
    sim.metrik.querySql.some((q) => q.includes('FROM users WHERE lower(email) = $1')),
    'Query login wajib memakai WHERE lower(email) = $1',
  )

  // P1-08a: Registrasi duplikat terhadap akun legacy berbeda kapitalisasi -> 409 EMAIL_TAKEN
  const rDupLegacy = await panggil(sim.handler, 'register', {
    body: {
      nama: 'Duplikat Legacy',
      email: 'legacy.waris@gmail.com',
      password: 'Password123',
      confirmPassword: 'Password123',
    },
  })
  assert.equal(rDupLegacy.status, 409)
  assert.equal(rDupLegacy.data.code, 'EMAIL_TAKEN')

  // P1-08b: Registrasi normal dengan huruf campuran lalu duplikat saat masih pending_verification
  const rRegBaru = await panggil(sim.handler, 'register', {
    body: {
      nama: 'Siti Aminah',
      email: '  Siti.Aminah@Outlook.COM ',
      password: 'Password123',
      confirmPassword: 'Password123',
    },
  })
  assert.equal(rRegBaru.status, 201)
  assert.equal(rRegBaru.data.email, 'siti.aminah@outlook.com')

  const rDupPending = await panggil(sim.handler, 'register', {
    body: {
      nama: 'Siti Duplikat',
      email: 'SITI.AMINAH@OUTLOOK.COM',
      password: 'Password123',
      confirmPassword: 'Password123',
    },
  })
  assert.equal(rDupPending.status, 409)
  assert.equal(rDupPending.data.code, 'EMAIL_NOT_VERIFIED')

  // Verifikasi akun Siti lalu uji login variasi kapitalisasi & duplikat aktif
  const tokSiti = sim.emailTerkirim.find((e) => e.email === 'siti.aminah@outlook.com').token
  await panggil(sim.handler, 'verify-email', { body: { token: tokSiti } })

  const rLoginSiti = await panggil(sim.handler, 'login', {
    body: { email: 'SiTi.AmInAh@OuTlOoK.CoM', password: 'Password123' },
  })
  assert.equal(rLoginSiti.status, 200)
  assert.equal(rLoginSiti.data.user.email, 'siti.aminah@outlook.com')

  const rDupAktif = await panggil(sim.handler, 'register', {
    body: {
      nama: 'Siti Duplikat 2',
      email: 'SITI.AMINAH@outlook.com',
      password: 'Password123',
      confirmPassword: 'Password123',
    },
  })
  assert.equal(rDupAktif.status, 409)
  assert.equal(rDupAktif.data.code, 'EMAIL_TAKEN')

  // Forgot-password juga menemukan akun legacy via lower(email)
  const rForgotLegacy = await panggil(sim.handler, 'forgot-password', {
    body: { email: 'LEGACY.WARIS@gmail.com' },
  })
  assert.equal(rForgotLegacy.status, 200)
  const emailResetLegacy = sim.emailTerkirim.find((e) => e.jenis === 'reset')
  assert.ok(emailResetLegacy)
  assert.equal(emailResetLegacy.email, 'legacy.waris@gmail.com')
})

// ============================================================================
// P1-09: Migrasi 001_auth_enhancement.sql Dijalankan Berulang Tanpa Mengubah Akun Pending
// ============================================================================
test('P1-09: Migrasi 001_auth_enhancement.sql aman dijalankan berulang tanpa mengaktifkan akun pending_verification', () => {
  const sqlMigrasi = fs.readFileSync(
    path.resolve(process.cwd(), 'db/migrations/001_auth_enhancement.sql'),
    'utf8',
  )
  const sqlRollback = fs.readFileSync(
    path.resolve(process.cwd(), 'db/migrations/001_auth_enhancement_rollback.sql'),
    'utf8',
  )
  const sqlSchema = fs.readFileSync(path.resolve(process.cwd(), 'db/schema.sql'), 'utf8')

  // 1. Verifikasi struktur SQL aktual (guard information_schema.columns & tidak ada UPDATE liar)
  assert.ok(sqlMigrasi.includes('information_schema.columns'), 'Migrasi wajib cek keberadaan kolom email_verified_at')
  assert.ok(sqlMigrasi.includes('IF v_butuh_backfill_legacy THEN'), 'Backfill wajib berada dalam guard boolean sekali jalan')
  assert.ok(
    sqlMigrasi.includes("WHERE email_verified_at IS NULL") &&
      sqlMigrasi.includes("AND status = 'pending_verification'"),
    'Backfill legacy wajib membatasi pada baris pending_verification dengan email_verified_at NULL',
  )
  assert.equal(
    (sqlMigrasi.match(/\bUPDATE\s+users\b/gi) || []).length,
    1,
    'Hanya boleh ada tepat 1 pernyataan UPDATE users (yang terjaga di dalam IF v_butuh_backfill_legacy)',
  )
  assert.ok(sqlMigrasi.includes('idx_users_email_lower_unique'), 'Migrasi wajib menyertakan indeks unik case-insensitive terjaga')
  assert.ok(sqlRollback.includes('DROP INDEX IF EXISTS idx_users_email_lower_unique'), 'Rollback wajib simetris')
  assert.ok(
    sqlSchema.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (lower(email))'),
    'schema.sql untuk instalasi baru wajib memakai UNIQUE INDEX pada lower(email)',
  )

  // 2. Simulasi eksekusi migrasi 001 sebanyak 3 kali pada state tabel users
  const stateDb = {
    kolomUsers: new Set(['id', 'email', 'password_hash', 'nama', 'role', 'created_at', 'updated_at']),
    indeksUnikEmailDibuat: false,
    rows: [
      {
        id: 'legacy-1',
        email: 'lama1@gmail.com',
        created_at: '2025-10-01T00:00:00Z',
      },
      {
        id: 'legacy-2',
        email: 'Lama2@Gmail.com',
        created_at: '2025-10-02T00:00:00Z',
      },
    ],
  }

  function jalankanMigrasi001(db) {
    // Mencerminkan persis blok DO $$ di db/migrations/001_auth_enhancement.sql
    const vButuhBackfillLegacy = !db.kolomUsers.has('email_verified_at')

    if (!db.kolomUsers.has('status')) {
      db.kolomUsers.add('status')
      for (const r of db.rows) r.status = 'pending_verification'
    }
    if (!db.kolomUsers.has('email_verified_at')) {
      db.kolomUsers.add('email_verified_at')
      for (const r of db.rows) r.email_verified_at = null
    }
    if (!db.kolomUsers.has('password_changed_at')) {
      db.kolomUsers.add('password_changed_at')
      for (const r of db.rows) r.password_changed_at = null
    }

    if (vButuhBackfillLegacy) {
      for (const r of db.rows) {
        if (r.email_verified_at === null && r.status === 'pending_verification') {
          r.status = 'active'
          r.email_verified_at = r.created_at || new Date().toISOString()
        }
      }
    }

    const hitungan = new Map()
    for (const r of db.rows) {
      const k = r.email.toLowerCase()
      hitungan.set(k, (hitungan.get(k) || 0) + 1)
    }
    const adaDuplikat = [...hitungan.values()].some((c) => c > 1)
    if (!adaDuplikat) {
      db.indeksUnikEmailDibuat = true
    }
  }

  // Eksekusi ke-1 (upgrade database legacy): akun legacy ter-backfill ke active
  jalankanMigrasi001(stateDb)
  assert.equal(stateDb.rows[0].status, 'active')
  assert.equal(stateDb.rows[0].email_verified_at, '2025-10-01T00:00:00Z')
  assert.equal(stateDb.rows[1].status, 'active')
  assert.equal(stateDb.indeksUnikEmailDibuat, true)

  // Pengguna baru mendaftar (pending_verification) dan satu akun di-suspend
  stateDb.rows.push(
    {
      id: 'pending-baru-1',
      email: 'pengguna.baru@gmail.com',
      status: 'pending_verification',
      email_verified_at: null,
      password_changed_at: null,
      created_at: '2026-11-30T06:00:00Z',
    },
    {
      id: 'suspended-1',
      email: 'ditangguhkan@gmail.com',
      status: 'suspended',
      email_verified_at: null,
      password_changed_at: null,
      created_at: '2026-11-30T06:05:00Z',
    },
  )

  // Eksekusi ke-2 & ke-3 (re-run migrasi): akun pending & suspended WAJIB TETAP TIDAK BERUBAH
  jalankanMigrasi001(stateDb)
  jalankanMigrasi001(stateDb)

  const akunPending = stateDb.rows.find((r) => r.id === 'pending-baru-1')
  const akunSuspended = stateDb.rows.find((r) => r.id === 'suspended-1')
  const akunLegacy = stateDb.rows.find((r) => r.id === 'legacy-1')

  assert.equal(akunPending.status, 'pending_verification', 'Akun pending TIDAK BOLEH menjadi active saat migrasi diulang')
  assert.equal(akunPending.email_verified_at, null, 'email_verified_at akun pending HARUS tetap NULL')
  assert.equal(akunSuspended.status, 'suspended', 'Akun suspended TIDAK BOLEH berubah status')
  assert.equal(akunSuspended.email_verified_at, null)
  assert.equal(akunLegacy.status, 'active', 'Akun legacy yang sudah aktif tetap terjaga')
})

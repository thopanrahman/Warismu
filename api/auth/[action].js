// Router Terpadu Autentikasi WarisMu — menangani seluruh 9 endpoint di /api/auth/[action]:
//   1. POST /api/auth/register
//   2. POST /api/auth/verify-email
//   3. POST /api/auth/resend-verification
//   4. POST /api/auth/login
//   5. POST /api/auth/refresh
//   6. POST /api/auth/logout
//   7. POST /api/auth/forgot-password
//   8. POST /api/auth/validate-reset-token
//   9. POST /api/auth/reset-password
//
// Menggabungkan ke-9 aksi dalam satu Serverless Function menjaga jumlah total fungsi
// di bawah batas maksimum 12 fungsi pada Vercel Hobby Plan.
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { dalamTransaksi, tanya } from '../../lib/db.js'
import {
  buatAccessToken,
  buatTokenAcak,
  DUMMY_BCRYPT_HASH,
  hashToken,
  ipDariPermintaan,
  konfigurasiKurang,
  normalisasiEmail,
  penggunaDariPermintaan,
  ttlAccessDetik,
  ttlRefreshDetik,
  userAgentDariPermintaan,
  validasiEmail,
  validasiPassword,
} from '../../lib/auth.js'
import { ambilCookie, buatCookieRefresh, hapusCookieRefresh } from '../../lib/cookies.js'
import {
  catatKegagalan,
  cekRateLimit,
  RateLimitUnavailableError,
  resetRateLimit,
} from '../../lib/rateLimit.js'
import {
  apakahProviderEmailSiap,
  kirimEmailResetPassword,
  kirimEmailVerifikasi,
  ttlResetMenit,
  ttlVerifikasiJam,
} from '../../lib/mailer.js'

const TOKEN_HEX_RE = /^[a-f0-9]{64}$/i

function ekstrakAksi(req, aksiBawaan = '') {
  if (aksiBawaan) return aksiBawaan
  if (req?.query?.action) return String(req.query.action).trim().toLowerCase()
  const jalur = String(req?.url || '')
    .split('?')[0]
    .replace(/\/+$/, '')
  const segmen = jalur.split('/').filter(Boolean)
  // ['/api', 'auth', '<action>']
  return String(segmen[segmen.length - 1] || '').toLowerCase()
}

function cekSameOrigin(req) {
  const origin = req?.headers?.origin ?? req?.headers?.Origin ?? ''
  const referer = req?.headers?.referer ?? req?.headers?.Referer ?? ''
  const sumber = String(origin || referer || '').trim()
  // Permintaan same-origin tanpa header Origin/Referer (mis. test CLI/server-side) diizinkan
  if (!sumber) return true

  let hostSumber = ''
  try {
    hostSumber = new URL(sumber).host.toLowerCase()
  } catch {
    return false
  }

  const hostDiizinkan = new Set()
  const hostReq = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim().toLowerCase()
  if (hostReq) hostDiizinkan.add(hostReq)
  const appBase = String(process.env.APP_BASE_URL || '').trim()
  if (appBase) {
    try {
      hostDiizinkan.add(new URL(appBase).host.toLowerCase())
    } catch {
      /* abaikan APP_BASE_URL tidak valid */
    }
  }

  if (hostDiizinkan.size === 0) return true
  return hostDiizinkan.has(hostSumber)
}

export function buatHandlerAuth(deps = {}) {
  const queryFn = deps.queryFn || tanya
  const withTransaction =
    deps.withTransaction ||
    (deps.queryFn ? async (fn) => fn(deps.queryFn) : dalamTransaksi)
  const mailerVerifikasi = deps.kirimEmailVerifikasi || kirimEmailVerifikasi
  const mailerReset = deps.kirimEmailResetPassword || kirimEmailResetPassword
  const cekEmailSiap =
    deps.apakahProviderEmailSiap ||
    (deps.kirimEmailResetPassword || deps.kirimEmailVerifikasi
      ? () => true
      : (req) => apakahProviderEmailSiap(req))
  const cekKonfig = deps.konfigurasiKurang || konfigurasiKurang

  // -------------------------------------------------------------------------
  // 1. POST /api/auth/register
  // -------------------------------------------------------------------------
  async function handleRegister(req, res) {
    const ip = ipDariPermintaan(req)
    const limitIp = await cekRateLimit(
      `register:ip:${ip}`,
      { maks: 5, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak percobaan pendaftaran. Silakan coba lagi beberapa saat lagi.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    const { nama = '', email = '', password = '', confirmPassword } = req.body ?? {}
    const namaBersih = String(nama ?? '').trim()
    const surel = normalisasiEmail(email)
    const sandi = String(password ?? '')

    if (namaBersih.length < 2 || namaBersih.length > 100) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Nama lengkap wajib diisi (2 hingga 100 karakter).',
      })
    }
    if (!validasiEmail(surel)) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Format alamat email tidak valid.',
      })
    }
    if (!validasiPassword(sandi)) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Password minimal 8 karakter (maksimal 72), wajib kombinasi huruf dan angka.',
      })
    }
    // Konfirmasi password wajib dikirim dan cocok persis (konsisten dengan frontend & spesifikasi API)
    if (typeof confirmPassword !== 'string' || confirmPassword !== sandi) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Konfirmasi password wajib diisi dan harus cocok dengan password.',
      })
    }

    const ada = await queryFn(
      'SELECT id, status, email_verified_at FROM users WHERE lower(email) = $1',
      [surel],
    )
    if (ada.rowCount > 0) {
      const existing = ada.rows[0]
      const sudahVerifikasi = Boolean(existing.email_verified_at) || existing.status === 'active'
      if (!sudahVerifikasi) {
        return res.status(409).json({
          code: 'EMAIL_NOT_VERIFIED',
          email: surel,
          error:
            'Email ini sudah terdaftar namun belum diverifikasi. Silakan periksa kotak masuk email Anda atau kirim ulang email verifikasi.',
        })
      }
      return res.status(409).json({
        code: 'EMAIL_TAKEN',
        error: 'Email sudah terdaftar, silakan masuk ke akun Anda.',
      })
    }

    const hashSandi = await bcrypt.hash(sandi, 10)
    const rawToken = buatTokenAcak(32)
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(Date.now() + ttlVerifikasiJam() * 3600 * 1000).toISOString()

    // Buat akun & token verifikasi secara ATOMIK dalam satu transaksi database (M-04)
    // agar tidak pernah tercipta akun parsial tanpa token verifikasi.
    let userBaru
    try {
      userBaru = await withTransaction(async (txQuery) => {
        const q = await txQuery(
          `INSERT INTO users (nama, email, password_hash, status, email_verified_at)
           VALUES ($1, $2, $3, 'pending_verification', NULL)
           RETURNING id, nama, email, status, created_at`,
          [namaBersih, surel, hashSandi],
        )
        const dibuat = q.rows[0]

        await txQuery(
          `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at, created_ip)
           VALUES ($1, 'email_verification', $2, $3, $4)`,
          [dibuat.id, tokenHash, expiresAt, ip],
        )
        return dibuat
      })
    } catch (err) {
      if (err?.code === '23505') {
        const cekUlang = await queryFn(
          'SELECT id, status, email_verified_at FROM users WHERE lower(email) = $1',
          [surel],
        ).catch(() => ({ rowCount: 0, rows: [] }))
        const existing = cekUlang.rows?.[0]
        if (existing && !existing.email_verified_at && existing.status !== 'active') {
          return res.status(409).json({
            code: 'EMAIL_NOT_VERIFIED',
            email: surel,
            error:
              'Email ini sudah terdaftar namun belum diverifikasi. Silakan periksa kotak masuk email Anda atau kirim ulang email verifikasi.',
          })
        }
        return res.status(409).json({
          code: 'EMAIL_TAKEN',
          error: 'Email sudah terdaftar, silakan masuk ke akun Anda.',
        })
      }
      throw err
    }

    const hasilEmail = await mailerVerifikasi({
      email: userBaru.email,
      nama: userBaru.nama,
      token: rawToken,
      req,
    })

    if (!hasilEmail.ok) {
      // Invalidasi token verifikasi yang tidak terkirim agar tidak menggantung aktif di database
      await queryFn(
        `UPDATE auth_tokens
         SET used_at = now()
         WHERE token_hash = $1 AND purpose = 'email_verification' AND used_at IS NULL`,
        [tokenHash],
      ).catch(() => {})
    }

    return res.status(201).json({
      ok: true,
      requiresVerification: true,
      emailSent: hasilEmail.ok,
      email: userBaru.email,
      message: hasilEmail.ok
        ? 'Pendaftaran berhasil. Kami telah mengirimkan tautan verifikasi ke email Anda. Silakan verifikasi email sebelum masuk.'
        : 'Akun berhasil dibuat, namun pengiriman email verifikasi mengalami kendala. Silakan klik tombol Kirim Ulang Email Verifikasi.',
    })
  }

  // -------------------------------------------------------------------------
  // 2. POST /api/auth/verify-email
  // -------------------------------------------------------------------------
  async function handleVerifyEmail(req, res) {
    const ip = ipDariPermintaan(req)
    const limitIp = await cekRateLimit(
      `verify:ip:${ip}`,
      { maks: 10, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak percobaan verifikasi. Silakan tunggu beberapa saat.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    const rawToken = String(req.body?.token ?? '').trim()
    if (!TOKEN_HEX_RE.test(rawToken)) {
      return res.status(400).json({
        code: 'INVALID_TOKEN',
        error: 'Tautan verifikasi tidak valid atau tidak lengkap.',
      })
    }

    const tokenHash = hashToken(rawToken)
    let hasilTx
    try {
      hasilTx = await withTransaction(async (txQuery) => {
        // Kunci baris token secara eksklusif agar 2 permintaan paralel diserialisasi
        const q = await txQuery(
          `SELECT id, user_id, expires_at, used_at
           FROM auth_tokens
           WHERE token_hash = $1 AND purpose = 'email_verification'
           FOR UPDATE`,
          [tokenHash],
        )

        if (!q.rowCount) {
          return {
            ok: false,
            status: 400,
            code: 'INVALID_TOKEN',
            error: 'Tautan verifikasi tidak ditemukan atau tidak valid.',
          }
        }

        const baris = q.rows[0]
        if (baris.used_at) {
          return {
            ok: false,
            status: 400,
            code: 'TOKEN_ALREADY_USED',
            error: 'Tautan verifikasi ini sudah pernah digunakan. Silakan langsung masuk ke akun Anda.',
          }
        }

        if (new Date(baris.expires_at).getTime() < Date.now()) {
          return {
            ok: false,
            status: 410,
            code: 'TOKEN_EXPIRED',
            error: `Tautan verifikasi telah kedaluwarsa (lebih dari ${ttlVerifikasiJam()} jam). Silakan minta tautan verifikasi baru.`,
          }
        }

        // Klaim token secara kondisional & atomik (hanya 1 permintaan yang boleh berhasil)
        const klaim = await txQuery(
          `UPDATE auth_tokens
           SET used_at = now()
           WHERE id = $1 AND purpose = 'email_verification' AND used_at IS NULL
           RETURNING id`,
          [baris.id],
        )
        if (!klaim.rowCount) {
          return {
            ok: false,
            status: 400,
            code: 'TOKEN_ALREADY_USED',
            error: 'Tautan verifikasi ini sudah pernah digunakan. Silakan langsung masuk ke akun Anda.',
          }
        }

        // Invalidasi token verifikasi lain milik user ini yang masih aktif
        await txQuery(
          `UPDATE auth_tokens
           SET used_at = now()
           WHERE user_id = $1 AND purpose = 'email_verification' AND used_at IS NULL`,
          [baris.user_id],
        )

        // Aktifkan akun hanya bila tidak sedang dinonaktifkan (suspended)
        const aktifkan = await txQuery(
          `UPDATE users
           SET status = 'active',
               email_verified_at = COALESCE(email_verified_at, now()),
               updated_at = now()
           WHERE id = $1 AND status <> 'suspended'
           RETURNING id`,
          [baris.user_id],
        )
        if (!aktifkan.rowCount) {
          const err = new Error('ACCOUNT_SUSPENDED')
          err.authResponse = {
            status: 403,
            body: {
              code: 'ACCOUNT_SUSPENDED',
              error: 'Akun ini sedang dinonaktifkan sehingga tidak dapat diverifikasi.',
            },
          }
          throw err
        }

        return { ok: true }
      })
    } catch (err) {
      if (err?.authResponse) {
        return res.status(err.authResponse.status).json(err.authResponse.body)
      }
      throw err
    }

    if (!hasilTx.ok) {
      return res.status(hasilTx.status).json({
        code: hasilTx.code,
        error: hasilTx.error,
      })
    }

    return res.status(200).json({
      ok: true,
      message: 'Email Anda berhasil diverifikasi. Silakan masuk ke akun WarisMu.',
    })
  }

  // -------------------------------------------------------------------------
  // 3. POST /api/auth/resend-verification
  // -------------------------------------------------------------------------
  async function handleResendVerification(req, res) {
    const surel = normalisasiEmail(req.body?.email)
    if (!validasiEmail(surel)) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Silakan masukkan alamat email yang valid.',
      })
    }

    const ip = ipDariPermintaan(req)
    const limitEmail = await cekRateLimit(
      `resend:email:${surel}`,
      { maks: 3, jendelaDetik: 900, cooldownDetik: 60, langsungTambah: true },
      queryFn,
    )
    if (!limitEmail.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Mohon tunggu ${limitEmail.retryAfterSeconds} detik sebelum meminta pengiriman ulang email verifikasi.`,
        retryAfterSeconds: limitEmail.retryAfterSeconds,
      })
    }

    const limitIp = await cekRateLimit(
      `resend:ip:${ip}`,
      { maks: 5, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak permintaan pengiriman email dari jaringan ini. Silakan tunggu beberapa saat.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    if (!cekEmailSiap(req)) {
      console.error('[Auth API /resend-verification] Provider email belum dikonfigurasi.')
      return res.status(503).json({
        code: 'EMAIL_SERVICE_UNAVAILABLE',
        error: 'Layanan pengiriman email belum tersedia saat ini. Silakan coba lagi nanti.',
      })
    }

    const q = await queryFn(
      'SELECT id, nama, email, status, email_verified_at FROM users WHERE lower(email) = $1',
      [surel],
    )

    // Pesan anti-enumerasi tetap 200 OK bila email tidak ditemukan atau sudah aktif
    const pesanGenerik =
      'Jika alamat email tersebut terdaftar dan belum diverifikasi, tautan verifikasi baru telah dikirim.'
    if (!q.rowCount) {
      return res.status(200).json({ ok: true, cooldownSeconds: 60, message: pesanGenerik })
    }

    const user = q.rows[0]
    // Tolak secara senyap (anti-enumerasi) jika akun sudah terverifikasi, sudah aktif, atau dinonaktifkan
    if (user.email_verified_at || user.status === 'active' || user.status === 'suspended') {
      return res.status(200).json({ ok: true, cooldownSeconds: 60, message: pesanGenerik })
    }

    const rawToken = buatTokenAcak(32)
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(Date.now() + ttlVerifikasiJam() * 3600 * 1000).toISOString()

    // Batalkan token verifikasi lama & sisipkan token baru secara ATOMIK (M-04)
    const layakKirim = await withTransaction(async (txQuery) => {
      const cekUser = await txQuery(
        'SELECT id, status, email_verified_at FROM users WHERE id = $1 FOR UPDATE',
        [user.id],
      )
      const terkini = cekUser.rows?.[0]
      if (!terkini || terkini.email_verified_at || terkini.status === 'active' || terkini.status === 'suspended') {
        return false
      }

      await txQuery(
        `UPDATE auth_tokens
         SET used_at = now()
         WHERE user_id = $1 AND purpose = 'email_verification' AND used_at IS NULL`,
        [user.id],
      )

      await txQuery(
        `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at, created_ip)
         VALUES ($1, 'email_verification', $2, $3, $4)`,
        [user.id, tokenHash, expiresAt, ip],
      )
      return true
    })

    if (!layakKirim) {
      return res.status(200).json({ ok: true, cooldownSeconds: 60, message: pesanGenerik })
    }

    const hasilEmail = await mailerVerifikasi({
      email: normalisasiEmail(user.email) || surel,
      nama: user.nama,
      token: rawToken,
      req,
    })

    if (!hasilEmail.ok) {
      // Invalidasi token verifikasi yang gagal dikirim agar tidak menggantung aktif di database
      await queryFn(
        `UPDATE auth_tokens
         SET used_at = now()
         WHERE token_hash = $1 AND purpose = 'email_verification' AND used_at IS NULL`,
        [tokenHash],
      ).catch(() => {})

      return res.status(503).json({
        code: 'EMAIL_SERVICE_UNAVAILABLE',
        error: 'Layanan pengiriman email sedang mengalami gangguan. Silakan coba lagi beberapa saat lagi.',
      })
    }

    return res.status(200).json({
      ok: true,
      cooldownSeconds: 60,
      message: pesanGenerik,
    })
  }

  // -------------------------------------------------------------------------
  // 4. POST /api/auth/login
  // -------------------------------------------------------------------------
  async function handleLogin(req, res) {
    const surel = normalisasiEmail(req.body?.email)
    const sandi = String(req.body?.password ?? '')

    if (!validasiEmail(surel) || !sandi) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Email yang valid dan password wajib diisi.',
      })
    }

    const ip = ipDariPermintaan(req)
    // Proteksi brute-force login 3 lapis (M-02):
    //   1. IP + Email (maks 5 gagal / 15 menit)   — FR-26
    //   2. IP global  (maks 20 gagal / 15 menit)  — anti password spraying lintas email
    //   3. Email global (maks 15 gagal / 15 menit)— anti distributed credential stuffing
    const kunciLimit = `login:${ip}:${surel}`
    const kunciLimitIp = `login:ip:${ip}`
    const kunciLimitEmail = `login:email:${surel}`

    const [statusLimit, statusLimitIp, statusLimitEmail] = await Promise.all([
      cekRateLimit(kunciLimit, { maks: 5, jendelaDetik: 900, langsungTambah: false }, queryFn),
      cekRateLimit(kunciLimitIp, { maks: 20, jendelaDetik: 900, langsungTambah: false }, queryFn),
      cekRateLimit(kunciLimitEmail, { maks: 15, jendelaDetik: 900, langsungTambah: false }, queryFn),
    ])

    if (!statusLimit.boleh || !statusLimitIp.boleh || !statusLimitEmail.boleh) {
      const retryAfterSeconds = Math.max(
        statusLimit.boleh ? 0 : statusLimit.retryAfterSeconds || 0,
        statusLimitIp.boleh ? 0 : statusLimitIp.retryAfterSeconds || 0,
        statusLimitEmail.boleh ? 0 : statusLimitEmail.retryAfterSeconds || 0,
      )
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error:
          'Terlalu banyak percobaan login yang gagal. Silakan tunggu beberapa saat sebelum mencoba lagi.',
        retryAfterSeconds: Math.max(1, retryAfterSeconds),
      })
    }

    const catatGagalLogin = async () => {
      await catatKegagalan(kunciLimit, { maks: 5, jendelaDetik: 900 }, queryFn)
      await catatKegagalan(kunciLimitIp, { maks: 20, jendelaDetik: 900 }, queryFn)
      await catatKegagalan(kunciLimitEmail, { maks: 15, jendelaDetik: 900 }, queryFn)
    }

    const q = await queryFn(
      'SELECT id, nama, email, password_hash, status, email_verified_at FROM users WHERE lower(email) = $1',
      [surel],
    )

    if (!q.rowCount) {
      // Jalankan dummy bcrypt agar waktu respons identik dengan email terdaftar
      await bcrypt.compare(sandi.slice(0, 72), DUMMY_BCRYPT_HASH)
      await catatGagalLogin()
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Email atau password salah',
      })
    }

    const user = q.rows[0]
    const cocok = await bcrypt.compare(sandi.slice(0, 72), user.password_hash)
    if (!cocok) {
      await catatGagalLogin()
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Email atau password salah',
      })
    }

    const emailPengguna = normalisasiEmail(user.email) || surel

    // Cek apakah akun belum diverifikasi
    const belumVerifikasi =
      user.status === 'pending_verification' ||
      (user.email_verified_at === null && user.status !== 'active')
    if (belumVerifikasi) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        email: emailPengguna,
        error:
          'Email akun Anda belum diverifikasi. Silakan periksa kotak masuk email Anda atau kirim ulang tautan verifikasi.',
      })
    }

    if (user.status === 'suspended') {
      return res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'Akun ini sedang dinonaktifkan.',
      })
    }

    // Login berhasil → bersihkan penghitung gagal untuk pasangan IP:email & akun,
    // tetapi pertahankan penghitung IP global agar penyerang tidak bisa mereset spray counter.
    await resetRateLimit(kunciLimit, queryFn)
    await resetRateLimit(kunciLimitEmail, queryFn)

    // Buat sesi perangkat & Refresh Token (TTL dibaca dinamis dari REFRESH_TOKEN_TTL_DAYS)
    const ttlRefresh = ttlRefreshDetik()
    const rawRefreshToken = buatTokenAcak(32)
    const refreshHash = hashToken(rawRefreshToken)
    const familyId = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + ttlRefresh * 1000).toISOString()
    const ua = userAgentDariPermintaan(req)

    let sessionId = familyId
    const sesiBaru = await queryFn(
      `INSERT INTO auth_sessions (user_id, family_id, token_hash, user_agent, ip_address, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [user.id, familyId, refreshHash, ua, ip, expiresAt],
    )
    if (sesiBaru?.rows?.[0]?.id) sessionId = sesiBaru.rows[0].id

    const expiresIn = ttlAccessDetik()
    const accessToken = buatAccessToken({ id: user.id, email: emailPengguna, sid: sessionId })
    res.setHeader('Set-Cookie', buatCookieRefresh(rawRefreshToken, req, ttlRefresh))

    return res.status(200).json({
      ok: true,
      accessToken,
      token: accessToken,
      expiresIn,
      user: {
        id: user.id,
        nama: user.nama,
        email: emailPengguna,
      },
    })
  }

  // -------------------------------------------------------------------------
  // 5. POST /api/auth/refresh (Refresh Access Token + Refresh Token Rotation)
  // -------------------------------------------------------------------------
  async function handleRefresh(req, res) {
    if (!cekSameOrigin(req)) {
      return res.status(403).json({
        code: 'INVALID_ORIGIN',
        error: 'Permintaan lintas-origin tidak diizinkan.',
      })
    }

    const ip = ipDariPermintaan(req)
    const limitIp = await cekRateLimit(
      `refresh:ip:${ip}`,
      { maks: 30, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak permintaan pembaruan sesi. Silakan tunggu beberapa saat.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    const rawRefreshToken = ambilCookie(req)
    if (!rawRefreshToken || !TOKEN_HEX_RE.test(rawRefreshToken)) {
      res.setHeader('Set-Cookie', hapusCookieRefresh(req))
      return res.status(401).json({
        code: 'NO_REFRESH_TOKEN',
        error: 'Sesi login tidak ditemukan, silakan masuk kembali.',
      })
    }

    const ttlRefresh = ttlRefreshDetik()
    const tokenHash = hashToken(rawRefreshToken)
    const newRawToken = buatTokenAcak(32)
    const newTokenHash = hashToken(newRawToken)
    const newExpiresAt = new Date(Date.now() + ttlRefresh * 1000).toISOString()
    const ua = userAgentDariPermintaan(req)

    let hasilTx
    try {
      hasilTx = await withTransaction(async (txQuery) => {
        // Kunci baris auth_sessions (FOR UPDATE OF s) agar 2 permintaan paralel
        // menggunakan refresh token yang sama diserialisasi secara atomik.
        const q = await txQuery(
          `SELECT s.id, s.user_id, s.family_id, s.expires_at, s.revoked_at, s.revoke_reason,
                  u.nama, u.email, u.status, u.email_verified_at
           FROM auth_sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1
           FOR UPDATE OF s`,
          [tokenHash],
        )

        if (!q.rowCount) {
          return {
            ok: false,
            status: 401,
            code: 'INVALID_SESSION',
            error: 'Sesi login tidak valid, silakan masuk kembali.',
          }
        }

        const sesi = q.rows[0]

        // DETEKSI TOKEN REUSE / SESI SUDAH DICABUT:
        // Jika token sudah pernah dirotasi atau dicabut, cabut seluruh sesi aktif pada family_id.
        if (sesi.revoked_at) {
          await txQuery(
            `UPDATE auth_sessions
             SET revoked_at = COALESCE(revoked_at, now()),
                 revoke_reason = 'reuse_detected'
             WHERE family_id = $1 AND revoked_at IS NULL`,
            [sesi.family_id],
          )
          const adalahReuseRotasi =
            sesi.revoke_reason === 'rotation' || sesi.revoke_reason === 'reuse_detected'
          return {
            ok: false,
            status: 401,
            code: adalahReuseRotasi ? 'TOKEN_REUSE_DETECTED' : 'SESSION_REVOKED',
            error: adalahReuseRotasi
              ? 'Terdeteksi penggunaan ulang sesi lama. Demi keamanan, silakan masuk kembali.'
              : 'Sesi login telah dicabut atau berakhir, silakan masuk kembali.',
          }
        }

        // Cek kedaluwarsa atau status akun tidak aktif
        const sudahKedaluwarsa = new Date(sesi.expires_at).getTime() < Date.now()
        const akunTidakAktif =
          sesi.status === 'suspended' ||
          sesi.status === 'pending_verification' ||
          (!sesi.email_verified_at && sesi.status !== 'active')

        if (sudahKedaluwarsa || akunTidakAktif) {
          await txQuery(
            `UPDATE auth_sessions
             SET revoked_at = now(), revoke_reason = 'expired'
             WHERE id = $1 AND revoked_at IS NULL`,
            [sesi.id],
          )
          return {
            ok: false,
            status: 401,
            code: 'SESSION_EXPIRED',
            error: 'Sesi login telah berakhir, silakan masuk kembali.',
          }
        }

        // Rotasi Refresh Token secara atomik dalam satu transaksi SQL (WB-AUTH-05 & H-02)
        const baru = await txQuery(
          `INSERT INTO auth_sessions (user_id, family_id, token_hash, user_agent, ip_address, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [sesi.user_id, sesi.family_id, newTokenHash, ua, ip, newExpiresAt],
        )
        const idBaru = baru.rows[0].id

        // Klaim kondisional sesi lama: wajib masih belum dicabut (AND revoked_at IS NULL).
        // Bila rowCount === 0 (kalah race condition paralel), ROLLBACK agar tidak ada sesi yatim.
        const rotasi = await txQuery(
          `UPDATE auth_sessions
           SET revoked_at = now(),
               revoke_reason = 'rotation',
               replaced_by_id = $2,
               last_used_at = now()
           WHERE id = $1 AND revoked_at IS NULL
           RETURNING id`,
          [sesi.id, idBaru],
        )

        if (!rotasi.rowCount) {
          const err = new Error('CONCURRENT_REFRESH_CONFLICT')
          err.concurrentRefreshConflict = true
          err.familyId = sesi.family_id
          throw err
        }

        return { ok: true, newSessionId: idBaru, sesi }
      })
    } catch (err) {
      if (err?.concurrentRefreshConflict) {
        // Setelah transaksi kalah di-ROLLBACK (0 sesi yatim), cabut seluruh family_id demi keamanan
        await queryFn(
          `UPDATE auth_sessions
           SET revoked_at = COALESCE(revoked_at, now()),
               revoke_reason = 'reuse_detected'
           WHERE family_id = $1 AND revoked_at IS NULL`,
          [err.familyId],
        ).catch(() => {})
        res.setHeader('Set-Cookie', hapusCookieRefresh(req))
        return res.status(401).json({
          code: 'TOKEN_REUSE_DETECTED',
          error: 'Terdeteksi penggunaan ulang sesi lama. Demi keamanan, silakan masuk kembali.',
        })
      }
      throw err
    }

    if (!hasilTx.ok) {
      res.setHeader('Set-Cookie', hapusCookieRefresh(req))
      return res.status(hasilTx.status).json({
        code: hasilTx.code,
        error: hasilTx.error,
      })
    }

    const { newSessionId, sesi } = hasilTx
    const emailPengguna = normalisasiEmail(sesi.email)
    const expiresIn = ttlAccessDetik()
    const accessToken = buatAccessToken({
      id: sesi.user_id,
      email: emailPengguna,
      sid: newSessionId,
    })

    res.setHeader('Set-Cookie', buatCookieRefresh(newRawToken, req, ttlRefresh))
    return res.status(200).json({
      ok: true,
      accessToken,
      token: accessToken,
      expiresIn,
      user: {
        id: sesi.user_id,
        nama: sesi.nama,
        email: emailPengguna,
      },
    })
  }

  // -------------------------------------------------------------------------
  // 6. POST /api/auth/logout
  // -------------------------------------------------------------------------
  async function handleLogout(req, res) {
    if (!cekSameOrigin(req)) {
      return res.status(403).json({
        code: 'INVALID_ORIGIN',
        error: 'Permintaan lintas-origin tidak diizinkan.',
      })
    }

    const ip = ipDariPermintaan(req)
    const limitIp = await cekRateLimit(
      `logout:ip:${ip}`,
      { maks: 20, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak permintaan keluar. Silakan tunggu beberapa saat.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    const rawRefreshToken = ambilCookie(req)
    if (rawRefreshToken && TOKEN_HEX_RE.test(rawRefreshToken)) {
      const tokenHash = hashToken(rawRefreshToken)
      await queryFn(
        `UPDATE auth_sessions
         SET revoked_at = COALESCE(revoked_at, now()),
             revoke_reason = COALESCE(revoke_reason, 'logout')
         WHERE token_hash = $1`,
        [tokenHash],
      )
    }

    // Defense-in-depth (M-03): jika Authorization Bearer JWT turut dikirim saat logout,
    // cabut pula sesi berdasarkan klaim sid agar Access Token langsung gugur meski cookie tak terbawa.
    const klaimBearer = penggunaDariPermintaan(req)
    if (klaimBearer?.sid && klaimBearer?.id) {
      await queryFn(
        `UPDATE auth_sessions
         SET revoked_at = COALESCE(revoked_at, now()),
             revoke_reason = COALESCE(revoke_reason, 'logout')
         WHERE id = $1 AND user_id = $2`,
        [klaimBearer.sid, klaimBearer.id],
      )
    }

    res.setHeader('Set-Cookie', hapusCookieRefresh(req))
    return res.status(200).json({
      ok: true,
      message: 'Berhasil keluar dari akun.',
    })
  }

  // -------------------------------------------------------------------------
  // 7. POST /api/auth/forgot-password
  // -------------------------------------------------------------------------
  async function handleForgotPassword(req, res) {
    const surel = normalisasiEmail(req.body?.email)
    if (!validasiEmail(surel)) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Silakan masukkan alamat email yang valid.',
      })
    }

    const ip = ipDariPermintaan(req)
    const limitEmail = await cekRateLimit(
      `forgot:email:${surel}`,
      { maks: 3, jendelaDetik: 900, cooldownDetik: 60, langsungTambah: true },
      queryFn,
    )
    if (!limitEmail.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Mohon tunggu ${limitEmail.retryAfterSeconds} detik sebelum meminta tautan reset password kembali.`,
        retryAfterSeconds: limitEmail.retryAfterSeconds,
      })
    }

    const limitIp = await cekRateLimit(
      `forgot:ip:${ip}`,
      { maks: 5, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak permintaan reset password. Silakan coba lagi beberapa saat lagi.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    // Periksa kesiapan provider email SEBELUM query user agar status 503 tidak
    // membocorkan apakah alamat email terdaftar (anti-enumerasi tetap terjaga).
    if (!cekEmailSiap(req)) {
      console.error('[Auth API /forgot-password] Provider email belum dikonfigurasi.')
      return res.status(503).json({
        code: 'EMAIL_SERVICE_UNAVAILABLE',
        error:
          'Layanan pengiriman email belum tersedia saat ini. Silakan hubungi administrator atau coba lagi nanti.',
      })
    }

    const pesanGenerik =
      'Jika alamat email tersebut terdaftar di WarisMu, kami telah mengirimkan tautan untuk mengatur ulang password Anda.'

    const q = await queryFn(
      'SELECT id, nama, email, status, email_verified_at FROM users WHERE lower(email) = $1',
      [surel],
    )
    if (!q.rowCount) {
      // Anti-enumerasi: jangan bocorkan apakah email terdaftar
      return res.status(200).json({ ok: true, cooldownSeconds: 60, message: pesanGenerik })
    }

    const user = q.rows[0]
    // Selaraskan kriteria kelayakan akun secara konsisten dengan validate-reset-token & reset-password (M-05)
    const akunLayakReset = user.status === 'active' && Boolean(user.email_verified_at)
    if (!akunLayakReset) {
      // Jangan kirim reset token untuk akun yang belum terverifikasi atau dinonaktifkan,
      // tetapi tetap kembalikan pesan generik yang sama untuk mencegah enumerasi akun.
      return res.status(200).json({ ok: true, cooldownSeconds: 60, message: pesanGenerik })
    }

    const rawToken = buatTokenAcak(32)
    const tokenHash = hashToken(rawToken)
    const menitTtl = ttlResetMenit()
    const expiresAt = new Date(Date.now() + menitTtl * 60 * 1000).toISOString()

    // Batalkan token reset lama & simpan hash token baru secara atomik dalam satu transaksi
    await withTransaction(async (txQuery) => {
      await txQuery(
        `UPDATE auth_tokens
         SET used_at = now()
         WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL`,
        [user.id],
      )
      await txQuery(
        `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at, created_ip)
         VALUES ($1, 'password_reset', $2, $3, $4)`,
        [user.id, tokenHash, expiresAt, ip],
      )
    })

    const hasilEmail = await mailerReset({
      email: normalisasiEmail(user.email) || surel,
      nama: user.nama,
      token: rawToken,
      req,
    })

    if (!hasilEmail.ok) {
      // Invalidasi token yang tidak terkirim agar tidak menggantung aktif di database
      await queryFn(
        `UPDATE auth_tokens
         SET used_at = now()
         WHERE token_hash = $1 AND purpose = 'password_reset' AND used_at IS NULL`,
        [tokenHash],
      ).catch(() => {})

      console.error(
        '[Auth API /forgot-password] Pengiriman email gagal:',
        hasilEmail.code || 'UNKNOWN',
      )
      return res.status(503).json({
        code: 'EMAIL_SERVICE_UNAVAILABLE',
        error: 'Layanan pengiriman email sedang mengalami gangguan. Silakan coba lagi beberapa saat lagi.',
      })
    }

    return res.status(200).json({
      ok: true,
      cooldownSeconds: 60,
      message: pesanGenerik,
    })
  }

  // -------------------------------------------------------------------------
  // 8. POST /api/auth/validate-reset-token (Pre-validasi token tanpa memakai token)
  // -------------------------------------------------------------------------
  async function handleValidateResetToken(req, res) {
    const ip = ipDariPermintaan(req)
    const limitIp = await cekRateLimit(
      `validate-reset:ip:${ip}`,
      { maks: 15, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        ok: false,
        valid: false,
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak percobaan pemeriksaan tautan. Silakan tunggu beberapa saat.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    const rawToken = String(req.body?.token ?? '').trim()
    if (!TOKEN_HEX_RE.test(rawToken)) {
      return res.status(400).json({
        ok: false,
        valid: false,
        code: 'INVALID_TOKEN',
        error: 'Tautan reset password tidak valid atau tidak lengkap.',
      })
    }

    const tokenHash = hashToken(rawToken)
    const q = await queryFn(
      `SELECT t.id, t.user_id, t.expires_at, t.used_at,
              u.status, u.email_verified_at
       FROM auth_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1 AND t.purpose = 'password_reset'`,
      [tokenHash],
    )

    if (!q.rowCount) {
      return res.status(400).json({
        ok: false,
        valid: false,
        code: 'INVALID_TOKEN',
        error: 'Tautan reset password tidak ditemukan atau tidak valid.',
      })
    }

    const baris = q.rows[0]
    if (baris.used_at) {
      return res.status(400).json({
        ok: false,
        valid: false,
        code: 'TOKEN_ALREADY_USED',
        error: 'Tautan reset password ini sudah pernah digunakan. Silakan minta tautan baru jika diperlukan.',
      })
    }

    if (new Date(baris.expires_at).getTime() < Date.now()) {
      return res.status(410).json({
        ok: false,
        valid: false,
        code: 'TOKEN_EXPIRED',
        error: `Tautan reset password telah kedaluwarsa (lebih dari ${ttlResetMenit()} menit). Silakan minta tautan baru.`,
      })
    }

    // Pastikan status akun masih aktif & terverifikasi sebelum menampilkan form password baru (M-05)
    if (baris.status !== 'active' || !baris.email_verified_at) {
      return res.status(403).json({
        ok: false,
        valid: false,
        code: 'ACCOUNT_NOT_ELIGIBLE',
        error:
          'Akun belum terverifikasi atau sedang dinonaktifkan sehingga password tidak dapat diatur ulang.',
      })
    }

    return res.status(200).json({
      ok: true,
      valid: true,
      expiresAt: baris.expires_at,
    })
  }

  // -------------------------------------------------------------------------
  // 9. POST /api/auth/reset-password
  // -------------------------------------------------------------------------
  async function handleResetPassword(req, res) {
    const ip = ipDariPermintaan(req)
    const limitIp = await cekRateLimit(
      `reset:ip:${ip}`,
      { maks: 5, jendelaDetik: 900, langsungTambah: true },
      queryFn,
    )
    if (!limitIp.boleh) {
      return res.status(429).json({
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak percobaan reset password. Silakan coba lagi beberapa saat lagi.',
        retryAfterSeconds: limitIp.retryAfterSeconds,
      })
    }

    const { token = '', password = '', confirmPassword } = req.body ?? {}
    const rawToken = String(token ?? '').trim()
    const sandiBaru = String(password ?? '')

    if (!TOKEN_HEX_RE.test(rawToken)) {
      return res.status(400).json({
        code: 'INVALID_TOKEN',
        error: 'Tautan reset password tidak valid atau tidak lengkap.',
      })
    }

    if (!validasiPassword(sandiBaru)) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Password baru minimal 8 karakter (maksimal 72), wajib kombinasi huruf dan angka.',
      })
    }

    if (typeof confirmPassword !== 'string' || confirmPassword !== sandiBaru) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Konfirmasi password baru wajib diisi dan harus cocok dengan password baru.',
      })
    }

    const tokenHash = hashToken(rawToken)
    const q = await queryFn(
      `SELECT id, user_id, expires_at, used_at
       FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'password_reset'`,
      [tokenHash],
    )

    if (!q.rowCount) {
      return res.status(400).json({
        code: 'INVALID_TOKEN',
        error: 'Tautan reset password tidak ditemukan atau tidak valid.',
      })
    }

    const baris = q.rows[0]
    if (baris.used_at) {
      return res.status(400).json({
        code: 'TOKEN_ALREADY_USED',
        error: 'Tautan reset password ini sudah pernah digunakan. Silakan minta tautan baru jika diperlukan.',
      })
    }

    if (new Date(baris.expires_at).getTime() < Date.now()) {
      return res.status(410).json({
        code: 'TOKEN_EXPIRED',
        error: `Tautan reset password telah kedaluwarsa (lebih dari ${ttlResetMenit()} menit). Silakan minta tautan baru.`,
      })
    }

    const hashSandiBaru = await bcrypt.hash(sandiBaru, 10)

    // Eksekusi pemakaian token, pembaruan password, dan pencabutan seluruh sesi
    // secara ATOMIK dalam satu transaksi database (mencegah race condition & state parsial).
    let hasilTx
    try {
      hasilTx = await withTransaction(async (txQuery) => {
        // Klaim token secara kondisional (mencegah penggunaan ganda secara paralel / TOCTOU)
        const klaim = await txQuery(
          `UPDATE auth_tokens
           SET used_at = now()
           WHERE id = $1 AND purpose = 'password_reset' AND used_at IS NULL
           RETURNING id`,
          [baris.id],
        )
        if (!klaim.rowCount) {
          return { ok: false, code: 'TOKEN_ALREADY_USED' }
        }

        // Batalkan juga token reset lain milik user ini bila ada
        await txQuery(
          `UPDATE auth_tokens
           SET used_at = now()
           WHERE user_id = $1 AND purpose = 'password_reset' AND used_at IS NULL`,
          [baris.user_id],
        )

        // Perbarui password_hash TANPA mengubah status verifikasi email atau mengaktifkan akun suspended
        const updateUser = await txQuery(
          `UPDATE users
           SET password_hash = $2,
               password_changed_at = now(),
               updated_at = now()
           WHERE id = $1 AND status = 'active' AND email_verified_at IS NOT NULL
           RETURNING id`,
          [baris.user_id, hashSandiBaru],
        )
        if (!updateUser.rowCount) {
          // Lempar error terstruktur agar transaksi melakukan ROLLBACK penuh (M-05)
          const err = new Error('ACCOUNT_NOT_ELIGIBLE')
          err.authResponse = {
            status: 403,
            body: {
              code: 'ACCOUNT_NOT_ELIGIBLE',
              error:
                'Akun belum terverifikasi atau sedang dinonaktifkan sehingga password tidak dapat diatur ulang.',
            },
          }
          throw err
        }

        // CABUT SELURUH SESI AKTIF PENGGUNA DI SEMUA PERANGKAT
        await txQuery(
          `UPDATE auth_sessions
           SET revoked_at = now(),
               revoke_reason = 'password_reset'
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [baris.user_id],
        )

        return { ok: true }
      })
    } catch (err) {
      if (err?.authResponse) {
        return res.status(err.authResponse.status).json(err.authResponse.body)
      }
      throw err
    }

    if (!hasilTx.ok) {
      return res.status(400).json({
        code: 'TOKEN_ALREADY_USED',
        error: 'Tautan reset password ini sudah pernah digunakan. Silakan minta tautan baru jika diperlukan.',
      })
    }

    // Bersihkan cookie refresh token bila ada (TANPA auto-login)
    res.setHeader('Set-Cookie', hapusCookieRefresh(req))

    return res.status(200).json({
      ok: true,
      message:
        'Password berhasil diperbarui dan seluruh sesi perangkat lama telah dikeluarkan. Silakan masuk dengan password baru Anda.',
    })
  }

  return async function handler(req, res, aksiPaksa = '') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Gunakan metode POST' })
    }

    if (cekKonfig()) {
      return res.status(500).json({
        error: 'Konfigurasi server belum lengkap (DATABASE_URL / JWT_SECRET)',
      })
    }

    const aksi = ekstrakAksi(req, aksiPaksa)

    try {
      switch (aksi) {
        case 'register':
          return await handleRegister(req, res)
        case 'verify-email':
          return await handleVerifyEmail(req, res)
        case 'resend-verification':
          return await handleResendVerification(req, res)
        case 'login':
          return await handleLogin(req, res)
        case 'refresh':
          return await handleRefresh(req, res)
        case 'logout':
          return await handleLogout(req, res)
        case 'forgot-password':
          return await handleForgotPassword(req, res)
        case 'validate-reset-token':
          return await handleValidateResetToken(req, res)
        case 'reset-password':
          return await handleResetPassword(req, res)
        default:
          return res.status(404).json({ error: `Endpoint autentikasi /api/auth/${aksi} tidak ditemukan.` })
      }
    } catch (galat) {
      if (galat instanceof RateLimitUnavailableError || galat?.code === 'RATE_LIMIT_UNAVAILABLE') {
        return res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error:
            galat.message ||
            'Layanan keamanan autentikasi sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.',
        })
      }
      console.error(`[Auth API /${aksi}] Error:`, galat?.message || galat)
      return res.status(500).json({
        error: 'Terjadi kesalahan pada server autentikasi. Silakan coba lagi.',
      })
    }
  }
}

const handlerUtama = buatHandlerAuth()
export default handlerUtama

// Helper kriptografi, normalisasi, dan verifikasi token JWT untuk autentikasi WarisMu.
// Mendukung arsitektur Dual-Token:
//   - Access Token (JWT HS256, default 15 menit) pada header Authorization: Bearer <token>
//   - Refresh Token (Opaque 256-bit hex, default 7 hari) yang disimpan sebagai hash SHA-256 di DB
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { tanya } from './db.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Minimal 8 karakter, maksimal 72 karakter (batas bcrypt), wajib huruf dan angka.
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/

// Dummy bcrypt hash (cost 10) untuk mencegah timing side-channel attack saat email tidak ditemukan.
export const DUMMY_BCRYPT_HASH = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'

export const JWT_ISSUER = 'warismu'
export const JWT_AUDIENCE = 'warismu-web'
const DEFAULT_ACCESS_TTL_DETIK = 15 * 60
const DEFAULT_REFRESH_TTL_HARI = 7
const MIN_JWT_SECRET_LEN = 32

// Mengonversi nilai TTL seperti '15m', '900', '1h', '7d' menjadi detik bulat (L-04)
// agar nilai `exp` di dalam JWT dan `expiresIn` pada JSON respons selalu 100% sinkron.
export function parseTtlDetik(nilai, bawaanDetik = DEFAULT_ACCESS_TTL_DETIK) {
  if (typeof nilai === 'number' && Number.isFinite(nilai) && nilai > 0) {
    return Math.floor(nilai)
  }
  const teks = String(nilai ?? '').trim().toLowerCase()
  if (!teks) return bawaanDetik
  if (/^\d+$/.test(teks)) {
    const angka = Number(teks)
    return angka > 0 ? Math.floor(angka) : bawaanDetik
  }
  const cocok = /^(\d+)\s*(s|m|h|d)$/.exec(teks)
  if (!cocok) return bawaanDetik
  const jumlah = Number(cocok[1])
  if (!Number.isFinite(jumlah) || jumlah <= 0) return bawaanDetik
  const pengali = { s: 1, m: 60, h: 3600, d: 86400 }[cocok[2]]
  return jumlah * pengali
}

export function ttlAccessDetik() {
  return parseTtlDetik(process.env.JWT_ACCESS_EXPIRES_IN, DEFAULT_ACCESS_TTL_DETIK)
}

export function ttlRefreshDetik() {
  const hari = Number(process.env.REFRESH_TOKEN_TTL_DAYS)
  const validHari = Number.isFinite(hari) && hari > 0 ? hari : DEFAULT_REFRESH_TTL_HARI
  return Math.floor(validHari * 24 * 3600)
}

export function apakahJwtSecretKuat(rahasia = process.env.JWT_SECRET) {
  return typeof rahasia === 'string' && rahasia.trim().length >= MIN_JWT_SECRET_LEN
}

export function normalisasiEmail(email) {
  if (typeof email !== 'string') return ''
  return email.trim().toLowerCase()
}

export function validasiEmail(email) {
  const bersih = normalisasiEmail(email)
  if (!bersih || bersih.length > 254) return false
  return EMAIL_RE.test(bersih)
}

export function validasiPassword(password) {
  if (typeof password !== 'string') return false
  if (password.length < 8 || password.length > 72) return false
  return PASSWORD_RE.test(password)
}

export function buatTokenAcak(jumlahByte = 32) {
  return crypto.randomBytes(jumlahByte).toString('hex')
}

export function hashToken(rawToken) {
  return crypto
    .createHash('sha256')
    .update(String(rawToken ?? ''))
    .digest('hex')
}

export function buatAccessToken({ id, email, sid = null }, rahasia = process.env.JWT_SECRET) {
  if (!rahasia) throw new Error('JWT_SECRET belum dikonfigurasi')
  const expiresIn = ttlAccessDetik()
  const payload = {
    sub: id,
    uid: id,
    email,
    ...(sid ? { sid } : {}),
  }
  return jwt.sign(payload, rahasia, {
    algorithm: 'HS256',
    expiresIn,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  })
}

export function verifikasiAccessToken(token, rahasia = process.env.JWT_SECRET) {
  if (!token || !rahasia) return null
  try {
    const isi = jwt.verify(String(token), rahasia, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    })
    const uid = isi?.uid || isi?.sub
    if (!uid) return null
    return {
      id: uid,
      email: isi.email ?? null,
      sid: isi.sid ?? null,
      iat: typeof isi.iat === 'number' ? isi.iat : null,
      exp: typeof isi.exp === 'number' ? isi.exp : null,
      iss: isi.iss ?? null,
      aud: isi.aud ?? null,
    }
  } catch {
    return null
  }
}

export function penggunaDariPermintaan(req) {
  const kepala = req?.headers?.authorization ?? req?.headers?.Authorization ?? ''
  const cocok = /^Bearer\s+(.+)$/i.exec(String(kepala).trim())
  if (!cocok) return null
  return verifikasiAccessToken(cocok[1])
}

// Verifikasi penuh Access Token terhadap state sesi & akun aktif di database (M-03):
// Memastikan token yang diterbitkan sebelum logout, reset password, rotasi sesi, atau
// penangguhan akun langsung ditolak tanpa menunggu TTL 15 menit habis.
export async function verifikasiSesiAktif(req, queryFn = tanya) {
  const pengguna = penggunaDariPermintaan(req)
  if (!pengguna) return null

  const iatMs = typeof pengguna.iat === 'number' ? pengguna.iat * 1000 : null

  if (pengguna.sid) {
    const q = await queryFn(
      `SELECT s.id, s.revoked_at, s.expires_at,
              u.status, u.email_verified_at, u.password_changed_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2`,
      [pengguna.sid, pengguna.id],
    )
    if (!q.rowCount) return null

    const baris = q.rows[0]
    if (baris.revoked_at) return null
    if (new Date(baris.expires_at).getTime() < Date.now()) return null
    if (baris.status === 'suspended' || baris.status === 'pending_verification') return null
    if (!baris.email_verified_at && baris.status !== 'active') return null

    if (baris.password_changed_at && iatMs !== null) {
      const diubahMs = new Date(baris.password_changed_at).getTime()
      if (Number.isFinite(diubahMs) && iatMs < diubahMs - 1000) return null
    }

    return pengguna
  }

  // Fallback untuk token legacy tanpa klaim sid: tetap cek status & password_changed_at
  const qUser = await queryFn(
    `SELECT status, email_verified_at, password_changed_at
     FROM users
     WHERE id = $1`,
    [pengguna.id],
  )
  if (!qUser.rowCount) return null

  const u = qUser.rows[0]
  if (u.status === 'suspended' || u.status === 'pending_verification') return null
  if (!u.email_verified_at && u.status !== 'active') return null

  if (u.password_changed_at && iatMs !== null) {
    const diubahMs = new Date(u.password_changed_at).getTime()
    if (Number.isFinite(diubahMs) && iatMs < diubahMs - 1000) return null
  }

  return pengguna
}

function bersihkanIp(nilai) {
  const teks = String(nilai ?? '').trim()
  if (!teks) return ''
  return teks.replace(/^::ffff:/i, '').slice(0, 64)
}

// Ekstraksi IP klien yang aman terhadap spoofing header X-Forwarded-For (M-01):
//   1. Prioritaskan header yang diset edge proxy Vercel (`x-vercel-forwarded-for`, `x-real-ip`).
//   2. `x-forwarded-for` hanya dipercaya saat berjalan di belakang proxy terpercaya
//      (VERCEL / TRUST_PROXY=1) atau bila tidak ada `req.socket.remoteAddress`,
//      dan mengambil entri terakhir (hop paling dekat dengan proxy) agar klien tidak dapat
//      memalsukan entri paling kiri untuk menghindari rate limit.
//   3. Fallback langsung ke `req.socket.remoteAddress` / `127.0.0.1`.
export function ipDariPermintaan(req) {
  const headers = req?.headers ?? {}
  const diBelakangProxy = Boolean(process.env.VERCEL) || process.env.TRUST_PROXY === '1'
  const socketIp = bersihkanIp(req?.socket?.remoteAddress)

  const vercelIp = headers['x-vercel-forwarded-for'] ?? headers['X-Vercel-Forwarded-For']
  if (typeof vercelIp === 'string' && vercelIp.trim()) {
    const potongan = vercelIp.split(',').map((s) => bersihkanIp(s)).filter(Boolean)
    if (potongan.length) return potongan[potongan.length - 1]
  }

  const realIp = headers['x-real-ip'] ?? headers['X-Real-Ip']
  if ((diBelakangProxy || !socketIp) && typeof realIp === 'string' && realIp.trim()) {
    const bersih = bersihkanIp(realIp)
    if (bersih) return bersih
  }

  const xff = headers['x-forwarded-for'] ?? headers['X-Forwarded-For']
  if ((diBelakangProxy || !socketIp) && typeof xff === 'string' && xff.trim()) {
    const potongan = xff.split(',').map((s) => bersihkanIp(s)).filter(Boolean)
    if (potongan.length) return potongan[potongan.length - 1]
  }

  return socketIp || '127.0.0.1'
}

export function userAgentDariPermintaan(req) {
  const ua = req?.headers?.['user-agent'] ?? req?.headers?.['User-Agent'] ?? ''
  return String(ua).trim().slice(0, 500)
}

// Server belum lengkap dikonfigurasi (atau JWT_SECRET < 32 karakter — F6-L01) → balas 500, bukan 401.
export function konfigurasiKurang() {
  if (!process.env.DATABASE_URL) return true
  if (!apakahJwtSecretKuat(process.env.JWT_SECRET)) return true
  return false
}

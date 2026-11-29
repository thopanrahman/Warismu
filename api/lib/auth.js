// Helper kriptografi, normalisasi, dan verifikasi token JWT untuk autentikasi WarisMu.
// Mendukung arsitektur Dual-Token:
//   - Access Token (JWT HS256, default 15 menit) pada header Authorization: Bearer <token>
//   - Refresh Token (Opaque 256-bit hex, default 7 hari) yang disimpan sebagai hash SHA-256 di DB
import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Minimal 8 karakter, maksimal 72 karakter (batas bcrypt), wajib huruf dan angka.
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/

// Dummy bcrypt hash (cost 10) untuk mencegah timing side-channel attack saat email tidak ditemukan.
export const DUMMY_BCRYPT_HASH = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'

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
  const expiresIn = process.env.JWT_ACCESS_EXPIRES_IN || '15m'
  const payload = {
    sub: id,
    uid: id,
    email,
    ...(sid ? { sid } : {}),
  }
  return jwt.sign(payload, rahasia, {
    algorithm: 'HS256',
    expiresIn,
  })
}

export function verifikasiAccessToken(token, rahasia = process.env.JWT_SECRET) {
  if (!token || !rahasia) return null
  try {
    const isi = jwt.verify(String(token), rahasia, { algorithms: ['HS256'] })
    const uid = isi?.uid || isi?.sub
    if (!uid) return null
    return {
      id: uid,
      email: isi.email ?? null,
      sid: isi.sid ?? null,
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

export function ipDariPermintaan(req) {
  const xff = req?.headers?.['x-forwarded-for'] ?? req?.headers?.['X-Forwarded-For']
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64)
  }
  const realIp = req?.headers?.['x-real-ip']
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64)
  }
  return String(req?.socket?.remoteAddress || '127.0.0.1').slice(0, 64)
}

export function userAgentDariPermintaan(req) {
  const ua = req?.headers?.['user-agent'] ?? req?.headers?.['User-Agent'] ?? ''
  return String(ua).trim().slice(0, 500)
}

// Server belum lengkap dikonfigurasi (bukan salah user) → balas 500, bukan 401.
export function konfigurasiKurang() {
  return !process.env.JWT_SECRET || !process.env.DATABASE_URL
}

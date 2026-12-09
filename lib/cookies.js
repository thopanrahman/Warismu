// Helper pembacaan dan pembuatan Cookie HttpOnly untuk Refresh Token WarisMu (L-05).
// Cookie `warismu_rt` dibatasi ke `Path=/api/auth` dan hanya dipakai oleh fetch same-origin
// (`POST /api/auth/refresh` & `POST /api/auth/logout`), sehingga `SameSite=Strict` aman
// terhadap seluruh alur SPA termasuk tautan dari email (yang mendarat di SPA `/#/...` terlebih dahulu)
// sekaligus memberi proteksi CSRF paling ketat.
export const NAMA_COOKIE_REFRESH = 'warismu_rt'
const PATH_COOKIE_AUTH = '/api/auth'

export function kebijakanSameSite() {
  const nilai = String(process.env.COOKIE_SAMESITE || 'Strict').trim().toLowerCase()
  if (nilai === 'lax') return 'Lax'
  return 'Strict'
}

export function ambilCookie(req, nama = NAMA_COOKIE_REFRESH) {
  const headerCookie = req?.headers?.cookie ?? req?.headers?.Cookie ?? ''
  if (typeof headerCookie !== 'string' || !headerCookie.trim()) return ''

  const pasangan = headerCookie.split(';')
  for (const item of pasangan) {
    const idx = item.indexOf('=')
    if (idx === -1) continue
    const kunci = item.slice(0, idx).trim()
    if (kunci === nama) {
      const nilai = item.slice(idx + 1).trim()
      try {
        return decodeURIComponent(nilai)
      } catch {
        return nilai
      }
    }
  }
  return ''
}

export function apakahHttps(req) {
  if (process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)) return true
  const proto = req?.headers?.['x-forwarded-proto'] ?? ''
  return String(proto).toLowerCase().includes('https')
}

export function buatCookieRefresh(rawToken, req, ttlDetik = 7 * 24 * 3600) {
  const bagian = [
    `${NAMA_COOKIE_REFRESH}=${encodeURIComponent(String(rawToken))}`,
    'HttpOnly',
    `SameSite=${kebijakanSameSite()}`,
    `Path=${PATH_COOKIE_AUTH}`,
    `Max-Age=${Math.max(0, Math.floor(ttlDetik))}`,
  ]
  if (apakahHttps(req)) bagian.push('Secure')
  return bagian.join('; ')
}

export function hapusCookieRefresh(req) {
  const bagian = [
    `${NAMA_COOKIE_REFRESH}=`,
    'HttpOnly',
    `SameSite=${kebijakanSameSite()}`,
    `Path=${PATH_COOKIE_AUTH}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ]
  if (apakahHttps(req)) bagian.push('Secure')
  return bagian.join('; ')
}

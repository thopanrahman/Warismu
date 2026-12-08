// Adapter pengiriman email transaksional WarisMu via Google Apps Script Web App (Gmail MailApp).
// Arsitektur:
//   WarisMu Backend -> POST JSON (HMAC-SHA256 + timestamp + nonce) -> Google Apps Script Web App
//                   -> Gmail MailApp -> Email Pengguna (berlaku untuk semua alamat email valid)
//
// KEBIJAKAN KEAMANAN:
//   1. TIDAK ada Console Fallback / dummy success: kegagalan konfigurasi atau upstream
//      selalu mengembalikan `{ ok: false, code, error }`.
//   2. Shared secret (`GOOGLE_APPS_SCRIPT_SECRET`) HANYA dipakai untuk menandatangani
//      HMAC-SHA256 dan TIDAK pernah dikirim mentah, dicatat ke log, atau diekspos ke frontend.
//   3. TIDAK pernah mencatat token verifikasi/reset, tautan token, secret, atau deployment ID ke log.
//   4. Menolak `localhost` dan memaksa HTTPS untuk `APP_BASE_URL` serta `GOOGLE_APPS_SCRIPT_URL`
//      pada lingkungan Production & Preview.
//   5. TIDAK ada pembatasan penerima hanya ke email pemilik aplikasi; seluruh alamat email valid
//      pengguna dapat menerima email verifikasi dan reset password masing-masing.
import crypto from 'node:crypto'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TOKEN_HEX_RE = /^[a-f0-9]{64}$/i
const PROTOCOL_VERSION = 'v1'
const MIN_SECRET_LENGTH = 32
const PROVIDER_DIDUKUNG = new Set(['google_apps_script'])
const HOST_APPS_SCRIPT_RESMI = new Set(['script.google.com', 'script.googleusercontent.com'])

export const EMAIL_PROVIDER_UTAMA = 'google_apps_script'
export const EMAIL_PENGIRIM_RESMI_BAWAAN = 'warisanmu12@gmail.com'
export const EMAIL_KONTAK_TUJUAN_BAWAAN = 'warisanmu12@gmail.com'

function bersihkanSatuBaris(nilai) {
  return String(nilai ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

export function sanitasiPesanLogEmail(teks) {
  return String(teks ?? '')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\/macros\/s\/[A-Za-z0-9_-]+\//gi, '/macros/s/[REDACTED]/')
    .replace(/[?&]token=[A-Za-z0-9%._-]+/gi, '?token=[REDACTED]')
    .replace(/\b[a-f0-9]{64}\b/gi, '[REDACTED_TOKEN]')
    .slice(0, 160)
}

export function apakahLokalHost(host) {
  const bersih = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
  return (
    bersih === 'localhost' ||
    bersih === '127.0.0.1' ||
    bersih === '[::1]' ||
    bersih === '::1' ||
    bersih === '0.0.0.0' ||
    bersih.endsWith('.localhost')
  )
}

export function apakahPreviewVercel() {
  return String(process.env.VERCEL_ENV || '').trim().toLowerCase() === 'preview'
}

export function apakahProduksi() {
  const vercelEnv = String(process.env.VERCEL_ENV || '').trim().toLowerCase()
  if (vercelEnv) {
    if (vercelEnv === 'production') return true
    if (vercelEnv === 'preview' || vercelEnv === 'development') return false
    // Nilai VERCEL_ENV tidak dikenal -> fail-safe anggap produksi
    return true
  }
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)
}

export function wajibUrlHttpsPublik() {
  return apakahProduksi() || apakahPreviewVercel()
}

export function alamatEmailPengirimResmi() {
  const dariEnv = String(process.env.OFFICIAL_SENDER_EMAIL || '').trim().toLowerCase()
  if (EMAIL_RE.test(dariEnv)) return dariEnv
  return EMAIL_PENGIRIM_RESMI_BAWAAN
}

export function alamatEmailKontakTujuan() {
  const dariEnv = String(process.env.CONTACT_RECIPIENT_EMAIL || '').trim().toLowerCase()
  if (EMAIL_RE.test(dariEnv)) return dariEnv
  return EMAIL_KONTAK_TUJUAN_BAWAAN
}

export function timeoutEmailMs() {
  const n = Number(process.env.EMAIL_TIMEOUT_MS)
  if (Number.isFinite(n) && n >= 100 && n <= 30_000) return Math.floor(n)
  // Cold start + redirect 302 Google Apps Script umumnya 1-5 detik; 15s memberi margin aman.
  return 15_000
}

export function ttlResetMenit() {
  const n = Number(process.env.PASSWORD_RESET_TTL_MINUTES)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30
}

export function ttlVerifikasiJam() {
  const n = Number(process.env.EMAIL_VERIFY_TTL_HOURS)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 24
}

export function pilihProviderEmail() {
  const mentah = String(process.env.EMAIL_PROVIDER ?? EMAIL_PROVIDER_UTAMA).trim().toLowerCase()
  return mentah || EMAIL_PROVIDER_UTAMA
}

export function urlDasarAplikasi(req) {
  const dariEnv = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '')
  if (dariEnv) {
    try {
      const parsed = new URL(dariEnv)
      if (wajibUrlHttpsPublik() && parsed.protocol === 'http:' && !apakahLokalHost(parsed.host)) {
        parsed.protocol = 'https:'
      }
      return parsed.toString().replace(/\/+$/, '')
    } catch {
      return dariEnv
    }
  }

  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'localhost:5173').trim()
  const protoHeader = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
  let proto = protoHeader || (apakahLokalHost(host) ? 'http' : 'https')
  if (wajibUrlHttpsPublik() && !apakahLokalHost(host)) {
    proto = 'https'
  }
  return `${proto}://${host}`
}

export function validasiUrlAplikasi(req) {
  const base = urlDasarAplikasi(req)
  let parsed
  try {
    parsed = new URL(base)
  } catch {
    return {
      ok: false,
      code: 'INVALID_APP_BASE_URL',
      error: 'Konfigurasi APP_BASE_URL tidak valid.',
    }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'INVALID_APP_BASE_URL',
      error: 'APP_BASE_URL wajib menggunakan protokol HTTP/HTTPS yang valid.',
    }
  }

  if (wajibUrlHttpsPublik()) {
    if (apakahLokalHost(parsed.host)) {
      return {
        ok: false,
        code: 'INVALID_APP_BASE_URL',
        error: 'APP_BASE_URL tidak boleh mengarah ke localhost pada lingkungan produksi/preview.',
      }
    }
    if (parsed.protocol !== 'https:') {
      return {
        ok: false,
        code: 'INVALID_APP_BASE_URL',
        error: 'APP_BASE_URL wajib menggunakan HTTPS pada lingkungan produksi/preview.',
      }
    }
  }

  return { ok: true, baseUrl: parsed.toString().replace(/\/+$/, '') }
}

export function validasiUrlAppsScript(urlMentah) {
  const bersih = String(urlMentah || '').trim()
  if (!bersih) {
    return {
      ok: false,
      code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      error: 'URL layanan email Google Apps Script belum dikonfigurasi pada server.',
    }
  }

  let parsed
  try {
    parsed = new URL(bersih)
  } catch {
    return {
      ok: false,
      code: 'INVALID_EMAIL_ENDPOINT_URL',
      error: 'Format GOOGLE_APPS_SCRIPT_URL tidak valid.',
    }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      code: 'INVALID_EMAIL_ENDPOINT_URL',
      error: 'GOOGLE_APPS_SCRIPT_URL wajib menggunakan protokol HTTPS yang valid.',
    }
  }

  const host = parsed.hostname.toLowerCase()
  const adalahLokal = apakahLokalHost(host)

  if (wajibUrlHttpsPublik()) {
    if (parsed.protocol !== 'https:' || adalahLokal) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_ENDPOINT_URL',
        error: 'GOOGLE_APPS_SCRIPT_URL wajib menggunakan HTTPS resmi Google Apps Script pada Preview/Production.',
      }
    }
    if (!HOST_APPS_SCRIPT_RESMI.has(host)) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_ENDPOINT_URL',
        error: 'GOOGLE_APPS_SCRIPT_URL harus mengarah ke host resmi script.google.com.',
      }
    }
    if (!parsed.pathname.endsWith('/exec')) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_ENDPOINT_URL',
        error: 'GOOGLE_APPS_SCRIPT_URL produksi/preview wajib menggunakan URL deployment /exec (bukan /dev).',
      }
    }
  } else {
    // Pada pengembangan lokal: izinkan https://script.google.com/.../exec atau stub http://localhost
    if (!adalahLokal && parsed.protocol !== 'https:') {
      return {
        ok: false,
        code: 'INVALID_EMAIL_ENDPOINT_URL',
        error: 'GOOGLE_APPS_SCRIPT_URL eksternal wajib menggunakan HTTPS.',
      }
    }
    if (HOST_APPS_SCRIPT_RESMI.has(host) && !parsed.pathname.endsWith('/exec')) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_ENDPOINT_URL',
        error: 'GOOGLE_APPS_SCRIPT_URL wajib menggunakan URL deployment /exec.',
      }
    }
  }

  return { ok: true, endpointUrl: parsed.toString() }
}

export function validasiKonfigurasiEmail(req) {
  const provider = pilihProviderEmail()
  if (!PROVIDER_DIDUKUNG.has(provider)) {
    return {
      ok: false,
      code: 'INVALID_EMAIL_PROVIDER',
      provider,
      error: 'Konfigurasi EMAIL_PROVIDER tidak didukung (gunakan google_apps_script).',
    }
  }

  const cekEndpoint = validasiUrlAppsScript(process.env.GOOGLE_APPS_SCRIPT_URL)
  if (!cekEndpoint.ok) {
    return {
      ...cekEndpoint,
      provider,
    }
  }

  const secret = String(process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim()
  if (!secret) {
    return {
      ok: false,
      code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      provider,
      error: 'Shared secret layanan email Google Apps Script belum dikonfigurasi pada server.',
    }
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_EMAIL_SECRET',
      provider,
      error: 'GOOGLE_APPS_SCRIPT_SECRET harus memiliki panjang minimal 32 karakter.',
    }
  }

  const fromName = bersihkanSatuBaris(process.env.EMAIL_FROM_NAME || 'WarisMu') || 'WarisMu'

  if (req !== undefined) {
    const cekUrl = validasiUrlAplikasi(req)
    if (!cekUrl.ok) {
      return { ...cekUrl, provider }
    }
    return {
      ok: true,
      provider,
      endpointUrl: cekEndpoint.endpointUrl,
      secret,
      fromName,
      baseUrl: cekUrl.baseUrl,
    }
  }

  return {
    ok: true,
    provider,
    endpointUrl: cekEndpoint.endpointUrl,
    secret,
    fromName,
  }
}

export function apakahProviderEmailSiap(req) {
  return validasiKonfigurasiEmail(req).ok
}

export function susunStringKanonikAppsScript(payload, { version = PROTOCOL_VERSION, timestamp, nonce }) {
  const type = bersihkanSatuBaris(payload?.type).toLowerCase()
  const to = bersihkanSatuBaris(payload?.to).toLowerCase()
  const token = String(payload?.token || '').trim()
  const appBaseUrl = String(payload?.appBaseUrl || '').trim()
  const replyTo = bersihkanSatuBaris(payload?.replyTo).toLowerCase()
  const subject = bersihkanSatuBaris(payload?.subject)

  return [
    version,
    String(Math.floor(Number(timestamp))),
    String(nonce || '').trim(),
    type,
    to,
    token,
    appBaseUrl,
    replyTo,
    subject,
  ].join('\n')
}

export function buatTandaTanganAppsScript(payload, secret, { timestamp = Date.now(), nonce } = {}) {
  const nonceFinal = nonce || crypto.randomBytes(16).toString('hex')
  const tsFinal = Math.floor(Number(timestamp))
  const kanonik = susunStringKanonikAppsScript(payload, {
    version: PROTOCOL_VERSION,
    timestamp: tsFinal,
    nonce: nonceFinal,
  })
  const signature = crypto
    .createHmac('sha256', String(secret))
    .update(kanonik, 'utf8')
    .digest('hex')

  return {
    version: PROTOCOL_VERSION,
    timestamp: tsFinal,
    nonce: nonceFinal,
    signature,
  }
}

function klasifikasiGagalHttp(status) {
  if (status === 401 || status === 403) {
    return {
      ok: false,
      provider: EMAIL_PROVIDER_UTAMA,
      status,
      code: 'EMAIL_AUTH_ERROR',
      error: 'Autentikasi ke layanan pengiriman email gagal.',
    }
  }
  if (status === 429) {
    return {
      ok: false,
      provider: EMAIL_PROVIDER_UTAMA,
      status,
      code: 'EMAIL_PROVIDER_RATE_LIMITED',
      error: 'Batas pengiriman layanan email sedang penuh. Silakan coba lagi beberapa saat lagi.',
    }
  }
  return {
    ok: false,
    provider: EMAIL_PROVIDER_UTAMA,
    status,
    code: 'EMAIL_PROVIDER_HTTP_ERROR',
    error: 'Gagal mengirim email melalui layanan Google Apps Script.',
  }
}

function klasifikasiGagalJsonAppsScript(data) {
  const rawCode = String(data?.code || '').trim().toUpperCase()
  const rawStatus = Number(data?.status) || 500

  if (rawCode === 'WRONG_SENDER_ACCOUNT') {
    return {
      ok: false,
      provider: EMAIL_PROVIDER_UTAMA,
      status: 403,
      code: 'EMAIL_WRONG_SENDER_ACCOUNT',
      error: `Layanan email wajib dijalankan menggunakan akun resmi ${alamatEmailPengirimResmi()}.`,
    }
  }

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    rawCode === 'UNAUTHORIZED' ||
    rawCode === 'INVALID_SIGNATURE' ||
    rawCode === 'REQUEST_EXPIRED' ||
    rawCode === 'REPLAY_DETECTED' ||
    rawCode === 'FORBIDDEN_CONTACT_RECIPIENT'
  ) {
    return {
      ok: false,
      provider: EMAIL_PROVIDER_UTAMA,
      status: rawStatus === 403 ? 403 : 401,
      code: 'EMAIL_AUTH_ERROR',
      error: 'Autentikasi ke endpoint email Google Apps Script ditolak.',
    }
  }

  if (
    rawStatus === 429 ||
    rawCode === 'EMAIL_PROVIDER_RATE_LIMITED' ||
    rawCode === 'EMAIL_QUOTA_EXCEEDED' ||
    rawCode === 'RATE_LIMITED'
  ) {
    return {
      ok: false,
      provider: EMAIL_PROVIDER_UTAMA,
      status: 429,
      code: 'EMAIL_PROVIDER_RATE_LIMITED',
      error:
        rawCode === 'EMAIL_QUOTA_EXCEEDED'
          ? 'Kuota pengiriman email harian sedang penuh. Silakan coba lagi nanti.'
          : 'Batas pengiriman layanan email sedang penuh. Silakan coba lagi beberapa saat lagi.',
    }
  }

  return {
    ok: false,
    provider: EMAIL_PROVIDER_UTAMA,
    status: rawStatus,
    code: rawCode || 'EMAIL_PROVIDER_HTTP_ERROR',
    error: 'Gagal mengirim email melalui layanan Google Apps Script.',
  }
}

async function kirimKeAppsScript({ endpointUrl, secret, payload }) {
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), timeoutEmailMs())

  try {
    const auth = buatTandaTanganAppsScript(payload, secret)
    const bodyKirim = {
      ...payload,
      auth,
    }

    // Google Apps Script Web App membalas POST dengan HTTP 302 menuju script.googleusercontent.com;
    // redirect: 'follow' memastikan fetch mengikuti redirect tersebut dan membaca JSON respons.
    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(bodyKirim),
      redirect: 'follow',
      signal: kendali.signal,
    })

    if (!res.ok) {
      const hasil = klasifikasiGagalHttp(res.status)
      console.error('[Mailer Error]', {
        provider: EMAIL_PROVIDER_UTAMA,
        code: hasil.code,
        status: res.status,
      })
      return hasil
    }

    const teksMentah = await res.text().catch(() => '')
    let data = null
    try {
      data = teksMentah ? JSON.parse(teksMentah) : null
    } catch {
      // Bila akses Web App belum diset "Anyone", Google me-redirect ke halaman login HTML (200 OK).
      const miripHtmlLogin = /<html|accounts\.google\.com|ServiceLogin/i.test(teksMentah)
      const code = miripHtmlLogin ? 'EMAIL_AUTH_ERROR' : 'EMAIL_PROVIDER_INVALID_RESPONSE'
      console.error('[Mailer Invalid Response]', {
        provider: EMAIL_PROVIDER_UTAMA,
        code,
        status: res.status,
      })
      return {
        ok: false,
        provider: EMAIL_PROVIDER_UTAMA,
        status: miripHtmlLogin ? 401 : 502,
        code,
        error: miripHtmlLogin
          ? 'Endpoint Google Apps Script membutuhkan izin akses Web App (Anyone).'
          : 'Respons layanan email Google Apps Script tidak valid.',
      }
    }

    if (!data || typeof data !== 'object' || data.ok !== true) {
      const hasil = klasifikasiGagalJsonAppsScript(data)
      console.error('[Mailer Rejected]', {
        provider: EMAIL_PROVIDER_UTAMA,
        code: hasil.code,
        status: hasil.status,
      })
      return hasil
    }

    const senderEmail = typeof data.senderEmail === 'string' ? data.senderEmail.trim().toLowerCase() : null
    const pengirimResmi = alamatEmailPengirimResmi()
    if (senderEmail && senderEmail !== pengirimResmi) {
      console.error('[Mailer Wrong Sender]', {
        provider: EMAIL_PROVIDER_UTAMA,
        code: 'EMAIL_WRONG_SENDER_ACCOUNT',
      })
      return {
        ok: false,
        provider: EMAIL_PROVIDER_UTAMA,
        status: 403,
        code: 'EMAIL_WRONG_SENDER_ACCOUNT',
        error: `Akun pengirim email tidak sesuai dengan akun resmi ${pengirimResmi}.`,
      }
    }

    return {
      ok: true,
      provider: EMAIL_PROVIDER_UTAMA,
      messageId: data.messageId || null,
      senderEmail,
      remainingQuota: typeof data.remainingQuota === 'number' ? data.remainingQuota : null,
    }
  } catch (err) {
    const adalahTimeout = err?.name === 'AbortError'
    const code = adalahTimeout ? 'EMAIL_PROVIDER_TIMEOUT' : 'EMAIL_PROVIDER_NETWORK_ERROR'
    console.error('[Mailer Exception]', {
      provider: EMAIL_PROVIDER_UTAMA,
      code,
      reason: sanitasiPesanLogEmail(err?.name || 'Error'),
    })
    return {
      ok: false,
      provider: EMAIL_PROVIDER_UTAMA,
      code,
      error: adalahTimeout
        ? 'Waktu tunggu koneksi ke layanan email habis.'
        : 'Koneksi ke layanan email gagal.',
    }
  } finally {
    clearTimeout(batas)
  }
}

export async function kirimEmailTransaksional({
  type,
  kepadaEmail,
  kepadaNama,
  token = '',
  appBaseUrl = '',
  ttlHours,
  ttlMinutes,
  replyTo = '',
  senderName = '',
  topic = '',
  message = '',
  sentAtLabel = '',
  subjek = '',
}) {
  const konfig = validasiKonfigurasiEmail()
  if (!konfig.ok) {
    console.error('[Mailer Config Error]', { provider: konfig.provider, code: konfig.code })
    return {
      ok: false,
      provider: konfig.provider,
      code: konfig.code,
      error: konfig.error,
    }
  }

  const emailBersih = bersihkanSatuBaris(kepadaEmail).toLowerCase()
  if (!EMAIL_RE.test(emailBersih)) {
    return {
      ok: false,
      provider: konfig.provider,
      code: 'INVALID_RECIPIENT',
      error: 'Format alamat email penerima tidak valid.',
    }
  }

  const payload = {
    type: bersihkanSatuBaris(type).toLowerCase(),
    to: emailBersih,
    recipientName: bersihkanSatuBaris(kepadaNama || 'Sahabat WarisMu'),
    senderName: bersihkanSatuBaris(senderName || konfig.fromName),
    ...(token ? { token: String(token).trim() } : {}),
    ...(appBaseUrl ? { appBaseUrl: String(appBaseUrl).trim() } : {}),
    ...(ttlHours !== undefined ? { ttlHours: Number(ttlHours) } : {}),
    ...(ttlMinutes !== undefined ? { ttlMinutes: Number(ttlMinutes) } : {}),
    ...(replyTo ? { replyTo: bersihkanSatuBaris(replyTo).toLowerCase() } : {}),
    ...(topic ? { topic: bersihkanSatuBaris(topic) } : {}),
    ...(message ? { message: String(message).trim() } : {}),
    ...(sentAtLabel ? { sentAtLabel: bersihkanSatuBaris(sentAtLabel) } : {}),
    ...(subjek ? { subject: bersihkanSatuBaris(subjek) } : {}),
  }

  // Eksekusi tepat 1 kali tanpa retry otomatis untuk mencegah pengiriman email ganda.
  return kirimKeAppsScript({
    endpointUrl: konfig.endpointUrl,
    secret: konfig.secret,
    payload,
  })
}

export async function kirimEmailVerifikasi({ email, nama, token, req }) {
  const cekUrl = validasiUrlAplikasi(req)
  if (!cekUrl.ok) {
    console.error('[Mailer URL Error]', { purpose: 'email_verification', code: cekUrl.code })
    return { ok: false, code: cekUrl.code, error: cekUrl.error }
  }

  const rawToken = String(token || '').trim()
  if (!TOKEN_HEX_RE.test(rawToken)) {
    return {
      ok: false,
      code: 'INVALID_TOKEN',
      error: 'Format token verifikasi tidak valid.',
    }
  }

  const jam = ttlVerifikasiJam()
  return kirimEmailTransaksional({
    type: 'verification',
    kepadaEmail: email,
    kepadaNama: nama || 'Sahabat WarisMu',
    token: rawToken,
    appBaseUrl: cekUrl.baseUrl,
    ttlHours: jam,
    subjek: 'Verifikasi Alamat Email Akun WarisMu Anda',
  })
}

export async function kirimEmailResetPassword({ email, nama, token, req }) {
  const cekUrl = validasiUrlAplikasi(req)
  if (!cekUrl.ok) {
    console.error('[Mailer URL Error]', { purpose: 'password_reset', code: cekUrl.code })
    return { ok: false, code: cekUrl.code, error: cekUrl.error }
  }

  const rawToken = String(token || '').trim()
  if (!TOKEN_HEX_RE.test(rawToken)) {
    return {
      ok: false,
      code: 'INVALID_TOKEN',
      error: 'Format token reset password tidak valid.',
    }
  }

  const menit = ttlResetMenit()
  return kirimEmailTransaksional({
    type: 'password_reset',
    kepadaEmail: email,
    kepadaNama: nama || 'Sahabat WarisMu',
    token: rawToken,
    appBaseUrl: cekUrl.baseUrl,
    ttlMinutes: menit,
    subjek: 'Permintaan Pengaturan Ulang Password WarisMu',
  })
}

export async function kirimEmailKontak({ namaPengirim, emailPengirim, topik, pesan }) {
  const tujuan = alamatEmailKontakTujuan()
  const waktu = new Date().toLocaleString('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Makassar',
  })
  const subjek = `[WarisMu Kontak] ${bersihkanSatuBaris(topik)} — ${bersihkanSatuBaris(namaPengirim)}`

  return kirimEmailTransaksional({
    type: 'contact',
    kepadaEmail: tujuan,
    kepadaNama: 'Tim WarisMu',
    senderName: bersihkanSatuBaris(namaPengirim),
    replyTo: emailPengirim,
    topic: topik,
    message: pesan,
    sentAtLabel: `${waktu} WITA`,
    subjek,
  })
}

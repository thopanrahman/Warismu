// Adapter pengiriman email transaksional WarisMu (Verifikasi Email & Reset Password).
// Menggunakan fetch murni (0 dependensi npm tambahan):
//   - Provider didukung : Brevo HTTP API (`brevo`) & Resend HTTP API (`resend`)
//   - Pemilihan provider : EKSPLISIT via `EMAIL_PROVIDER` (tanpa auto-switch diam-diam & tanpa retry ganda)
//
// KEBIJAKAN KEAMANAN (FASE 3 — C-01 & FASE 5D — OPSI B PREVIEW):
//   1. TIDAK ada Console Fallback / dummy success: kegagalan konfigurasi atau provider
//      selalu mengembalikan `{ ok: false, code, error }`.
//   2. TIDAK pernah mencatat API key, raw token, tautan verifikasi/reset, atau body sensitif ke log.
//   3. Menolak URL `localhost` dan memaksa HTTPS untuk tautan email pada lingkungan Production & Preview.
//   4. Menolak domain pengirim `*.vercel.app` di semua lingkungan.
//   5. Pada Production (`VERCEL_ENV === 'production'` atau `NODE_ENV === 'production'` non-preview):
//      WAJIB menolak `onboarding@resend.dev` tanpa pengecualian dan mewajibkan domain terverifikasi.
//   6. Pada Vercel Preview (`VERCEL_ENV === 'preview'`):
//      Mengizinkan sender uji `onboarding@resend.dev` HANYA bila penerima termasuk allowlist
//      akun Resend terdaftar (`thopanrahman@gmail.com`) — menolak pengiriman ke alamat sembarang.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PROVIDER_DIDUKUNG = new Set(['brevo', 'resend'])
export const TEST_SENDER_RESEND = 'onboarding@resend.dev'
export const PENERIMA_UJI_PREVIEW_BAWAAN = 'thopanrahman@gmail.com'
const DOMAIN_WEBMAIL_GRATIS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.id',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
])

function escapeHtml(teks) {
  return String(teks ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitasiPesanLog(teks) {
  return String(teks ?? '')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:xkeysib-|re_|sk-or-v1-|sk-|nvapi-)[A-Za-z0-9._-]+\b/gi, '[REDACTED_KEY]')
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

export function daftarPenerimaUjiPreview() {
  return new Set([PENERIMA_UJI_PREVIEW_BAWAAN])
}

export function apakahTestSenderResend(fromAddress) {
  return String(fromAddress || '').trim().toLowerCase() === TEST_SENDER_RESEND
}

export function apakahPenerimaDiizinkanPreview(kepadaEmail) {
  const bersih = String(kepadaEmail || '').trim().toLowerCase()
  if (!EMAIL_RE.test(bersih)) return false
  return daftarPenerimaUjiPreview().has(bersih)
}

export function timeoutEmailMs() {
  const n = Number(process.env.EMAIL_TIMEOUT_MS)
  if (Number.isFinite(n) && n >= 100 && n <= 30_000) return Math.floor(n)
  return 8_000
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
  const mentah = String(process.env.EMAIL_PROVIDER ?? 'resend').trim().toLowerCase()
  return mentah || 'resend'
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

export function validasiKonfigurasiEmail(req) {
  const provider = pilihProviderEmail()
  if (!PROVIDER_DIDUKUNG.has(provider)) {
    return {
      ok: false,
      code: 'INVALID_EMAIL_PROVIDER',
      provider,
      error: 'Konfigurasi EMAIL_PROVIDER tidak didukung (gunakan brevo atau resend).',
    }
  }

  const apiKey =
    provider === 'brevo'
      ? String(process.env.BREVO_API_KEY || '').trim()
      : String(process.env.RESEND_API_KEY || '').trim()

  if (!apiKey) {
    return {
      ok: false,
      code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      provider,
      error: 'Layanan pengiriman email belum dikonfigurasi pada server.',
    }
  }

  const fromName = String(process.env.EMAIL_FROM_NAME || 'WarisMu').trim() || 'WarisMu'
  const fromAddress = String(process.env.EMAIL_FROM_ADDRESS || '').trim().toLowerCase()

  if (!EMAIL_RE.test(fromAddress)) {
    return {
      ok: false,
      code: 'INVALID_EMAIL_SENDER',
      provider,
      error: 'Alamat pengirim EMAIL_FROM_ADDRESS belum diisi atau tidak valid.',
    }
  }

  const domainPengirim = fromAddress.split('@')[1] || ''
  if (domainPengirim === 'vercel.app' || domainPengirim.endsWith('.vercel.app')) {
    return {
      ok: false,
      code: 'INVALID_EMAIL_SENDER_DOMAIN',
      provider,
      error: 'Domain vercel.app tidak boleh digunakan sebagai alamat pengirim email.',
    }
  }

  if (apakahProduksi()) {
    if (domainPengirim === 'resend.dev' || domainPengirim.endsWith('.resend.dev')) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_SENDER_PRODUCTION',
        provider,
        error: 'Alamat pengirim onboarding@resend.dev hanya untuk pengujian terbatas, bukan produksi.',
      }
    }
    if (provider === 'resend' && DOMAIN_WEBMAIL_GRATIS.has(domainPengirim)) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_SENDER_DOMAIN',
        provider,
        error: 'Resend di lingkungan produksi memerlukan domain pengirim sendiri yang terverifikasi DNS.',
      }
    }
  } else if (apakahPreviewVercel()) {
    // Pada Vercel Preview (`VERCEL_ENV === 'preview'`):
    // - HANYA mengizinkan `onboarding@resend.dev` untuk Resend (dengan pembatasan penerima ketat saat kirim).
    // - Tetap menolak alamat `*.resend.dev` lain dan domain webmail gratis untuk Resend.
    if (
      (domainPengirim === 'resend.dev' || domainPengirim.endsWith('.resend.dev')) &&
      !(provider === 'resend' && apakahTestSenderResend(fromAddress))
    ) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_SENDER_PRODUCTION',
        provider,
        error: 'Hanya onboarding@resend.dev yang diizinkan sebagai sender pengujian Resend pada Preview.',
      }
    }
    if (provider === 'resend' && DOMAIN_WEBMAIL_GRATIS.has(domainPengirim)) {
      return {
        ok: false,
        code: 'INVALID_EMAIL_SENDER_DOMAIN',
        provider,
        error: 'Resend pada lingkungan Preview tidak mengizinkan domain webmail gratis sebagai pengirim.',
      }
    }
  }

  if (req !== undefined) {
    const cekUrl = validasiUrlAplikasi(req)
    if (!cekUrl.ok) {
      return { ...cekUrl, provider }
    }
    return { ok: true, provider, apiKey, fromName, fromAddress, baseUrl: cekUrl.baseUrl }
  }

  return { ok: true, provider, apiKey, fromName, fromAddress }
}

export function apakahProviderEmailSiap(req) {
  return validasiKonfigurasiEmail(req).ok
}

function bungkusTemplateHtml({ judul, sapaan, paragrafUtama, teksTombol, tautan, catatanWaktu }) {
  const tautanAman = escapeHtml(tautan)
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(judul)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F6F2;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#1C2421;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F6F2;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#FFFFFF;border:1px solid #E2E8E4;border-radius:20px;padding:36px 32px;">
          <tr>
            <td>
              <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#286B56;">
                WARISMU — ASISTEN WARIS ISLAM
              </p>
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;color:#163F35;">
                ${escapeHtml(judul)}
              </h1>
              <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#37423D;">
                ${sapaan}
              </p>
              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#37423D;">
                ${escapeHtml(paragrafUtama)}
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td style="border-radius:12px;background-color:#163F35;">
                    <a href="${tautanAman}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">
                      ${escapeHtml(teksTombol)}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px 0;font-size:12px;line-height:1.5;color:#5C6B64;">
                ${escapeHtml(catatanWaktu)}
              </p>
              <p style="margin:0 0 20px 0;font-size:12px;line-height:1.5;color:#5C6B64;word-break:break-all;">
                Jika tombol di atas tidak berfungsi, salin dan buka tautan berikut di peramban Anda:<br />
                <a href="${tautanAman}" style="color:#163F35;">${tautanAman}</a>
              </p>
              <hr style="border:none;border-top:1px solid #E8ECE9;margin:20px 0;" />
              <p style="margin:0;font-size:11px;line-height:1.5;color:#7A8A82;">
                Jika Anda tidak merasa melakukan permintaan ini di WarisMu, abaikan pesan email ini dengan aman.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

function klasifikasiGagalHttp(provider, status) {
  if (status === 401 || status === 403) {
    return {
      ok: false,
      provider,
      status,
      code: 'EMAIL_AUTH_ERROR',
      error: 'Autentikasi ke layanan pengiriman email gagal.',
    }
  }
  if (status === 429) {
    return {
      ok: false,
      provider,
      status,
      code: 'EMAIL_PROVIDER_RATE_LIMITED',
      error: 'Batas pengiriman layanan email sedang penuh. Silakan coba lagi beberapa saat lagi.',
    }
  }
  return {
    ok: false,
    provider,
    status,
    code: 'EMAIL_PROVIDER_HTTP_ERROR',
    error: 'Gagal mengirim email melalui layanan provider.',
  }
}

async function kirimViaBrevo({ apiKey, fromName, fromAddress, kepadaEmail, kepadaNama, subjek, html, teks }) {
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), timeoutEmailMs())
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: { name: fromName, email: fromAddress },
        to: [{ email: kepadaEmail, name: kepadaNama || kepadaEmail }],
        subject: subjek,
        htmlContent: html,
        textContent: teks,
      }),
      signal: kendali.signal,
    })

    if (!res.ok) {
      const hasil = klasifikasiGagalHttp('brevo', res.status)
      console.error('[Mailer Error]', { provider: 'brevo', code: hasil.code, status: res.status })
      return hasil
    }
    const data = await res.json().catch(() => ({}))
    return { ok: true, provider: 'brevo', messageId: data.messageId || null }
  } catch (err) {
    const adalahTimeout = err?.name === 'AbortError'
    const code = adalahTimeout ? 'EMAIL_PROVIDER_TIMEOUT' : 'EMAIL_PROVIDER_NETWORK_ERROR'
    console.error('[Mailer Exception]', {
      provider: 'brevo',
      code,
      reason: sanitasiPesanLog(err?.name || 'Error'),
    })
    return {
      ok: false,
      provider: 'brevo',
      code,
      error: adalahTimeout
        ? 'Waktu tunggu koneksi ke layanan email habis.'
        : 'Koneksi ke layanan email gagal.',
    }
  } finally {
    clearTimeout(batas)
  }
}

async function kirimViaResend({ apiKey, fromName, fromAddress, kepadaEmail, subjek, html, teks }) {
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), timeoutEmailMs())
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${fromName} <${fromAddress}>`,
        to: [kepadaEmail],
        subject: subjek,
        html,
        text: teks,
      }),
      signal: kendali.signal,
    })

    if (!res.ok) {
      const hasil = klasifikasiGagalHttp('resend', res.status)
      console.error('[Mailer Error]', { provider: 'resend', code: hasil.code, status: res.status })
      return hasil
    }
    const data = await res.json().catch(() => ({}))
    return { ok: true, provider: 'resend', messageId: data.id || null }
  } catch (err) {
    const adalahTimeout = err?.name === 'AbortError'
    const code = adalahTimeout ? 'EMAIL_PROVIDER_TIMEOUT' : 'EMAIL_PROVIDER_NETWORK_ERROR'
    console.error('[Mailer Exception]', {
      provider: 'resend',
      code,
      reason: sanitasiPesanLog(err?.name || 'Error'),
    })
    return {
      ok: false,
      provider: 'resend',
      code,
      error: adalahTimeout
        ? 'Waktu tunggu koneksi ke layanan email habis.'
        : 'Koneksi ke layanan email gagal.',
    }
  } finally {
    clearTimeout(batas)
  }
}

export async function kirimEmailTransaksional({ kepadaEmail, kepadaNama, subjek, html, teks }) {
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

  // Pembatasan ketat penerima di Vercel Preview saat menggunakan test sender `onboarding@resend.dev` (Fase 5D Opsi B):
  // HANYA izinkan pengiriman ke alamat akun Resend terdaftar (default: thopanrahman@gmail.com),
  // tolak pengiriman ke alamat sembarang SEBELUM memanggil API Resend.
  if (apakahPreviewVercel() && konfig.provider === 'resend' && apakahTestSenderResend(konfig.fromAddress)) {
    if (!apakahPenerimaDiizinkanPreview(kepadaEmail)) {
      console.error('[Mailer Recipient Blocked]', {
        provider: konfig.provider,
        code: 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW',
      })
      return {
        ok: false,
        provider: konfig.provider,
        code: 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW',
        error:
          'Pengiriman dari sender pengujian di lingkungan Preview dibatasi hanya ke alamat penguji terdaftar.',
      }
    }
  }

  // Eksekusi tepat 1 kali pada provider utama yang dipilih secara eksplisit:
  // TIDAK ada pergantian provider diam-diam & TIDAK ada retry otomatis (mencegah email ganda).
  if (konfig.provider === 'resend') {
    return kirimViaResend({
      apiKey: konfig.apiKey,
      fromName: konfig.fromName,
      fromAddress: konfig.fromAddress,
      kepadaEmail,
      subjek,
      html,
      teks,
    })
  }

  return kirimViaBrevo({
    apiKey: konfig.apiKey,
    fromName: konfig.fromName,
    fromAddress: konfig.fromAddress,
    kepadaEmail,
    kepadaNama,
    subjek,
    html,
    teks,
  })
}

export async function kirimEmailVerifikasi({ email, nama, token, req }) {
  const cekUrl = validasiUrlAplikasi(req)
  if (!cekUrl.ok) {
    console.error('[Mailer URL Error]', { purpose: 'email_verification', code: cekUrl.code })
    return { ok: false, code: cekUrl.code, error: cekUrl.error }
  }

  const base = cekUrl.baseUrl
  const jam = ttlVerifikasiJam()
  const tautan = `${base}/#/verifikasi-email?token=${encodeURIComponent(token)}`
  const subjek = 'Verifikasi Alamat Email Akun WarisMu Anda'
  const namaAman = escapeHtml(nama || 'Sahabat WarisMu')
  const html = bungkusTemplateHtml({
    judul: 'Verifikasi Email Akun WarisMu',
    sapaan: `Assalamualaikum <strong>${namaAman}</strong>,`,
    paragrafUtama:
      'Terima kasih telah mendaftar di WarisMu. Untuk mengaktifkan akun Anda dan menyimpan riwayat konsultasi faraid dengan aman, silakan verifikasi alamat email Anda melalui tombol di bawah ini:',
    teksTombol: 'Verifikasi Email Sekarang',
    tautan,
    catatanWaktu: `Tautan verifikasi ini berlaku selama ${jam} jam dan hanya dapat digunakan satu kali.`,
  })
  const teks = [
    `Assalamualaikum ${nama || 'Sahabat WarisMu'},`,
    '',
    `Silakan buka tautan berikut untuk memverifikasi email akun WarisMu Anda (berlaku ${jam} jam, hanya dapat digunakan satu kali):`,
    tautan,
    '',
    'Jika Anda tidak merasa mendaftar di WarisMu, abaikan pesan email ini.',
  ].join('\n')

  return kirimEmailTransaksional({
    kepadaEmail: email,
    kepadaNama: nama,
    subjek,
    html,
    teks,
  })
}

export async function kirimEmailResetPassword({ email, nama, token, req }) {
  const cekUrl = validasiUrlAplikasi(req)
  if (!cekUrl.ok) {
    console.error('[Mailer URL Error]', { purpose: 'password_reset', code: cekUrl.code })
    return { ok: false, code: cekUrl.code, error: cekUrl.error }
  }

  const base = cekUrl.baseUrl
  const menit = ttlResetMenit()
  const tautan = `${base}/#/reset-password?token=${encodeURIComponent(token)}`
  const subjek = 'Permintaan Pengaturan Ulang Password WarisMu'
  const namaAman = escapeHtml(nama || 'Sahabat WarisMu')
  const html = bungkusTemplateHtml({
    judul: 'Atur Ulang Password WarisMu',
    sapaan: `Assalamualaikum <strong>${namaAman}</strong>,`,
    paragrafUtama:
      'Kami menerima permintaan untuk mengatur ulang password akun WarisMu Anda. Klik tombol di bawah ini untuk membuat password baru:',
    teksTombol: 'Atur Ulang Password',
    tautan,
    catatanWaktu: `Demi keamanan akun Anda, tautan ini hanya berlaku selama ${menit} menit dan hanya dapat digunakan satu kali.`,
  })
  const teks = [
    `Assalamualaikum ${nama || 'Sahabat WarisMu'},`,
    '',
    `Buka tautan berikut untuk mengatur ulang password akun WarisMu Anda (berlaku ${menit} menit, hanya dapat digunakan satu kali):`,
    tautan,
    '',
    'Jika Anda tidak meminta pengaturan ulang password, abaikan pesan ini.',
  ].join('\n')

  return kirimEmailTransaksional({
    kepadaEmail: email,
    kepadaNama: nama,
    subjek,
    html,
    teks,
  })
}

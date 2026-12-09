// Adapter pengiriman email transaksional WarisMu (Verifikasi Email & Reset Password).
// Menggunakan fetch murni (0 dependensi npm tambahan):
//   - Provider utama : Brevo HTTP API (https://api.brevo.com/v3/smtp/email)
//   - Provider kedua : Resend HTTP API (https://api.resend.com/emails)
//
// KEBIJAKAN KEAMANAN:
//   - TIDAK ada Console Fallback / dummy success: jika API key email tidak tersedia
//     atau provider gagal, fungsi selalu mengembalikan { ok: false, code, error }.
//   - TIDAK pernah mencatat raw token, tautan reset/verifikasi, atau API key ke log.
//   - Memaksa skema HTTPS untuk domain non-localhost pada lingkungan production.

const TIMEOUT_EMAIL_MS = 8_000

function escapeHtml(teks) {
  return String(teks ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function apakahLokalHost(host) {
  const bersih = String(host || '').trim().toLowerCase()
  return (
    bersih.startsWith('localhost') ||
    bersih.startsWith('127.0.0.1') ||
    bersih.startsWith('[::1]')
  )
}

function apakahProduksi() {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)
}

export function ttlResetMenit() {
  const n = Number(process.env.PASSWORD_RESET_TTL_MINUTES)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30
}

export function ttlVerifikasiJam() {
  const n = Number(process.env.EMAIL_VERIFY_TTL_HOURS)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 24
}

export function apakahProviderEmailSiap() {
  const brevo = String(process.env.BREVO_API_KEY || '').trim()
  const resend = String(process.env.RESEND_API_KEY || '').trim()
  return Boolean(brevo || resend)
}

export function urlDasarAplikasi(req) {
  const dariEnv = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '')
  if (dariEnv) {
    try {
      const parsed = new URL(dariEnv)
      if (apakahProduksi() && parsed.protocol === 'http:' && !apakahLokalHost(parsed.host)) {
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
  if (apakahProduksi() && !apakahLokalHost(host)) {
    proto = 'https'
  }
  return `${proto}://${host}`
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

async function kirimViaBrevo({ kepadaEmail, kepadaNama, subjek, html, teks }) {
  const kunci = String(process.env.BREVO_API_KEY || '').trim()
  if (!kunci) return { ok: false, code: 'NO_BREVO_KEY', error: 'BREVO_API_KEY belum diisi' }

  const pengirimNama = process.env.EMAIL_FROM_NAME || 'WarisMu'
  const pengirimEmail = process.env.EMAIL_FROM_ADDRESS || 'warismu@gmail.com'

  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), TIMEOUT_EMAIL_MS)
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': kunci,
      },
      body: JSON.stringify({
        sender: { name: pengirimNama, email: pengirimEmail },
        to: [{ email: kepadaEmail, name: kepadaNama || kepadaEmail }],
        subject: subjek,
        htmlContent: html,
        textContent: teks,
      }),
      signal: kendali.signal,
    })

    if (!res.ok) {
      const badan = await res.text()
      console.error('[Mailer Brevo Error]', res.status, badan.slice(0, 200))
      return { ok: false, code: 'BREVO_HTTP_ERROR', status: res.status, error: 'Gagal mengirim email via Brevo.' }
    }
    const data = await res.json().catch(() => ({}))
    return { ok: true, provider: 'brevo', messageId: data.messageId || null }
  } catch (err) {
    console.error('[Mailer Brevo Exception]', err?.name || 'Error', err?.message || '')
    return { ok: false, code: 'BREVO_NETWORK_ERROR', error: 'Koneksi ke layanan email Brevo gagal.' }
  } finally {
    clearTimeout(batas)
  }
}

async function kirimViaResend({ kepadaEmail, subjek, html, teks }) {
  const kunci = String(process.env.RESEND_API_KEY || '').trim()
  if (!kunci) return { ok: false, code: 'NO_RESEND_KEY', error: 'RESEND_API_KEY belum diisi' }

  const pengirimNama = process.env.EMAIL_FROM_NAME || 'WarisMu'
  const pengirimEmail = process.env.EMAIL_FROM_ADDRESS || 'onboarding@resend.dev'

  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), TIMEOUT_EMAIL_MS)
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kunci}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${pengirimNama} <${pengirimEmail}>`,
        to: [kepadaEmail],
        subject: subjek,
        html,
        text: teks,
      }),
      signal: kendali.signal,
    })

    if (!res.ok) {
      const badan = await res.text()
      console.error('[Mailer Resend Error]', res.status, badan.slice(0, 200))
      return { ok: false, code: 'RESEND_HTTP_ERROR', status: res.status, error: 'Gagal mengirim email via Resend.' }
    }
    const data = await res.json().catch(() => ({}))
    return { ok: true, provider: 'resend', messageId: data.id || null }
  } catch (err) {
    console.error('[Mailer Resend Exception]', err?.name || 'Error', err?.message || '')
    return { ok: false, code: 'RESEND_NETWORK_ERROR', error: 'Koneksi ke layanan email Resend gagal.' }
  } finally {
    clearTimeout(batas)
  }
}

export async function kirimEmailTransaksional({ kepadaEmail, kepadaNama, subjek, html, teks }) {
  const pilihan = String(process.env.EMAIL_PROVIDER || 'brevo').trim().toLowerCase()
  const adaBrevo = Boolean(String(process.env.BREVO_API_KEY || '').trim())
  const adaResend = Boolean(String(process.env.RESEND_API_KEY || '').trim())

  if (!adaBrevo && !adaResend) {
    console.error('[Mailer] Pengiriman dibatalkan: BREVO_API_KEY dan RESEND_API_KEY belum dikonfigurasi.')
    return {
      ok: false,
      code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      error: 'Layanan pengiriman email belum dikonfigurasi pada server.',
    }
  }

  // Susun urutan provider nyata yang terkonfigurasi (utama dulu, lalu cadangan nyata bila ada)
  const urutan = []
  if (pilihan === 'resend') {
    if (adaResend) urutan.push('resend')
    if (adaBrevo) urutan.push('brevo')
  } else {
    if (adaBrevo) urutan.push('brevo')
    if (adaResend) urutan.push('resend')
  }

  let terakhirGagal = {
    ok: false,
    code: 'EMAIL_SEND_FAILED',
    error: 'Gagal mengirim email melalui layanan provider.',
  }

  for (const provider of urutan) {
    const hasil =
      provider === 'brevo'
        ? await kirimViaBrevo({ kepadaEmail, kepadaNama, subjek, html, teks })
        : await kirimViaResend({ kepadaEmail, subjek, html, teks })

    if (hasil.ok) return hasil
    terakhirGagal = hasil
  }

  return terakhirGagal
}

export async function kirimEmailVerifikasi({ email, nama, token, req }) {
  const base = urlDasarAplikasi(req)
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
    `Silakan klik tautan berikut untuk memverifikasi email akun WarisMu Anda (berlaku ${jam} jam):`,
    tautan,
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
  const base = urlDasarAplikasi(req)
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
    `Buka tautan berikut untuk mengatur ulang password akun WarisMu Anda (berlaku ${menit} menit):`,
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

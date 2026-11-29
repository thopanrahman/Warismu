// Adapter pengiriman email transaksional WarisMu (Verifikasi Email & Reset Password).
// Menggunakan fetch murni (0 dependensi npm tambahan):
//   - Provider utama: Brevo HTTP API (https://api.brevo.com/v3/smtp/email) — tidak butuh domain kustom.
//   - Provider cadangan: Resend HTTP API (https://api.resend.com/emails)
//   - Fallback pengembangan: Console logger saat kunci API email belum diisi di lokal.

const TIMEOUT_EMAIL_MS = 8_000

export function urlDasarAplikasi(req) {
  const dariEnv = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '')
  if (dariEnv) return dariEnv
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'localhost:5173'
  const proto =
    req?.headers?.['x-forwarded-proto'] ||
    (String(host).startsWith('localhost') || String(host).startsWith('127.0.0.1') ? 'http' : 'https')
  return `${proto}://${host}`
}

function bungkusTemplateHtml({ judul, sapaan, paragrafUtama, teksTombol, tautan, catatanWaktu }) {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${judul}</title>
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
                ${judul}
              </h1>
              <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#37423D;">
                ${sapaan}
              </p>
              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#37423D;">
                ${paragrafUtama}
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td style="border-radius:12px;background-color:#163F35;">
                    <a href="${tautan}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">
                      ${teksTombol}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px 0;font-size:12px;line-height:1.5;color:#5C6B64;">
                ${catatanWaktu}
              </p>
              <p style="margin:0 0 20px 0;font-size:12px;line-height:1.5;color:#5C6B64;word-break:break-all;">
                Jika tombol di atas tidak berfungsi, salin dan buka tautan berikut di peramban Anda:<br />
                <a href="${tautan}" style="color:#163F35;">${tautan}</a>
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

  const pengirimNama = process.env.EMAIL_FROM_NAME || 'WarisMu — Asisten Waris Islam'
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
      console.error('[Mailer Brevo Error]', res.status, badan.slice(0, 250))
      return { ok: false, code: 'BREVO_HTTP_ERROR', status: res.status, error: badan.slice(0, 200) }
    }
    return { ok: true, provider: 'brevo' }
  } catch (err) {
    console.error('[Mailer Brevo Exception]', err?.message || err)
    return { ok: false, code: 'BREVO_NETWORK_ERROR', error: String(err?.message || err) }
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
      console.error('[Mailer Resend Error]', res.status, badan.slice(0, 250))
      return { ok: false, code: 'RESEND_HTTP_ERROR', status: res.status, error: badan.slice(0, 200) }
    }
    return { ok: true, provider: 'resend' }
  } catch (err) {
    return { ok: false, code: 'RESEND_NETWORK_ERROR', error: String(err?.message || err) }
  } finally {
    clearTimeout(batas)
  }
}

export async function kirimEmailTransaksional({ kepadaEmail, kepadaNama, subjek, html, teks, tautanDebug }) {
  const pilihan = String(process.env.EMAIL_PROVIDER || 'brevo').trim().toLowerCase()

  if (pilihan === 'brevo' && process.env.BREVO_API_KEY) {
    return kirimViaBrevo({ kepadaEmail, kepadaNama, subjek, html, teks })
  }

  if (pilihan === 'resend' && process.env.RESEND_API_KEY) {
    return kirimViaResend({ kepadaEmail, subjek, html, teks })
  }

  // Fallback ke provider lain bila salah satu key tersedia
  if (process.env.BREVO_API_KEY) {
    return kirimViaBrevo({ kepadaEmail, kepadaNama, subjek, html, teks })
  }
  if (process.env.RESEND_API_KEY) {
    return kirimViaResend({ kepadaEmail, subjek, html, teks })
  }

  // Fallback Console untuk development lokal bila BREVO_API_KEY belum diset
  console.log('\n====================================================================')
  console.log('[WarisMu Mailer — MODE LOKAL / CONSOLE FALLBACK]')
  console.log(`Kepada  : ${kepadaNama ? `${kepadaNama} <${kepadaEmail}>` : kepadaEmail}`)
  console.log(`Subjek  : ${subjek}`)
  if (tautanDebug) console.log(`Tautan  : ${tautanDebug}`)
  console.log('====================================================================\n')
  return { ok: true, provider: 'console', simulated: true }
}

export async function kirimEmailVerifikasi({ email, nama, token, req }) {
  const base = urlDasarAplikasi(req)
  const tautan = `${base}/#/verifikasi-email?token=${encodeURIComponent(token)}`
  const subjek = 'Verifikasi Alamat Email Akun WarisMu Anda'
  const html = bungkusTemplateHtml({
    judul: 'Verifikasi Email Akun WarisMu',
    sapaan: `Assalamualaikum <strong>${nama || 'Sahabat WarisMu'}</strong>,`,
    paragrafUtama:
      'Terima kasih telah mendaftar di WarisMu. Untuk mengaktifkan akun Anda dan menyimpan riwayat konsultasi faraid dengan aman, silakan verifikasi alamat email Anda melalui tombol di bawah ini:',
    teksTombol: 'Verifikasi Email Sekarang',
    tautan,
    catatanWaktu: 'Tautan verifikasi ini berlaku selama 24 jam dan hanya dapat digunakan satu kali.',
  })
  const teks = [
    `Assalamualaikum ${nama || 'Sahabat WarisMu'},`,
    '',
    'Silakan klik tautan berikut untuk memverifikasi email akun WarisMu Anda (berlaku 24 jam):',
    tautan,
  ].join('\n')

  return kirimEmailTransaksional({
    kepadaEmail: email,
    kepadaNama: nama,
    subjek,
    html,
    teks,
    tautanDebug: tautan,
  })
}

export async function kirimEmailResetPassword({ email, nama, token, req }) {
  const base = urlDasarAplikasi(req)
  const tautan = `${base}/#/reset-password?token=${encodeURIComponent(token)}`
  const subjek = 'Permintaan Pengaturan Ulang Password WarisMu'
  const html = bungkusTemplateHtml({
    judul: 'Atur Ulang Password WarisMu',
    sapaan: `Assalamualaikum <strong>${nama || 'Sahabat WarisMu'}</strong>,`,
    paragrafUtama:
      'Kami menerima permintaan untuk mengatur ulang password akun WarisMu Anda. Klik tombol di bawah ini untuk membuat password baru:',
    teksTombol: 'Atur Ulang Password',
    tautan,
    catatanWaktu:
      'Demi keamanan akun Anda, tautan ini hanya berlaku selama 45 menit dan hanya dapat digunakan satu kali.',
  })
  const teks = [
    `Assalamualaikum ${nama || 'Sahabat WarisMu'},`,
    '',
    'Buka tautan berikut untuk mengatur ulang password akun WarisMu Anda (berlaku 45 menit):',
    tautan,
  ].join('\n')

  return kirimEmailTransaksional({
    kepadaEmail: email,
    kepadaNama: nama,
    subjek,
    html,
    teks,
    tautanDebug: tautan,
  })
}

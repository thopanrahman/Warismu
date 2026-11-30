// ============================================================================
// SKRIP UJI INTEGRASI EMAIL NYATA (MANUAL — TERPISAH DARI `npm test`)
// ----------------------------------------------------------------------------
// Cara menjalankan setelah BREVO_API_KEY atau RESEND_API_KEY diisi di .env.local:
//   node tests/integration/email-real.integration.mjs alamat-penerima@email.com
//
// Catatan:
//   - Skrip ini benar-benar mengirim 1 email uji reset password ke alamat tujuan.
//   - Tidak pernah mengembalikan sukses palsu apabila kredensial belum dikonfigurasi.
//   - Tidak mencetak token atau API key ke terminal.
// ============================================================================
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { apakahProviderEmailSiap, kirimEmailResetPassword } from '../../api/lib/mailer.js'

function muatEnvLokal() {
  const berkas = path.resolve(process.cwd(), '.env.local')
  if (!fs.existsSync(berkas)) return
  const isi = fs.readFileSync(berkas, 'utf8')
  for (const baris of isi.split(/\r?\n/)) {
    const bersih = baris.trim()
    if (!bersih || bersih.startsWith('#')) continue
    const idx = bersih.indexOf('=')
    if (idx === -1) continue
    const kunci = bersih.slice(0, idx).trim()
    const nilai = bersih.slice(idx + 1).trim()
    if (kunci && !process.env[kunci]) process.env[kunci] = nilai
  }
}

muatEnvLokal()

const emailTujuan = String(process.argv[2] || '').trim()
if (!emailTujuan || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTujuan)) {
  console.error('Penggunaan: node tests/integration/email-real.integration.mjs <email-tujuan-valid>')
  process.exit(1)
}

if (!apakahProviderEmailSiap()) {
  console.error(
    '[BLOCKED] BREVO_API_KEY dan RESEND_API_KEY belum terisi di .env.local / environment. Isi salah satunya terlebih dahulu.',
  )
  process.exit(2)
}

const tokenUji = crypto.randomBytes(32).toString('hex')
console.log(`Mengirim email uji reset password ke ${emailTujuan} melalui provider nyata...`)

const hasil = await kirimEmailResetPassword({
  email: emailTujuan,
  nama: 'Pengguna Uji WarisMu',
  token: tokenUji,
})

if (!hasil.ok) {
  console.error('[FAIL] Pengiriman email nyata gagal:', { code: hasil.code, status: hasil.status || null })
  process.exit(1)
}

console.log('[PASS] Email reset password nyata diterima provider:', {
  provider: hasil.provider,
  messageId: hasil.messageId || '(tidak dikembalikan provider)',
})

// ============================================================================
// SKRIP UJI INTEGRASI EMAIL NYATA — GOOGLE APPS SCRIPT (warisanmu12@gmail.com)
// ----------------------------------------------------------------------------
// Cara menjalankan setelah Web App dideploy menggunakan akun warisanmu12@gmail.com
// serta GOOGLE_APPS_SCRIPT_URL & GOOGLE_APPS_SCRIPT_SECRET diisi di .env.local:
//
//   1. Uji lengkap (verifikasi 2 email + reset 2 email + formulir kontak):
//      node tests/integration/email-real.integration.mjs email1@gmail.com email2@domainlain.com --jenis=all
//
//   2. Uji per jenis:
//      node tests/integration/email-real.integration.mjs email1@gmail.com email2@domainlain.com --jenis=verify
//      node tests/integration/email-real.integration.mjs email1@gmail.com email2@domainlain.com --jenis=reset
//      node tests/integration/email-real.integration.mjs --jenis=contact
//
// Catatan Keamanan:
//   - Memverifikasi bahwa senderEmail yang dilaporkan Apps Script adalah warisanmu12@gmail.com.
//   - Tidak pernah mengembalikan sukses palsu apabila konfigurasi belum valid.
//   - Tidak pernah mencetak secret, token mentah, deployment ID, atau tautan rahasia ke terminal.
// ============================================================================
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  alamatEmailKontakTujuan,
  alamatEmailPengirimResmi,
  kirimEmailKontak,
  kirimEmailResetPassword,
  kirimEmailVerifikasi,
  validasiKonfigurasiEmail,
} from '../../lib/mailer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function muatEnvLokal() {
  const kandidat = [
    path.resolve(__dirname, '../../.env.local'),
    path.resolve(process.cwd(), '.env.local'),
  ]
  const berkas = kandidat.find((p) => fs.existsSync(p))
  if (!berkas) return

  const envShell = new Set(Object.keys(process.env))
  const isi = fs.readFileSync(berkas, 'utf8')
  for (const baris of isi.split(/\r?\n/)) {
    const bersih = baris.trim()
    if (!bersih || bersih.startsWith('#')) continue
    const idx = bersih.indexOf('=')
    if (idx === -1) continue
    const kunci = bersih.slice(0, idx).trim()
    const nilai = bersih.slice(idx + 1).trim()
    if (kunci && !envShell.has(kunci)) process.env[kunci] = nilai
  }
}

muatEnvLokal()

const argumen = process.argv.slice(2)
const daftarEmail = argumen.filter((a) => !a.startsWith('--')).map((e) => e.trim())
const argJenis = argumen.find((a) => a.startsWith('--jenis='))
const jenis = argJenis ? argJenis.split('=')[1].trim().toLowerCase() : 'verify'

const jenisValid = new Set(['verify', 'reset', 'contact', 'all'])
if (!jenisValid.has(jenis)) {
  console.error('Parameter --jenis harus bernilai "verify", "reset", "contact", atau "all".')
  process.exit(1)
}
if (jenis !== 'contact' && (!daftarEmail.length || daftarEmail.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))) {
  console.error(
    'Penggunaan: node tests/integration/email-real.integration.mjs <email1> [email2 ...] [--jenis=verify|reset|contact|all]',
  )
  process.exit(1)
}

const cek = validasiKonfigurasiEmail({})
if (!cek.ok) {
  console.error('[BLOCKED] Konfigurasi Google Apps Script belum siap untuk pengujian nyata:', {
    provider: cek.provider || null,
    code: cek.code,
    error: cek.error,
  })
  process.exit(2)
}

const pengirimResmi = alamatEmailPengirimResmi()
let adaGagal = false

async function laporkanHasil(label, domainTujuan, hasil) {
  if (!hasil.ok) {
    adaGagal = true
    console.error(`[FAIL] ${label}:`, {
      domainTujuan,
      provider: hasil.provider || cek.provider,
      code: hasil.code,
      status: hasil.status || null,
    })
    return
  }
  console.log(`[PASS] ${label}:`, {
    domainTujuan,
    provider: hasil.provider,
    senderEmail: hasil.senderEmail || '(tidak dilaporkan)',
    senderMatchesOfficial: hasil.senderEmail === pengirimResmi,
    messageId: hasil.messageId || '(tidak dikembalikan)',
    remainingQuota: hasil.remainingQuota ?? '(tidak dilaporkan)',
  })
}

const urutanJenis = jenis === 'all' ? ['verify', 'reset', 'contact'] : [jenis]

for (const tahap of urutanJenis) {
  if (tahap === 'contact') {
    const tujuanKontak = alamatEmailKontakTujuan()
    console.log(`Mengirim email uji (contact) ke ${tujuanKontak} via provider="${cek.provider}"...`)
    const hasil = await kirimEmailKontak({
      namaPengirim: 'Penguji Formulir Kontak WarisMu',
      emailPengirim: daftarEmail[0] || pengirimResmi,
      topik: 'Uji Integrasi Formulir Kontak WarisMu',
      pesan: 'Ini adalah pesan pengujian otomatis untuk memverifikasi pengiriman formulir kontak melalui akun resmi warisanmu12@gmail.com.',
    })
    await laporkanHasil('contact', tujuanKontak.split('@')[1] || 'unknown', hasil)
    continue
  }

  for (const emailTujuan of daftarEmail) {
    const tokenUji = crypto.randomBytes(32).toString('hex')
    const domainTujuan = emailTujuan.split('@')[1] || '(tidak diketahui)'
    console.log(`Mengirim email uji (${tahap}) ke domain "${domainTujuan}" via provider="${cek.provider}"...`)

    const hasil =
      tahap === 'verify'
        ? await kirimEmailVerifikasi({
            email: emailTujuan,
            nama: 'Pengguna Uji WarisMu',
            token: tokenUji,
            req: {},
          })
        : await kirimEmailResetPassword({
            email: emailTujuan,
            nama: 'Pengguna Uji WarisMu',
            token: tokenUji,
            req: {},
          })

    await laporkanHasil(tahap, domainTujuan, hasil)
  }
}

console.log(
  `\nCatatan Verifikasi Header: Buka email yang masuk di kotak masuk penerima lalu periksa header "From" (Detail Pengirim / Show original) untuk memastikan pengirim aktual adalah "${pengirimResmi}".`,
)

if (adaGagal) process.exit(1)

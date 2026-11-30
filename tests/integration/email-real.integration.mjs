// ============================================================================
// SKRIP UJI INTEGRASI EMAIL NYATA (MANUAL — TERPISAH DARI `npm test`)
// ----------------------------------------------------------------------------
// Cara menjalankan setelah kredensial provider diisi di .env.local:
//   node tests/integration/email-real.integration.mjs alamat-penerima@email.com
//   node tests/integration/email-real.integration.mjs alamat-penerima@email.com --jenis=verify
//   node tests/integration/email-real.integration.mjs alamat-penerima@email.com --jenis=reset
//
// Catatan Keamanan:
//   - Skrip ini mengirim 1 email uji nyata melalui provider terpilih (EMAIL_PROVIDER).
//   - Tidak pernah mengembalikan sukses palsu apabila konfigurasi belum valid.
//   - Tidak pernah mencetak API key, token mentah, atau tautan rahasia ke terminal.
// ============================================================================
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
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

  // Variabel yang sudah diset eksplisit di shell tidak ditimpa;
  // namun jika ada kunci duplikat di dalam .env.local, baris terakhir yang berlaku.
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
const emailTujuan = String(argumen.find((a) => !a.startsWith('--')) || '').trim()
const argJenis = argumen.find((a) => a.startsWith('--jenis='))
const jenis = argJenis ? argJenis.split('=')[1].trim().toLowerCase() : 'reset'

if (!emailTujuan || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTujuan)) {
  console.error(
    'Penggunaan: node tests/integration/email-real.integration.mjs <email-tujuan-valid> [--jenis=verify|reset]',
  )
  process.exit(1)
}
if (jenis !== 'verify' && jenis !== 'reset') {
  console.error('Parameter --jenis harus bernilai "verify" atau "reset".')
  process.exit(1)
}

const cek = validasiKonfigurasiEmail({})
if (!cek.ok) {
  console.error('[BLOCKED] Konfigurasi email belum siap untuk pengujian nyata:', {
    provider: cek.provider || null,
    code: cek.code,
    error: cek.error,
  })
  process.exit(2)
}

const tokenUji = crypto.randomBytes(32).toString('hex')
const domainPengirim = cek.fromAddress.split('@')[1] || '(tidak diketahui)'
console.log(
  `Mengirim email uji (${jenis}) ke ${emailTujuan} via provider="${cek.provider}" (sender domain: ${domainPengirim})...`,
)

const hasil =
  jenis === 'verify'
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

if (!hasil.ok) {
  console.error('[FAIL] Pengiriman email nyata gagal:', {
    provider: hasil.provider || cek.provider,
    code: hasil.code,
    status: hasil.status || null,
  })
  process.exit(1)
}

console.log('[PASS] Email transaksional nyata diterima provider:', {
  jenis,
  provider: hasil.provider,
  messageId: hasil.messageId || '(tidak dikembalikan provider)',
})

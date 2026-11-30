// ============================================================================
// SUITE PENGUJIAN FASE 5B — PENYELESAIAN BLOCKER PERSIAPAN STAGING WARISMU
// ----------------------------------------------------------------------------
// Memastikan blocker struktur Vercel, .gitignore, .env.example, & keamanan email
// tidak mengalami regresi:
//   S5B-01: Hanya endpoint API valid (6 <= 12 Hobby limit) di api/, semua helper di lib/,
//           seluruh 6 endpoint ekspor default function valid & import helper berfungsi.
//   S5B-02: .gitignore melindungi .env/.env.staging/.env.production/.vercel (kecuali .env.example)
//           dan .env.example mendokumentasikan semua variabel wajib tanpa rahasia aktif.
//   S5B-03: Proteksi produksi email tetap ketat (onboarding@resend.dev & localhost diblokir di Vercel/prod)
//           sementara opsi staging aman (Resend domain terverifikasi & Brevo Verified Sender) valid.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { validasiKonfigurasiEmail } from '../lib/mailer.js'

const AKAR = process.cwd()

function kumpulkanFileJs(dir, relatif = '') {
  const hasil = []
  for (const entri of fs.readdirSync(dir, { withFileTypes: true })) {
    const nama = entri.name
    const subRel = relatif ? `${relatif}/${nama}` : nama
    const penuh = path.join(dir, nama)
    if (entri.isDirectory()) {
      hasil.push(...kumpulkanFileJs(penuh, subRel))
    } else if (entri.isFile() && nama.endsWith('.js')) {
      hasil.push(subRel)
    }
  }
  return hasil.sort()
}

function denganEnvSementara(patch, fn) {
  const backup = { ...process.env }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const k of Object.keys(process.env)) {
        if (!(k in backup)) delete process.env[k]
      }
      Object.assign(process.env, backup)
    })
}

// ============================================================================
// S5B-01: Deteksi Serverless Function Vercel & Relokasi Helper ke lib/
// ============================================================================
test('S5B-01: Folder api/ hanya berisi 6 endpoint Serverless Function valid (<= 12 Hobby limit) & semua helper ada di lib/', async () => {
  const dirApi = path.join(AKAR, 'api')
  const dirLib = path.join(AKAR, 'lib')

  // 1. Folder api/lib tidak boleh ada lagi (mencegah helper terdeteksi sebagai endpoint publik)
  assert.equal(fs.existsSync(path.join(dirApi, 'lib')), false, 'Folder api/lib/ tidak boleh ada di dalam api/')

  // 2. Seluruh 9 helper wajib berada di root lib/
  const helperDiharapkan = [
    'auth.js',
    'cookies.js',
    'db.js',
    'devProxy.js',
    'faraidh.js',
    'faraidhLokal.js',
    'llmRouter.js',
    'mailer.js',
    'rateLimit.js',
  ]
  const helperAktual = kumpulkanFileJs(dirLib)
  assert.deepEqual(helperAktual, helperDiharapkan)

  // 3. File .js di dalam api/ yang terdeteksi Vercel (tidak diawali '_' atau '.') tepat 6 endpoint (<= 12)
  const semuaApiJs = kumpulkanFileJs(dirApi)
  const fungsiVercel = semuaApiJs.filter(
    (rel) => !rel.split('/').some((seg) => seg.startsWith('_') || seg.startsWith('.')),
  )
  assert.ok(fungsiVercel.length <= 12, `Jumlah Serverless Function (${fungsiVercel.length}) melebihi batas Hobby Plan 12`)
  assert.deepEqual(fungsiVercel, [
    'auth/[action].js',
    'auth/login.js',
    'auth/register.js',
    'chat.js',
    'laporan.js',
    'riwayat.js',
  ])

  // 4. Semua 6 endpoint dapat diimpor bersih (import ../lib/* valid) & mengekspor default function handler
  for (const rel of fungsiVercel) {
    const mod = await import(pathToFileURL(path.join(dirApi, rel)).href)
    assert.equal(
      typeof mod.default,
      'function',
      `Endpoint api/${rel} wajib mengekspor default function handler`,
    )
  }

  // 5. vercel.json tetap merujuk api/chat.js yang eksis & rewrite tidak menimpa /api/
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(AKAR, 'vercel.json'), 'utf8'))
  assert.ok(vercelCfg.functions?.['api/chat.js'], 'vercel.json tetap mengonfigurasi api/chat.js')
  assert.ok(fs.existsSync(path.join(dirApi, 'chat.js')))
})

// ============================================================================
// S5B-02: .gitignore & .env.example Aman Tanpa Rahasia Aktif
// ============================================================================
test('S5B-02: .gitignore mengabaikan .env/.env.staging/.env.production/.vercel (kecuali .env.example) & .env.example lengkap', () => {
  const gitignore = fs.readFileSync(path.join(AKAR, '.gitignore'), 'utf8')
  const barisIgnore = gitignore.split(/\r?\n/).map((b) => b.trim())

  assert.ok(barisIgnore.includes('.env'), '.gitignore wajib mengabaikan .env')
  assert.ok(barisIgnore.includes('.env.*'), '.gitignore wajib mengabaikan .env.* (termasuk .env.staging & .env.production)')
  assert.ok(barisIgnore.includes('!.env.example'), '.gitignore tidak boleh mengabaikan .env.example')
  assert.ok(barisIgnore.includes('.vercel'), '.gitignore wajib mengabaikan .vercel')
  assert.ok(
    barisIgnore.indexOf('!.env.example') > barisIgnore.indexOf('.env.*'),
    '!.env.example wajib muncul setelah .env.*',
  )

  const envExample = fs.readFileSync(path.join(AKAR, '.env.example'), 'utf8')
  const kunciWajib = [
    'TRUST_PROXY',
    'COOKIE_SAMESITE',
    'JWT_SECRET',
    'JWT_ACCESS_EXPIRES_IN',
    'REFRESH_TOKEN_TTL_DAYS',
    'DATABASE_URL',
    'APP_BASE_URL',
    'EMAIL_PROVIDER',
    'EMAIL_FROM_NAME',
    'EMAIL_FROM_ADDRESS',
    'RESEND_API_KEY',
  ]
  for (const kunci of kunciWajib) {
    assert.match(envExample, new RegExp(`^${kunci}=`, 'm'), `.env.example wajib mendokumentasikan ${kunci}`)
  }

  // Pastikan tidak ada pola API key aktif nyata di .env.example
  assert.equal(/\bre_[A-Za-z0-9]{15,}\b/.test(envExample), false, '.env.example tidak boleh berisi RESEND_API_KEY nyata')
  assert.equal(/\bxkeysib-[A-Za-z0-9]{10,}\b/.test(envExample), false, '.env.example tidak boleh berisi BREVO_API_KEY nyata')
  assert.equal(/AIzaSy[A-Za-z0-9_-]{20,}/.test(envExample), false, '.env.example tidak boleh berisi GEMINI_API_KEY nyata')
})

// ============================================================================
// S5B-03: Strategi Email Staging Aman Tanpa Melonggarkan Guard Produksi
// ============================================================================
test('S5B-03: Vercel/Production tetap memblokir onboarding@resend.dev; Resend domain & Brevo Verified Sender valid di Vercel Staging', async () => {
  // 1. Guard produksi tetap utuh: onboarding@resend.dev wajib DITOLAK saat VERCEL=1
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu-staging.vercel.app',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_dummy_staging_key',
      EMAIL_FROM_NAME: 'WarisMu Staging',
      EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
    },
    () => {
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, false)
      assert.equal(hasil.code, 'INVALID_EMAIL_SENDER_PRODUCTION')
    },
  )

  // 2. Opsi Staging A (Ekonomis Rp 0): Brevo dengan Verified Single Sender valid di Vercel Staging
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu-staging.vercel.app',
      EMAIL_PROVIDER: 'brevo',
      BREVO_API_KEY: 'xkeysib-dummy-staging',
      EMAIL_FROM_NAME: 'WarisMu Staging',
      EMAIL_FROM_ADDRESS: 'pengirim.terverifikasi@gmail.com',
    },
    () => {
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, true)
      assert.equal(hasil.provider, 'brevo')
      assert.equal(hasil.baseUrl, 'https://warismu-staging.vercel.app')
    },
  )

  // 3. Opsi Staging B (Parity Penuh): Resend dengan subdomain terverifikasi DNS valid di Vercel Staging
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu-staging.vercel.app',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_dummy_staging_key',
      EMAIL_FROM_NAME: 'WarisMu Staging',
      EMAIL_FROM_ADDRESS: 'noreply@staging.warismu.id',
    },
    () => {
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, true)
      assert.equal(hasil.provider, 'resend')
      assert.equal(hasil.fromAddress, 'noreply@staging.warismu.id')
    },
  )
})

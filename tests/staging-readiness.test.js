// ============================================================================
// SUITE PENGUJIAN FASE 5B — KESIAPAN STAGING & KEAMANAN EMAIL GOOGLE APPS SCRIPT
// ----------------------------------------------------------------------------
//   S5B-01: Hanya endpoint API valid (7 <= 12 Hobby limit) di api/, semua helper di lib/,
//           seluruh endpoint ekspor default function valid & import helper berfungsi.
//   S5B-02: .gitignore melindungi .env/.env.staging/.env.production/.vercel (kecuali .env.example)
//           dan .env.example mendokumentasikan semua variabel wajib tanpa rahasia aktif.
//   S5B-03: Guard Production & Preview untuk Google Apps Script (HTTPS wajib, host script.google.com,
//           akhiran /exec, secret >= 32 karakter, tanpa ketergantungan Resend).
//   S5D-01: Preview & Production mengizinkan pengiriman email ke SEMUA alamat pengguna valid
//           (bukan lagi terbatas hanya ke Gmail pemilik aplikasi).
//   S5D-02: Isolasi ketat Production vs Preview vs Local (fail-safe VERCEL_ENV & local dev).
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  validasiKonfigurasiEmail,
  kirimEmailVerifikasi,
  kirimEmailResetPassword,
  apakahProduksi,
  apakahPreviewVercel,
} from '../lib/mailer.js'

const AKAR = process.cwd()
const GAS_URL_RESMI = 'https://script.google.com/macros/s/AKfycbStagingWarisMu123456/exec'
const GAS_SECRET_KUAT = 'rahasia-staging-warismu-minimal-32-karakter-aman-2026'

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
test('S5B-01: Folder api/ hanya berisi 8 endpoint Serverless Function valid (<= 12 Hobby limit) & semua helper ada di lib/', async () => {
  const dirApi = path.join(AKAR, 'api')
  const dirLib = path.join(AKAR, 'lib')

  assert.equal(fs.existsSync(path.join(dirApi, 'lib')), false, 'Folder api/lib/ tidak boleh ada di dalam api/')

  const helperDiharapkan = [
    'auth.js',
    'cookies.js',
    'db.js',
    'devProxy.js',
    'faraidh.js',
    'faraidhLokal.js',
    'llmRouter.js',
    'mailer.js',
    'midtrans.js',
    'rateLimit.js',
  ]
  assert.deepEqual(kumpulkanFileJs(dirLib), helperDiharapkan)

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
    'donasi/[action].js',
    'kontak.js',
    'laporan.js',
    'riwayat.js',
  ])

  for (const rel of fungsiVercel) {
    const mod = await import(pathToFileURL(path.join(dirApi, rel)).href)
    assert.equal(typeof mod.default, 'function', `Endpoint api/${rel} wajib mengekspor default function handler`)
  }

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
  assert.ok(barisIgnore.includes('.env.*'), '.gitignore wajib mengabaikan .env.*')
  assert.ok(barisIgnore.includes('!.env.example'), '.gitignore tidak boleh mengabaikan .env.example')
  assert.ok(barisIgnore.includes('.vercel'), '.gitignore wajib mengabaikan .vercel')
  assert.ok(barisIgnore.indexOf('!.env.example') > barisIgnore.indexOf('.env.*'))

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
    'GOOGLE_APPS_SCRIPT_URL',
    'GOOGLE_APPS_SCRIPT_SECRET',
  ]
  for (const kunci of kunciWajib) {
    assert.match(envExample, new RegExp(`^${kunci}=`, 'm'), `.env.example wajib mendokumentasikan ${kunci}`)
  }

  assert.equal(/^RESEND_API_KEY=/m.test(envExample), false, 'Ketergantungan RESEND_API_KEY harus sudah dihapus')
  assert.equal(/^BREVO_API_KEY=/m.test(envExample), false, 'Ketergantungan BREVO_API_KEY harus sudah dihapus')
  assert.equal(/AIzaSy[A-Za-z0-9_-]{20,}/.test(envExample), false, '.env.example tidak boleh berisi GEMINI_API_KEY nyata')
})

// ============================================================================
// S5B-03: Guard Production & Preview Google Apps Script
// ============================================================================
test('S5B-03: Production & Preview menegakkan URL /exec script.google.com HTTPS & secret >= 32 karakter', async () => {
  // 1. URL /dev atau host non-Google ditolak pada Production
  for (const urlBuruk of [
    'https://script.google.com/macros/s/AKfycb123/dev',
    'http://script.google.com/macros/s/AKfycb123/exec',
    'https://evil.example.com/exec',
    'http://localhost:8787/exec',
  ]) {
    await denganEnvSementara(
      {
        VERCEL: '1',
        VERCEL_ENV: 'production',
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://warismu.vercel.app',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: urlBuruk,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_KUAT,
      },
      () => {
        const hasil = validasiKonfigurasiEmail({})
        assert.equal(hasil.ok, false, `URL tidak aman wajib ditolak: ${urlBuruk}`)
        assert.equal(hasil.code, 'INVALID_EMAIL_ENDPOINT_URL')
      },
    )
  }

  // 2. Secret < 32 karakter ditolak
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu.vercel.app',
      EMAIL_PROVIDER: 'google_apps_script',
      GOOGLE_APPS_SCRIPT_URL: GAS_URL_RESMI,
      GOOGLE_APPS_SCRIPT_SECRET: 'pendek-sekali',
    },
    () => {
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, false)
      assert.equal(hasil.code, 'INVALID_EMAIL_SECRET')
    },
  )

  // 3. Konfigurasi valid pada Production
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu.vercel.app',
      EMAIL_PROVIDER: 'google_apps_script',
      GOOGLE_APPS_SCRIPT_URL: GAS_URL_RESMI,
      GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_KUAT,
    },
    () => {
      assert.equal(apakahProduksi(), true)
      assert.equal(apakahPreviewVercel(), false)
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, true)
      assert.equal(hasil.provider, 'google_apps_script')
      assert.equal(hasil.baseUrl, 'https://warismu.vercel.app')
    },
  )
})

// ============================================================================
// S5D-01: Semua Alamat Penerima Valid Diizinkan di Preview & Production
// ============================================================================
test('S5D-01: Vercel Preview & Production mengizinkan pengiriman ke beragam alamat email pengguna (tanpa batas email pemilik)', async () => {
  const URL_PREVIEW = 'https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app'
  const fetchAsli = globalThis.fetch
  const panggilanFetch = []

  globalThis.fetch = async (url, init) => {
    panggilanFetch.push({ url, body: JSON.parse(init?.body || '{}') })
    return new Response(JSON.stringify({ ok: true, messageId: `gas-msg-${panggilanFetch.length}` }), { status: 200 })
  }

  try {
    await denganEnvSementara(
      {
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        NODE_ENV: 'production',
        APP_BASE_URL: URL_PREVIEW,
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_RESMI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_KUAT,
      },
      async () => {
        assert.equal(apakahPreviewVercel(), true)
        assert.equal(apakahProduksi(), false)

        const r1 = await kirimEmailVerifikasi({
          email: 'orang.pertama@gmail.com',
          nama: 'Orang Pertama',
          token: 'a'.repeat(64),
          req: {},
        })
        const r2 = await kirimEmailResetPassword({
          email: 'orang.kedua@outlook.com',
          nama: 'Orang Kedua',
          token: 'b'.repeat(64),
          req: {},
        })

        assert.equal(r1.ok, true)
        assert.equal(r2.ok, true)
        assert.equal(panggilanFetch.length, 2)
        assert.equal(panggilanFetch[0].body.to, 'orang.pertama@gmail.com')
        assert.equal(panggilanFetch[1].body.to, 'orang.kedua@outlook.com')
        assert.equal(panggilanFetch[0].body.appBaseUrl, URL_PREVIEW)
      },
    )

    // Preview tetap menolak APP_BASE_URL localhost
    await denganEnvSementara(
      {
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        NODE_ENV: 'production',
        APP_BASE_URL: 'http://localhost:5173',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_RESMI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_KUAT,
      },
      () => {
        const hasil = validasiKonfigurasiEmail({})
        assert.equal(hasil.ok, false)
        assert.equal(hasil.code, 'INVALID_APP_BASE_URL')
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
  }
})

// ============================================================================
// S5D-02: Isolasi Strict Production Fail-Safe vs Local Development
// ============================================================================
test('S5D-02: Fail-safe lingkungan produksi menolak provider Resend lama & local dev tetap mendukung localhost', async () => {
  for (const kasusEnv of [
    { VERCEL: undefined, VERCEL_ENV: undefined, NODE_ENV: 'production' },
    { VERCEL: '1', VERCEL_ENV: undefined, NODE_ENV: undefined },
    { VERCEL: '1', VERCEL_ENV: 'unknown-env', NODE_ENV: 'production' },
  ]) {
    await denganEnvSementara(
      {
        ...kasusEnv,
        APP_BASE_URL: 'https://warismu.vercel.app',
        EMAIL_PROVIDER: 'resend',
        GOOGLE_APPS_SCRIPT_URL: GAS_URL_RESMI,
        GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_KUAT,
      },
      () => {
        assert.equal(apakahProduksi(), true)
        const hasil = validasiKonfigurasiEmail({})
        assert.equal(hasil.ok, false)
        assert.equal(hasil.code, 'INVALID_EMAIL_PROVIDER')
      },
    )
  }

  await denganEnvSementara(
    {
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      NODE_ENV: 'development',
      APP_BASE_URL: 'http://localhost:5173',
      EMAIL_PROVIDER: 'google_apps_script',
      GOOGLE_APPS_SCRIPT_URL: GAS_URL_RESMI,
      GOOGLE_APPS_SCRIPT_SECRET: GAS_SECRET_KUAT,
    },
    () => {
      assert.equal(apakahProduksi(), false)
      assert.equal(apakahPreviewVercel(), false)
      const konfig = validasiKonfigurasiEmail({})
      assert.equal(konfig.ok, true)
      assert.equal(konfig.baseUrl, 'http://localhost:5173')
    },
  )
})

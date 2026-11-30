// ============================================================================
// SUITE PENGUJIAN FASE 5B — PENYELESAIAN BLOCKER PERSIAPAN STAGING WARISMU
// ----------------------------------------------------------------------------
// Memastikan blocker struktur Vercel, .gitignore, .env.example, & keamanan email
// tidak mengalami regresi:
//   S5B-01: Hanya endpoint API valid (6 <= 12 Hobby limit) di api/, semua helper di lib/,
//           seluruh 6 endpoint ekspor default function valid & import helper berfungsi.
//   S5B-02: .gitignore melindungi .env/.env.staging/.env.production/.vercel (kecuali .env.example)
//           dan .env.example mendokumentasikan semua variabel wajib tanpa rahasia aktif.
//   S5B-03: Proteksi produksi email tetap ketat (Production menolak onboarding@resend.dev tanpa
//           pengecualian), serta konfigurasi Resend domain terverifikasi tetap valid.
//   S5D-01: Opsi B Vercel Preview (VERCEL_ENV === 'preview'): mengizinkan onboarding@resend.dev
//           HANYA ke penerima terdaftar thopanrahman@gmail.com, menolak penerima sembarang, dan
//           memvalidasi APP_BASE_URL HTTPS *.vercel.app tanpa melonggarkan guard localhost/sender.
//   S5D-02: Isolasi ketat Production vs Preview vs Local (VERCEL_ENV production, NODE_ENV production
//           tanpa VERCEL_ENV, VERCEL=1 tanpa VERCEL_ENV, & development lokal).
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  validasiKonfigurasiEmail,
  kirimEmailTransaksional,
  kirimEmailVerifikasi,
  kirimEmailResetPassword,
  apakahProduksi,
  apakahPreviewVercel,
  PENERIMA_UJI_PREVIEW_BAWAAN,
} from '../lib/mailer.js'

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
// S5B-03: Guard Production Tetap Ketat & Konfigurasi Domain Terverifikasi Valid
// ============================================================================
test('S5B-03: Production tetap memblokir onboarding@resend.dev tanpa pengecualian; domain terverifikasi valid', async () => {
  // 1. Guard produksi (VERCEL_ENV=production): onboarding@resend.dev WAJIB DITOLAK
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu.id',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_dummy_prod_key',
      EMAIL_FROM_NAME: 'WarisMu',
      EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
    },
    () => {
      assert.equal(apakahProduksi(), true)
      assert.equal(apakahPreviewVercel(), false)
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, false)
      assert.equal(hasil.code, 'INVALID_EMAIL_SENDER_PRODUCTION')
    },
  )

  // 2. Resend domain terverifikasi DNS valid pada Production
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'production',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu.id',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_dummy_prod_key',
      EMAIL_FROM_NAME: 'WarisMu',
      EMAIL_FROM_ADDRESS: 'noreply@warismu.id',
    },
    () => {
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, true)
      assert.equal(hasil.provider, 'resend')
      assert.equal(hasil.fromAddress, 'noreply@warismu.id')
      assert.equal(hasil.baseUrl, 'https://warismu.id')
    },
  )

  // 3. Resend dengan subdomain terverifikasi DNS valid pada Vercel Preview staging
  await denganEnvSementara(
    {
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app',
      EMAIL_PROVIDER: 'resend',
      RESEND_API_KEY: 're_dummy_staging_key',
      EMAIL_FROM_NAME: 'WarisMu',
      EMAIL_FROM_ADDRESS: 'noreply@staging.warismu.id',
    },
    () => {
      const hasil = validasiKonfigurasiEmail({})
      assert.equal(hasil.ok, true)
      assert.equal(hasil.provider, 'resend')
      assert.equal(hasil.fromAddress, 'noreply@staging.warismu.id')
      assert.equal(
        hasil.baseUrl,
        'https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app',
      )
    },
  )
})

// ============================================================================
// S5D-01: Opsi B Vercel Preview — onboarding@resend.dev & Allowlist Penerima
// ============================================================================
test('S5D-01: Vercel Preview (VERCEL_ENV=preview) mengizinkan onboarding@resend.dev HANYA ke thopanrahman@gmail.com dan menolak alamat lain', async () => {
  const URL_PREVIEW = 'https://warismu-git-staging-thopanrahman-2111s-projects.vercel.app'
  const envPreview = {
    VERCEL: '1',
    VERCEL_ENV: 'preview',
    NODE_ENV: 'production',
    APP_BASE_URL: URL_PREVIEW,
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_dummy_preview_key',
    EMAIL_FROM_NAME: 'WarisMu',
    EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
  }

  const fetchAsli = globalThis.fetch
  const logErrorAsli = console.error
  const panggilanFetch = []

  globalThis.fetch = async (url, init) => {
    panggilanFetch.push({ url, body: JSON.parse(init?.body || '{}') })
    return {
      ok: true,
      status: 200,
      async json() {
        return { id: 're_mock_msg_preview_1' }
      },
    }
  }
  console.error = () => {}

  try {
    await denganEnvSementara(envPreview, async () => {
      assert.equal(apakahPreviewVercel(), true)
      assert.equal(apakahProduksi(), false)
      assert.equal(PENERIMA_UJI_PREVIEW_BAWAAN, 'thopanrahman@gmail.com')

      // 1. Validasi konfigurasi Preview + APP_BASE_URL *.vercel.app HTTPS -> DIIZINKAN
      const konfig = validasiKonfigurasiEmail({})
      assert.equal(konfig.ok, true)
      assert.equal(konfig.provider, 'resend')
      assert.equal(konfig.fromAddress, 'onboarding@resend.dev')
      assert.equal(konfig.baseUrl, URL_PREVIEW)

      // 2. Pengiriman verifikasi & reset ke thopanrahman@gmail.com (dan variasi kapitalisasi) -> DIIZINKAN
      const resVerif = await kirimEmailVerifikasi({
        email: 'thopanrahman@gmail.com',
        nama: 'Thopan Staging',
        token: 'a'.repeat(64),
        req: {},
      })
      assert.equal(resVerif.ok, true)
      assert.equal(resVerif.provider, 'resend')
      assert.equal(resVerif.messageId, 're_mock_msg_preview_1')
      assert.equal(panggilanFetch.length, 1)
      assert.equal(panggilanFetch[0].url, 'https://api.resend.com/emails')
      assert.deepEqual(panggilanFetch[0].body.to, ['thopanrahman@gmail.com'])
      assert.ok(
        panggilanFetch[0].body.html.includes(`${URL_PREVIEW}/#/verifikasi-email?token=`),
        'Tautan verifikasi wajib memakai URL HTTPS Preview staging yang benar',
      )

      const resReset = await kirimEmailResetPassword({
        email: 'ThopanRahman@Gmail.com',
        nama: 'Thopan Staging',
        token: 'b'.repeat(64),
        req: {},
      })
      assert.equal(resReset.ok, true)
      assert.equal(panggilanFetch.length, 2)
      assert.ok(
        panggilanFetch[1].body.html.includes(`${URL_PREVIEW}/#/reset-password?token=`),
        'Tautan reset password wajib memakai URL HTTPS Preview staging yang benar',
      )

      // 3. Pengiriman ke alamat lain / sembarang di Preview -> WAJIB DITOLAK SEBELUM PANGGIL RESEND API
      const resDitolak1 = await kirimEmailTransaksional({
        kepadaEmail: 'oranglain@gmail.com',
        kepadaNama: 'Orang Lain',
        subjek: 'Uji Blokir',
        html: '<p>Uji</p>',
        teks: 'Uji',
      })
      assert.equal(resDitolak1.ok, false)
      assert.equal(resDitolak1.code, 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW')

      const resDitolak2 = await kirimEmailVerifikasi({
        email: 'user.sembarang@example.com',
        nama: 'Sembarang',
        token: 'c'.repeat(64),
        req: {},
      })
      assert.equal(resDitolak2.ok, false)
      assert.equal(resDitolak2.code, 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW')

      const resDitolak3 = await kirimEmailResetPassword({
        email: 'thopanrahman+alias@gmail.com',
        nama: 'Alias',
        token: 'd'.repeat(64),
        req: {},
      })
      assert.equal(resDitolak3.ok, false)
      assert.equal(resDitolak3.code, 'EMAIL_RECIPIENT_NOT_ALLOWED_PREVIEW')

      // Pastikan API Resend TIDAK dipanggil sama sekali untuk 3 pengiriman yang ditolak
      assert.equal(panggilanFetch.length, 2)
    })

    // 4. Preview tetap menolak APP_BASE_URL localhost
    await denganEnvSementara(
      { ...envPreview, APP_BASE_URL: 'http://localhost:5173' },
      () => {
        const hasil = validasiKonfigurasiEmail({})
        assert.equal(hasil.ok, false)
        assert.equal(hasil.code, 'INVALID_APP_BASE_URL')
      },
    )

    // 5. Preview tetap menolak sender *.resend.dev selain onboarding@resend.dev, webmail gratis, & *.vercel.app
    for (const [senderDitolak, kodeDiharapkan] of [
      ['lain@resend.dev', 'INVALID_EMAIL_SENDER_PRODUCTION'],
      ['owner@gmail.com', 'INVALID_EMAIL_SENDER_DOMAIN'],
      ['noreply@warismu-staging.vercel.app', 'INVALID_EMAIL_SENDER_DOMAIN'],
    ]) {
      await denganEnvSementara(
        { ...envPreview, EMAIL_FROM_ADDRESS: senderDitolak },
        () => {
          const hasil = validasiKonfigurasiEmail({})
          assert.equal(hasil.ok, false, `Sender ${senderDitolak} wajib ditolak di Preview`)
          assert.equal(hasil.code, kodeDiharapkan)
        },
      )
    }
  } finally {
    globalThis.fetch = fetchAsli
    console.error = logErrorAsli
  }
})

// ============================================================================
// S5D-02: Isolasi Strict Production vs Fail-Safe vs Local Development
// ============================================================================
test('S5D-02: Production selalu menolak onboarding@resend.dev (bahkan ke thopanrahman@gmail.com); fail-safe & local dev tetap aman', async () => {
  const fetchAsli = globalThis.fetch
  const logErrorAsli = console.error
  let hitungFetch = 0

  globalThis.fetch = async () => {
    hitungFetch += 1
    return {
      ok: true,
      status: 200,
      async json() {
        return { id: 're_mock_msg_2' }
      },
    }
  }
  console.error = () => {}

  try {
    // 1. VERCEL_ENV=production menolak onboarding@resend.dev bahkan bila penerima thopanrahman@gmail.com
    await denganEnvSementara(
      {
        VERCEL: '1',
        VERCEL_ENV: 'production',
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://warismu.id',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_dummy_prod_key',
        EMAIL_FROM_NAME: 'WarisMu',
        EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
      },
      async () => {
        const res = await kirimEmailTransaksional({
          kepadaEmail: 'thopanrahman@gmail.com',
          kepadaNama: 'Thopan',
          subjek: 'Uji Prod',
          html: '<p>Uji</p>',
          teks: 'Uji',
        })
        assert.equal(res.ok, false)
        assert.equal(res.code, 'INVALID_EMAIL_SENDER_PRODUCTION')
        assert.equal(hitungFetch, 0)
      },
    )

    // 2. Fail-safe: NODE_ENV=production tanpa VERCEL_ENV, VERCEL=1 tanpa VERCEL_ENV, & VERCEL_ENV tak dikenal -> semua dianggap Production
    for (const kasusEnv of [
      { VERCEL: undefined, VERCEL_ENV: undefined, NODE_ENV: 'production' },
      { VERCEL: '1', VERCEL_ENV: undefined, NODE_ENV: undefined },
      { VERCEL: '1', VERCEL_ENV: 'unknown-env', NODE_ENV: 'production' },
    ]) {
      await denganEnvSementara(
        {
          ...kasusEnv,
          APP_BASE_URL: 'https://warismu.id',
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_dummy_prod_key',
          EMAIL_FROM_NAME: 'WarisMu',
          EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
        },
        () => {
          assert.equal(apakahProduksi(), true)
          assert.equal(apakahPreviewVercel(), false)
          const hasil = validasiKonfigurasiEmail({})
          assert.equal(hasil.ok, false)
          assert.equal(hasil.code, 'INVALID_EMAIL_SENDER_PRODUCTION')
        },
      )
    }

    // 3. Production tetap menolak webmail gratis untuk Resend
    await denganEnvSementara(
      {
        VERCEL: '1',
        VERCEL_ENV: 'production',
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://warismu.id',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_dummy_prod_key',
        EMAIL_FROM_NAME: 'WarisMu',
        EMAIL_FROM_ADDRESS: 'thopanrahman@gmail.com',
      },
      () => {
        const hasil = validasiKonfigurasiEmail({})
        assert.equal(hasil.ok, false)
        assert.equal(hasil.code, 'INVALID_EMAIL_SENDER_DOMAIN')
      },
    )

    // 4. Local development tetap berfungsi sesuai pengujian lama (onboarding@resend.dev + http://localhost:5173)
    await denganEnvSementara(
      {
        VERCEL: undefined,
        VERCEL_ENV: undefined,
        NODE_ENV: 'development',
        APP_BASE_URL: 'http://localhost:5173',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_dummy_local_key',
        EMAIL_FROM_NAME: 'WarisMu',
        EMAIL_FROM_ADDRESS: 'onboarding@resend.dev',
      },
      async () => {
        assert.equal(apakahProduksi(), false)
        assert.equal(apakahPreviewVercel(), false)
        const konfig = validasiKonfigurasiEmail({})
        assert.equal(konfig.ok, true)
        assert.equal(konfig.baseUrl, 'http://localhost:5173')

        const res = await kirimEmailTransaksional({
          kepadaEmail: 'dev.lokal@example.com',
          kepadaNama: 'Dev Lokal',
          subjek: 'Uji Lokal',
          html: '<p>Lokal</p>',
          teks: 'Lokal',
        })
        assert.equal(res.ok, true)
        assert.equal(hitungFetch, 1)
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
    console.error = logErrorAsli
  }
})

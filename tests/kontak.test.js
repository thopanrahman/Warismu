// ============================================================================
// SUITE PENGUJIAN KONTAK & PENGIRIMAN EMAIL KELUHAN (/api/kontak)
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buatHandlerKontak } from '../api/kontak.js'
import { EMAIL_KONTAK_TUJUAN_BAWAAN, kirimEmailKontak } from '../lib/mailer.js'
import { RateLimitUnavailableError } from '../lib/rateLimit.js'

const AKAR = process.cwd()

function panggil(handler, { method = 'POST', url = '/api/kontak', headers = {}, body = {} } = {}) {
  return new Promise((resolve) => {
    const resHeaders = {}
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        resHeaders[k.toLowerCase()] = v
      },
      status(code) {
        this.statusCode = code
        return this
      },
      json(data) {
        resolve({ status: this.statusCode, data, headers: resHeaders })
      },
    }
    handler({ method, url, headers, body, socket: { remoteAddress: '127.0.0.1' } }, res)
  })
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

test('K-01: /api/kontak mengirim email ke warisanmu12@gmail.com via Google Apps Script dengan replyTo & tanda tangan HMAC', async () => {
  const fetchAsli = globalThis.fetch
  let payloadTerkirim = null

  try {
    await denganEnvSementara(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        EMAIL_PROVIDER: 'google_apps_script',
        GOOGLE_APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbKontakUjiWarisMu123/exec',
        GOOGLE_APPS_SCRIPT_SECRET: 'rahasia-kontak-gas-warismu-minimal-32-karakter-2026',
        CONTACT_RECIPIENT_EMAIL: undefined,
      },
      async () => {
        globalThis.fetch = async (url, init) => {
          assert.equal(url, 'https://script.google.com/macros/s/AKfycbKontakUjiWarisMu123/exec')
          payloadTerkirim = JSON.parse(init.body)
          return new Response(JSON.stringify({ ok: true, messageId: 'gas-kontak-123' }), { status: 200 })
        }

        const handler = buatHandlerKontak({
          cekRateLimit: async () => ({ boleh: true, sisa: 4 }),
          kirimEmailKontak,
        })

        const r = await panggil(handler, {
          body: {
            nama: 'Ahmad <script>alert(1)</script>',
            email: 'Ahmad.User@Example.COM',
            topik: 'Keluhan & kendala layanan',
            pesan: 'Halo tim WarisMu, saya ingin melaporkan kendala saat menghitung waris.',
            website: '',
          },
        })

        assert.equal(r.status, 200)
        assert.equal(r.data.ok, true)
        assert.equal(r.data.tujuan, EMAIL_KONTAK_TUJUAN_BAWAAN)
        assert.equal(r.data.tujuan, 'warisanmu12@gmail.com')
        assert.equal(r.data.messageId, 'gas-kontak-123')
        assert.equal(payloadTerkirim.type, 'contact')
        assert.equal(payloadTerkirim.to, 'warisanmu12@gmail.com')
        assert.equal(payloadTerkirim.replyTo, 'ahmad.user@example.com')
        assert.ok(/^[a-f0-9]{64}$/.test(payloadTerkirim.auth?.signature || ''))
        assert.equal(JSON.stringify(payloadTerkirim).includes('rahasia-kontak-gas-warismu'), false)
      },
    )
  } finally {
    globalThis.fetch = fetchAsli
  }
})

test('K-02: /api/kontak menolak method salah, honeypot bot, validasi input, & payload terlalu besar', async () => {
  let kirimDipanggil = 0
  const handler = buatHandlerKontak({
    cekRateLimit: async () => ({ boleh: true, sisa: 4 }),
    kirimEmailKontak: async () => {
      kirimDipanggil += 1
      return { ok: true }
    },
  })

  // Method GET -> 405
  const rGet = await panggil(handler, { method: 'GET' })
  assert.equal(rGet.status, 405)

  // Honeypot terisi -> 400 SPAM_DETECTED
  const rSpam = await panggil(handler, {
    body: {
      nama: 'Bot Pengirim',
      email: 'bot@spam.example',
      topik: 'Promo',
      pesan: 'Ini pesan spam otomatis dari bot.',
      website: 'https://spam.example',
    },
  })
  assert.equal(rSpam.status, 400)
  assert.equal(rSpam.data.code, 'SPAM_DETECTED')

  // Email tidak valid -> 400
  const rEmail = await panggil(handler, {
    body: {
      nama: 'Budi Santoso',
      email: 'bukan-email',
      topik: 'Keluhan',
      pesan: 'Pesan keluhan yang cukup panjang untuk validasi.',
    },
  })
  assert.equal(rEmail.status, 400)
  assert.equal(rEmail.data.code, 'VALIDATION_ERROR')

  // Pesan terlalu pendek -> 400
  const rPendek = await panggil(handler, {
    body: {
      nama: 'Budi Santoso',
      email: 'budi@example.com',
      topik: 'Keluhan',
      pesan: 'Halo',
    },
  })
  assert.equal(rPendek.status, 400)

  // Payload > 8KB -> 413
  const rBesar = await panggil(handler, {
    body: {
      nama: 'Budi Santoso',
      email: 'budi@example.com',
      topik: 'Keluhan',
      pesan: 'A'.repeat(9000),
    },
  })
  assert.equal(rBesar.status, 413)
  assert.equal(rBesar.data.code, 'PAYLOAD_TOO_LARGE')

  assert.equal(kirimDipanggil, 0, 'Mailer tidak boleh dipanggil untuk input tidak valid/spam')
})

test('K-03: /api/kontak menegakkan rate limit (429) & fail-closed saat rate limiter DB terganggu (503)', async () => {
  const handlerLimit = buatHandlerKontak({
    cekRateLimit: async () => ({ boleh: false, retryAfterSeconds: 25 }),
    kirimEmailKontak: async () => ({ ok: true }),
  })

  const r429 = await panggil(handlerLimit, {
    body: {
      nama: 'Siti Aminah',
      email: 'siti@example.com',
      topik: 'Keluhan',
      pesan: 'Mohon bantuan terkait hasil perhitungan waris.',
    },
  })
  assert.equal(r429.status, 429)
  assert.equal(r429.data.code, 'RATE_LIMITED')
  assert.equal(r429.data.retryAfterSeconds, 25)

  const handlerDbErr = buatHandlerKontak({
    cekRateLimit: async () => {
      throw new RateLimitUnavailableError(new Error('DB down'))
    },
    kirimEmailKontak: async () => ({ ok: true }),
  })

  const r503 = await panggil(handlerDbErr, {
    body: {
      nama: 'Siti Aminah',
      email: 'siti@example.com',
      topik: 'Keluhan',
      pesan: 'Mohon bantuan terkait hasil perhitungan waris.',
    },
  })
  assert.equal(r503.status, 503)
  assert.equal(r503.data.code, 'RATE_LIMIT_UNAVAILABLE')
})

test('K-04: /api/kontak tidak pernah mengembalikan sukses palsu ketika provider email gagal', async () => {
  const handlerGagal = buatHandlerKontak({
    cekRateLimit: async () => ({ boleh: true, sisa: 4 }),
    kirimEmailKontak: async () => ({
      ok: false,
      code: 'EMAIL_AUTH_ERROR',
      status: 403,
      error: 'Autentikasi ke layanan pengiriman email gagal.',
    }),
  })

  const r = await panggil(handlerGagal, {
    body: {
      nama: 'Fauzan Hakim',
      email: 'fauzan@example.com',
      topik: 'Keluhan & kendala layanan',
      pesan: 'Saya menemukan kendala ketika mencoba fitur kontak.',
    },
  })
  assert.equal(r.status, 503)
  assert.equal(r.data.ok, false)
  assert.equal(r.data.code, 'EMAIL_AUTH_ERROR')
  assert.ok(r.data.error.includes('warisanmu12@gmail.com'))
})

test('K-05: ContactPage.vue & ContactForm.vue memakai warisanmu12@gmail.com, panggil /api/kontak, dan bebas API key', () => {
  const pageSrc = fs.readFileSync(path.join(AKAR, 'src/pages/ContactPage.vue'), 'utf8')
  const formSrc = fs.readFileSync(path.join(AKAR, 'src/components/ContactForm.vue'), 'utf8')

  assert.ok(pageSrc.includes('warisanmu12@gmail.com'))
  assert.equal(pageSrc.includes('warismu@gmail.com'), false)
  assert.ok(pageSrc.includes('Institut Teknologi Kalimantan'))
  assert.ok(pageSrc.includes('WhatsApp'))

  assert.ok(formSrc.includes('warisanmu12@gmail.com'))
  assert.equal(formSrc.includes('warismu@gmail.com'), false)
  assert.ok(formSrc.includes("fetch('/api/kontak'"))
  assert.equal(
    /re_[A-Za-z0-9]{15,}|RESEND_API_KEY|BREVO_API_KEY|GOOGLE_APPS_SCRIPT_SECRET|GOOGLE_APPS_SCRIPT_URL/.test(formSrc),
    false,
  )
})

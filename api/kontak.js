// POST /api/kontak — Formulir Kontak & Keluhan WarisMu.
// Mengirim pesan pengunjung secara aman ke inbox warisanmu12@gmail.com melalui backend mailer.
// Keamanan & Anti-Spam:
//   - Tanpa API key di frontend; pengiriman hanya lewat server (Google Apps Script / Gmail MailApp).
//   - Validasi ketat ukuran payload (maks 8 KB), format email, panjang teks, dan anti header injection.
//   - Honeypot tersembunyi (`website`) untuk menyaring bot otomatis.
//   - Rate limiting atomik per IP (5/15m, cooldown 30s) & per email pengirim (3/15m, cooldown 30s).
//   - Tidak pernah mengembalikan sukses palsu saat pengiriman provider gagal.
import { ipDariPermintaan } from '../lib/auth.js'
import { cekRateLimit, RateLimitUnavailableError } from '../lib/rateLimit.js'
import { alamatEmailKontakTujuan, kirimEmailKontak } from '../lib/mailer.js'

export const MAKS_UKURAN_BODY_KONTAK_BYTE = 8 * 1024 // 8 KB
export const MIN_PANJANG_NAMA = 3
export const MAKS_PANJANG_NAMA = 100
export const MAKS_PANJANG_EMAIL = 160
export const MIN_PANJANG_TOPIK = 3
export const MAKS_PANJANG_TOPIK = 120
export const MIN_PANJANG_PESAN = 10
export const MAKS_PANJANG_PESAN = 1000

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function bersihkanSatuBaris(nilai) {
  return String(nilai ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

export function buatHandlerKontak(deps = {}) {
  const rateLimitFn = deps.cekRateLimit || cekRateLimit
  const kirimKontakFn = deps.kirimEmailKontak || kirimEmailKontak
  const ambilTujuanFn = deps.alamatEmailKontakTujuan || alamatEmailKontakTujuan

  return async function handler(req, res) {
    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Gunakan POST.' })
    }

    const body = req.body ?? {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'Format data formulir kontak tidak valid.',
      })
    }

    let ukuranBody = 0
    try {
      ukuranBody = Buffer.byteLength(JSON.stringify(body), 'utf8')
    } catch {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'Body permintaan tidak dapat diproses.',
      })
    }
    if (ukuranBody > MAKS_UKURAN_BODY_KONTAK_BYTE) {
      return res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Ukuran pesan melebihi batas maksimal (8 KB).',
      })
    }

    // Honeypot anti-bot: field tersembunyi ini seharusnya selalu kosong pada pengguna manusia.
    const honeypot = typeof body.website === 'string' ? body.website.trim() : ''
    if (honeypot) {
      return res.status(400).json({
        ok: false,
        code: 'SPAM_DETECTED',
        error: 'Permintaan tidak dapat diproses.',
      })
    }

    // Validasi ketat tipe dan nilai field
    if (
      typeof body.nama !== 'string' ||
      typeof body.email !== 'string' ||
      typeof body.pesan !== 'string' ||
      (body.topik !== undefined && typeof body.topik !== 'string')
    ) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'Seluruh kolom formulir harus berupa teks yang valid.',
      })
    }

    const nama = bersihkanSatuBaris(body.nama)
    const email = bersihkanSatuBaris(body.email).toLowerCase()
    const topik = bersihkanSatuBaris(body.topik || 'Pertanyaan umum seputar faraid')
    const pesan = String(body.pesan || '').trim()

    if (nama.length < MIN_PANJANG_NAMA || nama.length > MAKS_PANJANG_NAMA) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: `Nama lengkap wajib diisi (${MIN_PANJANG_NAMA}-${MAKS_PANJANG_NAMA} karakter).`,
      })
    }
    if (!email || email.length > MAKS_PANJANG_EMAIL || !EMAIL_RE.test(email)) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'Alamat email pengirim tidak valid.',
      })
    }
    if (topik.length < MIN_PANJANG_TOPIK || topik.length > MAKS_PANJANG_TOPIK) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: `Topik pesan wajib diisi (${MIN_PANJANG_TOPIK}-${MAKS_PANJANG_TOPIK} karakter).`,
      })
    }
    if (pesan.length < MIN_PANJANG_PESAN || pesan.length > MAKS_PANJANG_PESAN) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: `Isi pesan wajib diisi (${MIN_PANJANG_PESAN}-${MAKS_PANJANG_PESAN} karakter).`,
      })
    }

    try {
      // Rate limiting anti-spam atomik per IP dan per email pengirim
      const ip = ipDariPermintaan(req)
      const limitIp = await rateLimitFn(`kontak:ip:${ip}`, {
        maks: 5,
        jendelaDetik: 900,
        cooldownDetik: 30,
        langsungTambah: true,
      })
      if (!limitIp.boleh) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: `Terlalu banyak pengiriman pesan dari jaringan Anda. Silakan tunggu ${limitIp.retryAfterSeconds || 30} detik lagi.`,
          retryAfterSeconds: limitIp.retryAfterSeconds || 30,
        })
      }

      const limitEmail = await rateLimitFn(`kontak:email:${email}`, {
        maks: 3,
        jendelaDetik: 900,
        cooldownDetik: 30,
        langsungTambah: true,
      })
      if (!limitEmail.boleh) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          error: `Pesan dari alamat email ini baru saja dikirim. Silakan tunggu ${limitEmail.retryAfterSeconds || 30} detik lagi.`,
          retryAfterSeconds: limitEmail.retryAfterSeconds || 30,
        })
      }

      const hasil = await kirimKontakFn({
        namaPengirim: nama,
        emailPengirim: email,
        topik,
        pesan,
      })

      if (!hasil?.ok) {
        const statusHttp = hasil?.code === 'EMAIL_PROVIDER_RATE_LIMITED' ? 429 : 503
        return res.status(statusHttp).json({
          ok: false,
          code: hasil?.code || 'EMAIL_DELIVERY_FAILED',
          error:
            hasil?.code === 'EMAIL_PROVIDER_RATE_LIMITED'
              ? 'Layanan email sedang sibuk. Silakan coba kirim ulang beberapa saat lagi.'
              : 'Pesan belum dapat dikirim melalui layanan email server saat ini. Silakan coba lagi beberapa saat lagi atau kirim langsung ke ' +
                ambilTujuanFn() +
                '.',
        })
      }

      return res.status(200).json({
        ok: true,
        message: 'Pesan Anda telah berhasil dikirim ke tim WarisMu.',
        tujuan: ambilTujuanFn(),
        messageId: hasil.messageId || null,
      })
    } catch (err) {
      if (err instanceof RateLimitUnavailableError || err?.code === 'RATE_LIMIT_UNAVAILABLE') {
        return res.status(503).json({
          ok: false,
          code: 'RATE_LIMIT_UNAVAILABLE',
          error:
            'Layanan keamanan pengiriman sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.',
        })
      }
      console.error('[Kontak API Error]', { code: err?.code || 'UNKNOWN' })
      return res.status(500).json({
        ok: false,
        code: 'INTERNAL_ERROR',
        error: 'Terjadi kendala pada server saat mengirim pesan. Silakan coba lagi.',
      })
    }
  }
}

export default buatHandlerKontak()

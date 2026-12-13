// Router Terpadu Donasi WarisMu — menangani seluruh endpoint di /api/donasi/[action]:
//   1. POST /api/donasi/create   -> validasi nominal, cegah duplikat, buat transaksi Midtrans Snap
//   2. POST /api/donasi/webhook  -> verifikasi SHA-512 Midtrans, cocokkan nominal, update idempoten
//   3. GET  /api/donasi/status   -> baca status terverifikasi dari DB (tanpa membocorkan snap_token/PII)
//
// Menggabungkan ke-3 aksi dalam 1 Serverless Function menjaga total fungsi Vercel Hobby <= 12 (8/12).
import { dalamTransaksi, tanya } from '../../lib/db.js'
import { ipDariPermintaan, penggunaDariPermintaan } from '../../lib/auth.js'
import { cekRateLimit, RateLimitUnavailableError } from '../../lib/rateLimit.js'
import {
  apakahNominalCocok,
  buatOrderId,
  buatTransaksiSnap,
  cekStatusMidtrans,
  ORDER_ID_RE,
  petakanStatusMidtrans,
  sanitasiPayloadWebhook,
  tentukanStatusBaru,
  validasiInputDonasi,
  validasiKonfigurasiMidtrans,
  verifikasiSignatureMidtrans,
} from '../../lib/midtrans.js'

export const MAKS_UKURAN_BODY_DONASI_BYTE = 8 * 1024
export const MAKS_UKURAN_BODY_WEBHOOK_BYTE = 16 * 1024
const INTERVAL_SYNC_STATUS_MS = 5_000

function ekstrakAksi(req, aksiBawaan = '') {
  if (aksiBawaan) return aksiBawaan
  if (req?.query?.action) return String(req.query.action).trim().toLowerCase()
  const jalur = String(req?.url || '')
    .split('?')[0]
    .replace(/\/+$/, '')
  const segmen = jalur.split('/').filter(Boolean)
  return String(segmen[segmen.length - 1] || '').toLowerCase()
}

function ekstrakQueryParam(req, nama) {
  if (req?.query && req.query[nama] !== undefined) {
    return String(req.query[nama]).trim()
  }
  const urlStr = String(req?.url || '')
  const idx = urlStr.indexOf('?')
  if (idx < 0) return ''
  try {
    const params = new URLSearchParams(urlStr.slice(idx + 1))
    return String(params.get(nama) || '').trim()
  } catch {
    return ''
  }
}

function ukuranBodyByte(body) {
  try {
    return Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body ?? {}), 'utf8')
  } catch {
    return Infinity
  }
}

function cekSameOrigin(req, env = process.env) {
  const origin = req?.headers?.origin ?? req?.headers?.Origin ?? ''
  const referer = req?.headers?.referer ?? req?.headers?.Referer ?? ''
  const sumber = String(origin || referer || '').trim()
  if (!sumber) return true

  let hostSumber = ''
  try {
    hostSumber = new URL(sumber).host.toLowerCase()
  } catch {
    return false
  }

  const hostDiizinkan = new Set()
  const hostReq = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim().toLowerCase()
  if (hostReq) hostDiizinkan.add(hostReq)
  const appBase = String(env?.APP_BASE_URL || '').trim()
  if (appBase) {
    try {
      hostDiizinkan.add(new URL(appBase).host.toLowerCase())
    } catch {
      /* abaikan URL env tidak valid */
    }
  }
  if (!hostDiizinkan.size) return true
  return hostDiizinkan.has(hostSumber)
}

function buatFinishUrl(req, env = process.env) {
  const appBase = String(env?.APP_BASE_URL || '').trim().replace(/\/+$/, '')
  if (appBase && /^https?:\/\//i.test(appBase) && !appBase.includes('URL-STAGING')) {
    return `${appBase}/#/donasi`
  }
  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim()
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim()
  if (host) return `${proto}://${host}/#/donasi`
  return ''
}

function formatStatusPublik(row) {
  return {
    orderId: row.order_id,
    amount: Number(row.amount),
    donorName: row.donor_name,
    paymentStatus: row.payment_status,
    paymentType: row.payment_type || null,
    createdAt: row.created_at,
    paidAt: row.paid_at || null,
  }
}

export function buatHandlerDonasi({
  queryFn = tanya,
  transaksiFn = dalamTransaksi,
  buatSnapFn = buatTransaksiSnap,
  cekStatusFn = cekStatusMidtrans,
  cekRateLimitFn = cekRateLimit,
  penggunaFn = penggunaDariPermintaan,
  env = process.env,
} = {}) {
  async function tanganiCreate(req, res) {
    if (req.method !== 'POST') {
      return res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Gunakan metode POST.' })
    }
    if (!cekSameOrigin(req, env)) {
      return res.status(403).json({ code: 'FORBIDDEN_ORIGIN', error: 'Permintaan lintas origin ditolak.' })
    }
    if (ukuranBodyByte(req.body) > MAKS_UKURAN_BODY_DONASI_BYTE) {
      return res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', error: 'Ukuran data terlalu besar.' })
    }

    const ip = ipDariPermintaan(req)
    try {
      const rl = await cekRateLimitFn(
        `donasi:create:ip:${ip}`,
        { maks: 10, jendelaDetik: 15 * 60 },
        queryFn,
      )
      if (!rl.boleh) {
        if (rl.retryAfterSeconds) res.setHeader('Retry-After', String(rl.retryAfterSeconds))
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak percobaan membuat donasi. Silakan coba beberapa menit lagi.',
        })
      }
    } catch (err) {
      if (err instanceof RateLimitUnavailableError) {
        return res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error: 'Layanan sementara sibuk. Silakan coba sebentar lagi.',
        })
      }
      throw err
    }

    const valid = validasiInputDonasi(req.body)
    if (!valid.ok) {
      return res.status(400).json({ code: valid.code, error: valid.error })
    }

    const cfg = validasiKonfigurasiMidtrans(env)
    if (!cfg.ok) {
      return res.status(503).json({ code: cfg.code, error: cfg.error })
    }

    const { amount, donorName, donorMessage, idempotencyKey } = valid.data
    const pengguna = penggunaFn(req)
    const userId = pengguna?.id || null

    try {
      // Cek idempotencyKey agar double-click / retry tidak membuat transaksi ganda
      const existingRes = await queryFn(
        `SELECT id, order_id, amount, donor_name, payment_status, snap_token, snap_redirect_url
           FROM donations
          WHERE idempotency_key = $1
          LIMIT 1`,
        [idempotencyKey],
      )

      if (existingRes.rows.length > 0) {
        const existing = existingRes.rows[0]
        if (
          existing.payment_status === 'pending' &&
          Number(existing.amount) === amount &&
          existing.snap_token
        ) {
          return res.status(200).json({
            orderId: existing.order_id,
            snapToken: existing.snap_token,
            redirectUrl: existing.snap_redirect_url || '',
            amount: Number(existing.amount),
            donorName: existing.donor_name,
            paymentStatus: existing.payment_status,
            reused: true,
          })
        }
        return res.status(409).json({
          code: 'DUPLICATE_REQUEST',
          error: 'Permintaan transaksi ini sudah diproses sebelumnya. Silakan mulai transaksi baru.',
        })
      }

      const orderId = buatOrderId()

      // Simpan transaksi awal berstatus pending
      const insertRes = await queryFn(
        `INSERT INTO donations (
           order_id, idempotency_key, user_id, donor_name, donor_message,
           amount, payment_status, created_ip
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
         RETURNING id, order_id`,
        [orderId, idempotencyKey, userId, donorName, donorMessage, amount, ip],
      )
      const donationId = insertRes.rows[0].id

      const finishUrl = buatFinishUrl(req, env)
      const snap = await buatSnapFn({ orderId, amount, donorName, finishUrl }, { env })

      if (!snap.ok) {
        await queryFn(
          `UPDATE donations
              SET payment_status = 'failed', updated_at = now()
            WHERE id = $1`,
          [donationId],
        ).catch(() => {})
        await queryFn(
          `INSERT INTO donation_events (donation_id, event_type, transaction_status, payload)
           VALUES ($1, 'create', 'failed', $2::jsonb)`,
          [donationId, JSON.stringify({ code: snap.code || 'SNAP_ERROR' })],
        ).catch(() => {})
        return res.status(snap.httpStatus >= 400 && snap.httpStatus < 600 ? snap.httpStatus : 502).json({
          code: snap.code || 'MIDTRANS_SNAP_ERROR',
          error: snap.error || 'Gagal menyiapkan pembayaran Midtrans.',
        })
      }

      await queryFn(
        `UPDATE donations
            SET snap_token = $2,
                snap_redirect_url = $3,
                updated_at = now()
          WHERE id = $1`,
        [donationId, snap.token, snap.redirectUrl || null],
      )

      await queryFn(
        `INSERT INTO donation_events (donation_id, event_type, transaction_status, payload)
         VALUES ($1, 'create', 'pending', $2::jsonb)`,
        [donationId, JSON.stringify({ order_id: orderId, amount })],
      )

      return res.status(201).json({
        orderId,
        snapToken: snap.token,
        redirectUrl: snap.redirectUrl || '',
        amount,
        donorName,
        paymentStatus: 'pending',
        reused: false,
      })
    } catch (err) {
      // Tangani race condition unique constraint (order_id / idempotency_key)
      if (err?.code === '23505') {
        return res.status(409).json({
          code: 'DUPLICATE_ORDER',
          error: 'Transaksi duplikat terdeteksi. Silakan muat ulang dan coba kembali.',
        })
      }
      console.error('[Donasi /create] Error:', err?.code || err?.message || 'UNKNOWN')
      return res.status(500).json({
        code: 'DONATION_CREATE_FAILED',
        error: 'Terjadi kendala saat menyiapkan donasi. Silakan coba beberapa saat lagi.',
      })
    }
  }

  async function tanganiWebhook(req, res) {
    if (req.method !== 'POST') {
      return res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Gunakan metode POST.' })
    }
    if (ukuranBodyByte(req.body) > MAKS_UKURAN_BODY_WEBHOOK_BYTE) {
      return res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', error: 'Ukuran payload webhook terlalu besar.' })
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const orderId = String(body.order_id || '').trim()
    const statusCode = String(body.status_code || '').trim()
    const grossAmount = String(body.gross_amount || '').trim()
    const transactionStatus = String(body.transaction_status || '').trim()
    const fraudStatus = String(body.fraud_status || '').trim()
    const paymentType = body.payment_type ? String(body.payment_type).trim().slice(0, 64) : null
    const transactionId = body.transaction_id ? String(body.transaction_id).trim().slice(0, 120) : null

    if (!orderId || !statusCode || !grossAmount || !transactionStatus) {
      return res.status(400).json({ code: 'INVALID_WEBHOOK_PAYLOAD', error: 'Field wajib webhook tidak lengkap.' })
    }

    if (!verifikasiSignatureMidtrans(body, env)) {
      return res.status(401).json({ code: 'INVALID_SIGNATURE', error: 'Signature webhook tidak valid.' })
    }

    const statusKandidat = petakanStatusMidtrans(transactionStatus, fraudStatus)
    if (!statusKandidat) {
      return res.status(400).json({ code: 'UNKNOWN_TRANSACTION_STATUS', error: 'Status transaksi tidak dikenali.' })
    }

    const payloadAman = sanitasiPayloadWebhook(body)

    try {
      const hasil = await transaksiFn(async (klien) => {
        const cari = await klien.query(
          `SELECT id, order_id, amount, payment_status, paid_at
             FROM donations
            WHERE order_id = $1
            FOR UPDATE`,
          [orderId],
        )

        if (cari.rows.length === 0) {
          return { httpStatus: 404, body: { code: 'ORDER_NOT_FOUND', error: 'Transaksi tidak ditemukan.' } }
        }

        const row = cari.rows[0]

        if (!apakahNominalCocok(grossAmount, row.amount)) {
          await klien.query(
            `INSERT INTO donation_events (donation_id, event_type, transaction_status, payload)
             VALUES ($1, 'webhook', $2, $3::jsonb)`,
            [row.id, 'amount_mismatch', JSON.stringify({ ...payloadAman, rejected: 'amount_mismatch' })],
          )
          return {
            httpStatus: 400,
            body: { code: 'AMOUNT_MISMATCH', error: 'Nominal notifikasi tidak cocok dengan transaksi.' },
          }
        }

        const statusBaru = tentukanStatusBaru(row.payment_status, statusKandidat)
        const jadiPaid = statusBaru === 'paid' && !row.paid_at

        await klien.query(
          `UPDATE donations
              SET payment_status = $2,
                  payment_type = COALESCE($3, payment_type),
                  transaction_id = COALESCE($4, transaction_id),
                  midtrans_transaction_status = $5,
                  fraud_status = COALESCE($6, fraud_status),
                  paid_at = CASE WHEN $7 THEN now() ELSE paid_at END,
                  last_synced_at = now(),
                  updated_at = now()
            WHERE id = $1`,
          [row.id, statusBaru, paymentType, transactionId, transactionStatus, fraudStatus || null, jadiPaid],
        )

        await klien.query(
          `INSERT INTO donation_events (donation_id, event_type, transaction_status, payload)
           VALUES ($1, 'webhook', $2, $3::jsonb)`,
          [row.id, transactionStatus, JSON.stringify(payloadAman)],
        )

        return {
          httpStatus: 200,
          body: { ok: true, orderId, paymentStatus: statusBaru },
        }
      })

      return res.status(hasil.httpStatus).json(hasil.body)
    } catch (err) {
      console.error('[Donasi /webhook] Error:', err?.code || err?.message || 'UNKNOWN')
      return res.status(500).json({ code: 'WEBHOOK_PROCESSING_ERROR', error: 'Gagal memproses notifikasi.' })
    }
  }

  async function tanganiStatus(req, res) {
    if (req.method !== 'GET') {
      return res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Gunakan metode GET.' })
    }

    const ip = ipDariPermintaan(req)
    try {
      const rl = await cekRateLimitFn(
        `donasi:status:ip:${ip}`,
        { maks: 30, jendelaDetik: 5 * 60 },
        queryFn,
      )
      if (!rl.boleh) {
        if (rl.retryAfterSeconds) res.setHeader('Retry-After', String(rl.retryAfterSeconds))
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak permintaan cek status. Silakan tunggu sebentar.',
        })
      }
    } catch (err) {
      if (err instanceof RateLimitUnavailableError) {
        return res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error: 'Layanan sementara sibuk. Silakan coba sebentar lagi.',
        })
      }
      throw err
    }

    const orderId = ekstrakQueryParam(req, 'order_id') || ekstrakQueryParam(req, 'orderId')
    if (!ORDER_ID_RE.test(orderId)) {
      return res.status(400).json({ code: 'INVALID_ORDER_ID', error: 'Format nomor referensi donasi tidak valid.' })
    }

    try {
      const cari = await queryFn(
        `SELECT id, order_id, amount, donor_name, payment_status, payment_type,
                created_at, paid_at, last_synced_at
           FROM donations
          WHERE order_id = $1
          LIMIT 1`,
        [orderId],
      )

      if (cari.rows.length === 0) {
        return res.status(404).json({ code: 'ORDER_NOT_FOUND', error: 'Transaksi donasi tidak ditemukan.' })
      }

      let row = cari.rows[0]

      // Sinkronisasi fallback ke Midtrans Status API jika masih pending & belum disinkronkan > 5 detik
      const terakhirSync = row.last_synced_at ? new Date(row.last_synced_at).getTime() : 0
      const perluSync =
        row.payment_status === 'pending' &&
        Date.now() - terakhirSync >= INTERVAL_SYNC_STATUS_MS &&
        validasiKonfigurasiMidtrans(env).ok

      if (perluSync) {
        const statusRes = await cekStatusFn(orderId, { env })
        if (statusRes.ok && statusRes.data) {
          const data = statusRes.data
          const kandidat = petakanStatusMidtrans(data.transaction_status, data.fraud_status)
          if (kandidat && apakahNominalCocok(data.gross_amount, row.amount)) {
            const statusBaru = tentukanStatusBaru(row.payment_status, kandidat)
            const jadiPaid = statusBaru === 'paid' && !row.paid_at
            const upd = await queryFn(
              `UPDATE donations
                  SET payment_status = $2,
                      payment_type = COALESCE($3, payment_type),
                      transaction_id = COALESCE($4, transaction_id),
                      midtrans_transaction_status = $5,
                      fraud_status = COALESCE($6, fraud_status),
                      paid_at = CASE WHEN $7 THEN now() ELSE paid_at END,
                      last_synced_at = now(),
                      updated_at = now()
                WHERE id = $1
                RETURNING id, order_id, amount, donor_name, payment_status, payment_type,
                          created_at, paid_at, last_synced_at`,
              [
                row.id,
                statusBaru,
                data.payment_type || null,
                data.transaction_id || null,
                data.transaction_status,
                data.fraud_status || null,
                jadiPaid,
              ],
            )
            if (upd.rows[0]) row = upd.rows[0]
            if (statusBaru !== 'pending') {
              await queryFn(
                `INSERT INTO donation_events (donation_id, event_type, transaction_status, payload)
                 VALUES ($1, 'status_sync', $2, $3::jsonb)`,
                [row.id, data.transaction_status, JSON.stringify(sanitasiPayloadWebhook(data))],
              ).catch(() => {})
            }
          } else {
            await queryFn(`UPDATE donations SET last_synced_at = now() WHERE id = $1`, [row.id]).catch(() => {})
          }
        }
      }

      res.setHeader('Cache-Control', 'no-store')
      return res.status(200).json(formatStatusPublik(row))
    } catch (err) {
      console.error('[Donasi /status] Error:', err?.code || err?.message || 'UNKNOWN')
      return res.status(500).json({
        code: 'DONATION_STATUS_FAILED',
        error: 'Gagal memeriksa status donasi. Silakan coba sebentar lagi.',
      })
    }
  }

  return async function handlerDonasi(req, res, aksiBawaan = '') {
    const aksi = ekstrakAksi(req, aksiBawaan)
    if (aksi === 'create') return tanganiCreate(req, res)
    if (aksi === 'webhook') return tanganiWebhook(req, res)
    if (aksi === 'status') return tanganiStatus(req, res)
    return res.status(404).json({ code: 'ACTION_NOT_FOUND', error: 'Endpoint donasi tidak ditemukan.' })
  }
}

export default buatHandlerDonasi()

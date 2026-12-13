// Helper backend integrasi Midtrans Snap (Sandbox & Production) untuk fitur donasi WarisMu.
// Seluruh fungsi bersifat murni atau menerima dependency injection (fetchFn, env)
// agar mudah diuji secara unit tanpa menyentuh transaksi uang sungguhan.
import crypto from 'node:crypto'

export const MIN_DONASI_IDR = 5_000
export const MAX_DONASI_IDR = 50_000_000
export const PRESET_NOMINAL_IDR = Object.freeze([5_000, 10_000, 25_000, 50_000])
export const MAKS_NAMA_DONATUR = 80
export const MAKS_PESAN_DONATUR = 300
export const NAMA_DONATUR_DEFAULT = 'Hamba Allah'
export const DEFAULT_MIDTRANS_TIMEOUT_MS = 15_000

export const ORDER_ID_RE = /^WMU-DON-[A-Z0-9-]{8,48}$/
export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/
const SHA512_HEX_RE = /^[a-f0-9]{128}$/i
const GROSS_AMOUNT_RE = /^\d+(?:\.00)?$/

export function apakahMidtransProduksi(env = process.env) {
  return String(env?.MIDTRANS_IS_PRODUCTION || '').trim().toLowerCase() === 'true'
}

export function validasiKonfigurasiMidtrans(env = process.env) {
  const isProd = apakahMidtransProduksi(env)
  const serverKey = String(env?.MIDTRANS_SERVER_KEY || '').trim()

  if (!serverKey) {
    return {
      ok: false,
      code: 'MIDTRANS_NOT_CONFIGURED',
      error: 'Layanan pembayaran donasi sedang belum dikonfigurasi.',
    }
  }

  // Guard isolasi lingkungan: cegah pemakaian kunci Production di Sandbox atau sebaliknya
  const isSandboxKey = serverKey.startsWith('SB-')
  if (!isProd && serverKey.startsWith('Mid-server-')) {
    return {
      ok: false,
      code: 'MIDTRANS_ENV_MISMATCH',
      error: 'Konfigurasi lingkungan pembayaran tidak sesuai (kunci Production terdeteksi pada mode Sandbox).',
    }
  }
  if (isProd && isSandboxKey) {
    return {
      ok: false,
      code: 'MIDTRANS_ENV_MISMATCH',
      error: 'Konfigurasi lingkungan pembayaran tidak sesuai (kunci Sandbox terdeteksi pada mode Production).',
    }
  }

  return { ok: true, isProd, serverKey }
}

export function urlSnapApi(isProd = false) {
  return isProd
    ? 'https://app.midtrans.com/snap/v1/transactions'
    : 'https://app.sandbox.midtrans.com/snap/v1/transactions'
}

export function urlStatusApi(orderId, isProd = false) {
  const base = isProd ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com'
  return `${base}/v2/${encodeURIComponent(orderId)}/status`
}

export function buatOrderId() {
  const stempel = Date.now().toString(36).toUpperCase()
  const acak = crypto.randomBytes(6).toString('hex').toUpperCase()
  return `WMU-DON-${stempel}-${acak}`
}

export function sanitasiTeks(nilai, { izinkanBarisBaru = false } = {}) {
  const str = String(nilai ?? '')
  const bersih = izinkanBarisBaru
    ? str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').replace(/\r\n/g, '\n')
    : str.replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ')
  return bersih.trim()
}

export function validasiInputDonasi(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, code: 'INVALID_PAYLOAD', error: 'Format permintaan donasi tidak valid.' }
  }

  const rawAmount = body.amount ?? body.nominal
  if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
    return { ok: false, code: 'AMOUNT_REQUIRED', error: 'Nominal donasi wajib diisi.' }
  }

  // Tolak string berformat aneh, desimal, atau boolean
  if (typeof rawAmount === 'boolean') {
    return { ok: false, code: 'INVALID_AMOUNT', error: 'Nominal donasi harus berupa angka bulat Rupiah.' }
  }
  const amountNum = typeof rawAmount === 'number' ? rawAmount : Number(String(rawAmount).trim())
  if (!Number.isFinite(amountNum) || !Number.isInteger(amountNum)) {
    return { ok: false, code: 'INVALID_AMOUNT', error: 'Nominal donasi harus berupa angka bulat Rupiah.' }
  }
  if (amountNum < MIN_DONASI_IDR) {
    return {
      ok: false,
      code: 'AMOUNT_TOO_LOW',
      error: `Nominal donasi minimal Rp${MIN_DONASI_IDR.toLocaleString('id-ID')}.`,
    }
  }
  if (amountNum > MAX_DONASI_IDR) {
    return {
      ok: false,
      code: 'AMOUNT_TOO_HIGH',
      error: `Nominal donasi maksimal Rp${MAX_DONASI_IDR.toLocaleString('id-ID')}.`,
    }
  }

  const rawName = body.donorName ?? body.donor_name ?? body.nama ?? ''
  if (rawName !== null && rawName !== undefined && typeof rawName !== 'string') {
    return { ok: false, code: 'INVALID_DONOR_NAME', error: 'Nama donatur harus berupa teks.' }
  }
  const namaBersih = sanitasiTeks(rawName)
  if (namaBersih.length > MAKS_NAMA_DONATUR) {
    return {
      ok: false,
      code: 'DONOR_NAME_TOO_LONG',
      error: `Nama donatur maksimal ${MAKS_NAMA_DONATUR} karakter.`,
    }
  }
  const donorName = namaBersih || NAMA_DONATUR_DEFAULT

  const rawMsg = body.donorMessage ?? body.donor_message ?? body.pesan ?? ''
  if (rawMsg !== null && rawMsg !== undefined && typeof rawMsg !== 'string') {
    return { ok: false, code: 'INVALID_MESSAGE', error: 'Pesan atau doa harus berupa teks.' }
  }
  const pesanBersih = sanitasiTeks(rawMsg, { izinkanBarisBaru: true })
  if (pesanBersih.length > MAKS_PESAN_DONATUR) {
    return {
      ok: false,
      code: 'MESSAGE_TOO_LONG',
      error: `Pesan atau doa maksimal ${MAKS_PESAN_DONATUR} karakter.`,
    }
  }
  const donorMessage = pesanBersih || null

  let idempotencyKey = ''
  const rawKey = body.idempotencyKey ?? body.idempotency_key
  if (rawKey !== undefined && rawKey !== null && String(rawKey).trim() !== '') {
    const k = String(rawKey).trim()
    if (!IDEMPOTENCY_KEY_RE.test(k)) {
      return { ok: false, code: 'INVALID_IDEMPOTENCY_KEY', error: 'Kunci idempotensi tidak valid.' }
    }
    idempotencyKey = k
  } else {
    idempotencyKey = `srv_${crypto.randomBytes(16).toString('hex')}`
  }

  return {
    ok: true,
    data: {
      amount: amountNum,
      donorName,
      donorMessage,
      idempotencyKey,
    },
  }
}

export function hitungSignatureMidtrans({ order_id, status_code, gross_amount }, secretKey) {
  const bahan = `${String(order_id ?? '')}${String(status_code ?? '')}${String(gross_amount ?? '')}${String(secretKey ?? '')}`
  return crypto.createHash('sha512').update(bahan).digest('hex')
}

export function verifikasiSignatureMidtrans(payload = {}, env = process.env) {
  const incoming = String(payload?.signature_key || '').trim().toLowerCase()
  const kandidatKunci = [
    String(env?.MIDTRANS_SIGNATURE_SECRET_KEY || '').trim(),
    String(env?.MIDTRANS_SERVER_KEY || '').trim(),
  ].filter((k, idx, arr) => Boolean(k) && arr.indexOf(k) === idx)

  if (!kandidatKunci.length || !SHA512_HEX_RE.test(incoming)) {
    return false
  }
  const bufA = Buffer.from(incoming, 'utf8')
  for (const secretKey of kandidatKunci) {
    const expected = hitungSignatureMidtrans(payload, secretKey).toLowerCase()
    const bufB = Buffer.from(expected, 'utf8')
    if (bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)) {
      return true
    }
  }
  return false
}

export function apakahNominalCocok(grossAmountRaw, expectedAmountIdr) {
  const str = String(grossAmountRaw ?? '').trim()
  if (!GROSS_AMOUNT_RE.test(str)) return false
  const parsed = Number(str)
  return Number.isFinite(parsed) && parsed === Number(expectedAmountIdr)
}

export function petakanStatusMidtrans(transactionStatus, fraudStatus = '') {
  const st = String(transactionStatus || '').trim().toLowerCase()
  const fr = String(fraudStatus || '').trim().toLowerCase()

  if (st === 'settlement') return 'paid'
  if (st === 'capture') {
    if (fr === 'challenge') return 'pending'
    if (fr === 'deny') return 'failed'
    return 'paid'
  }
  if (st === 'pending') return 'pending'
  if (st === 'expire') return 'expired'
  if (st === 'deny' || st === 'cancel' || st === 'failure') return 'failed'
  return null
}

// State machine idempoten & anti-downgrade:
// - Status `paid` adalah status final dan TIDAK BOLEH turun menjadi pending/failed/expired.
// - Status `failed` / `expired` tidak boleh turun kembali menjadi `pending` (kecuali bila settlement sah datang).
export function tentukanStatusBaru(statusLama, statusKandidat) {
  const lama = String(statusLama || 'pending').trim().toLowerCase()
  const baru = String(statusKandidat || '').trim().toLowerCase()

  if (!baru) return lama
  if (lama === 'paid') return 'paid'
  if ((lama === 'failed' || lama === 'expired') && baru === 'pending') return lama
  return baru
}

// Sanitasi ketat payload Midtrans untuk audit trail — dilarang menyimpan nomor kartu/CVV/signature_key.
export function sanitasiPayloadWebhook(payload = {}) {
  const aman = {}
  const daftarFieldAman = [
    'order_id',
    'transaction_id',
    'transaction_status',
    'fraud_status',
    'status_code',
    'gross_amount',
    'currency',
    'payment_type',
    'transaction_time',
    'settlement_time',
    'expiry_time',
  ]
  for (const field of daftarFieldAman) {
    if (payload[field] !== undefined && payload[field] !== null) {
      aman[field] = String(payload[field]).slice(0, 120)
    }
  }
  return aman
}

function headerBasicAuth(serverKey) {
  return `Basic ${Buffer.from(`${serverKey}:`, 'utf8').toString('base64')}`
}

async function fetchMidtransJson(url, opsi, { fetchFn = globalThis.fetch, timeoutMs = DEFAULT_MIDTRANS_TIMEOUT_MS } = {}) {
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), timeoutMs)
  try {
    const res = await fetchFn(url, { ...opsi, signal: kendali.signal })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
  } catch (err) {
    const isTimeout = err?.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      data: {},
      error: isTimeout ? 'MIDTRANS_TIMEOUT' : 'MIDTRANS_NETWORK_ERROR',
    }
  } finally {
    clearTimeout(batas)
  }
}

export async function buatTransaksiSnap(
  { orderId, amount, donorName, finishUrl = '' },
  { fetchFn = globalThis.fetch, env = process.env } = {},
) {
  const cfg = validasiKonfigurasiMidtrans(env)
  if (!cfg.ok) return cfg

  const timeoutMs = Number(env?.MIDTRANS_TIMEOUT_MS) || DEFAULT_MIDTRANS_TIMEOUT_MS
  const payload = {
    transaction_details: {
      order_id: orderId,
      gross_amount: amount,
    },
    item_details: [
      {
        id: 'WARISMU-DONASI',
        price: amount,
        quantity: 1,
        name: 'Dukungan Pengembangan WarisMu',
      },
    ],
    customer_details: {
      first_name: String(donorName || NAMA_DONATUR_DEFAULT).slice(0, 50),
    },
  }

  if (finishUrl) {
    payload.callbacks = { finish: finishUrl }
  }

  // Opsional: batasi kanal pembayaran hanya bila explicitly dikonfigurasi lewat env
  const enabledRaw = String(env?.MIDTRANS_ENABLED_PAYMENTS || '').trim()
  if (enabledRaw) {
    const kanal = enabledRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (kanal.length) payload.enabled_payments = kanal
  }

  const res = await fetchMidtransJson(
    urlSnapApi(cfg.isProd),
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: headerBasicAuth(cfg.serverKey),
      },
      body: JSON.stringify(payload),
    },
    { fetchFn, timeoutMs },
  )

  if (!res.ok || !res.data?.token) {
    return {
      ok: false,
      code: res.error || 'MIDTRANS_SNAP_ERROR',
      httpStatus: res.status || 502,
      error: 'Gagal membuat sesi pembayaran di Midtrans. Silakan coba beberapa saat lagi.',
    }
  }

  return {
    ok: true,
    token: String(res.data.token),
    redirectUrl: String(res.data.redirect_url || ''),
  }
}

export async function cekStatusMidtrans(
  orderId,
  { fetchFn = globalThis.fetch, env = process.env } = {},
) {
  const cfg = validasiKonfigurasiMidtrans(env)
  if (!cfg.ok) return cfg

  const timeoutMs = Number(env?.MIDTRANS_TIMEOUT_MS) || DEFAULT_MIDTRANS_TIMEOUT_MS
  const res = await fetchMidtransJson(
    urlStatusApi(orderId, cfg.isProd),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: headerBasicAuth(cfg.serverKey),
      },
    },
    { fetchFn, timeoutMs },
  )

  if (!res.ok || !res.data?.transaction_status) {
    return {
      ok: false,
      code: res.error || 'MIDTRANS_STATUS_ERROR',
      httpStatus: res.status || 502,
    }
  }

  return { ok: true, data: res.data }
}

// Sliding-window Rate Limiter atomik untuk endpoint autentikasi WarisMu (M-01).
// Menggunakan satu pernyataan SQL atomik (`INSERT ... ON CONFLICT DO UPDATE ... WHERE`)
// pada tabel PostgreSQL `auth_rate_limits` agar bebas race condition dan konsisten di
// seluruh instance Vercel Serverless.
//
// KEBIJAKAN KEGAGALAN DATABASE (M-01):
//   - TIDAK pernah diam-diam berpindah ke in-memory Map pada kegagalan database nyata.
//   - Kegagalan DB nyata dicatat lewat console.error dan melempar RateLimitUnavailableError
//     (fail-closed HTTP 503 RATE_LIMIT_UNAVAILABLE) agar proteksi brute-force tidak bisa
//     dilewati saat database terganggu.
//   - Mode in-memory hanya aktif untuk harness unit test non-produksi yang secara eksplisit
//     melempar sentinel `USE_MEMORY_RATE_LIMIT` (tidak pernah aktif saat NODE_ENV=production
//     atau VERCEL aktif).
import { tanya } from './db.js'

const memoriRateLimit = new Map()

export class RateLimitUnavailableError extends Error {
  constructor(penyebab) {
    super('Layanan keamanan autentikasi sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.')
    this.name = 'RateLimitUnavailableError'
    this.code = 'RATE_LIMIT_UNAVAILABLE'
    this.status = 503
    this.cause = penyebab
  }
}

function bolehModeMemoriTest(err) {
  const lingkunganProduksi = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)
  if (lingkunganProduksi) return false
  return err?.message === 'USE_MEMORY_RATE_LIMIT'
}

function cekMemori(key, { maks = 5, jendelaDetik = 900, cooldownDetik = 0, langsungTambah = true }) {
  const sekarang = Date.now()
  const jendelaMs = jendelaDetik * 1000
  const cooldownMs = cooldownDetik * 1000
  let entri = memoriRateLimit.get(key)

  if (!entri || sekarang - entri.windowStart >= jendelaMs) {
    entri = { count: 0, windowStart: sekarang, lastAttempt: 0, lockedUntil: 0 }
  }

  if (entri.lockedUntil > sekarang) {
    return {
      boleh: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entri.lockedUntil - sekarang) / 1000)),
    }
  }

  if (cooldownMs > 0 && entri.lastAttempt > 0 && sekarang - entri.lastAttempt < cooldownMs) {
    return {
      boleh: false,
      retryAfterSeconds: Math.max(1, Math.ceil((cooldownMs - (sekarang - entri.lastAttempt)) / 1000)),
    }
  }

  if (entri.count >= maks) {
    entri.lockedUntil = entri.windowStart + jendelaMs
    memoriRateLimit.set(key, entri)
    return {
      boleh: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entri.lockedUntil - sekarang) / 1000)),
    }
  }

  if (langsungTambah) {
    entri.count += 1
    entri.lastAttempt = sekarang
    if (entri.count >= maks) {
      entri.lockedUntil = entri.windowStart + jendelaMs
    }
    memoriRateLimit.set(key, entri)
  }

  return { boleh: true, sisa: Math.max(0, maks - entri.count) }
}

function hitungRetryDetik(baris, jendelaDetik) {
  const sekarang = Date.now()
  const jendelaMs = jendelaDetik * 1000
  const lockedUntil = baris?.locked_until ? new Date(baris.locked_until).getTime() : 0
  if (lockedUntil > sekarang) {
    return Math.max(1, Math.ceil((lockedUntil - sekarang) / 1000))
  }
  const windowStart = baris?.window_start ? new Date(baris.window_start).getTime() : sekarang
  const akhirJendela = windowStart + jendelaMs
  if (akhirJendela > sekarang) {
    return Math.max(1, Math.ceil((akhirJendela - sekarang) / 1000))
  }
  return Math.max(1, Math.min(60, jendelaDetik))
}

export async function cekRateLimit(
  key,
  { maks = 5, jendelaDetik = 900, cooldownDetik = 0, langsungTambah = true } = {},
  queryFn = tanya,
) {
  try {
    // Jalur read-only (langsungTambah: false) — dipakai pre-check login sebelum validasi kredensial
    if (!langsungTambah) {
      const q = await queryFn(
        'SELECT count, window_start, locked_until FROM auth_rate_limits WHERE key = $1',
        [key],
      )
      if (!q.rowCount) {
        return { boleh: true, sisa: maks }
      }
      const baris = q.rows[0]
      const sekarang = Date.now()
      const jendelaMs = jendelaDetik * 1000
      const windowStart = new Date(baris.window_start).getTime()
      const lockedUntil = baris.locked_until ? new Date(baris.locked_until).getTime() : 0

      if (lockedUntil > sekarang) {
        return {
          boleh: false,
          retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil - sekarang) / 1000)),
        }
      }
      if (sekarang - windowStart < jendelaMs && baris.count >= maks) {
        return {
          boleh: false,
          retryAfterSeconds: Math.max(1, Math.ceil((windowStart + jendelaMs - sekarang) / 1000)),
        }
      }
      const terpakai = sekarang - windowStart < jendelaMs ? baris.count : 0
      return { boleh: true, sisa: Math.max(0, maks - terpakai) }
    }

    // Jalur tulis atomik tunggal (bebas race condition antar request paralel & antar instance):
    // Hanya menaikkan counter apabila TIDAK sedang terkunci dan (jendela baru ATAU count < maks).
    // Jika kondisi WHERE tidak terpenuhi (terkunci / melebihi kuota), rowCount === 0 tanpa mengubah baris.
    // Cast eksplisit ($1::text, $2::int, $3::double precision, $4::double precision) wajib bagi PostgreSQL
    // agar GREATEST($3, $4) tidak menyimpulkan tipe untyped parameter sebagai `text` (SQLSTATE 42883).
    const upsert = await queryFn(
      `INSERT INTO auth_rate_limits (key, count, window_start, locked_until)
       VALUES (
         $1::text,
         1,
         now(),
         CASE
           WHEN 1 >= $2::int THEN now() + make_interval(secs => GREATEST($3::double precision, $4::double precision))
           WHEN $4::double precision > 0 THEN now() + make_interval(secs => $4::double precision)
           ELSE NULL
         END
       )
       ON CONFLICT (key) DO UPDATE
       SET
         window_start = CASE
           WHEN auth_rate_limits.window_start + make_interval(secs => $3::double precision) <= now() THEN now()
           ELSE auth_rate_limits.window_start
         END,
         count = CASE
           WHEN auth_rate_limits.window_start + make_interval(secs => $3::double precision) <= now() THEN 1
           ELSE auth_rate_limits.count + 1
         END,
         locked_until = CASE
           WHEN auth_rate_limits.window_start + make_interval(secs => $3::double precision) <= now() THEN
             CASE
               WHEN 1 >= $2::int THEN now() + make_interval(secs => GREATEST($3::double precision, $4::double precision))
               WHEN $4::double precision > 0 THEN now() + make_interval(secs => $4::double precision)
               ELSE NULL
             END
           WHEN auth_rate_limits.count + 1 >= $2::int THEN
             GREATEST(
               auth_rate_limits.window_start + make_interval(secs => $3::double precision),
               now() + make_interval(secs => $4::double precision)
             )
           WHEN $4::double precision > 0 THEN now() + make_interval(secs => $4::double precision)
           ELSE NULL
         END
       WHERE (auth_rate_limits.locked_until IS NULL OR auth_rate_limits.locked_until <= now())
         AND (
           auth_rate_limits.window_start + make_interval(secs => $3::double precision) <= now()
           OR auth_rate_limits.count < $2::int
         )
       RETURNING count, window_start, locked_until`,
      [key, maks, jendelaDetik, cooldownDetik],
    )

    if (upsert.rowCount > 0) {
      const baris = upsert.rows[0]
      return { boleh: true, sisa: Math.max(0, maks - baris.count) }
    }

    // Ditolak oleh klausa WHERE atomik -> ambil sisa waktu blokir secara akurat
    const info = await queryFn(
      'SELECT window_start, locked_until FROM auth_rate_limits WHERE key = $1',
      [key],
    )
    return {
      boleh: false,
      retryAfterSeconds: hitungRetryDetik(info.rows?.[0], jendelaDetik),
    }
  } catch (err) {
    if (bolehModeMemoriTest(err)) {
      return cekMemori(key, { maks, jendelaDetik, cooldownDetik, langsungTambah })
    }
    console.error('[RateLimit DB Error]', {
      key,
      code: err?.code || 'UNKNOWN',
      message: err?.message || String(err),
    })
    throw new RateLimitUnavailableError(err)
  }
}

export async function catatKegagalan(key, { maks = 5, jendelaDetik = 900 } = {}, queryFn = tanya) {
  return cekRateLimit(key, { maks, jendelaDetik, cooldownDetik: 0, langsungTambah: true }, queryFn)
}

export async function resetRateLimit(key, queryFn = tanya) {
  memoriRateLimit.delete(key)
  try {
    await queryFn('DELETE FROM auth_rate_limits WHERE key = $1', [key])
  } catch (err) {
    if (!bolehModeMemoriTest(err)) {
      console.error('[RateLimit Reset DB Error]', {
        key,
        code: err?.code || 'UNKNOWN',
        message: err?.message || String(err),
      })
    }
  }
}

export function bersihkanMemoriRateLimit() {
  memoriRateLimit.clear()
}

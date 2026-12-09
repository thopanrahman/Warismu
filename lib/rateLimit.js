// Sliding-window Rate Limiter untuk endpoint autentikasi WarisMu.
// Menggunakan tabel PostgreSQL `auth_rate_limits` agar konsisten di Vercel Serverless,
// dengan fallback in-memory Map otomatis jika tabel belum dimigrasikan atau saat unit testing.
import { tanya } from './db.js'

const memoriRateLimit = new Map()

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

export async function cekRateLimit(
  key,
  { maks = 5, jendelaDetik = 900, cooldownDetik = 0, langsungTambah = true } = {},
  queryFn = tanya,
) {
  try {
    const q = await queryFn(
      'SELECT count, window_start, locked_until FROM auth_rate_limits WHERE key = $1',
      [key],
    )
    const sekarang = Date.now()
    const jendelaMs = jendelaDetik * 1000
    const cooldownMs = cooldownDetik * 1000

    if (q.rowCount > 0) {
      const baris = q.rows[0]
      const windowStart = new Date(baris.window_start).getTime()
      const lockedUntil = baris.locked_until ? new Date(baris.locked_until).getTime() : 0

      if (lockedUntil > sekarang) {
        return {
          boleh: false,
          retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil - sekarang) / 1000)),
        }
      }

      // Jendela masih aktif
      if (sekarang - windowStart < jendelaMs) {
        if (baris.count >= maks) {
          const batasKunci = new Date(windowStart + jendelaMs).toISOString()
          await queryFn('UPDATE auth_rate_limits SET locked_until = $2 WHERE key = $1', [key, batasKunci])
          return {
            boleh: false,
            retryAfterSeconds: Math.max(1, Math.ceil((windowStart + jendelaMs - sekarang) / 1000)),
          }
        }

        if (langsungTambah) {
          const hitunganBaru = baris.count + 1
          const batasJendela = windowStart + jendelaMs
          const batasCooldown = cooldownMs > 0 ? sekarang + cooldownMs : 0
          const batasKunciMs =
            hitunganBaru >= maks ? Math.max(batasJendela, batasCooldown) : batasCooldown
          const kunciSampai = batasKunciMs > 0 ? new Date(batasKunciMs).toISOString() : null
          await queryFn(
            `UPDATE auth_rate_limits
             SET count = $2,
                 locked_until = $3::timestamptz
             WHERE key = $1`,
            [key, hitunganBaru, kunciSampai],
          )
        }
        return { boleh: true, sisa: Math.max(0, maks - (baris.count + (langsungTambah ? 1 : 0))) }
      }
    }

    // Jendela baru
    if (langsungTambah) {
      const kunciAwal = cooldownMs > 0 ? new Date(sekarang + cooldownMs).toISOString() : null
      await queryFn(
        `INSERT INTO auth_rate_limits (key, count, window_start, locked_until)
         VALUES ($1, 1, now(), $2::timestamptz)
         ON CONFLICT (key) DO UPDATE
         SET count = 1, window_start = now(), locked_until = $2::timestamptz`,
        [key, kunciAwal],
      )
    }
    return { boleh: true, sisa: Math.max(0, maks - (langsungTambah ? 1 : 0)) }
  } catch {
    return cekMemori(key, { maks, jendelaDetik, cooldownDetik, langsungTambah })
  }
}

export async function catatKegagalan(key, { maks = 5, jendelaDetik = 900 } = {}, queryFn = tanya) {
  return cekRateLimit(key, { maks, jendelaDetik, cooldownDetik: 0, langsungTambah: true }, queryFn)
}

export async function resetRateLimit(key, queryFn = tanya) {
  memoriRateLimit.delete(key)
  try {
    await queryFn('DELETE FROM auth_rate_limits WHERE key = $1', [key])
  } catch {
    /* abaikan bila tabel belum ada */
  }
}

export function bersihkanMemoriRateLimit() {
  memoriRateLimit.clear()
}

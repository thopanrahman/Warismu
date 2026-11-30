// Koneksi PostgreSQL (Supabase) via pg — dipakai semua serverless function.
// DATABASE_URL memakai connection pooler (port 6543) + ?pgbouncer=true
// Lihat .env.example untuk format lengkapnya.
//
// Hardening Fase 6B (F6-M03):
//   - Menambahkan connectionTimeoutMillis, idleTimeoutMillis, query_timeout, & allowExitOnIdle
//     yang sesuai dengan karakteristik Vercel Serverless + Supabase Transaction Pooler.
//   - Memasang listener `pool.on('error')` dengan log tersanitasi agar putusnya koneksi idle
//     tidak menjatuhkan proses Node.js atau membocorkan connection string/password.
//   - Mendukung verifikasi sertifikat TLS ketat via `DB_SSL_CA` (PEM CA Supabase) atau
//     `DB_SSL_REJECT_UNAUTHORIZED=true`, sambil menjaga kompatibilitas pooler Supabase.
import pg from 'pg'

const { Pool } = pg

const DEFAULT_POOL_MAX = 5
const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000
const DEFAULT_IDLE_TIMEOUT_MS = 20_000
const DEFAULT_QUERY_TIMEOUT_MS = 15_000

let pool = null

function bacaAngkaTerkendali(namaEnv, bawaan, min, maks) {
  const n = Number(process.env[namaEnv])
  if (!Number.isFinite(n)) return bawaan
  return Math.max(min, Math.min(maks, Math.floor(n)))
}

export function sanitasiPesanDb(teks) {
  return String(teks ?? '')
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/password\s*=\s*[^\s&'"]+/gi, 'password=[REDACTED]')
    .replace(/\b[a-f0-9]{64}\b/gi, '[REDACTED_TOKEN]')
    .slice(0, 180)
}

export function konfigurasiSslDb() {
  const caMentah = String(process.env.DB_SSL_CA || '').trim()
  if (caMentah) {
    return {
      rejectUnauthorized: true,
      ca: caMentah.replace(/\\n/g, '\n'),
    }
  }
  const ketatEksplisit = String(process.env.DB_SSL_REJECT_UNAUTHORIZED || '')
    .trim()
    .toLowerCase()
  if (ketatEksplisit === 'true' || ketatEksplisit === '1') {
    return { rejectUnauthorized: true }
  }
  // Kompatibilitas default untuk Supabase Transaction Pooler saat sertifikat CA kustom belum disuntikkan.
  return { rejectUnauthorized: false }
}

export function buatOpsiPool(url = process.env.DATABASE_URL) {
  return {
    connectionString: url,
    ssl: konfigurasiSslDb(),
    max: bacaAngkaTerkendali('DB_POOL_MAX', DEFAULT_POOL_MAX, 1, 10),
    connectionTimeoutMillis: bacaAngkaTerkendali(
      'DB_CONNECTION_TIMEOUT_MS',
      DEFAULT_CONNECTION_TIMEOUT_MS,
      1_000,
      30_000,
    ),
    idleTimeoutMillis: bacaAngkaTerkendali(
      'DB_IDLE_TIMEOUT_MS',
      DEFAULT_IDLE_TIMEOUT_MS,
      1_000,
      60_000,
    ),
    query_timeout: bacaAngkaTerkendali(
      'DB_QUERY_TIMEOUT_MS',
      DEFAULT_QUERY_TIMEOUT_MS,
      1_000,
      30_000,
    ),
    allowExitOnIdle: true,
  }
}

export function dapatkanPool() {
  if (pool) return pool
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL belum diisi (lihat .env.example)')
  const baru = new Pool(buatOpsiPool(url))
  baru.on('error', (err) => {
    console.error('[DB Pool Error]', {
      code: err?.code || 'UNKNOWN',
      message: sanitasiPesanDb(err?.message || 'Koneksi idle database terputus'),
    })
  })
  pool = baru
  return pool
}

export async function tanya(teks, params = []) {
  try {
    return await dapatkanPool().query(teks, params)
  } catch (err) {
    if (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNREFUSED' || err?.code === 'ENOTFOUND') {
      console.error('[DB Connection Error]', {
        code: err.code,
        message: sanitasiPesanDb(err.message),
      })
    }
    throw err
  }
}

// Menjalankan rangkaian query SQL dalam satu transaksi atomik (BEGIN -> COMMIT / ROLLBACK).
export async function dalamTransaksi(callback) {
  let client
  try {
    client = await dapatkanPool().connect()
  } catch (err) {
    console.error('[DB Connect Error]', {
      code: err?.code || 'UNKNOWN',
      message: sanitasiPesanDb(err?.message || 'Gagal membuka koneksi transaksi database'),
    })
    throw err
  }
  try {
    await client.query('BEGIN')
    const hasil = await callback((teks, params = []) => client.query(teks, params))
    await client.query('COMMIT')
    return hasil
  } catch (err) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* abaikan error rollback sekunder */
    }
    throw err
  } finally {
    client.release()
  }
}

export async function tutupPool() {
  if (!pool) return
  const aktif = pool
  pool = null
  await aktif.end().catch(() => {})
}

// /api/riwayat — riwayat konsultasi milik akun, disimpan di Supabase (tabel sessions).
//
//   GET    /api/riwayat?limit=50&offset=0 → { daftar: [...], pagination: { limit, offset, count } }
//   GET    /api/riwayat?id=UUID           → { sesi: {...} }
//   POST   /api/riwayat                   → { id } simpan/perbarui sesi   (UC-04, UC-05)
//   POST   /api/riwayat {selesai:true}    → menutup sesi                  (UC-13)
//   DELETE /api/riwayat                   → { dihapus: n } hapus semua    (UC-15)
//
// Wajib header Authorization: Bearer <token> (sesi aktif terverifikasi di DB — M-03).
// Hardening Fase 6B (F6-M04):
//   - Rate limiting atomik berbasis PostgreSQL per user_id (read/write/delete) tanpa in-memory fallback.
//   - Validasi ketat parameter query (id UUID, pagination limit 1..50 & offset 0..1000).
//   - Sanitasi whitelist struktur objek `hasil` & batas ukuran payload JSONB (maks 128 KB).
//   - Seluruh query tetap terikat ketat pada `user_id = pengguna.id`.
import { tanya } from '../lib/db.js'
import { verifikasiSesiAktif, konfigurasiKurang } from '../lib/auth.js'
import { cekRateLimit, RateLimitUnavailableError } from '../lib/rateLimit.js'

export const MAKS_SESI = 50
export const MAKS_OFFSET = 1000
export const MAKS_PESAN = 200
export const MAKS_BAGIAN_HASIL = 30
export const MAKS_UKURAN_BODY_RIWAYAT_BYTE = 256 * 1024 // 256 KB raw body
export const MAKS_UKURAN_DATA_JSON_BYTE = 128 * 1024 // 128 KB sanitized JSONB
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function teks(nilai, maks) {
  return String(nilai ?? '').slice(0, maks)
}

// Sanitasi ketat objek `hasil` Faraid: hanya mengizinkan field yang dipakai UI
// sehingga klien tidak bisa menyisipkan objek JSON arbitrer berukuran besar (F6-M04).
export function bersihkanHasil(masukan) {
  if (!masukan || typeof masukan !== 'object' || Array.isArray(masukan)) return null
  const bagian = Array.isArray(masukan.bagian)
    ? masukan.bagian
        .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
        .slice(0, MAKS_BAGIAN_HASIL)
        .map((item) => ({
          nama: teks(item.nama, 120),
          porsi: teks(item.porsi, 120),
          nominal: teks(item.nominal, 64),
        }))
    : []

  const judul = teks(masukan.judul, 160).trim()
  const catatan = teks(masukan.catatan, 1500).trim()
  if (!bagian.length && !judul && !catatan) return null

  return {
    judul: judul || 'Simulasi Pembagian Waris',
    bagian,
    ...(catatan ? { catatan } : {}),
  }
}

// Hanya simpan field yang dipakai UI. Pesan dari klien tidak pernah dipercaya
// mentah-mentah: peran dinormalkan, panjang dibatasi, dan `hasil` di-whitelist.
function bersihkanPesan(masukan) {
  if (!Array.isArray(masukan)) return []
  return masukan.slice(-MAKS_PESAN).map((p) => ({
    peran: p?.peran === 'user' ? 'user' : 'bot',
    teks: teks(p?.teks, 8000),
    tanya_lanjutan: Array.isArray(p?.tanya_lanjutan)
      ? p.tanya_lanjutan
          .filter((item) => typeof item === 'string' && item.trim())
          .map((item) => teks(item.trim(), 240))
          .slice(0, 5)
      : [],
    selesai: p?.selesai === true,
    mode:
      typeof p?.mode === 'string' &&
      ['qna', 'hybrid', 'mock', 'out_of_scope', 'klarifikasi', 'simulasi_form'].includes(p.mode)
        ? p.mode
        : null,
    hasil: bersihkanHasil(p?.hasil),
    sumber: p?.sumber ? teks(p.sumber, 400) : null,
    disclaimer: p?.disclaimer ? teks(p.disclaimer, 800) : null,
    dilapor: p?.dilapor === true,
    mock: p?.mock === true,
  }))
}

function keSesi(baris) {
  const data = baris.data_json || {}
  const pesan = bersihkanPesan(data.pesan)
  return {
    id: baris.id,
    judul: teks(data.judul, 120) || 'Konsultasi',
    waktu: new Date(baris.created_at).getTime() || null,
    jumlah: pesan.length,
    pesan,
  }
}

function parseQuery(url) {
  try {
    return new URL(String(url || ''), 'http://localhost').searchParams
  } catch {
    return new URLSearchParams()
  }
}

function parsePaginasi(params) {
  const limitMentah = params.get('limit')
  const offsetMentah = params.get('offset')

  let limit = MAKS_SESI
  if (limitMentah !== null && limitMentah !== '') {
    if (!/^\d+$/.test(limitMentah)) {
      return { ok: false, error: 'Parameter limit harus berupa bilangan bulat positif.' }
    }
    const n = Number(limitMentah)
    if (!Number.isInteger(n) || n < 1 || n > MAKS_SESI) {
      return { ok: false, error: `Parameter limit harus berada di antara 1 hingga ${MAKS_SESI}.` }
    }
    limit = n
  }

  let offset = 0
  if (offsetMentah !== null && offsetMentah !== '') {
    if (!/^\d+$/.test(offsetMentah)) {
      return { ok: false, error: 'Parameter offset harus berupa bilangan bulat non-negatif.' }
    }
    const n = Number(offsetMentah)
    if (!Number.isInteger(n) || n < 0 || n > MAKS_OFFSET) {
      return { ok: false, error: `Parameter offset harus berada di antara 0 hingga ${MAKS_OFFSET}.` }
    }
    offset = n
  }

  return { ok: true, limit, offset }
}

export function buatHandlerRiwayat(deps = {}) {
  const queryFn = deps.queryFn || tanya
  const cekKonfig = deps.konfigurasiKurang || konfigurasiKurang
  const rateLimitFn = deps.cekRateLimit || cekRateLimit
  const ambilPengguna =
    deps.verifikasiSesiAktif ||
    deps.penggunaDariPermintaan ||
    ((req) => verifikasiSesiAktif(req, queryFn))

  async function ambil(req, res, pengguna) {
    const params = parseQuery(req.url)
    const id = params.get('id') || ''
    if (id) {
      if (!UUID_RE.test(id)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'ID sesi tidak valid' })
      const q = await queryFn(
        'SELECT id, data_json, created_at FROM sessions WHERE id = $1 AND user_id = $2',
        [id, pengguna.id],
      )
      if (!q.rowCount) return res.status(404).json({ error: 'Sesi tidak ditemukan' })
      return res.status(200).json({ sesi: keSesi(q.rows[0]) })
    }

    const paginasi = parsePaginasi(params)
    if (!paginasi.ok) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: paginasi.error })
    }

    const q = await queryFn(
      'SELECT id, data_json, created_at FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3',
      [pengguna.id, paginasi.limit, paginasi.offset],
    )
    const daftar = q.rows.map(keSesi)
    return res.status(200).json({
      daftar,
      pagination: {
        limit: paginasi.limit,
        offset: paginasi.offset,
        count: daftar.length,
      },
    })
  }

  async function simpan(req, res, pengguna) {
    const body = req.body ?? {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Format body riwayat tidak valid.' })
    }

    let ukuranBody = 0
    try {
      ukuranBody = Buffer.byteLength(JSON.stringify(body), 'utf8')
    } catch {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Body riwayat tidak dapat diproses.' })
    }
    if (ukuranBody > MAKS_UKURAN_BODY_RIWAYAT_BYTE) {
      return res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Ukuran data riwayat melebihi batas maksimal.',
      })
    }

    const id = body.id ? String(body.id) : ''
    if (id && !UUID_RE.test(id)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'ID sesi tidak valid' })
    }

    // Menutup sesi (UC-13): status jadi 'selesai' + catat waktu berakhir.
    if (body.selesai === true) {
      if (!id) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'ID sesi wajib untuk menutup sesi' })
      const q = await queryFn(
        "UPDATE sessions SET status = 'selesai', ended_at = now() WHERE id = $1 AND user_id = $2 RETURNING id",
        [id, pengguna.id],
      )
      if (!q.rowCount) return res.status(404).json({ error: 'Sesi tidak ditemukan' })
      return res.status(200).json({ id, selesai: true })
    }

    if (body.pesan !== undefined && !Array.isArray(body.pesan)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Daftar pesan riwayat harus berupa array.' })
    }
    if (Array.isArray(body.pesan) && body.pesan.length > MAKS_PESAN) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: `Jumlah pesan dalam satu sesi melebihi batas maksimal (${MAKS_PESAN}).`,
      })
    }

    const judul = teks(body.judul, 120).trim() || 'Konsultasi'
    const data = JSON.stringify({ judul, pesan: bersihkanPesan(body.pesan) })
    if (Buffer.byteLength(data, 'utf8') > MAKS_UKURAN_DATA_JSON_BYTE) {
      return res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Ukuran isi riwayat yang disimpan melebihi batas maksimal (128 KB).',
      })
    }

    // Sesi yang sudah ada: perbarui isinya. Bila ID tidak dikenal (mis. baris
    // sudah dihapus di tab lain), lanjut dibuat baru agar chat tidak putus.
    if (id) {
      const q = await queryFn(
        'UPDATE sessions SET data_json = $3::jsonb WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, pengguna.id, data],
      )
      if (q.rowCount) return res.status(200).json({ id })
    }

    // session_token wajib unik & terisi: dipakai token acak dari Postgres.
    // $1 di-cast eksplisit karena dipakai dua tipe (uuid untuk user_id, text
    // untuk token) — tanpa cast, Postgres menolak dengan "inconsistent types".
    const baru = await queryFn(
      `INSERT INTO sessions (user_id, session_token, data_json)
       VALUES ($1::uuid, md5(random()::text || clock_timestamp()::text || $1::text), $2::jsonb)
       RETURNING id`,
      [pengguna.id, data],
    )
    return res.status(201).json({ id: baru.rows[0].id })
  }

  async function hapus(res, pengguna) {
    const q = await queryFn('DELETE FROM sessions WHERE user_id = $1 RETURNING id', [pengguna.id])
    return res.status(200).json({ dihapus: q.rowCount })
  }

  return async function handler(req, res) {
    if (cekKonfig()) {
      return res.status(500).json({ error: 'Konfigurasi layanan server belum lengkap.' })
    }

    const metode = String(req.method || 'GET').toUpperCase()
    if (!['GET', 'POST', 'DELETE'].includes(metode)) {
      return res.status(405).json({ error: 'Metode tidak didukung' })
    }

    try {
      const pengguna = await ambilPengguna(req)
      if (!pengguna) return res.status(401).json({ error: 'Sesi login berakhir, silakan masuk lagi' })

      // Rate limiting atomik per user_id sesuai kategori operasi (F6-M04)
      const konfigurasiLimit =
        metode === 'DELETE'
          ? { kunci: `riwayat:delete:${pengguna.id}`, maks: 10, jendelaDetik: 900 }
          : metode === 'POST'
            ? { kunci: `riwayat:write:${pengguna.id}`, maks: 60, jendelaDetik: 900 }
            : { kunci: `riwayat:read:${pengguna.id}`, maks: 60, jendelaDetik: 900 }

      const statusLimit = await rateLimitFn(
        konfigurasiLimit.kunci,
        { maks: konfigurasiLimit.maks, jendelaDetik: konfigurasiLimit.jendelaDetik, langsungTambah: true },
        queryFn,
      )
      if (!statusLimit.boleh) {
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak permintaan riwayat. Silakan tunggu beberapa saat.',
          retryAfterSeconds: statusLimit.retryAfterSeconds,
        })
      }

      if (metode === 'GET') return await ambil(req, res, pengguna)
      if (metode === 'POST') return await simpan(req, res, pengguna)
      return await hapus(res, pengguna)
    } catch (err) {
      if (err instanceof RateLimitUnavailableError || err?.code === 'RATE_LIMIT_UNAVAILABLE') {
        return res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error:
            err.message ||
            'Layanan keamanan sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.',
        })
      }
      console.error('[Riwayat API Error]', { code: err?.code || 'UNKNOWN' })
      return res.status(500).json({ error: 'Gagal memproses riwayat, coba lagi' })
    }
  }
}

export default buatHandlerRiwayat()

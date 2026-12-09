// POST /api/laporan — UC-14 Melaporkan Jawaban AI.
// Body: { alasan?, consultationId? } → 201 { ok: true, laporan: { id, status } }
// Wajib header Authorization: Bearer <token> (sesi aktif terverifikasi di DB — M-03).
// Hardening Fase 6B (F6-M04):
//   - Rate limiting atomik berbasis PostgreSQL per user_id (10/15m) & per IP (20/15m).
//   - Validasi ketat tipe/ukuran body (maks 8 KB), panjang `alasan` (maks 500 karakter),
//     dan format UUID opsional `consultationId`.
//   - Seluruh record laporan terikat ketat ke `user_id = pengguna.id`.
import { tanya } from '../lib/db.js'
import { ipDariPermintaan, verifikasiSesiAktif, konfigurasiKurang } from '../lib/auth.js'
import { cekRateLimit, RateLimitUnavailableError } from '../lib/rateLimit.js'

export const MAKS_UKURAN_BODY_LAPORAN_BYTE = 8 * 1024 // 8 KB
export const MAKS_PANJANG_ALASAN_LAPORAN = 500
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function buatHandlerLaporan(deps = {}) {
  const queryFn = deps.queryFn || tanya
  const cekKonfig = deps.konfigurasiKurang || konfigurasiKurang
  const rateLimitFn = deps.cekRateLimit || cekRateLimit
  const ambilPengguna =
    deps.verifikasiSesiAktif ||
    deps.penggunaDariPermintaan ||
    ((req) => verifikasiSesiAktif(req, queryFn))

  return async function handler(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Gunakan POST' })
    if (cekKonfig()) {
      return res.status(500).json({ error: 'Konfigurasi layanan server belum lengkap.' })
    }

    const body = req.body ?? {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Format body laporan tidak valid.' })
    }

    let ukuranBody = 0
    try {
      ukuranBody = Buffer.byteLength(JSON.stringify(body), 'utf8')
    } catch {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Body laporan tidak dapat diproses.' })
    }
    if (ukuranBody > MAKS_UKURAN_BODY_LAPORAN_BYTE) {
      return res.status(413).json({
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Ukuran laporan melebihi batas maksimal (8 KB).',
      })
    }

    try {
      const pengguna = await ambilPengguna(req)
      if (!pengguna) return res.status(401).json({ error: 'Sesi login berakhir, silakan masuk lagi' })

      const ip = ipDariPermintaan(req)
      const limitUser = await rateLimitFn(
        `laporan:user:${pengguna.id}`,
        { maks: 10, jendelaDetik: 900, langsungTambah: true },
        queryFn,
      )
      if (!limitUser.boleh) {
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak pengiriman laporan. Silakan tunggu beberapa saat.',
          retryAfterSeconds: limitUser.retryAfterSeconds,
        })
      }

      const limitIp = await rateLimitFn(
        `laporan:ip:${ip}`,
        { maks: 20, jendelaDetik: 900, langsungTambah: true },
        queryFn,
      )
      if (!limitIp.boleh) {
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: 'Terlalu banyak pengiriman laporan dari jaringan ini. Silakan tunggu beberapa saat.',
          retryAfterSeconds: limitIp.retryAfterSeconds,
        })
      }

      if (body.alasan !== undefined && body.alasan !== null && typeof body.alasan !== 'string') {
        return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Alasan laporan harus berupa teks.' })
      }
      const alasanMentah = typeof body.alasan === 'string' ? body.alasan.trim() : ''
      if (alasanMentah.length > MAKS_PANJANG_ALASAN_LAPORAN) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: `Alasan laporan terlalu panjang (maksimal ${MAKS_PANJANG_ALASAN_LAPORAN} karakter).`,
        })
      }
      const alasan = alasanMentah || 'Jawaban AI dirasa kurang tepat'

      const consultationId =
        body.consultationId !== undefined && body.consultationId !== null && body.consultationId !== ''
          ? String(body.consultationId).trim()
          : ''
      if (consultationId && !UUID_RE.test(consultationId)) {
        return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'ID konsultasi tidak valid.' })
      }

      const sessionId =
        body.sessionId !== undefined && body.sessionId !== null && body.sessionId !== ''
          ? String(body.sessionId).trim()
          : ''
      if (sessionId && !UUID_RE.test(sessionId)) {
        return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'ID sesi konsultasi tidak valid.' })
      }

      let consultationIdValid = null
      let alasanFinal = alasan

      if (consultationId) {
        const cekKonsultasi = await queryFn(
          'SELECT id FROM consultations WHERE id = $1 AND user_id = $2 LIMIT 1',
          [consultationId, pengguna.id],
        )
        if (!cekKonsultasi?.rows?.length) {
          return res.status(404).json({
            code: 'CONSULTATION_NOT_FOUND',
            error: 'Data konsultasi tidak ditemukan atau bukan milik akun Anda.',
          })
        }
        consultationIdValid = cekKonsultasi.rows[0].id
      } else if (sessionId) {
        const cekSesi = await queryFn(
          'SELECT id FROM sessions WHERE id = $1 AND user_id = $2 LIMIT 1',
          [sessionId, pengguna.id],
        )
        if (!cekSesi?.rows?.length) {
          return res.status(404).json({
            code: 'SESSION_NOT_FOUND',
            error: 'Sesi konsultasi tidak ditemukan atau bukan milik akun Anda.',
          })
        }
        // Tautkan ke baris consultations terbaru milik sesi tersebut bila tersedia
        const cekKonsultasiSesi = await queryFn(
          'SELECT id FROM consultations WHERE session_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 1',
          [sessionId, pengguna.id],
        )
        if (cekKonsultasiSesi?.rows?.length) {
          consultationIdValid = cekKonsultasiSesi.rows[0].id
        } else {
          // Catat referensi sesi secara aman tanpa melanggar FK consultations(id)
          const tagSesi = `[sesi:${sessionId}] `
          alasanFinal = `${tagSesi}${alasan}`.slice(0, MAKS_PANJANG_ALASAN_LAPORAN)
        }
      }

      const q = consultationIdValid
        ? await queryFn(
            'INSERT INTO reports (user_id, consultation_id, reason) VALUES ($1, $2, $3) RETURNING id, consultation_id, status',
            [pengguna.id, consultationIdValid, alasanFinal],
          )
        : await queryFn(
            'INSERT INTO reports (user_id, reason) VALUES ($1, $2) RETURNING id, status',
            [pengguna.id, alasanFinal],
          )
      return res.status(201).json({
        ok: true,
        laporan: {
          ...q.rows[0],
          ...(sessionId ? { sessionId } : {}),
        },
      })
    } catch (err) {
      if (err instanceof RateLimitUnavailableError || err?.code === 'RATE_LIMIT_UNAVAILABLE') {
        return res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error:
            err.message ||
            'Layanan keamanan sementara tidak tersedia. Silakan coba lagi beberapa saat lagi.',
        })
      }
      console.error('[Laporan API Error]', { code: err?.code || 'UNKNOWN' })
      return res.status(500).json({ error: 'Gagal mengirim laporan, coba lagi' })
    }
  }
}

export default buatHandlerLaporan()

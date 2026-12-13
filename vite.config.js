import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'
import { buatRequestApiLokal } from './lib/devProxy.js'

// base './' = path relatif, jadi aman di-hosting di mana saja
// (root domain, sub-folder, GitHub Pages, Netlify, Vercel, dsb.)
// Kalau pakai '/' absolut, aset jadi 404 saat di-live-kan di sub-folder.

// ---------------------------------------------------------------------------
// Plugin khusus dev: menjalankan handler di folder api/ langsung dari Vite.
//
// Tanpa ini, `npm run dev` (Vite) hanya menyajikan frontend. Request ke
// /api/chat dibalas 404, sehingga chat selalu jatuh ke mock lokal dan Supabase
// tidak pernah tersentuh. Dengan plugin ini, `npm run dev` sudah setara
// `vercel dev` untuk endpoint yang dipakai UI:
//
//   POST /api/chat            -> api/chat.js
//   POST /api/auth/register   -> api/auth/register.js
//
// Hanya aktif saat `vite dev` (apply: 'serve'). `vite build` dan hasil
// deploy di Vercel tidak terpengaruh. Tidak ada satu baris pun di dalam
// folder api/ yang diubah — handler-nya dipanggil apa adanya.
// ---------------------------------------------------------------------------
function apiLokalDev() {
  // Modul di-cache supaya koneksi pool pg tidak dibuat ulang tiap request.
  // Efek samping: setelah mengedit file di api/, restart dev server agar
  // perubahan terbaca.
  const modulCache = new Map()

  // Handler di api/ membaca process.env (GEMINI_API_KEY, DATABASE_URL,
  // JWT_SECRET). Vite tidak memuat kunci tanpa awalan VITE_ ke process.env,
  // jadi .env.local harus disuntik manual di sini.
  function suntikEnv(server) {
    const env = loadEnv(server.config.mode, server.config.envDir, '')
    for (const [kunci, nilai] of Object.entries(env)) {
      if (!process.env[kunci]) process.env[kunci] = nilai
    }
  }

  // '/api/chat' -> <root>/api/chat.js ; '/api/auth/verify-email' -> .../auth/[action].js
  function berkasHandler(url, akarApi) {
    const jalur = String(url || '').split('?')[0].replace(/\/+$/, '')
    if (!jalur.startsWith('/api/')) return null
    const segmen = jalur.slice('/api/'.length).split('/').filter(Boolean)
    // Selaraskan dengan aturan Vercel: jangan pernah mengekspos file/folder berawalan '_' atau '.'
    if (!segmen.length || segmen.some((s) => s.startsWith('_') || s.startsWith('.'))) return null
    const relatif = './' + segmen.join('/')
    const berkas = path.resolve(akarApi, relatif + '.js')
    // Cegah keluar dari folder api/ (mis. /api/../../.env.local)
    if (!berkas.startsWith(akarApi + path.sep)) return null
    if (fs.existsSync(berkas)) return berkas

    // Dukungan dynamic route Vercel: mis. /api/auth/verify-email -> api/auth/[action].js
    const dir = path.dirname(berkas)
    if (dir.startsWith(akarApi) && fs.existsSync(dir)) {
      const dinamis = path.join(dir, '[action].js')
      if (fs.existsSync(dinamis)) return dinamis
    }
    return null
  }

  function muatModul(berkas) {
    if (!modulCache.has(berkas)) modulCache.set(berkas, import(pathToFileURL(berkas).href))
    return modulCache.get(berkas)
  }

  // Tiruan objek res gaya Express/Vercel yang juga mendukung SSE streaming (write/flushHeaders/end).
  function tiruanRes(res) {
    return {
      get statusCode() {
        return res.statusCode
      },
      set statusCode(kode) {
        res.statusCode = kode
      },
      get headersSent() {
        return res.headersSent
      },
      get writableEnded() {
        return res.writableEnded
      },
      setHeader(kunci, nilai) {
        res.setHeader(kunci, nilai)
      },
      flushHeaders() {
        if (typeof res.flushHeaders === 'function') res.flushHeaders()
      },
      writeHead(kode, headers) {
        res.writeHead(kode, headers)
      },
      write(potongan) {
        if (res.writableEnded) return false
        return res.write(potongan)
      },
      end(potongan) {
        if (res.writableEnded) return
        res.end(potongan)
      },
      on(event, listener) {
        res.on(event, listener)
      },
      off(event, listener) {
        if (typeof res.off === 'function') res.off(event, listener)
        else res.removeListener(event, listener)
      },
      status(kode) {
        res.statusCode = kode
        return this
      },
      json(data) {
        if (res.writableEnded) return
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(data))
      },
    }
  }

  return {
    name: 'warismu-api-lokal',
    apply: 'serve',
    configureServer(server) {
      suntikEnv(server)
      const akarApi = path.resolve(server.config.root, 'api')

      server.middlewares.use((req, res, next) => {
        const berkas = berkasHandler(req.url, akarApi)
        if (!berkas) return next()

        let mentah = ''
        req.setEncoding('utf8')
        req.on('data', (potong) => {
          mentah += potong
        })
        req.on('error', () => next())
        req.on('end', async () => {
          let body = {}
          if (mentah.trim()) {
            try {
              body = JSON.parse(mentah)
            } catch {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              return res.end(JSON.stringify({ error: 'Body bukan JSON valid' }))
            }
          }
          try {
            const modul = await muatModul(berkas)
            const handler = modul.default ?? modul.handler
            if (typeof handler !== 'function') throw new Error('tidak ada export default')
            await handler(buatRequestApiLokal(req, body), tiruanRes(res))
          } catch (galat) {
            console.error('[api-lokal]', path.basename(berkas), galat)
            if (res.writableEnded) return
            if (res.headersSent) {
              res.end()
              return
            }
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ error: 'Handler api lokal gagal: ' + (galat?.message || galat) }))
          }
        })
      })

      server.httpServer?.once('listening', () => {
        const { logger } = server.config
        const tanda = (kunci) => (process.env[kunci] ? 'terisi' : 'KOSONG')
        logger.info('  API lokal: /api/chat + /api/auth/* + /api/donasi/* + /api/riwayat + /api/laporan + /api/kontak aktif')
        logger.info(
          `  Kunci api : GEMINI ${tanda('GEMINI_API_KEY')} | DEEPSEEK ${tanda('DEEPSEEK_API_KEY')} | OPENROUTER ${tanda('OPENROUTER_API_KEY')} | NVIDIA ${tanda('NVIDIA_API_KEY')} | OPENAI ${tanda('OPENAI_API_KEY')}`,
        )
        logger.info(
          `  Lainnya   : DATABASE_URL ${tanda('DATABASE_URL')} | JWT_SECRET ${tanda('JWT_SECRET')}`,
        )
        const providerEmail = String(process.env.EMAIL_PROVIDER || 'google_apps_script').trim().toLowerCase()
        logger.info(
          `  Email     : PROVIDER ${providerEmail} | GOOGLE_APPS_SCRIPT_URL ${tanda('GOOGLE_APPS_SCRIPT_URL')} | GOOGLE_APPS_SCRIPT_SECRET ${tanda('GOOGLE_APPS_SCRIPT_SECRET')}`,
        )
        const modeMidtrans = String(process.env.MIDTRANS_IS_PRODUCTION || 'false').trim().toLowerCase() === 'true' ? 'PRODUCTION' : 'SANDBOX'
        logger.info(
          `  Midtrans  : MODE ${modeMidtrans} | MIDTRANS_SERVER_KEY ${tanda('MIDTRANS_SERVER_KEY')} | VITE_MIDTRANS_CLIENT_KEY ${tanda('VITE_MIDTRANS_CLIENT_KEY')}`,
        )
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [vue(), apiLokalDev()],
})

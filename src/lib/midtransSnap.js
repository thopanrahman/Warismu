// Helper frontend integrasi Midtrans Snap (lazy script loader & API client donasi).
// Hanya menggunakan Client Key (publik) dari VITE_MIDTRANS_CLIENT_KEY.
// Server Key TIDAK PERNAH disentuh atau dikirim ke frontend.
import { headerAuth } from './akun.js'

export const MIN_DONASI = 5_000
export const MAX_DONASI = 50_000_000
export const PRESET_DONASI = Object.freeze([5_000, 10_000, 25_000, 50_000])
export const MAKS_NAMA_DONATUR = 80
export const MAKS_PESAN_DONATUR = 300
export const NAMA_DONATUR_DEFAULT = 'Hamba Allah'
const ORDER_ID_RE = /^WMU-DON-[A-Z0-9-]{8,48}$/
const TIMEOUT_API_MS = 18_000
const NAMA_ROUTE_TANPA_FLOATING_DONASI = new Set(['chat', 'panduan-detail', 'donasi'])

export function apakahModeSimulasiSandbox(isProduction = konfigurasiSnapFrontend().isProduction) {
  return !isProduction
}

// Validasi ketat bahwa redirectUrl berasal dari host resmi Midtrans sesuai mode aktif:
// - Mode Sandbox (isProduction === false): HANYA mengizinkan app.sandbox.midtrans.com
// - Mode Production (isProduction === true): HANYA mengizinkan app.midtrans.com
export function validasiUrlRedirectMidtrans(
  urlMentah,
  { isProduction = konfigurasiSnapFrontend().isProduction } = {},
) {
  const teks = String(urlMentah || '').trim()
  if (!teks) return ''
  try {
    const parsed = new URL(teks)
    if (parsed.protocol !== 'https:') return ''
    const hostDiharapkan = isProduction ? 'app.midtrans.com' : 'app.sandbox.midtrans.com'
    if (parsed.hostname.toLowerCase() !== hostDiharapkan) return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

// Alur checkout utama: arahkan langsung ke Hosted Snap Redirect URL resmi dari backend
export function arahkanKeCheckoutMidtrans(
  redirectUrl,
  {
    navigasiFn = (url) => window.location.assign(url),
    isProduction = konfigurasiSnapFrontend().isProduction,
  } = {},
) {
  const urlValid = validasiUrlRedirectMidtrans(redirectUrl, { isProduction })
  if (!urlValid) {
    return {
      ok: false,
      error: 'Tautan halaman pembayaran tidak tersedia atau tidak sesuai mode aktif. Silakan coba kembali beberapa saat lagi.',
    }
  }
  navigasiFn(urlValid)
  return { ok: true, url: urlValid }
}

// Menentukan apakah FloatingDonateButton boleh tampil pada route aktif.
// Memeriksa seluruh matched route (mendukung nested route), nama route, dan pola path.
export function bolehTampilFloatingDonasi(route) {
  if (!route) return false
  if (route.meta?.tanpaTombolDonasi) return false
  if (Array.isArray(route.matched) && route.matched.some((r) => r?.meta?.tanpaTombolDonasi)) {
    return false
  }
  const nama = String(route.name || '').trim().toLowerCase()
  if (NAMA_ROUTE_TANPA_FLOATING_DONASI.has(nama)) return false

  const jalur = String(route.path || '')
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '')
  if (jalur === '/chat' || jalur.startsWith('/chat/')) return false
  if (jalur.startsWith('/panduan/')) return false
  if (jalur === '/donasi' || jalur.startsWith('/donasi/')) return false
  return true
}

let janjiSnapScript = null

export function formatRupiah(nominal) {
  const n = Number(nominal)
  if (!Number.isFinite(n) || n <= 0) return 'Rp0'
  return `Rp${Math.round(n).toLocaleString('id-ID')}`
}

export function buatIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `don_${crypto.randomUUID().replace(/-/g, '')}`
  }
  return `don_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

export function urlSnapScript(isProduction = false) {
  return isProduction
    ? 'https://app.midtrans.com/snap/snap.js'
    : 'https://app.sandbox.midtrans.com/snap/snap.js'
}

// Mendukung createWebHashHistory(): order_id dari Midtrans finish redirect bisa berada di
// route.query (sesudah #) maupun window.location.search (sebelum #).
export function ekstrakOrderIdDariLokasi(route, win = typeof window !== 'undefined' ? window : null) {
  const dariRoute = String(route?.query?.order_id || route?.query?.orderId || '').trim()
  if (ORDER_ID_RE.test(dariRoute)) return dariRoute

  try {
    const search = win?.location?.search || ''
    if (search) {
      const params = new URLSearchParams(search)
      const dariSearch = String(params.get('order_id') || params.get('orderId') || '').trim()
      if (ORDER_ID_RE.test(dariSearch)) return dariSearch
    }
  } catch {
    /* abaikan */
  }
  return ''
}

export function konfigurasiSnapFrontend() {
  const clientKey = String(import.meta.env?.VITE_MIDTRANS_CLIENT_KEY || '').trim()
  const isProduction = String(import.meta.env?.VITE_MIDTRANS_IS_PRODUCTION || '').trim().toLowerCase() === 'true'
  return { clientKey, isProduction }
}

// Lazy-load Snap.js hanya saat dibutuhkan pada halaman /donasi
export function muatSnapScript({ clientKey, isProduction } = konfigurasiSnapFrontend()) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Midtrans Snap hanya dapat dimuat di browser.'))
  }
  if (window.snap && typeof window.snap.pay === 'function') {
    return Promise.resolve(window.snap)
  }
  if (!clientKey) {
    return Promise.reject(new Error('Konfigurasi Client Key Midtrans belum tersedia.'))
  }
  if (janjiSnapScript) return janjiSnapScript

  const src = urlSnapScript(isProduction)
  janjiSnapScript = new Promise((resolve, reject) => {
    const ada = document.querySelector(`script[data-warismu-midtrans-snap="1"]`)
    if (ada) {
      ada.addEventListener('load', () => resolve(window.snap))
      ada.addEventListener('error', () => {
        janjiSnapScript = null
        reject(new Error('Gagal memuat skrip pembayaran Midtrans Snap.'))
      })
      return
    }

    const skrip = document.createElement('script')
    skrip.src = src
    skrip.async = true
    skrip.setAttribute('data-client-key', clientKey)
    skrip.setAttribute('data-warismu-midtrans-snap', '1')
    skrip.onload = () => {
      if (window.snap && typeof window.snap.pay === 'function') {
        resolve(window.snap)
      } else {
        janjiSnapScript = null
        reject(new Error('Objek Midtrans Snap tidak tersedia setelah skrip dimuat.'))
      }
    }
    skrip.onerror = () => {
      skrip.remove()
      janjiSnapScript = null
      reject(new Error('Gagal memuat skrip pembayaran Midtrans Snap. Periksa koneksi internet Anda.'))
    }
    document.head.appendChild(skrip)
  })

  return janjiSnapScript
}

async function fetchJsonTimeout(url, opsi = {}) {
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), TIMEOUT_API_MS)
  try {
    const res = await fetch(url, { ...opsi, signal: kendali.signal })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
  } catch (err) {
    const isTimeout = err?.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      data: {
        error: isTimeout
          ? 'Permintaan melebihi batas waktu. Silakan coba lagi.'
          : 'Koneksi ke server gagal. Periksa internet Anda.',
      },
    }
  } finally {
    clearTimeout(batas)
  }
}

export function kirimBuatDonasi({ amount, donorName, donorMessage, idempotencyKey }) {
  return fetchJsonTimeout('/api/donasi/create', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...headerAuth(),
    },
    body: JSON.stringify({
      amount,
      donorName,
      donorMessage,
      idempotencyKey,
    }),
  })
}

export function ambilStatusDonasi(orderId) {
  return fetchJsonTimeout(`/api/donasi/status?order_id=${encodeURIComponent(orderId)}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
}

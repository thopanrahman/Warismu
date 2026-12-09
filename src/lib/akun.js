// Satu pintu untuk status akun di browser:
//   - Access Token (JWT 15 menit) disimpan di memori aplikasi (bukan di localStorage!)
//   - Refresh Token (7 hari) dikelola otomatis oleh browser dalam Cookie HttpOnly (/api/auth)
//   - Profil dasar user ({ id, nama, email }) disimpan di localStorage hanya sebagai penanda UI
//     untuk memicu silent refresh saat tab dimuat ulang dan sinkronisasi lintas-tab (M-07).
const KUNCI_PENGGUNA = 'warismu_user'
const KUNCI_TOKEN_LAMA = 'warismu_token'
const KUNCI_MIGRASI_CHAT = 'migrasi_chat'
const NAMA_CHANNEL_AUTH = 'warismu_auth_sync'
const DEFAULT_TIMEOUT_API_MS = 15_000

let accessTokenMemori = ''
let janjiRefreshAktif = null
let channelAuth = null
let sinkronSudahTerpasang = false

// Bersihkan sisa token lama di localStorage dari versi aplikasi sebelumnya (mitigasi XSS)
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(KUNCI_TOKEN_LAMA)
  }
} catch {
  /* abaikan */
}

export function ambilToken() {
  return accessTokenMemori
}

export function buatInisialNama(nama) {
  const kata = String(nama || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!kata.length) return '?'
  if (kata.length === 1) return kata[0].charAt(0).toUpperCase()
  return (kata[0].charAt(0) + kata[1].charAt(0)).toUpperCase()
}

export function ambilPengguna() {
  try {
    if (typeof localStorage === 'undefined') return null
    const mentah = localStorage.getItem(KUNCI_PENGGUNA)
    return mentah ? JSON.parse(mentah) : null
  } catch {
    return null
  }
}

function kabarkanPerubahanAuth() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    const evt =
      typeof Event === 'function' ? new Event('warismu:auth-changed') : { type: 'warismu:auth-changed' }
    window.dispatchEvent(evt)
  }
}

function kirimPesanAntarTab(pesan) {
  try {
    if (channelAuth && typeof channelAuth.postMessage === 'function') {
      channelAuth.postMessage(pesan)
    }
  } catch {
    /* abaikan jika BroadcastChannel tidak aktif */
  }
}

// Menangani sinkronisasi perubahan autentikasi dari tab lain (storage event & BroadcastChannel)
export function tanganiPerubahanAntarTab(event) {
  if (!event) return

  // Dari storage event (localStorage)
  if ('key' in event) {
    if (event.key !== KUNCI_PENGGUNA && event.key !== null) return
    if (!event.newValue) {
      accessTokenMemori = ''
      kabarkanPerubahanAuth()
      return
    }
    try {
      const lama = event.oldValue ? JSON.parse(event.oldValue) : null
      const baru = JSON.parse(event.newValue)
      if (!lama || lama.id !== baru?.id) {
        accessTokenMemori = ''
      }
    } catch {
      accessTokenMemori = ''
    }
    kabarkanPerubahanAuth()
    return
  }

  // Dari BroadcastChannel
  const tipe = event?.data?.type
  if (tipe === 'logout') {
    accessTokenMemori = ''
    kabarkanPerubahanAuth()
  } else if (tipe === 'login') {
    const userAktif = ambilPengguna()
    if (!userAktif || userAktif.id !== event?.data?.userId) {
      accessTokenMemori = ''
    }
    kabarkanPerubahanAuth()
  }
}

export function pasangSinkronisasiAntarTab() {
  if (sinkronSudahTerpasang || typeof window === 'undefined') return
  sinkronSudahTerpasang = true

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('storage', tanganiPerubahanAntarTab)
  }
  if (typeof BroadcastChannel === 'function') {
    try {
      channelAuth = new BroadcastChannel(NAMA_CHANNEL_AUTH)
      channelAuth.onmessage = tanganiPerubahanAntarTab
    } catch {
      channelAuth = null
    }
  }
}

export function lepaskanSinkronisasiAntarTab() {
  if (!sinkronSudahTerpasang) return
  sinkronSudahTerpasang = false
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('storage', tanganiPerubahanAntarTab)
  }
  if (channelAuth && typeof channelAuth.close === 'function') {
    try {
      channelAuth.close()
    } catch {
      /* abaikan */
    }
  }
  channelAuth = null
}

// Aktifkan sinkronisasi lintas-tab otomatis saat modul dimuat di browser
pasangSinkronisasiAntarTab()

export function simpanLogin(token, user) {
  accessTokenMemori = String(token || '')
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(KUNCI_TOKEN_LAMA)
      if (user) {
        localStorage.setItem(KUNCI_PENGGUNA, JSON.stringify(user))
      }
    }
  } catch {
    /* mode privat: chat tetap jalan */
  }
  kirimPesanAntarTab({ type: 'login', userId: user?.id ?? null })
  kabarkanPerubahanAuth()
}

export function bersihkanSesiLokal() {
  accessTokenMemori = ''
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(KUNCI_TOKEN_LAMA)
      localStorage.removeItem(KUNCI_PENGGUNA)
    }
  } catch {
    /* abaikan */
  }
  kirimPesanAntarTab({ type: 'logout' })
  kabarkanPerubahanAuth()
}

// Mencabut sesi di server (POST /api/auth/logout via cookie HttpOnly + Bearer sid)
// sekaligus membersihkan seluruh state autentikasi lokal & antar-tab.
export async function keluarAkun() {
  const authHeader = headerAuth()
  bersihkanSesiLokal()
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: '{}',
    })
  } catch {
    /* abaikan kesalahan jaringan saat logout */
  }
}

export function headerAuth() {
  const token = ambilToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// Meminta access token baru menggunakan cookie HttpOnly warismu_rt.
// Menggunakan single-flight promise agar beberapa request paralel tidak memicu race condition rotasi token.
export async function segarkanSesi() {
  if (janjiRefreshAktif) return janjiRefreshAktif

  janjiRefreshAktif = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) {
        bersihkanSesiLokal()
        return null
      }
      const data = await res.json()
      const tokenBaru = data.accessToken || data.token || ''
      if (!tokenBaru || !data.user) {
        bersihkanSesiLokal()
        return null
      }
      simpanLogin(tokenBaru, data.user)
      return tokenBaru
    } catch {
      return null
    } finally {
      janjiRefreshAktif = null
    }
  })()

  return janjiRefreshAktif
}

// Dipanggil saat bootstrap aplikasi: bila ada profil tersimpan tetapi memori belum punya access token,
// lakukan silent refresh di latar belakang.
export async function muatSesiAwal() {
  if (accessTokenMemori) return accessTokenMemori
  if (!ambilPengguna()) return null
  return segarkanSesi()
}

async function fetchDenganBatasWaktu(jalur, opsiFetch, timeoutMs) {
  if (!timeoutMs || opsiFetch.signal || typeof AbortController !== 'function') {
    return fetch(jalur, opsiFetch)
  }
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), timeoutMs)
  try {
    return await fetch(jalur, { ...opsiFetch, signal: kendali.signal })
  } finally {
    clearTimeout(batas)
  }
}

// Panggil endpoint API yang butuh login (M-08):
// - Jika access token di memori kosong (mis. sehabis F5), lakukan pra-refresh 1x.
//   Bila pra-refresh gagal, langsung kembalikan 401 tanpa mengirim request sia-sia & tanpa refresh ke-2!
// - Jika request tetap dibalas 401 dan belum disegarkan pada panggilan ini, lakukan silent refresh 1x
//   (berbagi single-flight janjiRefreshAktif antar request paralel) lalu ulangi request 1x.
export async function panggilApi(jalur, opsi = {}) {
  const {
    _sudahRefresh = false,
    timeoutMs = DEFAULT_TIMEOUT_API_MS,
    ...opsiFetch
  } = opsi

  let baruDisegarkan = false
  if (!accessTokenMemori && ambilPengguna()) {
    const tokenBaru = await segarkanSesi()
    baruDisegarkan = true
    if (!tokenBaru) {
      return {
        ok: false,
        status: 401,
        data: { code: 'SESSION_EXPIRED', error: 'Sesi login berakhir, silakan masuk lagi' },
      }
    }
  }

  const jalankanFetch = () =>
    fetchDenganBatasWaktu(
      jalur,
      {
        ...opsiFetch,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headerAuth(),
          ...(opsiFetch.headers || {}),
        },
      },
      timeoutMs,
    )

  let res = await jalankanFetch()

  // Jika 401 dan belum pernah mencoba refresh pada panggilan ini, coba refresh 1 kali
  if (res.status === 401 && !_sudahRefresh && !baruDisegarkan) {
    const tokenBaru = await segarkanSesi()
    if (tokenBaru) {
      res = await jalankanFetch()
    }
  }

  let data = {}
  try {
    data = await res.json()
  } catch {
    /* respons kosong / bukan JSON */
  }
  return { ok: res.ok, status: res.status, data }
}

export function adaMigrasiChatTertunda() {
  try {
    if (typeof sessionStorage === 'undefined') return false
    return Boolean(sessionStorage.getItem(KUNCI_MIGRASI_CHAT))
  } catch {
    return false
  }
}

// Migrasi sesi konsultasi tamu ke database user setelah login berhasil (UC-05, FR-28, M-09).
// PENTING: Data `migrasi_chat` di sessionStorage HANYA dihapus apabila server mengonfirmasi
// penyimpanan berhasil (res.ok). Bila API gagal atau offline, data tetap dipertahankan
// agar tidak hilang permanen dan dapat dicoba ulang.
export async function migrasiSesiTamu(tokenKustom = '') {
  let mentah = ''
  try {
    if (typeof sessionStorage === 'undefined') return { ok: true, dimigrasi: false }
    mentah = sessionStorage.getItem(KUNCI_MIGRASI_CHAT) || ''
  } catch {
    return { ok: true, dimigrasi: false }
  }

  if (!mentah) return { ok: true, dimigrasi: false }

  let pesan = []
  try {
    const parsed = JSON.parse(mentah)
    pesan = Array.isArray(parsed) ? parsed : parsed?.pesan || []
  } catch {
    // Payload rusak/tidak valid JSON -> bersihkan agar tidak gagal berulang
    try {
      sessionStorage.removeItem(KUNCI_MIGRASI_CHAT)
    } catch {
      /* abaikan */
    }
    return { ok: false, dimigrasi: false, error: 'Format data riwayat tamu tidak valid.' }
  }

  if (!Array.isArray(pesan) || pesan.length === 0) {
    try {
      sessionStorage.removeItem(KUNCI_MIGRASI_CHAT)
    } catch {
      /* abaikan */
    }
    return { ok: true, dimigrasi: false }
  }

  const judul = (pesan[0]?.teks || 'Konsultasi Tamu')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 38)
  const token = tokenKustom || ambilToken()
  if (!token) {
    return {
      ok: false,
      dimigrasi: false,
      error: 'Sesi autentikasi belum siap untuk memindahkan riwayat konsultasi tamu.',
    }
  }

  try {
    const res = await fetch('/api/riwayat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ judul, pesan }),
    })

    if (!res.ok) {
      return {
        ok: false,
        dimigrasi: false,
        status: res.status,
        error: 'Riwayat konsultasi tamu belum berhasil disimpan ke server. Data masih aman dan bisa dicoba ulang.',
      }
    }

    try {
      sessionStorage.removeItem(KUNCI_MIGRASI_CHAT)
    } catch {
      /* abaikan */
    }
    return { ok: true, dimigrasi: true }
  } catch (err) {
    console.error('[Migrasi] Gagal migrasi riwayat tamu:', err)
    return {
      ok: false,
      dimigrasi: false,
      error: 'Koneksi gagal saat memindahkan riwayat konsultasi tamu. Data tetap tersimpan sementara untuk dicoba ulang.',
    }
  }
}

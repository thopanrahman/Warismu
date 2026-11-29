// Satu pintu untuk status akun di browser:
//   - Access Token (JWT 15 menit) disimpan di memori aplikasi (bukan di localStorage!)
//   - Refresh Token (7 hari) dikelola otomatis oleh browser dalam Cookie HttpOnly (/api/auth)
//   - Profil dasar user ({ id, nama, email }) disimpan di localStorage hanya sebagai penanda UI
//     untuk memicu silent refresh saat tab dimuat ulang.
const KUNCI_PENGGUNA = 'warismu_user'
const KUNCI_TOKEN_LAMA = 'warismu_token'

let accessTokenMemori = ''
let janjiRefreshAktif = null

// Bersihkan sisa token lama di localStorage dari versi aplikasi sebelumnya (mitigasi XSS)
try {
  localStorage.removeItem(KUNCI_TOKEN_LAMA)
} catch {
  /* abaikan */
}

export function ambilToken() {
  return accessTokenMemori
}

export function ambilPengguna() {
  try {
    const mentah = localStorage.getItem(KUNCI_PENGGUNA)
    return mentah ? JSON.parse(mentah) : null
  } catch {
    return null
  }
}

function kabarkanPerubahanAuth() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event('warismu:auth-changed'))
  }
}

export function simpanLogin(token, user) {
  accessTokenMemori = String(token || '')
  try {
    localStorage.removeItem(KUNCI_TOKEN_LAMA)
    if (user) {
      localStorage.setItem(KUNCI_PENGGUNA, JSON.stringify(user))
    }
  } catch {
    /* mode privat: chat tetap jalan */
  }
  kabarkanPerubahanAuth()
}

export function bersihkanSesiLokal() {
  accessTokenMemori = ''
  try {
    localStorage.removeItem(KUNCI_TOKEN_LAMA)
    localStorage.removeItem(KUNCI_PENGGUNA)
  } catch {
    /* abaikan */
  }
  kabarkanPerubahanAuth()
}

// Mencabut refresh token di server (POST /api/auth/logout) sekaligus menghapus state lokal.
export async function keluarAkun() {
  bersihkanSesiLokal()
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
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

// Panggil endpoint API yang butuh login. Jika access token di memori kosong (mis. sehabis refresh F5)
// atau sudah kedaluwarsa (HTTP 401), otomatis lakukan silent refresh 1 kali dan ulangi request.
export async function panggilApi(jalur, opsi = {}) {
  if (!accessTokenMemori && ambilPengguna()) {
    await segarkanSesi()
  }

  const jalankanFetch = async () =>
    fetch(jalur, {
      ...opsi,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...headerAuth(),
        ...(opsi.headers || {}),
      },
    })

  let res = await jalankanFetch()

  // Jika 401 dan belum pernah mencoba refresh pada panggilan ini, coba refresh 1 kali
  if (res.status === 401 && !opsi._sudahRefresh) {
    const tokenBaru = await segarkanSesi()
    if (tokenBaru) {
      res = await fetch(jalur, {
        ...opsi,
        _sudahRefresh: true,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headerAuth(),
          ...(opsi.headers || {}),
        },
      })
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

// Migrasi sesi konsultasi tamu ke database user setelah login berhasil (UC-05, FR-28).
export async function migrasiSesiTamu(tokenKustom = '') {
  try {
    const mentah = sessionStorage.getItem('migrasi_chat')
    if (!mentah) return
    const parsed = JSON.parse(mentah)
    const pesan = Array.isArray(parsed) ? parsed : parsed?.pesan || []
    if (Array.isArray(pesan) && pesan.length > 0) {
      const judul = (pesan[0]?.teks || 'Konsultasi Tamu')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 38)
      const token = tokenKustom || ambilToken()
      if (token) {
        await fetch('/api/riwayat', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ judul, pesan }),
        })
      }
    }
  } catch (err) {
    console.error('[Migrasi] Gagal migrasi riwayat tamu:', err)
  } finally {
    try {
      sessionStorage.removeItem('migrasi_chat')
    } catch {
      /* abaikan */
    }
  }
}

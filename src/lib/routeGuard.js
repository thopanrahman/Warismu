// Helper murni untuk Vue Router navigation guard (M-07).
// Dipisahkan dari src/router/index.js agar dapat diuji langsung di Node.js tanpa memuat SFC Vue.
import { ambilPengguna } from './akun.js'

export function ruteRedirectAman(jalur, bawaan = '/chat') {
  const kandidat = String(jalur || '').trim()
  // Hanya izinkan path relatif internal (dimulai '/' tunggal, bukan '//', '/\', atau mengandung backslash/newline)
  if (
    kandidat.startsWith('/') &&
    !kandidat.startsWith('//') &&
    !kandidat.startsWith('/\\') &&
    !/[\r\n\\]/.test(kandidat)
  ) {
    return kandidat
  }
  return bawaan
}

export function evaluasiPenjagaRute(to, ambilUserFn = ambilPengguna) {
  const sudahMasuk = Boolean(ambilUserFn())

  // Rute yang membutuhkan autentikasi (siap pakai untuk halaman privat)
  if (to?.meta?.requiresAuth && !sudahMasuk) {
    return {
      name: 'masuk',
      query: { redirect: to.fullPath || to.path || '/chat' },
    }
  }

  // Rute khusus tamu (login/daftar/lupa-password): arahkan pengguna yang sudah login ke /chat
  if (to?.meta?.guestOnly && sudahMasuk) {
    return { name: 'chat' }
  }

  return true
}

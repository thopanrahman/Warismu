// ============================================================================
// SUITE REGRESI PENYESUAIAN BERANDA, KALKULATOR/PANDUAN, TANYA AI, & FOOTER
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  ambilPengguna,
  bersihkanSesiLokal,
  buatInisialNama,
  simpanLogin,
} from '../src/lib/akun.js'

const AKAR = process.cwd()

function baca(rel) {
  return fs.readFileSync(path.join(AKAR, rel), 'utf8')
}

test('T1: Sidebar tamu tanpa Mode Tamu, avatar & nama dinamis saat login, dan ChatPage sesuai Gambar 5 tanpa template', () => {
  const sidebar = baca('src/components/ChatSidebar.vue')
  assert.equal(sidebar.includes('Mode Tamu'), false)
  assert.equal(sidebar.includes('Riwayat tidak disimpan ke server'), false)
  assert.ok(sidebar.includes('Daftar Akun Gratis'))
  assert.ok(sidebar.includes('to="/daftar"'))
  assert.ok(sidebar.includes('data-testid="sidebar-user-avatar"'))
  assert.ok(sidebar.includes('data-testid="sidebar-user-name"'))
  assert.ok(sidebar.includes('warismu:auth-changed'))

  const chat = baca('src/pages/ChatPage.vue')
  assert.ok(chat.includes('Assalamualaikum. Ada yang bisa WarisMu bantu seputar pembagian waris?'))
  assert.ok(
    chat.includes(
      'Ceritakan kondisi keluarga Anda secara bebas dalam bahasa sehari-hari, atau tanyakan hal seputar hukum waris Islam.',
    ),
  )
  assert.ok(chat.includes('Ceritakan kondisi keluarga atau tanyakan hukum waris...'))
  assert.equal(chat.includes('contohPertanyaanAwal'), false)
  assert.equal(chat.includes('Hitung kasus keluarga'), false)
  assert.equal(chat.includes('Tanya hak anak angkat'), false)
  assert.ok(chat.includes("fetch('/api/chat'"), 'Integrasi API Chat AI wajib tetap utuh')
})

test('T2: Kartu ayat memakai #f1f7f4 tanpa kuning, tanpa Kaitan dengan Pembagian Waris, & tanpa disclaimer ganda', () => {
  const kalk = baca('src/components/KalkulatorFaraid.vue')
  const hasil = baca('src/components/HasilPerhitungan.vue')
  const kaidah = baca('src/components/KaidahSyariat.vue')
  const panduanDetail = baca('src/pages/PanduanDetailPage.vue')

  assert.equal(kalk.includes('Hasil Perhitungan Realtime'), false)
  assert.equal(kalk.includes('fa-scale-balanced'), false)
  assert.ok(kalk.includes('Hasil Perhitungan'))
  assert.ok(kalk.includes('<KaidahSyariat />'))

  assert.equal(hasil.includes('Rujukan Faraid'), false)
  assert.equal(hasil.includes("Berdasarkan Al-Qur'an"), false)
  assert.equal(hasil.includes('fa-scale-balanced'), false)
  assert.equal(hasil.includes('cetakLaporan'), false)
  assert.equal(hasil.includes('Catatan Hukum'), false)
  assert.ok(hasil.includes('Hasil Perhitungan'))
  assert.ok(hasil.includes('Rincian Pembagian Waris'))
  assert.ok(hasil.includes('salinRingkasan'))

  // Section Kaidah Syariat & 4 kartu prinsip telah dihapus; 3 ayat Al-Qur'an #f1f7f4 tetap utuh
  assert.equal(kaidah.includes('Kaidah Syariat'), false)
  assert.equal(kaidah.includes('Prinsip &amp; Istilah Penting Perhitungan Faraid'), false)
  assert.equal(kaidah.includes('Tuntaskan Kewajiban Harta Dahulu'), false)
  assert.equal(kaidah.includes('Ashabul Furudh &amp; Ashabah'), false)
  assert.equal(kaidah.includes('Zawil Arham &amp; Baitul Mal'), false)
  assert.equal(kaidah.includes('Konsep Hijab (Penghalang)'), false)
  assert.ok(kaidah.includes('bg-[#f1f7f4]'))
  assert.equal(kaidah.includes('bg-dalil-50'), false)
  assert.equal(kaidah.includes('Kaitan dengan Pembagian Waris'), false)
  assert.equal(kaidah.includes('Catatan Hukum dan Penggunaan'), false)
  assert.ok(kaidah.includes('QS. An-Nisa ayat 11'))
  assert.ok(kaidah.includes('QS. An-Nisa ayat 12'))
  assert.ok(kaidah.includes('QS. An-Nisa ayat 176'))
  assert.ok(kaidah.includes('dir="rtl"') && kaidah.includes('lang="ar"') && kaidah.includes('font-arabic'))

  // Metadata tanggal, menit baca, dan penulis dihapus dari kartu artikel Panduan
  const articleCard = baca('src/components/ArticleCard.vue')
  const panduanPage = baca('src/pages/PanduanPage.vue')
  assert.equal(articleCard.includes('artikel.tanggal'), false)
  assert.equal(articleCard.includes('artikel.estimasi'), false)
  assert.equal(articleCard.includes('artikel.penulis'), false)
  assert.equal(panduanPage.includes('artikelUtama.tanggal'), false)
  assert.equal(panduanPage.includes('artikelUtama.estimasi'), false)
  assert.equal(panduanPage.includes('artikelUtama.penulis'), false)

  // PanduanDetailPage dalil card juga hijau pucat #f1f7f4
  assert.ok(panduanDetail.includes('bg-[#f1f7f4]'))
  assert.equal(panduanDetail.includes('bg-dalil-50'), false)
})

test('T3: Beranda menempatkan Konsultasi AI sebagai CTA hijau utama & container Dasar Pembagian memakai orang-bingung.png', () => {
  const hero = baca('src/components/HeroSection.vue')
  const idxAi = hero.indexOf('to="/chat"')
  const idxKalk = hero.indexOf('to="/kalkulator"')
  assert.ok(idxAi >= 0 && idxKalk > idxAi)
  assert.match(hero, /data-testid="hero-cta-ai"[\s\S]*?bg-forest-900 text-white/)
  assert.match(hero, /data-testid="hero-cta-kalkulator"[\s\S]*?bg-white text-forest-950/)

  const home = baca('src/pages/HomePage.vue')
  assert.equal(home.includes('Prinsip 1'), false)
  assert.equal(home.includes('Prinsip 4'), false)
  assert.ok(home.includes('/images/orang-bingung.png'))
  assert.ok(home.includes('Mulai Konsultasi AI'))
  assert.ok(home.includes('Baca panduan lengkap ilmu waris'))
  assert.ok(fs.existsSync(path.join(AKAR, 'public/images/orang-bingung.png')))
})

test('T4: Disclaimer menyatu dengan Footer, 3 judul kolom seragam, & kontak footer hanya teks biasa', () => {
  const disclaimer = baca('src/components/LegalDisclaimer.vue')
  assert.ok(disclaimer.includes('Catatan Hukum dan Penggunaan'))
  assert.ok(
    disclaimer.includes(
      'Hasil kalkulator ini merupakan simulasi edukatif sebagai gambaran awal berdasarkan kaidah faraid dan Kompilasi Hukum Islam (KHI)',
    ),
  )
  assert.equal(disclaimer.includes('rounded-'), false, 'Disclaimer tidak boleh berupa card dengan border-radius')
  assert.equal(disclaimer.includes('bg-forest-900'), false, 'Disclaimer harus menyatu dengan background footer')

  const footer = baca('src/components/Footer.vue')
  assert.ok(footer.includes("import LegalDisclaimer from './LegalDisclaimer.vue'"))
  assert.ok(footer.includes('<LegalDisclaimer'))
  assert.ok(footer.includes('Kontak WarisMu'))
  assert.ok(footer.includes('Institut Teknologi Kalimantan'))
  assert.ok(footer.includes('WhatsApp: +62 823-5880-6211'))
  assert.ok(footer.includes('Email: warisanmu12@gmail.com'))

  // WhatsApp & Email di footer HANYA teks biasa (tanpa mailto / wa.me / kirim pesan)
  assert.equal(footer.includes('mailto:'), false, 'Email di footer tidak boleh berupa tautan mailto')
  assert.equal(footer.includes('wa.me'), false, 'WhatsApp di footer tidak boleh berupa tautan')
  assert.equal(footer.includes('Kirim Pesan'), false)
  assert.equal(footer.includes('github.com'), false)
  assert.equal(footer.includes('kpc.co.id'), false)

  // Ketiga judul kolom memiliki kelas tipografi persis sama
  const kelasJudul = 'class="text-xs font-bold uppercase tracking-widest text-forest-400"'
  assert.equal(footer.split(kelasJudul).length - 1, 3, 'Ketiga judul kolom footer wajib memakai tipografi seragam')
})

test('T5: Halaman Tentang menempatkan Konsultasi AI sebagai tombol hijau utama & Kalkulator Faraid sebagai tombol putih', () => {
  const about = baca('src/pages/AboutPage.vue')
  const posAi = about.indexOf('data-testid="about-cta-ai"')
  const posKalk = about.indexOf('data-testid="about-cta-kalkulator"')
  assert.ok(posAi >= 0 && posKalk > posAi)
  assert.match(about, /to="\/chat"[\s\S]*?data-testid="about-cta-ai"[\s\S]*?bg-forest-900 text-white/)
  assert.match(about, /to="\/kalkulator"[\s\S]*?data-testid="about-cta-kalkulator"[\s\S]*?bg-white text-forest-900/)
})

test('T6: Halaman Register menghapus kalimat migrasi otomatis tanpa merusak proses registrasi & verifikasi', () => {
  const reg = baca('src/pages/RegisterPage.vue')
  assert.equal(
    reg.includes('Konsultasi yang sedang berjalan otomatis tersimpan saat Anda masuk setelah verifikasi.'),
    false,
  )
  assert.ok(reg.includes("fetch('/api/auth/register'"))
  assert.ok(reg.includes("fetch('/api/auth/resend-verification'"))
})

test('T1-Dynamic: Inisial & identitas pengguna berubah dinamis saat login, logout, dan ganti akun', () => {
  const store = new Map()
  const events = []
  const origLS = globalThis.localStorage
  const origWin = globalThis.window

  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  globalThis.window = {
    dispatchEvent: (evt) => events.push(evt?.type || evt),
  }

  try {
    assert.equal(buatInisialNama('Ahmad Fauzan'), 'AF')
    assert.equal(buatInisialNama('Amina'), 'A')
    assert.equal(buatInisialNama('  Muhammad   Ilham   Hakim '), 'MI')
    assert.equal(buatInisialNama(''), '?')

    simpanLogin('tok-1', { id: 'u1', nama: 'Ahmad Fauzan', email: 'ahmad@example.com' })
    const u1 = ambilPengguna()
    assert.equal(u1.nama, 'Ahmad Fauzan')
    assert.equal(buatInisialNama(u1.nama), 'AF')
    assert.ok(events.includes('warismu:auth-changed'))

    bersihkanSesiLokal()
    assert.equal(ambilPengguna(), null)

    simpanLogin('tok-2', { id: 'u2', nama: 'Siti Aminah', email: 'siti@example.com' })
    const u2 = ambilPengguna()
    assert.equal(u2.nama, 'Siti Aminah')
    assert.equal(buatInisialNama(u2.nama), 'SA')

    bersihkanSesiLokal()
  } finally {
    if (origLS === undefined) delete globalThis.localStorage
    else globalThis.localStorage = origLS
    if (origWin === undefined) delete globalThis.window
    else globalThis.window = origWin
  }
})

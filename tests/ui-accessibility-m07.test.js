// ============================================================================
// SUITE REGRESI F6-M07 (TAHAP C) — INFOMODAL TRIGGER & HEADING AKSESIBILITAS
// ----------------------------------------------------------------------------
// Memverifikasi dua temuan LOW dari verifikasi browser F6-M07:
//   M07-01: HeroSection.vue memicu event `buka-modal` untuk membuka InfoModal
//           yang sudah terhubung di HomePage.vue dan dapat ditutup dengan aman.
//   M07-02: Halaman ChatPage.vue memiliki tepat 1 heading <h1> yang selalu tampil
//           pada header chat (empty state maupun percakapan aktif) dengan hierarki
//           heading semantik tanpa mengubah desain visual, konsisten dengan halaman lain.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const AKAR = process.cwd()

function bacaFile(relPath) {
  return fs.readFileSync(path.join(AKAR, relPath), 'utf8')
}

test('M07-01: HeroSection.vue memicu emit buka-modal yang terhubung penuh ke InfoModal di HomePage.vue', () => {
  const heroSrc = bacaFile('src/components/HeroSection.vue')
  const homeSrc = bacaFile('src/pages/HomePage.vue')
  const modalSrc = bacaFile('src/components/InfoModal.vue')

  // 1. HeroSection mendeklarasikan emit `buka-modal` dan benar-benar memicunya dari tombol interaktif
  assert.match(heroSrc, /defineEmits\(\s*\[\s*['"]buka-modal['"]\s*\]\s*\)/)
  assert.match(
    heroSrc,
    /<button[\s\S]*?type="button"[\s\S]*?@click="(?:\$)?emit\('buka-modal'\)"[\s\S]*?<\/button>/,
    'HeroSection.vue wajib memiliki tombol interaktif yang memicu emit buka-modal',
  )

  // 2. HomePage.vue menghubungkan @buka-modal ke state modalTerbuka dan meneruskannya ke InfoModal
  assert.ok(homeSrc.includes('<HeroSection @buka-modal="modalTerbuka = true" />'))
  assert.ok(homeSrc.includes('<InfoModal :terbuka="modalTerbuka" @tutup="modalTerbuka = false" />'))

  // 3. InfoModal.vue menjaga aksesibilitas dialog (role="dialog", aria-modal, Escape, dan emit tutup)
  assert.ok(modalSrc.includes('role="dialog"'))
  assert.ok(modalSrc.includes('aria-modal="true"'))
  assert.ok(modalSrc.includes("e.key === 'Escape'"))
  assert.ok(modalSrc.includes("@click=\"$emit('tutup')\""))
})

test('M07-02: ChatPage.vue memiliki tepat 1 elemen <h1> pada header chat yang selalu dirender dan hierarki heading valid', () => {
  const chatSrc = bacaFile('src/pages/ChatPage.vue')
  const templateChat = chatSrc.slice(chatSrc.indexOf('<template>'))

  // Pastikan tepat ada 1 elemen <h1> pada template ChatPage.vue
  const h1Matches = templateChat.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) || []
  assert.equal(h1Matches.length, 1, 'ChatPage.vue wajib memiliki tepat 1 elemen <h1>')

  // Pastikan <h1> berada pada header chat ("Konsultasi Waris AI") agar tampil di semua state (empty & active)
  // serta mempertahankan kelas tipografi visual semula (tanpa mengubah tampilan)
  const h1 = h1Matches[0]
  assert.ok(h1.includes('Konsultasi Waris AI'), 'Heading utama halaman chat wajib berisi judul Konsultasi Waris AI')
  assert.ok(h1.includes('font-display'), '<h1> wajib mempertahankan kelas font-display')
  assert.ok(h1.includes('text-sm sm:text-base'), '<h1> wajib mempertahankan ukuran teks visual header chat')

  // Pastikan <h1> muncul sebelum blok empty-state <h2> (hierarki h1 -> h2 -> h3 valid)
  const posH1 = templateChat.indexOf('<h1')
  const posH2 = templateChat.indexOf('<h2')
  const posH3 = templateChat.indexOf('<h3')
  assert.ok(posH1 >= 0 && posH2 > posH1 && posH3 > posH2, 'Urutan heading ChatPage.vue wajib h1 -> h2 -> h3')

  // Verifikasi konsistensi keberadaan <h1> di halaman rute utama lainnya
  for (const rel of [
    'src/components/HeroSection.vue',
    'src/pages/KalkulatorPage.vue',
    'src/pages/AboutPage.vue',
    'src/pages/PanduanPage.vue',
    'src/pages/ContactPage.vue',
    'src/pages/LoginPage.vue',
    'src/pages/RegisterPage.vue',
    'src/pages/ForgotPasswordPage.vue',
    'src/pages/ResetPasswordPage.vue',
    'src/pages/VerifyEmailPage.vue',
  ]) {
    const src = bacaFile(rel)
    assert.match(src, /<h1\b/, `${rel} wajib tetap memiliki elemen <h1>`)
  }
})

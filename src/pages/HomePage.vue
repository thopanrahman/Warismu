<script setup>
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import HeroSection from '../components/HeroSection.vue'
import HowItWorks from '../components/HowItWorks.vue'
import ArticleCard from '../components/ArticleCard.vue'
import InfoModal from '../components/InfoModal.vue'
import { daftarPanduan } from '../data/panduan.js'

const modalTerbuka = ref(false)
const artikelUnggulan = daftarPanduan.slice(0, 3)
</script>

<template>
  <div class="w-full">
    <!-- 1. Hero Section + Orientasi Cepat -->
    <HeroSection @buka-modal="modalTerbuka = true" />

    <!-- 2. Pengenalan Dua Fitur Utama WarisMu -->
    <section class="py-16 sm:py-20 bg-canvas border-b border-forest-900/10">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="max-w-3xl mb-10">
          <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
            Dua Fitur Utama
          </p>
          <h2 class="font-display text-3xl sm:text-4xl font-bold text-forest-950 mt-2 tracking-tight">
            Pilih Cara yang Paling Nyaman untuk Anda
          </h2>
          <p class="text-ink-600 text-base mt-3 leading-relaxed">
            Gunakan formulir Kalkulator Waris untuk hitungan cepat yang terstruktur, atau gunakan Tanya AI untuk berdiskusi dan bertanya dengan bahasa sehari-hari.
          </p>
        </div>

        <div class="grid gap-6 md:grid-cols-2">
          <!-- Fitur 1: Kalkulator Waris -->
          <div class="p-7 sm:p-8 rounded-2xl bg-white border border-forest-900/12 shadow-card flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-3 mb-5">
                <div class="w-12 h-12 rounded-xl bg-forest-100 text-forest-900 grid place-items-center text-xl">
                  <i class="fa-solid fa-calculator" aria-hidden="true"></i>
                </div>
                <span class="text-xs font-bold text-forest-800">Formulir Terstruktur</span>
              </div>
              <h3 class="font-display font-bold text-2xl text-ink-900 mb-2.5">
                Kalkulator Waris Islam
              </h3>
              <p class="text-ink-600 text-sm leading-relaxed">
                Masukkan nominal harta, potongan hutang, biaya pemakaman, wasiat, serta jumlah ahli waris yang masih hidup. Anda langsung melihat porsi, nominal per orang, grafik perbandingan, dan rujukan ayatnya.
              </p>
              <ul class="mt-4 space-y-1.5 text-xs text-ink-700">
                <li class="flex items-center gap-2">
                  <i class="fa-solid fa-check text-forest-700 text-[11px]" aria-hidden="true"></i>
                  <span>Hitung otomatis sesuai Al-Qur'an dan KHI</span>
                </li>
                <li class="flex items-center gap-2">
                  <i class="fa-solid fa-check text-forest-700 text-[11px]" aria-hidden="true"></i>
                  <span>Hasil dapat disalin, dicetak, atau dilanjutkan ke Tanya AI</span>
                </li>
              </ul>
            </div>
            <div class="mt-6 pt-5 border-t border-forest-900/10 flex flex-wrap items-center justify-between gap-3">
              <span class="text-xs text-ink-500 font-medium">Tanpa perlu daftar akun</span>
              <RouterLink
                to="/kalkulator"
                class="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-forest-900 text-white font-bold text-xs hover:bg-forest-800 transition-colors shadow-subtle"
              >
                <span>Buka Kalkulator</span>
              </RouterLink>
            </div>
          </div>

          <!-- Fitur 2: Tanya AI WarisMu -->
          <div class="p-7 sm:p-8 rounded-2xl bg-white border border-forest-900/12 shadow-card flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-3 mb-5">
                <div class="w-12 h-12 rounded-xl bg-forest-50 text-forest-800 grid place-items-center text-xl">
                  <i class="fa-solid fa-comments" aria-hidden="true"></i>
                </div>
                <span class="text-xs font-bold text-forest-800">Bahasa Sehari-hari</span>
              </div>
              <h3 class="font-display font-bold text-2xl text-ink-900 mb-2.5">
                Tanya AI WarisMu
              </h3>
              <p class="text-ink-600 text-sm leading-relaxed">
                Tanyakan hal seputar hukum waris Islam atau ceritakan kondisi keluarga dengan kalimat biasa. Asisten AI menjawab secara bertahap dan memandu jika masih ada data yang perlu dilengkapi.
              </p>
              <ul class="mt-4 space-y-1.5 text-xs text-ink-700">
                <li class="flex items-center gap-2">
                  <i class="fa-solid fa-check text-forest-700 text-[11px]" aria-hidden="true"></i>
                  <span>Bisa tanya istilah, aturan, maupun cerita kasus keluarga</span>
                </li>
                <li class="flex items-center gap-2">
                  <i class="fa-solid fa-check text-forest-700 text-[11px]" aria-hidden="true"></i>
                  <span>Simpan riwayat percakapan secara gratis jika masuk akun</span>
                </li>
              </ul>
            </div>
            <div class="mt-6 pt-5 border-t border-forest-900/10 flex flex-wrap items-center justify-between gap-3">
              <span class="text-xs text-ink-500 font-medium">Bisa langsung dicoba</span>
              <RouterLink
                to="/chat"
                class="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl border border-forest-900/20 bg-forest-50 text-forest-950 font-bold text-xs hover:bg-forest-100 transition-colors"
              >
                <span>Mulai Tanya AI</span>
              </RouterLink>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 3 & 4. Panduan Cara Menggunakan Kalkulator & Chatbot AI + Contoh -->
    <HowItWorks />

    <!-- 5. Prinsip Dasar Waris Islam (Ringkas & Bahasa Sederhana) -->
    <section class="py-16 sm:py-20 bg-canvas border-b border-forest-900/10">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="grid lg:grid-cols-12 gap-10 items-start">
          <div class="lg:col-span-5 space-y-4">
            <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
              Dasar Pembagian
            </p>
            <h2 class="font-display text-3xl sm:text-4xl font-bold text-forest-950 tracking-tight leading-tight">
              Mengapa Aturan Waris Islam Membantu Menjaga Kerukunan Keluarga?
            </h2>
            <p class="text-ink-600 text-sm sm:text-base leading-relaxed">
              Ilmu waris Islam (faraid) memberi kejelasan porsi tiap anggota keluarga sehingga pembagian harta lebih adil, terbuka, dan terhindar dari perselisihan.
            </p>
            <div class="pt-1">
              <RouterLink
                to="/panduan"
                class="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-forest-900 hover:text-forest-700 underline underline-offset-4"
              >
                Baca panduan lengkap ilmu waris
              </RouterLink>
            </div>
          </div>

          <div class="lg:col-span-7 grid gap-4 sm:grid-cols-2">
            <div class="p-5 rounded-2xl bg-white border border-forest-900/10 shadow-subtle">
              <p class="text-xs font-bold text-forest-800 uppercase tracking-wider">Prinsip 1</p>
              <h3 class="font-bold text-base text-ink-900 mt-1 mb-1.5">Aturan Jelas dari Al-Qur'an</h3>
              <p class="text-xs text-ink-600 leading-relaxed">
                Besaran bagian waris sudah ditetapkan dalam Al-Qur'an sehingga tidak mudah dipengaruhi kepentingan pribadi, kecuali seluruh ahli waris sepakat berdamai secara ikhlas.
              </p>
            </div>

            <div class="p-5 rounded-2xl bg-white border border-forest-900/10 shadow-subtle">
              <p class="text-xs font-bold text-forest-800 uppercase tracking-wider">Prinsip 2</p>
              <h3 class="font-bold text-base text-ink-900 mt-1 mb-1.5">Hak Perempuan Dijamin</h3>
              <p class="text-xs text-ink-600 leading-relaxed">
                Ibu, istri, dan anak perempuan memiliki bagian pasti yang dijamin oleh ajaran Islam dan diakui dalam Kompilasi Hukum Islam (KHI).
              </p>
            </div>

            <div class="p-5 rounded-2xl bg-white border border-forest-900/10 shadow-subtle">
              <p class="text-xs font-bold text-forest-800 uppercase tracking-wider">Prinsip 3</p>
              <h3 class="font-bold text-base text-ink-900 mt-1 mb-1.5">Selaras dengan Tanggung Jawab Nafkah</h3>
              <p class="text-xs text-ink-600 leading-relaxed">
                Perbandingan 2:1 antara anak laki-laki dan anak perempuan sejalan dengan kewajiban laki-laki menafkahi keluarga dalam syariat Islam.
              </p>
            </div>

            <div class="p-5 rounded-2xl bg-white border border-forest-900/10 shadow-subtle">
              <p class="text-xs font-bold text-forest-800 uppercase tracking-wider">Prinsip 4</p>
              <h3 class="font-bold text-base text-ink-900 mt-1 mb-1.5">Diakui Hukum di Indonesia</h3>
              <p class="text-xs text-ink-600 leading-relaxed">
                KHI Buku II Pasal 171 sampai 193 menjadi rujukan Pengadilan Agama di Indonesia dalam menetapkan pembagian waris keluarga Muslim.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 6. Bacaan Pendukung dari Panduan -->
    <section class="py-16 sm:py-20 bg-white border-b border-forest-900/10">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex flex-wrap items-end justify-between gap-4 mb-10">
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
              Panduan &amp; Bacaan
            </p>
            <h2 class="font-display text-3xl sm:text-4xl font-bold text-forest-950 mt-2 tracking-tight">
              Bacaan Penting Seputar Waris
            </h2>
          </div>
          <RouterLink
            to="/panduan"
            class="inline-flex items-center gap-2 px-5 py-2.5 min-h-[40px] rounded-xl border border-forest-900/20 text-forest-900 font-bold text-xs hover:bg-forest-50 transition-colors"
          >
            <span>Lihat Semua Panduan</span>
          </RouterLink>
        </div>

        <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <ArticleCard v-for="a in artikelUnggulan" :key="a.id" :artikel="a" />
        </div>
      </div>
    </section>

    <!-- 7. CTA Penutup -->
    <section class="py-16 bg-canvas">
      <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="relative bg-forest-950 rounded-3xl p-8 sm:p-12 text-center text-white overflow-hidden shadow-float">
          <h2 class="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white max-w-2xl mx-auto">
            Siap Menghitung atau Bertanya Tentang Warisan Keluarga Anda?
          </h2>
          <p class="text-forest-200/85 text-sm sm:text-base mt-3 max-w-xl mx-auto leading-relaxed">
            Mulai langsung dari Kalkulator Waris atau Tanya AI. Gratis, tanpa kewajiban mendaftar akun, dan setiap hasil dilengkapi rujukan hukumnya.
          </p>
          <div class="mt-7 flex flex-wrap justify-center gap-3">
            <RouterLink
              to="/kalkulator"
              class="inline-flex items-center gap-2 px-7 py-3.5 min-h-[46px] rounded-xl bg-white text-forest-950 font-bold text-sm hover:bg-forest-50 transition-colors shadow-subtle"
            >
              <i class="fa-solid fa-calculator text-xs" aria-hidden="true"></i>
              <span>Buka Kalkulator Waris</span>
            </RouterLink>
            <RouterLink
              to="/chat"
              class="inline-flex items-center gap-2 px-7 py-3.5 min-h-[46px] rounded-xl bg-forest-900 text-white border border-forest-700 font-bold text-sm hover:bg-forest-800 transition-colors"
            >
              <i class="fa-solid fa-comments text-xs text-forest-300" aria-hidden="true"></i>
              <span>Tanya AI WarisMu</span>
            </RouterLink>
          </div>
        </div>
      </div>
    </section>

    <!-- Modal Informasi Faraid -->
    <InfoModal :terbuka="modalTerbuka" @tutup="modalTerbuka = false" />
  </div>
</template>

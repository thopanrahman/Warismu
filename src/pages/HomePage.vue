<script setup>
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import HeroSection from '../components/HeroSection.vue'
import ArticleCard from '../components/ArticleCard.vue'
import InfoModal from '../components/InfoModal.vue'
import { daftarPanduan } from '../data/panduan.js'

const modalTerbuka = ref(false)
const artikelUnggulan = daftarPanduan.slice(0, 3)
</script>

<template>
  <div class="w-full">
    <!-- 1. Hero Section -->
    <HeroSection @buka-modal="modalTerbuka = true" />

    <!-- 2. Dasar Pembagian: Teks di Kiri + Visual Pria Berpikir dengan Gradasi Halus di Kanan -->
    <section
      data-testid="home-dasar-pembagian"
      class="relative overflow-hidden bg-white border-b border-forest-900/10"
    >
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="grid lg:grid-cols-12 items-center gap-8 lg:gap-0">
          <!-- Area Teks (Kiri) -->
          <div class="lg:col-span-6 py-14 sm:py-20 lg:pr-10 space-y-5 relative z-10">
            <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
              Dasar Pembagian
            </p>
            <h2 class="font-display text-3xl sm:text-4xl font-bold text-forest-950 tracking-tight leading-tight">
              Mengapa Aturan Waris Islam Membantu Menjaga Kerukunan Keluarga?
            </h2>
            <p class="text-ink-600 text-sm sm:text-base leading-relaxed">
              Ilmu waris Islam (faraid) memberi kejelasan porsi tiap anggota keluarga sehingga pembagian harta lebih adil, terbuka, dan terhindar dari perselisihan. Cukup ceritakan kondisi keluarga Anda pada Konsultasi AI WarisMu untuk memahami hak masing-masing secara tenang.
            </p>
            <div class="pt-1 flex flex-wrap items-center gap-4 sm:gap-5">
              <RouterLink
                to="/chat"
                data-testid="home-dasar-cta-ai"
                class="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-forest-900 text-white font-bold text-xs sm:text-sm hover:bg-forest-800 transition-colors shadow-subtle"
              >
                <i class="fa-solid fa-comments text-xs" aria-hidden="true"></i>
                <span>Mulai Konsultasi AI</span>
              </RouterLink>
              <RouterLink
                to="/panduan"
                data-testid="home-dasar-link-panduan"
                class="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-forest-900 hover:text-forest-700 underline underline-offset-4"
              >
                Baca panduan lengkap ilmu waris
              </RouterLink>
            </div>
          </div>

          <!-- Area Visual (Kanan) — Menyatu halus ke latar putih -->
          <div class="lg:col-span-6 relative h-72 sm:h-96 lg:h-[420px] -mx-4 sm:-mx-6 lg:mx-0">
            <img
              src="/images/orang-bingung.png"
              alt="Seorang pria muslim sedang berpikir mengenai pembagian waris keluarga"
              class="w-full h-full object-cover object-[center_20%] opacity-80"
              loading="lazy"
            />
            <!-- Gradasi lembut sisi kiri agar menyatu mulus dengan area teks putih -->
            <div
              class="hidden lg:block absolute inset-y-0 left-0 w-2/5 bg-gradient-to-r from-white via-white/80 to-transparent pointer-events-none"
              aria-hidden="true"
            ></div>
            <!-- Overlay putih tipis agar nada foto tetap terang dan editorial -->
            <div
              class="absolute inset-0 bg-gradient-to-t from-white/40 via-white/15 to-white/25 lg:bg-white/20 pointer-events-none"
              aria-hidden="true"
            ></div>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. Bacaan Pendukung dari Panduan -->
    <section class="py-16 sm:py-20 bg-canvas border-b border-forest-900/10">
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
            class="inline-flex items-center gap-2 px-5 py-2.5 min-h-[40px] rounded-xl border border-forest-900/20 bg-white text-forest-900 font-bold text-xs hover:bg-forest-50 transition-colors"
          >
            <span>Lihat Semua Panduan</span>
          </RouterLink>
        </div>

        <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <ArticleCard v-for="a in artikelUnggulan" :key="a.id" :artikel="a" />
        </div>
      </div>
    </section>

    <!-- 4. CTA Penutup -->
    <section class="py-16 bg-canvas">
      <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="relative bg-forest-950 rounded-3xl p-8 sm:p-12 text-center text-white overflow-hidden shadow-float">
          <h2 class="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white max-w-2xl mx-auto">
            Siap Berkonsultasi atau Menghitung Warisan Keluarga Anda?
          </h2>
          <p class="text-forest-200/85 text-sm sm:text-base mt-3 max-w-xl mx-auto leading-relaxed">
            Mulai langsung dari Konsultasi AI atau gunakan Kalkulator Faraid. Gratis, tanpa kewajiban mendaftar akun, dan setiap hasil dilengkapi rujukan hukumnya.
          </p>
          <div class="mt-7 flex flex-wrap justify-center gap-3">
            <RouterLink
              to="/chat"
              class="inline-flex items-center gap-2 px-7 py-3.5 min-h-[46px] rounded-xl bg-forest-700 text-white border border-forest-600 font-bold text-sm hover:bg-forest-600 transition-colors shadow-subtle"
            >
              <i class="fa-solid fa-comments text-xs" aria-hidden="true"></i>
              <span>Konsultasi AI</span>
            </RouterLink>
            <RouterLink
              to="/kalkulator"
              class="inline-flex items-center gap-2 px-7 py-3.5 min-h-[46px] rounded-xl bg-white text-forest-950 font-bold text-sm hover:bg-forest-50 transition-colors shadow-subtle"
            >
              <i class="fa-solid fa-calculator text-xs text-forest-700" aria-hidden="true"></i>
              <span>Buka Kalkulator Faraid</span>
            </RouterLink>
          </div>
        </div>
      </div>
    </section>

    <!-- 5. Dukungan Pengembangan Sukarela -->
    <section
      data-testid="home-dukung-warismu"
      class="pb-12 sm:pb-16 pt-2 bg-canvas"
    >
      <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div
          class="rounded-3xl bg-gradient-to-br from-cream via-paper to-sage-50 border border-forest-900/10 shadow-card p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6 md:gap-10"
        >
          <div class="space-y-2.5 max-w-2xl">
            <span
              class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-dalil-50 border border-dalil-200/80 text-[11px] font-bold uppercase tracking-wider text-dalil-700"
            >
              <i class="fa-solid fa-heart text-dalil-500 text-[10px]" aria-hidden="true"></i>
              <span>Dukungan Sukarela</span>
            </span>
            <h2 class="font-display text-2xl sm:text-3xl font-bold text-forest-950 tracking-tight leading-snug">
              Dukung Pengembangan WarisMu
            </h2>
            <p class="text-ink-600 text-sm sm:text-base leading-relaxed">
              WarisMu hadir untuk membantu masyarakat memahami pembagian warisan Islam dengan lebih mudah. Jika platform ini memberikan manfaat bagi Anda, dukungan sukarela Anda dapat membantu kami terus mengembangkan dan menyempurnakan WarisMu.
            </p>
          </div>
          <div class="shrink-0">
            <RouterLink
              to="/donasi"
              data-testid="home-cta-donasi"
              class="w-full md:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded-xl border border-forest-900/20 bg-white text-forest-900 font-bold text-sm hover:bg-forest-900 hover:text-white hover:border-forest-900 transition-all shadow-subtle"
            >
              <i class="fa-solid fa-hand-holding-heart text-xs text-dalil-500" aria-hidden="true"></i>
              <span>Dukung WarisMu</span>
            </RouterLink>
          </div>
        </div>
      </div>
    </section>

    <!-- Modal Informasi Faraid -->
    <InfoModal :terbuka="modalTerbuka" @tutup="modalTerbuka = false" />
  </div>
</template>

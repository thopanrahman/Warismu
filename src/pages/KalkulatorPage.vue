<script setup>
import { RouterLink } from 'vue-router'
import KalkulatorFaraid from '../components/KalkulatorFaraid.vue'
</script>

<template>
  <div class="w-full bg-canvas py-8 sm:py-12">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <!-- Breadcrumb & Header Editorial -->
      <div class="max-w-3xl mb-10">
        <div class="flex items-center gap-2 text-xs font-bold text-ink-500 mb-3">
          <RouterLink to="/" class="hover:text-forest-900 transition-colors">Beranda</RouterLink>
          <span class="text-ink-300">/</span>
          <span class="text-forest-900">Kalkulator Faraid</span>
        </div>

        <h1 class="font-display text-3xl sm:text-5xl font-bold text-forest-950 tracking-tight leading-[1.1]">
          Simulasi Waris Islam Presisi dan Terpercaya
        </h1>
        <p class="mt-4 text-base sm:text-lg text-ink-600 leading-relaxed">
          Hitung bagian masing-masing ahli waris secara transparan berdasarkan Al-Qur’an (QS. An-Nisa: 11, 12, 176)
          dan Kompilasi Hukum Islam (KHI). Isi angka harta dan komposisi keluarga di bawah untuk melihat rincian seketika.
        </p>

        <!-- Banner switch ke Konsultasi AI -->
        <div class="mt-5 inline-flex flex-wrap items-center gap-2 px-4 py-2.5 rounded-xl bg-forest-50 border border-forest-900/10 text-xs text-ink-700">
          <i class="fa-solid fa-comments text-forest-700" aria-hidden="true"></i>
          <span>Lebih nyaman menceritakan kondisi keluarga secara bebas?</span>
          <RouterLink to="/chat" class="font-bold text-forest-900 underline hover:text-forest-700">
            Mulai Konsultasi AI &rarr;
          </RouterLink>
        </div>
      </div>

      <!-- Komponen Kalkulator Utama (Form, Hasil Perhitungan, Kaidah Syariat, Dalil, & Catatan Hukum) -->
      <KalkulatorFaraid />
    </div>
  </div>
</template>

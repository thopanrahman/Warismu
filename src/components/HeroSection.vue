<script setup>
import { RouterLink } from 'vue-router'

defineEmits(['buka-modal'])

function gulirKePanduan() {
  document.getElementById('panduan-penggunaan')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <section class="relative overflow-hidden bg-canvas py-12 sm:py-16 lg:py-20 border-b border-forest-900/10">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="grid gap-10 lg:grid-cols-12 lg:items-center">
        <!-- Kolom Kiri: Pengenalan Utama WarisMu -->
        <div class="lg:col-span-7">
          <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
            Asisten Waris Islam untuk Keluarga Indonesia
          </p>

          <h1 class="font-display text-3xl sm:text-5xl lg:text-[3.25rem] font-bold text-forest-950 mt-2.5 tracking-tight leading-[1.12]">
            Hitung dan Pahami Pembagian Waris Islam dengan Jelas.
          </h1>

          <p class="mt-4 text-base sm:text-lg text-ink-600 leading-relaxed max-w-2xl">
            WarisMu membantu keluarga Muslim menghitung hak waris sesuai aturan Al-Qur'an dan Kompilasi Hukum Islam (KHI). Anda bisa menghitung langsung lewat formulir Kalkulator Waris atau bertanya ke Asisten AI dengan bahasa sehari-hari.
          </p>

          <!-- Dua CTA Utama -->
          <div class="mt-7 flex flex-wrap items-center gap-3">
            <RouterLink
              to="/kalkulator"
              class="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 min-h-[46px] rounded-xl bg-forest-900 text-white font-bold text-sm hover:bg-forest-800 transition-colors shadow-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40"
            >
              <i class="fa-solid fa-calculator text-xs" aria-hidden="true"></i>
              <span>Buka Kalkulator Waris</span>
            </RouterLink>

            <RouterLink
              to="/chat"
              class="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 min-h-[46px] rounded-xl border border-forest-900/20 bg-white text-forest-950 font-bold text-sm hover:bg-forest-50 hover:border-forest-900/35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
            >
              <i class="fa-solid fa-comments text-xs text-forest-700" aria-hidden="true"></i>
              <span>Tanya AI Sekarang</span>
            </RouterLink>
          </div>

          <!-- Tautan Edukasi Ringkas (Memicu InfoModal) & Tautan Panduan Penggunaan -->
          <div class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-forest-800 hover:text-forest-950 underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30 rounded-md"
              @click="$emit('buka-modal')"
            >
              <i class="fa-solid fa-circle-question text-xs text-forest-700" aria-hidden="true"></i>
              <span>Apa itu Ilmu Faraid?</span>
            </button>

            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-ink-600 hover:text-forest-950 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30 rounded-md"
              @click="gulirKePanduan"
            >
              <i class="fa-solid fa-list-ol text-xs text-forest-700" aria-hidden="true"></i>
              <span>Lihat cara menggunakan WarisMu</span>
            </button>
          </div>
        </div>

        <!-- Kolom Kanan: Panduan Cepat "Mulai dari Mana?" -->
        <div class="lg:col-span-5">
          <div class="bg-white rounded-2xl border border-forest-900/12 p-5 sm:p-6 shadow-card">
            <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
              Baru Pertama Kali? Mulai dari Sini
            </p>
            <p class="text-sm font-bold text-forest-950 mt-1">
              Pilih fitur sesuai kebutuhan Anda saat ini
            </p>

            <div class="mt-4 divide-y divide-forest-900/10">
              <RouterLink
                to="/kalkulator"
                class="group flex items-start gap-3.5 py-3.5 first:pt-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
              >
                <span class="w-10 h-10 rounded-xl bg-forest-900 text-white grid place-items-center text-sm shrink-0 mt-0.5">
                  <i class="fa-solid fa-calculator" aria-hidden="true"></i>
                </span>
                <div class="min-w-0 flex-1">
                  <p class="font-bold text-sm text-forest-950 group-hover:text-forest-700 transition-colors">
                    Kalkulator Waris
                  </p>
                  <p class="text-xs text-ink-600 mt-0.5 leading-relaxed">
                    Cocok jika Anda sudah tahu perkiraan harta dan daftar keluarga yang masih hidup, lalu ingin langsung melihat pembagiannya.
                  </p>
                </div>
              </RouterLink>

              <RouterLink
                to="/chat"
                class="group flex items-start gap-3.5 py-3.5 last:pb-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
              >
                <span class="w-10 h-10 rounded-xl bg-forest-100 text-forest-900 grid place-items-center text-sm shrink-0 mt-0.5">
                  <i class="fa-solid fa-comments" aria-hidden="true"></i>
                </span>
                <div class="min-w-0 flex-1">
                  <p class="font-bold text-sm text-forest-950 group-hover:text-forest-700 transition-colors">
                    Tanya AI WarisMu
                  </p>
                  <p class="text-xs text-ink-600 mt-0.5 leading-relaxed">
                    Cocok jika Anda ingin bertanya aturan waris Islam atau menceritakan kondisi keluarga secara santai untuk dibantu langkah demi langkah.
                  </p>
                </div>
              </RouterLink>
            </div>

            <div class="mt-4 pt-3.5 border-t border-forest-900/10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-ink-600">
              <span class="inline-flex items-center gap-1.5">
                <i class="fa-solid fa-check text-forest-700" aria-hidden="true"></i>
                Gratis tanpa wajib daftar akun
              </span>
              <span class="inline-flex items-center gap-1.5">
                <i class="fa-solid fa-book-quran text-forest-700" aria-hidden="true"></i>
                Rujukan QS. An-Nisa &amp; KHI
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

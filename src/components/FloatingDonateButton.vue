<script setup>
import { RouterLink } from 'vue-router'

defineProps({
  tampil: { type: Boolean, default: true },
})
</script>

<template>
  <Transition name="fade">
    <RouterLink
      v-if="tampil"
      to="/donasi"
      data-testid="floating-donate-btn"
      aria-label="Dukung Pengembangan WarisMu"
      style="bottom: max(1rem, env(safe-area-inset-bottom)); right: max(1rem, env(safe-area-inset-right));"
      class="fixed z-40 no-print sm:!bottom-6 sm:!right-6 inline-flex items-center gap-2 rounded-full bg-forest-900 text-white border border-forest-700/70 shadow-float px-3.5 py-2.5 sm:px-5 sm:py-3 min-h-[44px] text-xs sm:text-sm font-bold tracking-tight hover:bg-forest-800 hover:-translate-y-0.5 hover:shadow-card-hover active:scale-95 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
    >
      <span
        class="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white/10 grid place-items-center shrink-0"
        aria-hidden="true"
      >
        <i class="fa-solid fa-hand-holding-heart text-dalil-200 text-xs sm:text-sm"></i>
      </span>
      <span class="whitespace-nowrap">Dukung WarisMu</span>
    </RouterLink>
  </Transition>
</template>

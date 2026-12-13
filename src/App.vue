<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import Navbar from './components/Navbar.vue'
import Footer from './components/Footer.vue'
import FloatingDonateButton from './components/FloatingDonateButton.vue'
import { bolehTampilFloatingDonasi } from './lib/midtransSnap.js'

const route = useRoute()
const tampilFooter = computed(() => !route.meta.tanpaFooter)
const tampilTombolDonasi = computed(() => bolehTampilFloatingDonasi(route))
</script>

<template>
  <div class="min-h-screen flex flex-col bg-canvas text-ink selection:bg-forest-100 selection:text-forest-900">
    <Navbar />
    <main class="flex-1 flex flex-col">
      <router-view v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component :is="Component" />
        </transition>
      </router-view>
    </main>
    <Footer v-if="tampilFooter" />
    <FloatingDonateButton :tampil="tampilTombolDonasi" />
  </div>
</template>

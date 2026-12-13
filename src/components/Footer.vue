<script setup>
import { RouterLink } from 'vue-router'
import BrandLogo from './BrandLogo.vue'
import LegalDisclaimer from './LegalDisclaimer.vue'

const tahun = new Date().getFullYear()
</script>

<template>
  <footer class="bg-forest-950 text-white border-t border-forest-900/30 mt-20 no-print">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
      <!-- Baris Utama Footer: Identitas + Tiga Kolom Seragam (Layanan, Informasi, Kontak WarisMu) -->
      <div class="grid gap-10 sm:grid-cols-2 lg:grid-cols-12 items-start">
        <!-- Identitas WarisMu (4 Kolom) -->
        <div class="sm:col-span-2 lg:col-span-4 space-y-3.5">
          <RouterLink to="/" class="inline-flex items-center gap-3">
            <BrandLogo class="w-10 h-10 brightness-110" />
            <span class="font-display font-bold text-2xl tracking-tight text-white">WarisMu</span>
          </RouterLink>
          <p class="text-sm text-forest-200/80 leading-relaxed max-w-sm">
            Asisten edukasi dan konsultasi waris Islam (faraid) untuk membantu keluarga memahami pembagian warisan secara adil, transparan, dan tenang.
          </p>
        </div>

        <!-- Kolom 1: Layanan -->
        <div class="lg:col-span-2 space-y-3">
          <p
            data-testid="footer-heading-layanan"
            class="text-xs font-bold uppercase tracking-widest text-forest-400"
          >
            Layanan
          </p>
          <ul class="space-y-2 text-sm text-forest-200/90">
            <li>
              <RouterLink to="/chat" class="hover:text-white transition-colors">
                Konsultasi AI
              </RouterLink>
            </li>
            <li>
              <RouterLink to="/kalkulator" class="hover:text-white transition-colors">
                Kalkulator Faraid
              </RouterLink>
            </li>
            <li>
              <RouterLink to="/panduan" class="hover:text-white transition-colors">
                Panduan Waris
              </RouterLink>
            </li>
          </ul>
        </div>

        <!-- Kolom 2: Informasi -->
        <div class="lg:col-span-2 space-y-3">
          <p
            data-testid="footer-heading-informasi"
            class="text-xs font-bold uppercase tracking-widest text-forest-400"
          >
            Informasi
          </p>
          <ul class="space-y-2 text-sm text-forest-200/90">
            <li>
              <RouterLink to="/tentang" class="hover:text-white transition-colors">
                Tentang WarisMu
              </RouterLink>
            </li>
            <li>
              <RouterLink to="/kontak" class="hover:text-white transition-colors">
                Hubungi Kami
              </RouterLink>
            </li>
            <li>
              <RouterLink to="/donasi" class="hover:text-white transition-colors">
                Dukung Pengembangan WarisMu
              </RouterLink>
            </li>
            <li>
              <RouterLink to="/daftar" class="hover:text-white transition-colors">
                Daftar Akun
              </RouterLink>
            </li>
          </ul>
        </div>

        <!-- Kolom 3: Kontak WarisMu (Hanya Teks Informasi Biasa, Tanpa Link) -->
        <div data-testid="footer-kontak-info" class="sm:col-span-2 lg:col-span-4 space-y-3">
          <p
            data-testid="footer-heading-kontak"
            class="text-xs font-bold uppercase tracking-widest text-forest-400"
          >
            Kontak WarisMu
          </p>
          <ul class="space-y-2 text-sm text-forest-200/90">
            <li>Institut Teknologi Kalimantan</li>
            <li>WhatsApp: +62 823-5880-6211</li>
            <li class="break-words">Email: warisanmu12@gmail.com</li>
          </ul>
        </div>
      </div>

      <!-- Disclaimer Global Menyatu dengan Footer -->
      <LegalDisclaimer />

      <!-- Copyright -->
      <div class="pt-6 border-t border-forest-900/60 flex flex-wrap items-center justify-between gap-4 text-xs text-forest-400">
        <p>&copy; {{ tahun }} WarisMu. Semua hak dilindungi undang-undang.</p>
        <p class="text-[11px] text-forest-500">
          Dirancang dengan ketenangan dan keadilan syariat untuk keluarga Indonesia.
        </p>
      </div>
    </div>
  </footer>
</template>

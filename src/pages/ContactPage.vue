<script setup>
import ContactForm from '../components/ContactForm.vue'

const kanal = [
  {
    ikon: 'fa-solid fa-envelope',
    judul: 'Surat Elektronik',
    nilai: 'warisanmu12@gmail.com',
    href: 'mailto:warisanmu12@gmail.com',
    eksternal: false,
  },
  {
    ikon: 'fa-brands fa-whatsapp',
    judul: 'WhatsApp Bantuan',
    nilai: '+62 823-5880-6211',
    href: 'https://wa.me/6282358806211',
    eksternal: true,
  },
  {
    ikon: 'fa-solid fa-location-dot',
    judul: 'Afiliasi Kampus',
    nilai: 'Institut Teknologi Kalimantan',
    href: null,
    eksternal: false,
  },
]
</script>

<template>
  <div class="w-full bg-canvas py-10 sm:py-16">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <!-- Header Editorial -->
      <div class="max-w-3xl mb-12">
        <span class="text-xs font-bold uppercase tracking-wider text-forest-800">
          Layanan &amp; Bantuan
        </span>
        <h1 class="font-display text-3xl sm:text-5xl font-bold text-forest-950 mt-2 tracking-tight leading-[1.12]">
          Ada Pertanyaan atau Masukan Syariat?
        </h1>
        <p class="mt-4 text-base sm:text-lg text-ink-600 leading-relaxed">
          Kami senantiasa terbuka menerima keluhan, pertanyaan, diskusi kasus faraid, maupun koreksi rujukan hukum demi penyempurnaan platform WarisMu.
        </p>
      </div>

      <!-- Dua Kolom: Info Kontak & Formulir -->
      <div class="grid gap-8 lg:grid-cols-12 items-start">
        <!-- Kolom Kiri: Info Kanal (5 Kolom) -->
        <div class="lg:col-span-5 space-y-4">
          <template v-for="k in kanal" :key="k.judul">
            <a
              v-if="k.href"
              :href="k.href"
              :target="k.eksternal ? '_blank' : undefined"
              :rel="k.eksternal ? 'noopener noreferrer' : undefined"
              class="p-5 rounded-2xl bg-white border border-forest-900/10 shadow-card flex items-center gap-4 hover:border-forest-900/25 hover:shadow-card-hover transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
            >
              <span class="w-12 h-12 rounded-xl bg-forest-50 text-forest-900 grid place-items-center text-lg shrink-0">
                <i :class="k.ikon" aria-hidden="true"></i>
              </span>
              <div class="min-w-0">
                <p class="text-[11px] font-bold uppercase tracking-wider text-ink-500">{{ k.judul }}</p>
                <p class="font-bold text-sm text-forest-950 mt-0.5 break-words">{{ k.nilai }}</p>
              </div>
            </a>

            <div
              v-else
              class="p-5 rounded-2xl bg-white border border-forest-900/10 shadow-card flex items-center gap-4"
            >
              <span class="w-12 h-12 rounded-xl bg-forest-50 text-forest-900 grid place-items-center text-lg shrink-0">
                <i :class="k.ikon" aria-hidden="true"></i>
              </span>
              <div class="min-w-0">
                <p class="text-[11px] font-bold uppercase tracking-wider text-ink-500">{{ k.judul }}</p>
                <p class="font-bold text-sm text-forest-950 mt-0.5 break-words">{{ k.nilai }}</p>
              </div>
            </div>
          </template>

          <!-- Jam Kerja / Layanan -->
          <div class="p-6 rounded-2xl bg-forest-950 text-white shadow-float space-y-2">
            <div class="flex items-center gap-2 text-forest-300 text-xs font-bold uppercase tracking-wider">
              <i class="fa-solid fa-clock" aria-hidden="true"></i>
              <span>Waktu Operasional</span>
            </div>
            <p class="font-display font-bold text-lg text-white">Senin - Jumat, 09.00 - 17.00 WITA</p>
            <p class="text-xs text-forest-200/80 leading-relaxed">
              Pesan dan keluhan yang masuk di luar jam operasional akan ditanggapi pada hari kerja berikutnya melalui email balasan.
            </p>
          </div>
        </div>

        <!-- Kolom Kanan: Form Kontak (7 Kolom) -->
        <div class="lg:col-span-7">
          <ContactForm />
        </div>
      </div>
    </div>
  </div>
</template>

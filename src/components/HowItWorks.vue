<script setup>
import { RouterLink, useRouter } from 'vue-router'

const router = useRouter()

const langkahKalkulator = [
  {
    nomor: 1,
    judul: 'Buka halaman Kalkulator Waris',
    detail: 'Pilih menu Kalkulator Waris di bagian atas atau tekan tombol di bawah.',
  },
  {
    nomor: 2,
    judul: 'Masukkan total harta peninggalan',
    detail: 'Ketik perkiraan nilai harta yang ditinggalkan pewaris dalam Rupiah.',
  },
  {
    nomor: 3,
    judul: 'Masukkan potongan kewajiban jika ada',
    detail: 'Isi hutang pewaris, biaya pemakaman, dan wasiat (maksimal 1/3 harta). Kosongkan jika tidak ada.',
  },
  {
    nomor: 4,
    judul: 'Pilih pewaris dan daftar ahli waris',
    detail: 'Tentukan pewaris (laki-laki atau perempuan), lalu isi jumlah keluarga inti atau kerabat lain yang masih hidup.',
  },
  {
    nomor: 5,
    judul: 'Klik "Hitung Pembagian Waris"',
    detail: 'Sistem langsung menghitung bagian setiap ahli waris sesuai aturan Al-Qur\'an dan KHI.',
  },
  {
    nomor: 6,
    judul: 'Pelajari rincian hasilnya',
    detail: 'Lihat potongan kewajiban, nominal per orang, dan dasar hukumnya. Hasil bisa disalin, dicetak, atau ditanyakan ke AI.',
  },
]

const langkahChatbot = [
  {
    nomor: 1,
    judul: 'Buka halaman Tanya AI',
    detail: 'Masuk ke menu Tanya AI. Anda bisa langsung bertanya tanpa perlu mendaftar akun terlebih dahulu.',
  },
  {
    nomor: 2,
    judul: 'Tulis pertanyaan atau cerita keluarga Anda',
    detail: 'Tanyakan aturan hukum waris Islam atau ceritakan susunan keluarga dan harta dengan bahasa sehari-hari.',
  },
  {
    nomor: 3,
    judul: 'Baca penjelasan yang muncul bertahap',
    detail: 'Asisten AI akan menuliskan jawaban secara bertahap lengkap dengan dasar hukumnya.',
  },
  {
    nomor: 4,
    judul: 'Lanjutkan dengan pertanyaan berikutnya',
    detail: 'Jika masih ada hal yang belum jelas atau data yang perlu dilengkapi, lanjutkan percakapan pada kolom yang sama.',
  },
]

const contohPertanyaanAi = [
  'Bagaimana pembagian warisan jika pewaris meninggalkan istri dan dua anak laki-laki?',
  'Apa perbedaan ahli waris laki-laki dan perempuan?',
  'Apa yang harus diselesaikan sebelum harta warisan dibagikan?',
]

const contohSimulasiSingkat = [
  { ahliWaris: 'Istri (1 orang)', bagian: '1/8 bagian pasti', nominal: 'Rp 30.000.000' },
  { ahliWaris: 'Ibu kandung (1 orang)', bagian: '1/6 bagian pasti', nominal: 'Rp 40.000.000' },
  { ahliWaris: 'Anak laki-laki (2 orang)', bagian: 'Sisa (2 bagian/orang)', nominal: 'Rp 136.000.000' },
  { ahliWaris: 'Anak perempuan (1 orang)', bagian: 'Sisa (1 bagian)', nominal: 'Rp 34.000.000' },
]

function cobaPertanyaanDiChat(pertanyaan) {
  try {
    sessionStorage.setItem('konsultasi_prefill', pertanyaan)
  } catch (e) {
    console.error(e)
  }
  router.push('/chat')
}
</script>

<template>
  <section id="panduan-penggunaan" class="py-16 sm:py-24 bg-white border-b border-forest-900/10 scroll-mt-24">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16 sm:space-y-20">
      <!-- Header Bagian Panduan -->
      <div class="max-w-3xl">
        <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
          Panduan Menggunakan WarisMu
        </p>
        <h2 class="font-display text-3xl sm:text-4xl font-bold text-forest-950 mt-2 tracking-tight leading-tight">
          Langkah Sederhana Memakai Kalkulator &amp; Tanya AI
        </h2>
        <p class="text-ink-600 text-base mt-3 leading-relaxed">
          Ikuti panduan di bawah ini agar Anda langsung paham cara mengisi data di kalkulator atau mulai bertanya kepada asisten AI.
        </p>
      </div>

      <!-- ALUR 1: CARA MENGGUNAKAN KALKULATOR WARIS -->
      <div class="grid gap-8 lg:grid-cols-12 lg:items-start">
        <!-- Daftar 6 Langkah -->
        <div class="lg:col-span-7">
          <div class="flex items-center gap-3 mb-5">
            <span class="w-10 h-10 rounded-xl bg-forest-900 text-white grid place-items-center text-sm shrink-0">
              <i class="fa-solid fa-calculator" aria-hidden="true"></i>
            </span>
            <div>
              <p class="text-xs font-bold uppercase tracking-wider text-forest-700">Fitur 1</p>
              <h3 class="font-display font-bold text-2xl text-forest-950">
                Cara Menggunakan Kalkulator Waris
              </h3>
            </div>
          </div>

          <ol class="space-y-3.5">
            <li
              v-for="item in langkahKalkulator"
              :key="item.nomor"
              class="flex items-start gap-3.5 p-4 rounded-xl bg-canvas border border-forest-900/10"
            >
              <span class="w-7 h-7 rounded-lg bg-forest-900 text-white font-mono font-bold text-xs grid place-items-center shrink-0 mt-0.5">
                {{ item.nomor }}
              </span>
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">{{ item.judul }}</p>
                <p class="text-xs text-ink-600 mt-1 leading-relaxed">{{ item.detail }}</p>
              </div>
            </li>
          </ol>
        </div>

        <!-- Contoh Hasil Singkat Kalkulator -->
        <div class="lg:col-span-5 lg:mt-14">
          <div class="rounded-2xl bg-forest-50/70 border border-forest-900/12 p-5 sm:p-6">
            <p class="text-xs font-bold uppercase tracking-wider text-forest-800">
              Gambaran Hasil di Kalkulator
            </p>
            <p class="font-display font-bold text-lg text-forest-950 mt-1">
              Contoh: Suami Wafat, Harta Bersih Rp 240.000.000
            </p>
            <p class="text-xs text-ink-600 mt-1 leading-relaxed">
              Meninggalkan 1 istri, ibu kandung, 2 anak laki-laki, dan 1 anak perempuan.
            </p>

            <dl class="mt-4 divide-y divide-forest-900/10 bg-white rounded-xl border border-forest-900/10 px-4">
              <div
                v-for="row in contohSimulasiSingkat"
                :key="row.ahliWaris"
                class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5 text-xs"
              >
                <dt class="min-w-0">
                  <span class="font-bold text-ink-900 block">{{ row.ahliWaris }}</span>
                  <span class="text-[11px] text-ink-500">{{ row.bagian }}</span>
                </dt>
                <dd class="font-mono font-bold text-forest-900 tabular-nums text-right">
                  {{ row.nominal }}
                </dd>
              </div>
            </dl>

            <p class="text-[11px] text-ink-500 mt-3 leading-relaxed">
              Saat Anda membuka kalkulator, formulir akan kosong dan siap diisi dengan data keluarga Anda sendiri.
            </p>

            <div class="mt-5">
              <RouterLink
                to="/kalkulator"
                class="w-full inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-forest-900 text-white font-bold text-xs hover:bg-forest-800 transition-colors shadow-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40"
              >
                <i class="fa-solid fa-calculator text-xs" aria-hidden="true"></i>
                <span>Coba Kalkulator Waris Sekarang</span>
              </RouterLink>
            </div>
          </div>
        </div>
      </div>

      <!-- Garis Pemisah -->
      <hr class="border-forest-900/10" />

      <!-- ALUR 2: CARA MENGGUNAKAN CHATBOT AI WARISMU -->
      <div class="grid gap-8 lg:grid-cols-12 lg:items-start">
        <!-- Daftar 4 Langkah -->
        <div class="lg:col-span-6">
          <div class="flex items-center gap-3 mb-5">
            <span class="w-10 h-10 rounded-xl bg-forest-100 text-forest-900 grid place-items-center text-sm shrink-0">
              <i class="fa-solid fa-comments" aria-hidden="true"></i>
            </span>
            <div>
              <p class="text-xs font-bold uppercase tracking-wider text-forest-700">Fitur 2</p>
              <h3 class="font-display font-bold text-2xl text-forest-950">
                Cara Menggunakan Tanya AI WarisMu
              </h3>
            </div>
          </div>

          <ol class="space-y-3.5">
            <li
              v-for="item in langkahChatbot"
              :key="item.nomor"
              class="flex items-start gap-3.5 p-4 rounded-xl bg-canvas border border-forest-900/10"
            >
              <span class="w-7 h-7 rounded-lg bg-forest-800 text-white font-mono font-bold text-xs grid place-items-center shrink-0 mt-0.5">
                {{ item.nomor }}
              </span>
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">{{ item.judul }}</p>
                <p class="text-xs text-ink-600 mt-1 leading-relaxed">{{ item.detail }}</p>
              </div>
            </li>
          </ol>
        </div>

        <!-- Contoh Pertanyaan Siap Klik -->
        <div class="lg:col-span-6 lg:mt-14">
          <div class="rounded-2xl bg-forest-950 text-white p-5 sm:p-7 shadow-card">
            <p class="text-xs font-bold uppercase tracking-wider text-forest-300">
              Contoh Pertanyaan untuk AI
            </p>
            <h4 class="font-display font-bold text-xl text-white mt-1">
              Bingung mau mulai bertanya apa? Klik salah satu contoh ini:
            </h4>
            <p class="text-xs text-forest-200/85 mt-1.5 leading-relaxed">
              Pertanyaan yang Anda pilih akan langsung disiapkan di kolom Tanya AI agar Anda bisa segera mencobanya.
            </p>

            <div class="mt-4 space-y-2.5">
              <button
                v-for="(pertanyaan, idx) in contohPertanyaanAi"
                :key="idx"
                type="button"
                class="w-full text-left p-3.5 rounded-xl bg-forest-900/80 hover:bg-forest-800 border border-forest-700/70 transition-colors flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                @click="cobaPertanyaanDiChat(pertanyaan)"
              >
                <span class="text-xs sm:text-sm font-medium text-white leading-snug">
                  "{{ pertanyaan }}"
                </span>
                <span class="text-xs font-bold text-forest-300 shrink-0">
                  Coba
                </span>
              </button>
            </div>

            <div class="mt-5 pt-4 border-t border-forest-800 flex flex-wrap items-center justify-between gap-3">
              <span class="text-[11px] text-forest-300">
                Login opsional jika ingin menyimpan riwayat percakapan.
              </span>
              <RouterLink
                to="/chat"
                class="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl bg-white text-forest-950 font-bold text-xs hover:bg-forest-50 transition-colors"
              >
                <i class="fa-solid fa-comments text-xs" aria-hidden="true"></i>
                <span>Buka Halaman Tanya AI</span>
              </RouterLink>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

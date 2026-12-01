<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { formatRupiah } from '../lib/faraidhCalculator.js'

const props = defineProps({
  hasil: {
    type: Object,
    required: true,
  },
  // Mode embedding: 'full' (di halaman kalkulator) atau 'compact' (di dalam chat bubble)
  mode: {
    type: String,
    default: 'full',
  },
})

const router = useRouter()
const statusSalin = ref(false)

const ringkasan = computed(() => props.hasil.ringkasanHarta || {})
const daftar = computed(() => props.hasil.daftarPenerima || [])
const daftarTerhalang = computed(() => props.hasil.daftarTerhalang || [])
const catatanKhusus = computed(() => props.hasil.catatanKhusus || [])
const totalHartaBersih = computed(() => ringkasan.value.hartaBersih || 0)
const totalOrangBerhak = computed(() => daftar.value.reduce((acc, curr) => acc + curr.jumlahOrang, 0))
const hartaHabisUntukKewajiban = computed(
  () => (ringkasan.value.hartaKotor || 0) > 0 && totalHartaBersih.value <= 0 && (ringkasan.value.totalPengurang || 0) > 0,
)

// Format teks salinan komprehensif untuk clipboard
function salinRingkasan() {
  if (!daftar.value.length && !hartaHabisUntukKewajiban.value) return

  let teks = `HASIL SIMULASI WARIS ISLAM (FARAID) - WARISMU\n`
  teks += `=========================================\n`
  if (ringkasan.value.hartaKotor) {
    teks += `Total Harta Kotor : ${formatRupiah(ringkasan.value.hartaKotor)}\n`
    if (ringkasan.value.hutang) teks += `Pelunasan Hutang  : - ${formatRupiah(ringkasan.value.hutang)}\n`
    if (ringkasan.value.biayaPengurusan) teks += `Biaya Pemakaman   : - ${formatRupiah(ringkasan.value.biayaPengurusan)}\n`
    if (ringkasan.value.wasiatDijalankan) teks += `Wasiat (Maks 1/3) : - ${formatRupiah(ringkasan.value.wasiatDijalankan)}\n`
    teks += `-----------------------------------------\n`
  }
  teks += `HARTA BERSIH SIAP DIBAGI (TIRKAH): ${formatRupiah(totalHartaBersih.value)}\n\n`
  teks += `RINCIAN PEMBAGIAN AHLI WARIS:\n`

  daftar.value.forEach((p, idx) => {
    teks += `${idx + 1}. ${p.label} (${p.jumlahOrang} orang)\n`
    teks += `   - Bagian Hukum : ${p.bagianHukum} (${p.porsiPersen}%)\n`
    teks += `   - Total Dana   : ${formatRupiah(p.danaTotal)}\n`
    if (p.jumlahOrang > 1) {
      teks += `   - Per Orang    : ${formatRupiah(p.danaPerOrang)}\n`
    }
    teks += `   - Dasar Hukum  : ${p.dalil}\n\n`
  })

  teks += `Rujukan: QS. An-Nisa ayat 11, 12, 176 dan Kompilasi Hukum Islam (KHI).\n`
  teks += `Dihasilkan melalui WarisMu (https://warismu.vercel.app)`

  navigator.clipboard.writeText(teks).then(() => {
    statusSalin.value = true
    setTimeout(() => {
      statusSalin.value = false
    }, 2500)
  })
}

// Bawa kasus ini ke halaman Chat AI untuk konsultasi mendalam
function konsultasikanKeChat() {
  let promptAwal = `Saya ingin berkonsultasi mengenai hasil perhitungan waris berikut:\n`
  promptAwal += `Total Harta Bersih: ${formatRupiah(totalHartaBersih.value)}.\n`
  promptAwal += `Ahli waris yang ada: `
  promptAwal += daftar.value.map((p) => `${p.label} (${p.jumlahOrang} orang: ${p.bagianHukum})`).join(', ')
  promptAwal += `. Bisakah dijelaskan lebih mendalam rukun dan hikmah pembagian ini?`

  // Simpan ke sessionStorage agar dibaca otomatis oleh ChatPage
  try {
    sessionStorage.setItem('konsultasi_prefill', promptAwal)
  } catch (e) {
    console.error(e)
  }
  router.push('/chat')
}

function cetakLaporan() {
  window.print()
}
</script>

<template>
  <div
    class="bg-white border border-forest-900/10 rounded-2xl overflow-hidden transition-all duration-300 shadow-card"
    :class="mode === 'full' ? 'p-5 sm:p-7' : 'p-4 sm:p-5'"
  >
    <!-- Header Hasil -->
    <div class="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-forest-900/10">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-forest-50 text-forest-800 border border-forest-900/10"
          >
            <i class="fa-solid fa-scale-balanced text-xs text-forest-600" aria-hidden="true"></i>
            Rujukan Faraid &amp; KHI
          </span>
          <span class="text-xs text-ink-500 font-medium">Berdasarkan Al-Qur'an</span>
        </div>
        <h3
          class="font-display font-bold text-ink mt-2 leading-tight"
          :class="mode === 'full' ? 'text-2xl sm:text-3xl' : 'text-xl'"
        >
          Rincian Pembagian Waris
        </h3>
      </div>

      <!-- Tombol Aksi -->
      <div class="flex flex-wrap items-center gap-2 shrink-0 no-print">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-bold rounded-lg border transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
          :class="
            statusSalin
              ? 'bg-forest-100 text-forest-900 border-forest-300'
              : 'bg-white text-ink-700 hover:text-forest-900 hover:bg-forest-50 border-forest-900/15'
          "
          :title="statusSalin ? 'Tersalin ke clipboard' : 'Salin ringkasan ke clipboard'"
          @click="salinRingkasan"
        >
          <i :class="statusSalin ? 'fa-solid fa-check text-forest-700' : 'fa-regular fa-copy'" aria-hidden="true"></i>
          <span>{{ statusSalin ? 'Tersalin' : 'Salin' }}</span>
        </button>

        <button
          v-if="mode === 'full'"
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-bold rounded-lg border border-forest-900/15 bg-white text-ink-700 hover:text-forest-900 hover:bg-forest-50 transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
          title="Cetak laporan pembagian"
          @click="cetakLaporan"
        >
          <i class="fa-solid fa-print" aria-hidden="true"></i>
          <span>Cetak</span>
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-bold rounded-lg bg-forest-900 text-white hover:bg-forest-800 transition-all duration-200 shadow-subtle active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40"
          title="Tanyakan hasil ini ke Asisten AI"
          @click="konsultasikanKeChat"
        >
          <i class="fa-solid fa-comments" aria-hidden="true"></i>
          <span>Tanya AI</span>
        </button>
      </div>
    </div>

    <!-- Rincian Potongan Kewajiban Sebelum Dibagi (Layout Vertikal Terstruktur Anti-Tabrakan) -->
    <div
      v-if="ringkasan.hartaKotor && ringkasan.totalPengurang > 0"
      data-testid="rincian-kewajiban"
      class="mt-5 p-4 rounded-xl bg-forest-50/75 border border-forest-900/10 text-xs text-ink-700"
    >
      <div class="flex items-center gap-2 font-bold text-ink-900 pb-2.5 border-b border-forest-900/10">
        <i class="fa-solid fa-receipt text-forest-700 shrink-0" aria-hidden="true"></i>
        <span>Potongan Kewajiban Sebelum Dibagi</span>
      </div>

      <dl class="divide-y divide-forest-900/10 mt-1">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
          <dt class="text-ink-600 font-medium">Total Harta Kotor</dt>
          <dd class="font-mono font-bold text-ink-900 tabular-nums text-right break-words">
            {{ formatRupiah(ringkasan.hartaKotor) }}
          </dd>
        </div>

        <div
          v-if="ringkasan.hutang"
          class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
        >
          <dt class="text-ink-600 font-medium">Pelunasan Hutang</dt>
          <dd class="font-mono font-bold text-danger tabular-nums text-right break-words">
            - {{ formatRupiah(ringkasan.hutang) }}
          </dd>
        </div>

        <div
          v-if="ringkasan.biayaPengurusan"
          class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
        >
          <dt class="text-ink-600 font-medium">Biaya Pemakaman</dt>
          <dd class="font-mono font-bold text-danger tabular-nums text-right break-words">
            - {{ formatRupiah(ringkasan.biayaPengurusan) }}
          </dd>
        </div>

        <div
          v-if="ringkasan.wasiatDijalankan"
          class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
        >
          <dt class="text-ink-600 font-medium">
            <span>Wasiat (maks. 1/3 harta)</span>
            <span v-if="ringkasan.wasiatDipotong" class="block text-[11px] text-dalil-700 font-semibold mt-0.5">
              Dibatasi maksimal 1/3 sesuai aturan Islam
            </span>
          </dt>
          <dd class="font-mono font-bold text-forest-800 tabular-nums text-right break-words">
            - {{ formatRupiah(ringkasan.wasiatDijalankan) }}
          </dd>
        </div>

        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-2.5 mt-1 border-t-2 border-forest-900/15">
          <dt class="font-bold text-forest-950">Harta Bersih Siap Dibagi</dt>
          <dd class="font-mono font-extrabold text-forest-950 text-xs sm:text-sm tabular-nums text-right break-words">
            {{ formatRupiah(totalHartaBersih) }}
          </dd>
        </div>
      </dl>
    </div>

    <!-- Peringatan ramah bila kewajiban melebihi harta kotor -->
    <div
      v-if="hartaHabisUntukKewajiban"
      class="mt-5 p-4 rounded-xl bg-dalil-50 border border-dalil-200 text-xs text-ink-800 leading-relaxed flex items-start gap-2.5"
      role="status"
    >
      <i class="fa-solid fa-circle-info text-dalil-700 mt-0.5 shrink-0" aria-hidden="true"></i>
      <p>
        Total hutang dan biaya pemakaman sama dengan atau melebihi harta kotor. Harta peninggalan didahulukan untuk menyelesaikan kewajiban tersebut sehingga tidak ada sisa harta yang dibagikan kepada ahli waris.
      </p>
    </div>

    <!-- Highlight Total Harta Bersih -->
    <div class="mt-5 p-5 rounded-xl bg-forest-950 text-white space-y-3">
      <div class="min-w-0">
        <p class="text-[11px] uppercase tracking-wider text-forest-200 font-semibold">
          Harta Bersih Siap Dibagi (Tirkah)
        </p>
        <p
          data-testid="highlight-harta-bersih"
          class="font-display text-2xl sm:text-[1.75rem] leading-tight font-extrabold mt-1 tracking-tight text-white tabular-nums break-words"
        >
          {{ formatRupiah(totalHartaBersih) }}
        </p>
      </div>
      <div class="pt-3 border-t border-forest-800/90 flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span class="text-forest-200 font-medium">Ahli Waris yang Berhak</span>
        <span class="font-bold text-sm text-white">
          {{ totalOrangBerhak }} Orang
          <span class="text-xs text-forest-300 font-normal">({{ daftar.length }} kelompok)</span>
        </span>
      </div>
    </div>

    <!-- Visual Proportion Bar (Perbandingan Bagian Ahli Waris) -->
    <div v-if="daftar.length && totalHartaBersih > 0" class="mt-6">
      <div class="flex items-center justify-between text-xs font-semibold text-ink-600 mb-2">
        <span>Perbandingan Bagian Ahli Waris</span>
        <span>Total: 100%</span>
      </div>
      <div class="h-6 w-full rounded-lg overflow-hidden flex bg-forest-100/60 p-0.5 border border-forest-900/15">
        <div
          v-for="p in daftar"
          :key="p.id"
          class="h-full first:rounded-l-md last:rounded-r-md transition-all duration-300 relative group cursor-pointer"
          :style="{
            width: `${p.porsiPersen}%`,
            backgroundColor: p.warna,
          }"
          :title="`${p.label}: ${p.porsiPersen}% (${formatRupiah(p.danaTotal)})`"
        >
          <div
            class="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 hidden group-hover:block z-30 bg-ink-950 text-white text-[11px] font-semibold py-1 px-2.5 rounded shadow-float whitespace-nowrap pointer-events-none"
          >
            {{ p.label }} ({{ p.porsiPersen }}%)
          </div>
        </div>
      </div>
      <div class="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs">
        <div v-for="p in daftar" :key="p.id" class="inline-flex items-center gap-1.5 text-ink-700">
          <span class="w-3 h-3 rounded-sm shrink-0" :style="{ backgroundColor: p.warna }"></span>
          <span class="font-medium">{{ p.label }}</span>
          <span class="text-ink-500 font-mono">({{ p.porsiPersen }}%)</span>
        </div>
      </div>
    </div>

    <!-- Rincian Per Ahli Waris -->
    <div v-if="daftar.length" class="mt-7 space-y-3">
      <p class="text-xs font-bold uppercase tracking-wider text-ink-500">
        Rincian Bagian per Ahli Waris
      </p>

      <div
        v-for="(p, idx) in daftar"
        :key="`${idx}-${p.id}`"
        class="rounded-xl border border-forest-900/10 p-4 transition-all duration-200 hover:border-forest-900/25 bg-canvas/60"
      >
        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <!-- Identitas Ahli Waris -->
          <div class="flex items-start gap-3 min-w-0">
            <span
              class="w-8 h-8 rounded-lg text-white font-bold text-xs grid place-items-center shrink-0 mt-0.5"
              :style="{ backgroundColor: p.warna }"
            >
              {{ idx + 1 }}
            </span>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <h4 class="font-bold text-ink-900 text-base leading-snug">
                  {{ p.label }}
                </h4>
                <span
                  class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-forest-100 text-forest-900 border border-forest-900/10"
                >
                  {{ p.jumlahOrang }} Orang
                </span>
                <span
                  class="px-2 py-0.5 rounded text-[11px] font-bold bg-white text-ink-700 border border-forest-900/10"
                >
                  {{ p.bagianHukum }}
                </span>
              </div>
              <p class="text-xs text-ink-600 mt-1.5 leading-relaxed">
                {{ p.penjelasan }}
              </p>
            </div>
          </div>

          <!-- Nominal Uang -->
          <div class="sm:text-right shrink-0 pl-11 sm:pl-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-forest-900/10">
            <p class="font-extrabold text-forest-900 text-base sm:text-lg font-mono tabular-nums break-words">
              {{ formatRupiah(p.danaTotal) }}
            </p>
            <p v-if="p.jumlahOrang > 1" class="text-xs text-ink-600 font-medium font-mono tabular-nums">
              {{ formatRupiah(p.danaPerOrang) }} / orang
            </p>
            <p class="text-[11px] text-ink-500 font-mono">
              {{ p.bagianTerhitung }}
            </p>
          </div>
        </div>

        <!-- Rujukan Dalil -->
        <div class="mt-3 pt-2.5 border-t border-forest-900/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-500">
          <span class="inline-flex items-center gap-1.5 text-forest-800 font-medium">
            <i class="fa-solid fa-book-quran text-forest-600" aria-hidden="true"></i>
            {{ p.dalil }}
          </span>
          <span class="text-ink-500 font-medium">
            Rujukan: {{ p.khi }}
          </span>
        </div>
      </div>
    </div>

    <!-- Catatan Aturan Khusus Faraid (Aul, Radd, Gharrawain, Musytarakah) -->
    <div
      v-if="catatanKhusus.length"
      class="mt-6 rounded-xl bg-forest-50 border border-forest-900/15 p-4 text-xs leading-relaxed text-forest-950 space-y-1.5"
    >
      <p class="font-bold flex items-center gap-1.5 text-forest-900">
        <i class="fa-solid fa-scale-balanced text-forest-700" aria-hidden="true"></i>
        <span>Aturan Khusus yang Berlaku</span>
      </p>
      <p v-for="(cat, idx) in catatanKhusus" :key="idx" class="text-ink-700">
        {{ cat }}
      </p>
    </div>

    <!-- Daftar Kerabat Terhalang (Mahjub) -->
    <div
      v-if="daftarTerhalang.length"
      class="mt-6 rounded-xl bg-canvas border border-forest-900/10 p-4 text-xs space-y-2"
    >
      <p class="font-bold text-ink-800 flex items-center gap-1.5">
        <i class="fa-solid fa-shield-halved text-ink-500" aria-hidden="true"></i>
        <span>Kerabat yang Terhalang (Mahjub / Rp 0)</span>
      </p>
      <ul class="space-y-1.5 text-ink-600">
        <li v-for="t in daftarTerhalang" :key="t.id" class="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
          <strong class="text-ink-800 shrink-0">{{ t.label }} ({{ t.jumlahOrang }} orang):</strong>
          <span>{{ t.alasan }}</span>
        </li>
      </ul>
    </div>

    <!-- Catatan Hukum & Penggunaan -->
    <div class="mt-7 rounded-xl bg-dalil-50/80 border border-dalil-200/80 p-4 text-xs leading-relaxed text-ink-800">
      <div class="flex items-start gap-2.5">
        <i class="fa-solid fa-circle-info text-dalil-600 mt-0.5 shrink-0 text-sm" aria-hidden="true"></i>
        <div>
          <p class="font-bold text-ink-900">Catatan Hukum &amp; Penggunaan</p>
          <p class="mt-1 text-ink-700">
            Hasil ini mengacu pada aturan waris Islam (QS. An-Nisa ayat 11, 12, 176) dan Kompilasi Hukum Islam (KHI) Buku II sebagai simulasi edukasi.
            Sebelum harta dibagikan, lunasi dulu hutang pewaris, biaya pemakaman, dan wasiat yang sah (maksimal 1/3).
            Untuk penetapan waris resmi secara hukum, konsultasikan ke ahli faraid, notaris, atau Pengadilan Agama setempat.
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

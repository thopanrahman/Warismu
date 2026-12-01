<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import {
  bersihkanAngka,
  CONTOH_SKENARIO,
  formatRupiah,
  hitungFaraidKomprehensif,
} from '../lib/faraidhCalculator.js'
import HasilPerhitungan from './HasilPerhitungan.vue'

function buatAhliWarisKosong() {
  return {
    istri: 0,
    suami: 0,
    anak_laki_laki: 0,
    anak_perempuan: 0,
    ayah: 0,
    ibu: 0,
    cucu_laki_laki: 0,
    cucu_perempuan: 0,
    kakek: 0,
    nenek: 0,
    ibu_kakek: 0,
    saudara_kandung: 0,
    saudari_kandung: 0,
    saudara_tiri_seayah: 0,
    saudari_seayah: 0,
    saudara_saudari_tiri_seibu: 0,
  }
}

// Form dimulai dalam keadaan kosong agar pengguna baru langsung mengisi data sendiri
const genderPewaris = ref('')
const totalHartaKotor = ref('')
const hutangPewaris = ref('')
const biayaJenazah = ref('')
const wasiatPewaris = ref('')
const ahliWaris = reactive(buatAhliWarisKosong())

const tampilkanKerabatTambahan = ref(false)
const tampilkanContoh = ref(false)
const sudahDihitung = ref(false)
const sedangPakaiContoh = ref(false)
const pesanValidasi = ref('')
const panelHasilRef = ref(null)

// Hanya membersihkan pasangan yang tidak sesuai gender pewaris (tanpa mengisi dummy otomatis)
watch(genderPewaris, (baru) => {
  if (baru === 'laki_laki') {
    ahliWaris.suami = 0
  } else if (baru === 'perempuan') {
    ahliWaris.istri = 0
  }
  if (pesanValidasi.value) pesanValidasi.value = ''
})

const totalAhliWarisTerpilih = computed(() =>
  Object.values(ahliWaris).reduce((acc, n) => acc + (Number(n) || 0), 0),
)

const angkaHartaKotor = computed(() => bersihkanAngka(totalHartaKotor.value))

const dataSiapHitung = computed(
  () =>
    (genderPewaris.value === 'laki_laki' || genderPewaris.value === 'perempuan') &&
    angkaHartaKotor.value > 0 &&
    totalAhliWarisTerpilih.value > 0,
)

function tambah(field, max = 20) {
  if (ahliWaris[field] < max) {
    ahliWaris[field]++
    if (pesanValidasi.value) pesanValidasi.value = ''
  }
}

function kurang(field) {
  if (ahliWaris[field] > 0) ahliWaris[field]--
}

function jalankanPerhitungan() {
  if (!genderPewaris.value) {
    pesanValidasi.value = 'Pilih dulu jenis kelamin pewaris yang wafat (Laki-laki atau Perempuan).'
    return
  }
  if (angkaHartaKotor.value <= 0) {
    pesanValidasi.value = 'Masukkan nominal total harta peninggalan yang lebih besar dari Rp 0.'
    return
  }
  if (totalAhliWarisTerpilih.value <= 0) {
    pesanValidasi.value = 'Pilih minimal 1 ahli waris yang masih hidup agar pembagian bisa dihitung.'
    return
  }

  pesanValidasi.value = ''
  sudahDihitung.value = true

  nextTick(() => {
    if (window.innerWidth < 1024 && panelHasilRef.value) {
      panelHasilRef.value.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })
}

// Contoh kasus hanya dimuat ketika pengguna secara sadar memilihnya
function muatSkenario(skenario) {
  genderPewaris.value = skenario.gender
  totalHartaKotor.value = String(skenario.harta)
  hutangPewaris.value = skenario.hutang ? String(skenario.hutang) : ''
  biayaJenazah.value = skenario.biaya ? String(skenario.biaya) : ''
  wasiatPewaris.value = skenario.wasiat ? String(skenario.wasiat) : ''

  Object.assign(ahliWaris, buatAhliWarisKosong())
  Object.keys(skenario.ahliWaris).forEach((k) => {
    ahliWaris[k] = skenario.ahliWaris[k]
  })

  if (
    skenario.ahliWaris.saudara_kandung ||
    skenario.ahliWaris.saudari_kandung ||
    skenario.ahliWaris.cucu_laki_laki ||
    skenario.ahliWaris.cucu_perempuan
  ) {
    tampilkanKerabatTambahan.value = true
  }

  pesanValidasi.value = ''
  sedangPakaiContoh.value = true
  sudahDihitung.value = true
}

function resetForm() {
  genderPewaris.value = ''
  totalHartaKotor.value = ''
  hutangPewaris.value = ''
  biayaJenazah.value = ''
  wasiatPewaris.value = ''
  Object.assign(ahliWaris, buatAhliWarisKosong())
  tampilkanKerabatTambahan.value = false
  sudahDihitung.value = false
  sedangPakaiContoh.value = false
  pesanValidasi.value = ''
}

// Hasil kalkulasi dihitung hanya saat pengguna telah menjalankan perhitungan dengan data valid
const hasilKalkulasi = computed(() => {
  if (!sudahDihitung.value || !dataSiapHitung.value) return null
  return hitungFaraidKomprehensif({
    genderPewaris: genderPewaris.value,
    totalHartaKotor: totalHartaKotor.value,
    hutangPewaris: hutangPewaris.value,
    biayaJenazah: biayaJenazah.value,
    wasiatPewaris: wasiatPewaris.value,
    ahliWaris,
  })
})
</script>

<template>
  <div class="w-full">
    <!-- Panel Opsional Contoh Kasus (Tertutup secara default agar tidak memuat data dummy otomatis) -->
    <div class="mb-7 rounded-2xl bg-forest-50/70 border border-forest-900/10 p-4 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-start sm:items-center gap-2.5">
          <i class="fa-regular fa-lightbulb text-forest-700 text-sm mt-0.5 sm:mt-0" aria-hidden="true"></i>
          <div>
            <p class="text-xs sm:text-sm font-bold text-forest-950">
              Baru pertama kali menghitung waris?
            </p>
            <p class="text-xs text-ink-600">
              Isi formulir di bawah sesuai kondisi keluarga Anda, atau pilih contoh kasus jika ingin melihat cara kerjanya dulu.
            </p>
          </div>
        </div>

        <button
          type="button"
          class="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-xl border border-forest-900/20 bg-white text-forest-900 text-xs font-bold hover:bg-forest-100/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
          :aria-expanded="tampilkanContoh"
          @click="tampilkanContoh = !tampilkanContoh"
        >
          <span>{{ tampilkanContoh ? 'Sembunyikan Contoh' : 'Lihat Contoh Kasus (Opsional)' }}</span>
          <i
            class="fa-solid fa-chevron-down text-[10px] transition-transform duration-200"
            :class="tampilkanContoh ? 'rotate-180' : ''"
            aria-hidden="true"
          ></i>
        </button>
      </div>

      <div v-if="tampilkanContoh" class="mt-4 pt-4 border-t border-forest-900/10 grid gap-3 sm:grid-cols-3">
        <button
          v-for="s in CONTOH_SKENARIO"
          :key="s.judul"
          type="button"
          class="text-left p-3.5 rounded-xl border border-forest-900/10 bg-white hover:bg-forest-100/50 hover:border-forest-900/25 transition-all duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
          @click="muatSkenario(s)"
        >
          <p class="font-bold text-xs text-forest-950">{{ s.judul }}</p>
          <p class="text-[11px] text-ink-600 mt-1 line-clamp-2 leading-snug">
            {{ s.deskripsi }}
          </p>
        </button>
      </div>
    </div>

    <!-- Layout Dua Kolom: Form Input (Kiri) + Hasil / Panduan (Kanan) -->
    <div class="grid gap-8 lg:grid-cols-12 items-start">
      <!-- FORM INPUT (7 Kolom) -->
      <form class="lg:col-span-7 space-y-6" @submit.prevent="jalankanPerhitungan">
        <!-- Card 1: Data Pewaris & Harta -->
        <div class="bg-white rounded-2xl border border-forest-900/10 p-5 sm:p-7 shadow-card">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-forest-900/10">
            <div>
              <h2 class="font-display font-bold text-lg sm:text-xl text-ink-900">
                1. Data Pewaris &amp; Harta Peninggalan
              </h2>
              <p class="text-xs text-ink-500 mt-0.5">
                Tentukan siapa yang wafat dan masukkan perkiraan total hartanya.
              </p>
            </div>
            <button
              type="button"
              class="text-xs font-bold text-ink-600 hover:text-danger transition-colors py-1.5 px-2.5 rounded-lg hover:bg-danger-soft/50"
              @click="resetForm"
            >
              <i class="fa-solid fa-rotate-left mr-1" aria-hidden="true"></i>Kosongkan Form
            </button>
          </div>

          <!-- Jenis Kelamin Pewaris -->
          <div class="mt-5">
            <p class="block text-xs font-bold uppercase tracking-wider text-ink-600 mb-2">
              Pewaris yang Wafat <span class="text-danger">*</span>
            </p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                class="flex items-center justify-center gap-2.5 py-3 px-4 min-h-[46px] rounded-xl border font-bold text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
                :class="
                  genderPewaris === 'laki_laki'
                    ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                    : 'bg-canvas text-ink-700 border-forest-900/15 hover:bg-forest-50'
                "
                @click="genderPewaris = 'laki_laki'"
              >
                <i class="fa-solid fa-mars text-base" aria-hidden="true"></i>
                <span>Laki-Laki (Suami / Ayah)</span>
              </button>
              <button
                type="button"
                class="flex items-center justify-center gap-2.5 py-3 px-4 min-h-[46px] rounded-xl border font-bold text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
                :class="
                  genderPewaris === 'perempuan'
                    ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                    : 'bg-canvas text-ink-700 border-forest-900/15 hover:bg-forest-50'
                "
                @click="genderPewaris = 'perempuan'"
              >
                <i class="fa-solid fa-venus text-base" aria-hidden="true"></i>
                <span>Perempuan (Istri / Ibu)</span>
              </button>
            </div>
          </div>

          <!-- Total Harta Kotor -->
          <div class="mt-5">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label for="inputHarta" class="text-xs font-bold uppercase tracking-wider text-ink-600">
                Total Harta Peninggalan (Rp) <span class="text-danger">*</span>
              </label>
              <span v-if="angkaHartaKotor > 0" class="text-xs font-bold text-forest-800 font-mono tabular-nums">
                {{ formatRupiah(angkaHartaKotor) }}
              </span>
            </div>
            <div class="relative">
              <span class="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-500">
                Rp
              </span>
              <input
                id="inputHarta"
                v-model="totalHartaKotor"
                type="number"
                min="0"
                step="1000000"
                inputmode="numeric"
                class="w-full h-12 pl-12 pr-4 rounded-xl border border-forest-900/15 bg-canvas font-mono font-bold text-sm text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all placeholder:font-sans placeholder:font-normal placeholder:text-ink-400"
                placeholder="Masukkan nominal, misalnya 250000000"
                @input="pesanValidasi = ''"
              />
            </div>
            <p class="text-[11px] text-ink-500 mt-1.5">
              Isi angka tanpa titik atau koma (contoh: ketik <span class="font-mono font-semibold text-ink-700">100000000</span> untuk seratus juta rupiah).
            </p>
          </div>

          <!-- Potongan Wajib Sebelum Waris Dibagi (Opsional) -->
          <div class="mt-5 pt-4 border-t border-forest-900/10">
            <p class="text-xs font-bold text-ink-800 mb-1 flex items-center gap-1.5">
              <i class="fa-solid fa-file-invoice-dollar text-forest-700" aria-hidden="true"></i>
              <span>Potongan Wajib Sebelum Harta Dibagi (Opsional)</span>
            </p>
            <p class="text-[11px] text-ink-500 mb-3">
              Kosongkan bila tidak ada. Dalam Islam, hutang, biaya pemakaman, dan wasiat (maksimal 1/3) diselesaikan sebelum warisan dibagi.
            </p>
            <div class="grid gap-3 sm:grid-cols-3">
              <div>
                <label for="inputHutang" class="block text-[11px] font-semibold text-ink-600 mb-1">
                  Hutang Pewaris (Rp)
                </label>
                <input
                  id="inputHutang"
                  v-model="hutangPewaris"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-11 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0 (jika tidak ada)"
                />
              </div>
              <div>
                <label for="inputBiaya" class="block text-[11px] font-semibold text-ink-600 mb-1">
                  Biaya Pemakaman (Rp)
                </label>
                <input
                  id="inputBiaya"
                  v-model="biayaJenazah"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-11 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0 (jika tidak ada)"
                />
              </div>
              <div>
                <label for="inputWasiat" class="block text-[11px] font-semibold text-ink-600 mb-1">
                  Wasiat, maks. 1/3 (Rp)
                </label>
                <input
                  id="inputWasiat"
                  v-model="wasiatPewaris"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-11 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0 (jika tidak ada)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Card 2: Keluarga Inti (Ahli Waris Utama) -->
        <div class="bg-white rounded-2xl border border-forest-900/10 p-5 sm:p-7 shadow-card">
          <div class="pb-4 border-b border-forest-900/10">
            <h2 class="font-display font-bold text-lg sm:text-xl text-ink-900">
              2. Keluarga Inti yang Masih Hidup
            </h2>
            <p class="text-xs text-ink-500 mt-1">
              Masukkan jumlah pasangan, anak kandung, dan orang tua pewaris yang masih hidup saat pewaris wafat.
            </p>
          </div>

          <div class="mt-5 space-y-3.5">
            <!-- Petunjuk pilih gender dulu bila belum memilih pewaris -->
            <div
              v-if="!genderPewaris"
              class="p-3.5 rounded-xl border border-dashed border-forest-900/25 bg-forest-50/50 text-xs text-forest-900 flex items-center gap-2.5"
            >
              <i class="fa-solid fa-circle-info text-forest-700 shrink-0" aria-hidden="true"></i>
              <span>Pilih jenis kelamin pewaris pada bagian 1 di atas untuk menampilkan kolom pasangan (Istri atau Suami).</span>
            </div>

            <!-- Pasangan: Istri (bila pewaris laki-laki) -->
            <div
              v-else-if="genderPewaris === 'laki_laki'"
              class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-forest-900/10 bg-canvas"
            >
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">Istri yang Masih Hidup</p>
                <p class="text-xs text-ink-500">Maksimal 4 orang istri yang sah</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Kurangi jumlah istri"
                  class="w-10 h-10 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
                  @click="kurang('istri')"
                >
                  <i class="fa-solid fa-minus text-xs" aria-hidden="true"></i>
                </button>
                <span class="w-7 text-center font-bold text-sm text-ink-900 font-mono">
                  {{ ahliWaris.istri }}
                </span>
                <button
                  type="button"
                  aria-label="Tambah jumlah istri"
                  class="w-10 h-10 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
                  @click="tambah('istri', 4)"
                >
                  <i class="fa-solid fa-plus text-xs" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <!-- Pasangan: Suami (bila pewaris perempuan) -->
            <div
              v-else
              class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-forest-900/10 bg-canvas"
            >
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">Suami yang Masih Hidup</p>
                <p class="text-xs text-ink-500">Apakah suami pewaris masih hidup?</p>
              </div>
              <button
                type="button"
                class="px-4 py-2 min-h-[40px] rounded-lg border font-bold text-xs transition-all shrink-0"
                :class="
                  ahliWaris.suami === 1
                    ? 'bg-forest-900 text-white border-forest-900'
                    : 'bg-white text-ink-600 border-forest-900/15 hover:bg-forest-50'
                "
                @click="ahliWaris.suami = ahliWaris.suami === 1 ? 0 : 1"
              >
                {{ ahliWaris.suami === 1 ? 'Masih Hidup' : 'Tidak Ada' }}
              </button>
            </div>

            <!-- Anak Laki-Laki Kandung -->
            <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-forest-900/10 bg-canvas">
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">Anak Laki-Laki Kandung</p>
                <p class="text-xs text-ink-500">Menerima sisa harta (ashabah) dengan porsi 2 kali anak perempuan</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Kurangi jumlah anak laki-laki"
                  class="w-10 h-10 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
                  @click="kurang('anak_laki_laki')"
                >
                  <i class="fa-solid fa-minus text-xs" aria-hidden="true"></i>
                </button>
                <span class="w-7 text-center font-bold text-sm text-ink-900 font-mono">
                  {{ ahliWaris.anak_laki_laki }}
                </span>
                <button
                  type="button"
                  aria-label="Tambah jumlah anak laki-laki"
                  class="w-10 h-10 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
                  @click="tambah('anak_laki_laki')"
                >
                  <i class="fa-solid fa-plus text-xs" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <!-- Anak Perempuan Kandung -->
            <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-forest-900/10 bg-canvas">
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">Anak Perempuan Kandung</p>
                <p class="text-xs text-ink-500">Mendapat 1/2 (jika 1 orang), 2/3 (jika 2+), atau berbagi sisa bersama anak laki-laki</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Kurangi jumlah anak perempuan"
                  class="w-10 h-10 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
                  @click="kurang('anak_perempuan')"
                >
                  <i class="fa-solid fa-minus text-xs" aria-hidden="true"></i>
                </button>
                <span class="w-7 text-center font-bold text-sm text-ink-900 font-mono">
                  {{ ahliWaris.anak_perempuan }}
                </span>
                <button
                  type="button"
                  aria-label="Tambah jumlah anak perempuan"
                  class="w-10 h-10 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
                  @click="tambah('anak_perempuan')"
                >
                  <i class="fa-solid fa-plus text-xs" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <!-- Ayah Kandung -->
            <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-forest-900/10 bg-canvas">
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">Ayah Kandung Pewaris</p>
                <p class="text-xs text-ink-500">Mendapat 1/6 pasti jika ada anak, atau sisa jika tanpa anak</p>
              </div>
              <button
                type="button"
                class="px-4 py-2 min-h-[40px] rounded-lg border font-bold text-xs transition-all shrink-0"
                :class="
                  ahliWaris.ayah === 1
                    ? 'bg-forest-900 text-white border-forest-900'
                    : 'bg-white text-ink-600 border-forest-900/15 hover:bg-forest-50'
                "
                @click="ahliWaris.ayah = ahliWaris.ayah === 1 ? 0 : 1"
              >
                {{ ahliWaris.ayah === 1 ? 'Masih Hidup' : 'Tidak Ada' }}
              </button>
            </div>

            <!-- Ibu Kandung -->
            <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-forest-900/10 bg-canvas">
              <div class="min-w-0">
                <p class="font-bold text-sm text-ink-900">Ibu Kandung Pewaris</p>
                <p class="text-xs text-ink-500">Mendapat 1/6 jika ada anak atau saudara, atau 1/3 jika tanpa anak</p>
              </div>
              <button
                type="button"
                class="px-4 py-2 min-h-[40px] rounded-lg border font-bold text-xs transition-all shrink-0"
                :class="
                  ahliWaris.ibu === 1
                    ? 'bg-forest-900 text-white border-forest-900'
                    : 'bg-white text-ink-600 border-forest-900/15 hover:bg-forest-50'
                "
                @click="ahliWaris.ibu = ahliWaris.ibu === 1 ? 0 : 1"
              >
                {{ ahliWaris.ibu === 1 ? 'Masih Hidup' : 'Tidak Ada' }}
              </button>
            </div>
          </div>
        </div>

        <!-- Card 3: Kerabat Lain (Opsional Accordion) -->
        <div class="bg-white rounded-2xl border border-forest-900/10 p-5 sm:p-7 shadow-card">
          <button
            type="button"
            class="w-full flex items-center justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30 rounded-lg"
            :aria-expanded="tampilkanKerabatTambahan"
            @click="tampilkanKerabatTambahan = !tampilkanKerabatTambahan"
          >
            <div>
              <h2 class="font-display font-bold text-lg text-ink-900">
                3. Kerabat Lain (Opsional: Kakek, Nenek, Cucu &amp; Saudara)
              </h2>
              <p class="text-xs text-ink-500 mt-0.5">
                Buka bagian ini jika pewaris memiliki cucu, kakek/nenek, atau saudara yang masih hidup (terutama jika tidak punya anak/ayah).
              </p>
            </div>
            <span
              class="w-9 h-9 rounded-full bg-forest-50 text-forest-800 grid place-items-center shrink-0 ml-3 transition-transform duration-200"
              :class="tampilkanKerabatTambahan ? 'rotate-180' : ''"
            >
              <i class="fa-solid fa-chevron-down text-xs" aria-hidden="true"></i>
            </span>
          </button>

          <div v-show="tampilkanKerabatTambahan" class="mt-5 pt-4 border-t border-forest-900/10 space-y-4">
            <!-- Cucu Laki-laki & Perempuan -->
            <div class="grid sm:grid-cols-2 gap-3">
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <div>
                  <p class="font-bold text-xs text-ink-900">Cucu Laki-Laki</p>
                  <p class="text-[11px] text-ink-500">Dari jalur anak laki-laki</p>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" aria-label="Kurangi cucu laki-laki" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="kurang('cucu_laki_laki')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.cucu_laki_laki }}</span>
                  <button type="button" aria-label="Tambah cucu laki-laki" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="tambah('cucu_laki_laki')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <div>
                  <p class="font-bold text-xs text-ink-900">Cucu Perempuan</p>
                  <p class="text-[11px] text-ink-500">Dari jalur anak laki-laki</p>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" aria-label="Kurangi cucu perempuan" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="kurang('cucu_perempuan')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.cucu_perempuan }}</span>
                  <button type="button" aria-label="Tambah cucu perempuan" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="tambah('cucu_perempuan')">+</button>
                </div>
              </div>
            </div>

            <!-- Kakek & Nenek -->
            <div class="grid sm:grid-cols-3 gap-3">
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-ink-900">Kakek (Pihak Ayah)</span>
                <button
                  type="button"
                  class="px-3 py-1.5 rounded text-xs font-bold border shrink-0"
                  :class="ahliWaris.kakek ? 'bg-forest-900 text-white border-forest-900' : 'bg-white text-ink-600 border-forest-900/15'"
                  @click="ahliWaris.kakek = ahliWaris.kakek ? 0 : 1"
                >
                  {{ ahliWaris.kakek ? 'Ada' : 'Tidak' }}
                </button>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-ink-900">Nenek (Pihak Ibu)</span>
                <button
                  type="button"
                  class="px-3 py-1.5 rounded text-xs font-bold border shrink-0"
                  :class="ahliWaris.nenek ? 'bg-forest-900 text-white border-forest-900' : 'bg-white text-ink-600 border-forest-900/15'"
                  @click="ahliWaris.nenek = ahliWaris.nenek ? 0 : 1"
                >
                  {{ ahliWaris.nenek ? 'Ada' : 'Tidak' }}
                </button>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-ink-900">Nenek (Pihak Ayah)</span>
                <button
                  type="button"
                  class="px-3 py-1.5 rounded text-xs font-bold border shrink-0"
                  :class="ahliWaris.ibu_kakek ? 'bg-forest-900 text-white border-forest-900' : 'bg-white text-ink-600 border-forest-900/15'"
                  @click="ahliWaris.ibu_kakek = ahliWaris.ibu_kakek ? 0 : 1"
                >
                  {{ ahliWaris.ibu_kakek ? 'Ada' : 'Tidak' }}
                </button>
              </div>
            </div>

            <!-- Saudara & Saudari Kandung -->
            <div class="grid sm:grid-cols-2 gap-3">
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudara Laki-Laki Kandung</p>
                <div class="flex items-center gap-2">
                  <button type="button" aria-label="Kurangi saudara laki-laki kandung" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_kandung')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_kandung }}</span>
                  <button type="button" aria-label="Tambah saudara laki-laki kandung" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_kandung')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudari Perempuan Kandung</p>
                <div class="flex items-center gap-2">
                  <button type="button" aria-label="Kurangi saudari perempuan kandung" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudari_kandung')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.saudari_kandung }}</span>
                  <button type="button" aria-label="Tambah saudari perempuan kandung" class="w-9 h-9 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudari_kandung')">+</button>
                </div>
              </div>
            </div>

            <!-- Saudara/i Seayah & Seibu -->
            <div class="grid sm:grid-cols-3 gap-3">
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudara Lk Seayah</p>
                <div class="flex items-center gap-1.5">
                  <button type="button" aria-label="Kurangi saudara laki-laki seayah" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_tiri_seayah')">-</button>
                  <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_tiri_seayah }}</span>
                  <button type="button" aria-label="Tambah saudara laki-laki seayah" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_tiri_seayah')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudari Pr Seayah</p>
                <div class="flex items-center gap-1.5">
                  <button type="button" aria-label="Kurangi saudari perempuan seayah" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudari_seayah')">-</button>
                  <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudari_seayah }}</span>
                  <button type="button" aria-label="Tambah saudari perempuan seayah" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudari_seayah')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudara/i Seibu</p>
                <div class="flex items-center gap-1.5">
                  <button type="button" aria-label="Kurangi saudara seibu" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_saudari_tiri_seibu')">-</button>
                  <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_saudari_tiri_seibu }}</span>
                  <button type="button" aria-label="Tambah saudara seibu" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_saudari_tiri_seibu')">+</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Pesan Validasi & Tombol Hitung -->
        <div class="space-y-3">
          <div
            v-if="pesanValidasi"
            data-testid="validasi-kalkulator"
            role="alert"
            class="p-3.5 rounded-xl bg-danger-soft border border-danger/25 text-xs font-bold text-danger flex items-start gap-2.5"
          >
            <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0" aria-hidden="true"></i>
            <span>{{ pesanValidasi }}</span>
          </div>

          <div class="flex flex-col sm:flex-row gap-3">
            <button
              type="submit"
              data-testid="btn-hitung-waris"
              class="flex-1 h-12 px-6 rounded-xl bg-forest-900 text-white text-sm font-bold shadow-subtle hover:bg-forest-800 active:scale-[0.99] transition-all flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/40"
            >
              <i class="fa-solid fa-calculator text-xs" aria-hidden="true"></i>
              <span>Hitung Pembagian Waris</span>
            </button>

            <button
              type="button"
              class="sm:w-auto h-12 px-5 rounded-xl border border-forest-900/20 bg-white text-ink-700 text-xs font-bold hover:bg-forest-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
              @click="resetForm"
            >
              Kosongkan
            </button>
          </div>
        </div>
      </form>

      <!-- PANEL KANAN: EMPTY STATE PANDUAN ATAU HASIL PERHITUNGAN (5 Kolom Sticky) -->
      <div ref="panelHasilRef" class="lg:col-span-5 lg:sticky lg:top-24 space-y-3">
        <!-- Penanda jika pengguna sedang melihat contoh kasus -->
        <div
          v-if="sedangPakaiContoh && hasilKalkulasi"
          class="p-3.5 rounded-xl bg-forest-50 border border-forest-900/15 flex flex-wrap items-center justify-between gap-2 text-xs text-forest-900"
        >
          <span class="font-semibold">
            <i class="fa-solid fa-circle-info text-forest-700 mr-1.5" aria-hidden="true"></i>
            Sedang menampilkan contoh kasus.
          </span>
          <button
            type="button"
            class="font-bold underline hover:text-forest-700"
            @click="resetForm"
          >
            Kosongkan &amp; isi data sendiri
          </button>
        </div>

        <!-- Hasil Perhitungan (hanya muncul setelah dihitung dengan data valid) -->
        <HasilPerhitungan v-if="hasilKalkulasi" :hasil="hasilKalkulasi" mode="full" />

        <!-- Empty State Panduan Pengisian -->
        <div
          v-else
          data-testid="empty-hasil-kalkulator"
          class="bg-white border border-forest-900/10 rounded-2xl p-6 sm:p-7 shadow-card"
        >
          <div class="w-12 h-12 rounded-xl bg-forest-50 text-forest-800 grid place-items-center text-lg mb-4 border border-forest-900/10">
            <i class="fa-solid fa-scale-balanced" aria-hidden="true"></i>
          </div>
          <h3 class="font-display font-bold text-xl sm:text-2xl text-forest-950 leading-snug">
            Hasil Pembagian Akan Muncul di Sini
          </h3>
          <p class="text-xs sm:text-sm text-ink-600 mt-2 leading-relaxed">
            Formulir masih kosong dan siap diisi sesuai kondisi keluarga Anda. Lengkapi 3 hal berikut lalu jalankan perhitungan:
          </p>

          <ol class="mt-5 space-y-3 text-xs text-ink-700">
            <li class="flex items-start gap-3">
              <span class="w-6 h-6 rounded-full bg-forest-900 text-white font-bold text-[11px] grid place-items-center shrink-0 mt-0.5">1</span>
              <span><strong class="text-ink-900">Pilih pewaris yang wafat</strong> (Laki-laki atau Perempuan).</span>
            </li>
            <li class="flex items-start gap-3">
              <span class="w-6 h-6 rounded-full bg-forest-900 text-white font-bold text-[11px] grid place-items-center shrink-0 mt-0.5">2</span>
              <span><strong class="text-ink-900">Masukkan total harta peninggalan</strong> serta potongan wajib (hutang, pemakaman, wasiat) jika ada.</span>
            </li>
            <li class="flex items-start gap-3">
              <span class="w-6 h-6 rounded-full bg-forest-900 text-white font-bold text-[11px] grid place-items-center shrink-0 mt-0.5">3</span>
              <span><strong class="text-ink-900">Pilih ahli waris yang masih hidup</strong>, lalu klik tombol <strong>Hitung Pembagian Waris</strong>.</span>
            </li>
          </ol>

          <div class="mt-6 pt-4 border-t border-forest-900/10 text-[11px] text-ink-500 leading-relaxed">
            Tidak ada data yang dikirim ke server saat Anda memakai kalkulator. Perhitungan langsung dilakukan di perangkat Anda sesuai kaidah faraid &amp; KHI.
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

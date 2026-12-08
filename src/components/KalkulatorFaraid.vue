<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  bersihkanAngka,
  formatRupiah,
  hitungFaraidKomprehensif,
} from '../lib/faraidhCalculator.js'
import HasilPerhitungan from './HasilPerhitungan.vue'
import KaidahSyariat from './KaidahSyariat.vue'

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
    anak_laki_laki_saudara_kandung: 0,
    anak_laki_laki_saudara_tiri_seayah: 0,
    saudara_kandung_ayah: 0,
    saudara_tiri_seayah_ayah: 0,
    anak_laki_laki_saudara_kandung_ayah: 0,
    anak_laki_laki_saudara_tiri_seayah_ayah: 0,
  }
}

// Form dimulai benar-benar kosong tanpa data dummy atau contoh kasus otomatis
const genderPewaris = ref('')
const totalHartaKotor = ref('')
const hartaBersama = ref('')
const hutangPewaris = ref('')
const biayaJenazah = ref('')
const wasiatPewaris = ref('')
const ahliWaris = reactive(buatAhliWarisKosong())

const tampilkanKerabatTambahan = ref(false)

// Bersihkan pasangan yang tidak sesuai saat gender pewaris berubah (tanpa mengisi dummy otomatis)
watch(genderPewaris, (baru) => {
  if (baru === 'laki_laki') {
    ahliWaris.suami = 0
  } else if (baru === 'perempuan') {
    ahliWaris.istri = 0
  }
})

function apakahNegatif(nilai) {
  if (nilai === '' || nilai === null || nilai === undefined) return false
  const teks = String(nilai).trim()
  if (!teks) return false
  const num = Number(teks)
  return Number.isFinite(num) && num < 0
}

const adaNilaiNegatif = computed(
  () =>
    apakahNegatif(totalHartaKotor.value) ||
    apakahNegatif(hartaBersama.value) ||
    apakahNegatif(hutangPewaris.value) ||
    apakahNegatif(biayaJenazah.value) ||
    apakahNegatif(wasiatPewaris.value),
)

const angkaHartaKotor = computed(() =>
  apakahNegatif(totalHartaKotor.value) ? 0 : bersihkanAngka(totalHartaKotor.value),
)

const totalAhliWarisTerpilih = computed(() =>
  Object.values(ahliWaris).reduce((acc, n) => acc + (Number(n) || 0), 0),
)

const genderValid = computed(
  () => genderPewaris.value === 'laki_laki' || genderPewaris.value === 'perempuan',
)

const hartaValid = computed(() => !adaNilaiNegatif.value && angkaHartaKotor.value > 0)

const ahliWarisValid = computed(() => totalAhliWarisTerpilih.value > 0)

const sudahAdaInteraksi = computed(
  () =>
    Boolean(genderPewaris.value) ||
    String(totalHartaKotor.value ?? '').trim() !== '' ||
    String(hartaBersama.value ?? '').trim() !== '' ||
    String(hutangPewaris.value ?? '').trim() !== '' ||
    String(biayaJenazah.value ?? '').trim() !== '' ||
    String(wasiatPewaris.value ?? '').trim() !== '' ||
    totalAhliWarisTerpilih.value > 0,
)

const pesanValidasi = computed(() => {
  if (adaNilaiNegatif.value) {
    return 'Nominal harta dan potongan kewajiban tidak boleh bernilai negatif.'
  }
  if (!sudahAdaInteraksi.value) return ''
  if (!genderValid.value) {
    return 'Pilih jenis kelamin pewaris yang wafat (Laki-Laki atau Perempuan) untuk menampilkan hasil.'
  }
  if (!hartaValid.value) {
    return 'Masukkan Total Harta Kotor lebih dari Rp 0 agar perhitungan dapat ditampilkan.'
  }
  if (!ahliWarisValid.value) {
    return 'Tambahkan minimal 1 ahli waris yang masih hidup agar pembagian dapat dihitung.'
  }
  return ''
})

const dataSiapHitung = computed(
  () => genderValid.value && hartaValid.value && ahliWarisValid.value && !adaNilaiNegatif.value,
)

function tambah(field, max = 20) {
  if (ahliWaris[field] < max) {
    ahliWaris[field]++
  }
}

function kurang(field) {
  if (ahliWaris[field] > 0) {
    ahliWaris[field]--
  }
}

function resetForm() {
  genderPewaris.value = ''
  totalHartaKotor.value = ''
  hartaBersama.value = ''
  hutangPewaris.value = ''
  biayaJenazah.value = ''
  wasiatPewaris.value = ''
  Object.assign(ahliWaris, buatAhliWarisKosong())
  tampilkanKerabatTambahan.value = false
}

// Perhitungan realtime: langsung diperbarui setiap kali input valid berubah
const hasilKalkulasi = computed(() => {
  if (!dataSiapHitung.value) return null
  return hitungFaraidKomprehensif({
    genderPewaris: genderPewaris.value,
    totalHartaKotor: totalHartaKotor.value,
    hartaBersama: hartaBersama.value,
    hutangPewaris: hutangPewaris.value,
    biayaJenazah: biayaJenazah.value,
    wasiatPewaris: wasiatPewaris.value,
    ahliWaris,
  })
})
</script>

<template>
  <div class="w-full">
    <!-- Layout Dua Kolom: Form Input (Kiri) + Hasil Live Realtime (Kanan) -->
    <div class="grid gap-8 lg:grid-cols-12 items-start">
      <!-- FORM INPUT (7 Kolom) -->
      <div class="lg:col-span-7 space-y-6">
        <!-- Card 1: Data Pewaris & Harta -->
        <div class="bg-white rounded-2xl border border-forest-900/10 p-6 sm:p-7 shadow-card">
          <div class="flex items-center justify-between gap-4 pb-4 border-b border-forest-900/10">
            <h2 class="font-display font-bold text-lg sm:text-xl text-ink-900">
              1. Pewaris &amp; Harta Peninggalan
            </h2>
            <button
              type="button"
              class="text-xs font-bold text-ink-500 hover:text-danger transition-colors py-1 px-2 rounded-lg hover:bg-danger-soft/50"
              @click="resetForm"
            >
              <i class="fa-solid fa-rotate-left mr-1" aria-hidden="true"></i>Reset
            </button>
          </div>

          <!-- Jenis Kelamin Pewaris -->
          <div class="mt-5">
            <p class="block text-xs font-bold uppercase tracking-wider text-ink-600 mb-2">
              Pewaris yang Wafat
            </p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                class="flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl border font-bold text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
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
                class="flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl border font-bold text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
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
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <label for="inputHarta" class="text-xs font-bold uppercase tracking-wider text-ink-600">
                Total Harta Kotor (Rp)
              </label>
              <span v-if="angkaHartaKotor > 0" class="text-xs font-bold text-forest-800 font-mono tabular-nums">
                {{ formatRupiah(angkaHartaKotor) }}
              </span>
            </div>
            <div class="relative">
              <span class="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-400">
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
                placeholder="Masukkan nominal harta, mis. 250000000"
              />
            </div>
          </div>

          <!-- Kewajiban Sebelum Waris (Hutang, Biaya, Wasiat) -->
          <div class="mt-5 pt-4 border-t border-forest-900/10">
            <p class="text-xs font-bold text-ink-700 mb-3 flex items-center gap-1.5">
              <i class="fa-solid fa-file-invoice-dollar text-forest-700" aria-hidden="true"></i>
              <span>Kewajiban Pengurang Sebelum Harta Dibagi</span>
            </p>
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label for="inputHutang" class="block text-[11px] font-semibold text-ink-500 mb-1">
                  Hutang Pewaris
                </label>
                <input
                  id="inputHutang"
                  v-model="hutangPewaris"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-10 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0"
                />
              </div>
              <div>
                <label for="inputBiaya" class="block text-[11px] font-semibold text-ink-500 mb-1">
                  Biaya Pemakaman
                </label>
                <input
                  id="inputBiaya"
                  v-model="biayaJenazah"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-10 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0"
                />
              </div>
              <div>
                <label for="inputWasiat" class="block text-[11px] font-semibold text-ink-500 mb-1">
                  Wasiat (Maks 1/3)
                </label>
                <input
                  id="inputWasiat"
                  v-model="wasiatPewaris"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-10 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0"
                />
              </div>
              <div>
                <label for="inputHartaBersama" class="block text-[11px] font-semibold text-ink-500 mb-1">
                  Harta Bersama / Gono-Gini (1/2 Pasangan)
                </label>
                <input
                  id="inputHartaBersama"
                  v-model="hartaBersama"
                  type="number"
                  min="0"
                  inputmode="numeric"
                  class="w-full h-10 px-3 rounded-lg border border-forest-900/15 bg-canvas font-mono text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 placeholder:text-ink-400"
                  placeholder="0"
                />
              </div>
            </div>
          </div>

          <!-- Peringatan validasi jika ada nilai negatif -->
          <div
            v-if="adaNilaiNegatif"
            data-testid="validasi-kalkulator"
            role="alert"
            class="mt-4 p-3 rounded-xl bg-danger-soft border border-danger/25 text-xs font-bold text-danger flex items-start gap-2"
          >
            <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0" aria-hidden="true"></i>
            <span>Nominal harta dan potongan kewajiban tidak boleh bernilai negatif.</span>
          </div>
        </div>

        <!-- Card 2: Ahli Waris Primer (Keluarga Inti) -->
        <div class="bg-white rounded-2xl border border-forest-900/10 p-6 sm:p-7 shadow-card">
          <div class="pb-4 border-b border-forest-900/10">
            <h2 class="font-display font-bold text-lg sm:text-xl text-ink-900">
              2. Ahli Waris Primer (Keluarga Inti)
            </h2>
            <p class="text-xs text-ink-500 mt-1">
              Tentukan anggota keluarga yang masih hidup saat pewaris wafat.
            </p>
          </div>

          <div class="mt-5 space-y-4">
            <!-- Petunjuk pilih gender bila belum memilih pewaris -->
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
                <p class="font-bold text-sm text-ink-900">Istri yang Ditinggalkan</p>
                <p class="text-xs text-ink-500">Maksimal 4 orang istri yang sah</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Kurangi jumlah istri"
                  class="w-9 h-9 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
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
                  class="w-9 h-9 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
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
                <p class="font-bold text-sm text-ink-900">Suami yang Ditinggalkan</p>
                <p class="text-xs text-ink-500">Apakah suami pewaris masih hidup?</p>
              </div>
              <button
                type="button"
                class="px-4 py-1.5 rounded-lg border font-bold text-xs transition-all shrink-0"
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
                <p class="text-xs text-ink-500">Ashabah dengan rasio 2x anak perempuan</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Kurangi jumlah anak laki-laki"
                  class="w-9 h-9 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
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
                  class="w-9 h-9 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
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
                <p class="text-xs text-ink-500">1/2 jika tunggal, 2/3 jika 2+, atau ashabah bersama saudara</p>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Kurangi jumlah anak perempuan"
                  class="w-9 h-9 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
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
                  class="w-9 h-9 rounded-lg border border-forest-900/20 bg-white text-ink-800 grid place-items-center hover:bg-forest-50 active:scale-95"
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
                <p class="text-xs text-ink-500">Mendapat 1/6 pasti jika ada anak, atau ashabah jika tanpa anak</p>
              </div>
              <button
                type="button"
                class="px-4 py-1.5 rounded-lg border font-bold text-xs transition-all shrink-0"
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
                class="px-4 py-1.5 rounded-lg border font-bold text-xs transition-all shrink-0"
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

        <!-- Card 3: Ahli Waris Sekunder (Accordion) -->
        <div class="bg-white rounded-2xl border border-forest-900/10 p-6 sm:p-7 shadow-card">
          <button
            type="button"
            class="w-full flex items-center justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30 rounded-lg"
            :aria-expanded="tampilkanKerabatTambahan"
            @click="tampilkanKerabatTambahan = !tampilkanKerabatTambahan"
          >
            <div>
              <h2 class="font-display font-bold text-lg text-ink-900">
                3. Ahli Waris Sekunder (Kakek, Nenek, Cucu &amp; Saudara)
              </h2>
              <p class="text-xs text-ink-500 mt-0.5">
                Buka bagian ini untuk menambahkan cucu, kakek/nenek, atau saudara pewaris.
              </p>
            </div>
            <span
              class="w-8 h-8 rounded-full bg-forest-50 text-forest-800 grid place-items-center shrink-0 ml-3 transition-transform duration-200"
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
                  <button type="button" aria-label="Kurangi cucu laki-laki" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('cucu_laki_laki')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.cucu_laki_laki }}</span>
                  <button type="button" aria-label="Tambah cucu laki-laki" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('cucu_laki_laki')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <div>
                  <p class="font-bold text-xs text-ink-900">Cucu Perempuan</p>
                  <p class="text-[11px] text-ink-500">Dari jalur anak laki-laki</p>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" aria-label="Kurangi cucu perempuan" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('cucu_perempuan')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.cucu_perempuan }}</span>
                  <button type="button" aria-label="Tambah cucu perempuan" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('cucu_perempuan')">+</button>
                </div>
              </div>
            </div>

            <!-- Kakek & Nenek -->
            <div class="grid sm:grid-cols-3 gap-3">
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-ink-900">Kakek (Pihak Ayah)</span>
                <button
                  type="button"
                  class="px-3 py-1 rounded text-xs font-bold border shrink-0"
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
                  class="px-3 py-1 rounded text-xs font-bold border shrink-0"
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
                  class="px-3 py-1 rounded text-xs font-bold border shrink-0"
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
                  <button type="button" aria-label="Kurangi saudara laki-laki kandung" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_kandung')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_kandung }}</span>
                  <button type="button" aria-label="Tambah saudara laki-laki kandung" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_kandung')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudari Perempuan Kandung</p>
                <div class="flex items-center gap-2">
                  <button type="button" aria-label="Kurangi saudari perempuan kandung" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudari_kandung')">-</button>
                  <span class="w-6 text-center font-bold text-xs font-mono">{{ ahliWaris.saudari_kandung }}</span>
                  <button type="button" aria-label="Tambah saudari perempuan kandung" class="w-8 h-8 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudari_kandung')">+</button>
                </div>
              </div>
            </div>

            <!-- Saudara/i Seayah & Seibu -->
            <div class="grid sm:grid-cols-3 gap-3">
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudara Lk Seayah</p>
                <div class="flex items-center gap-1.5">
                  <button type="button" aria-label="Kurangi saudara laki-laki seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_tiri_seayah')">-</button>
                  <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_tiri_seayah }}</span>
                  <button type="button" aria-label="Tambah saudara laki-laki seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_tiri_seayah')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudari Pr Seayah</p>
                <div class="flex items-center gap-1.5">
                  <button type="button" aria-label="Kurangi saudari perempuan seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudari_seayah')">-</button>
                  <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudari_seayah }}</span>
                  <button type="button" aria-label="Tambah saudari perempuan seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudari_seayah')">+</button>
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                <p class="font-bold text-xs text-ink-900">Saudara/i Seibu</p>
                <div class="flex items-center gap-1.5">
                  <button type="button" aria-label="Kurangi saudara seibu" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_saudari_tiri_seibu')">-</button>
                  <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_saudari_tiri_seibu }}</span>
                  <button type="button" aria-label="Tambah saudara seibu" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_saudari_tiri_seibu')">+</button>
                </div>
              </div>
            </div>

            <!-- Kerabat Ashabah Lanjutan (Keponakan, Paman & Sepupu Jalur Laki-Laki) -->
            <div class="pt-3 border-t border-forest-900/10 space-y-3">
              <p class="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                Kerabat Lanjutan (Keponakan, Paman &amp; Sepupu Jalur Laki-Laki)
              </p>
              <div class="grid sm:grid-cols-2 gap-3">
                <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                  <p class="font-bold text-xs text-ink-900">Keponakan Lk (Sdr Kandung)</p>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Kurangi keponakan laki-laki kandung" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('anak_laki_laki_saudara_kandung')">-</button>
                    <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.anak_laki_laki_saudara_kandung }}</span>
                    <button type="button" aria-label="Tambah keponakan laki-laki kandung" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('anak_laki_laki_saudara_kandung')">+</button>
                  </div>
                </div>
                <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                  <p class="font-bold text-xs text-ink-900">Keponakan Lk (Sdr Seayah)</p>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Kurangi keponakan laki-laki seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('anak_laki_laki_saudara_tiri_seayah')">-</button>
                    <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.anak_laki_laki_saudara_tiri_seayah }}</span>
                    <button type="button" aria-label="Tambah keponakan laki-laki seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('anak_laki_laki_saudara_tiri_seayah')">+</button>
                  </div>
                </div>
                <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                  <p class="font-bold text-xs text-ink-900">Paman Kandung (Sdr Ayah)</p>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Kurangi paman kandung" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_kandung_ayah')">-</button>
                    <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_kandung_ayah }}</span>
                    <button type="button" aria-label="Tambah paman kandung" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_kandung_ayah')">+</button>
                  </div>
                </div>
                <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                  <p class="font-bold text-xs text-ink-900">Paman Seayah (Sdr Ayah)</p>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Kurangi paman seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('saudara_tiri_seayah_ayah')">-</button>
                    <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.saudara_tiri_seayah_ayah }}</span>
                    <button type="button" aria-label="Tambah paman seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('saudara_tiri_seayah_ayah')">+</button>
                  </div>
                </div>
                <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                  <p class="font-bold text-xs text-ink-900">Sepupu Lk (Paman Kandung)</p>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Kurangi sepupu laki-laki kandung" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('anak_laki_laki_saudara_kandung_ayah')">-</button>
                    <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.anak_laki_laki_saudara_kandung_ayah }}</span>
                    <button type="button" aria-label="Tambah sepupu laki-laki kandung" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('anak_laki_laki_saudara_kandung_ayah')">+</button>
                  </div>
                </div>
                <div class="p-3.5 rounded-xl border border-forest-900/10 bg-canvas flex items-center justify-between gap-2">
                  <p class="font-bold text-xs text-ink-900">Sepupu Lk (Paman Seayah)</p>
                  <div class="flex items-center gap-1.5">
                    <button type="button" aria-label="Kurangi sepupu laki-laki seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="kurang('anak_laki_laki_saudara_tiri_seayah_ayah')">-</button>
                    <span class="w-5 text-center font-bold text-xs font-mono">{{ ahliWaris.anak_laki_laki_saudara_tiri_seayah_ayah }}</span>
                    <button type="button" aria-label="Tambah sepupu laki-laki seayah" class="w-7 h-7 rounded border bg-white grid place-items-center text-xs" @click="tambah('anak_laki_laki_saudara_tiri_seayah_ayah')">+</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- PANEL KANAN: HASIL LIVE REALTIME ATAU EMPTY STATE (5 Kolom Sticky) -->
      <div class="lg:col-span-5 lg:sticky lg:top-24">
        <HasilPerhitungan v-if="hasilKalkulasi" :hasil="hasilKalkulasi" mode="full" />

        <div
          v-else
          data-testid="empty-hasil-kalkulator"
          class="bg-white border border-forest-900/10 rounded-2xl p-6 sm:p-8 shadow-card"
        >
          <h3 class="font-display font-bold text-xl sm:text-2xl text-forest-950 leading-snug">
            Hasil Perhitungan
          </h3>
          <p class="text-xs sm:text-sm text-ink-600 mt-2 leading-relaxed">
            Formulir masih kosong dan siap diisi dengan data keluarga Anda. Rincian pembagian waris akan tampil otomatis begitu tiga hal berikut dilengkapi:
          </p>

          <ol class="mt-5 space-y-3 text-xs text-ink-700">
            <li class="flex items-start gap-3">
              <span
                class="w-6 h-6 rounded-full font-bold text-[11px] grid place-items-center shrink-0 mt-0.5 transition-colors"
                :class="genderValid ? 'bg-forest-900 text-white' : 'bg-forest-50 text-forest-800 border border-forest-900/15'"
              >
                <i v-if="genderValid" class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>
                <span v-else>1</span>
              </span>
              <span><strong class="text-ink-900">Pilih pewaris yang wafat</strong> (Laki-Laki atau Perempuan).</span>
            </li>
            <li class="flex items-start gap-3">
              <span
                class="w-6 h-6 rounded-full font-bold text-[11px] grid place-items-center shrink-0 mt-0.5 transition-colors"
                :class="hartaValid ? 'bg-forest-900 text-white' : 'bg-forest-50 text-forest-800 border border-forest-900/15'"
              >
                <i v-if="hartaValid" class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>
                <span v-else>2</span>
              </span>
              <span><strong class="text-ink-900">Masukkan total harta peninggalan</strong> (&gt; Rp 0) serta potongan kewajiban bila ada.</span>
            </li>
            <li class="flex items-start gap-3">
              <span
                class="w-6 h-6 rounded-full font-bold text-[11px] grid place-items-center shrink-0 mt-0.5 transition-colors"
                :class="ahliWarisValid ? 'bg-forest-900 text-white' : 'bg-forest-50 text-forest-800 border border-forest-900/15'"
              >
                <i v-if="ahliWarisValid" class="fa-solid fa-check text-[10px]" aria-hidden="true"></i>
                <span v-else>3</span>
              </span>
              <span><strong class="text-ink-900">Pilih minimal 1 ahli waris</strong> yang masih hidup pada kolom kiri.</span>
            </li>
          </ol>

          <div
            v-if="pesanValidasi"
            data-testid="validasi-kalkulator"
            role="status"
            class="mt-5 p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2.5"
            :class="
              adaNilaiNegatif
                ? 'bg-danger-soft border-danger/25 text-danger'
                : 'bg-forest-50 border-forest-900/15 text-forest-900'
            "
          >
            <i
              class="mt-0.5 shrink-0"
              :class="adaNilaiNegatif ? 'fa-solid fa-circle-exclamation' : 'fa-solid fa-circle-info text-forest-700'"
              aria-hidden="true"
            ></i>
            <span>{{ pesanValidasi }}</span>
          </div>

          <div class="mt-6 pt-4 border-t border-forest-900/10 text-[11px] text-ink-500 leading-relaxed">
            Perhitungan diproses langsung di perangkat Anda tanpa mengirim data keluarga ke server.
          </div>
        </div>
      </div>
    </div>

    <!-- Kaidah Syariat, Tiga Ayat Utama Al-Qur'an (An-Nisa 11, 12, 176), & Catatan Hukum di Posisi Paling Bawah -->
    <KaidahSyariat />
  </div>
</template>

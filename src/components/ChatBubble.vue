<script setup>
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import BrandLogo from './BrandLogo.vue'
import { pecahSegmenTeks } from '../lib/chatStream.js'

const props = defineProps({
  bubble: { type: Object, required: true },
  interaktif: { type: Boolean, default: true },
  adalahTerakhir: { type: Boolean, default: true },
})
const emit = defineEmits(['laporkan', 'kirim-lanjut', 'kirim-formulir'])

const sedangStream = computed(() => props.bubble?.streaming === true)
const segmenTeks = computed(() => pecahSegmenTeks(props.bubble?.teks || ''))

const tersalin = ref(false)
const galatFormulir = ref('')
let timerSalin = null

const formatRibuan = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

function formatInputRupiah(nilai) {
  const digit = String(nilai ?? '').replace(/\D/g, '')
  if (!digit) return ''
  const angka = Number(digit)
  if (!Number.isFinite(angka) || angka <= 0) return ''
  return formatRibuan.format(angka)
}

function parseInputRupiah(teks) {
  const digit = String(teks ?? '').replace(/\D/g, '')
  if (!digit) return 0
  const angka = Number(digit)
  return Number.isFinite(angka) && angka > 0 ? Math.round(angka) : 0
}

function formatRupiahLabel(nominal) {
  const n = Math.max(0, Math.round(Number(nominal) || 0))
  return `Rp${formatRibuan.format(n)}`
}

// State interaktif formulir pelengkap data ahli waris
const formLanjutan = reactive({
  pasangan: '', // 'istri' | 'suami' | 'tidak_ada'
  jumlahIstri: 1,
  anakLaki: 0,
  anakPerempuan: 0,
  ayahHidup: '', // 'hidup' | 'wafat'
  ibuHidup: '', // 'hidup' | 'wafat'
  adaHutang: 'tidak', // 'tidak' | 'ada'
  nominalHutang: '',
  adaWasiat: 'tidak', // 'tidak' | 'ada'
  nominalWasiat: '',
  nominalHarta: '',
})

const jenisKelaminPewaris = computed(() => {
  const g = props.bubble?.data_saat_ini?.jenis_kelamin_pewaris
  if (g === 'laki_laki' || g === 'perempuan') return g
  const aw = props.bubble?.data_saat_ini?.ahli_waris || {}
  if (Number(aw.istri) > 0 && !(Number(aw.suami) > 0)) return 'laki_laki'
  if (Number(aw.suami) > 0 && !(Number(aw.istri) > 0)) return 'perempuan'
  return 'tidak_diketahui'
})

const labelPertanyaanPasangan = computed(() => {
  if (jenisKelaminPewaris.value === 'laki_laki') return 'Apakah istri almarhum masih hidup?'
  if (jenisKelaminPewaris.value === 'perempuan') return 'Apakah suami almarhumah masih hidup?'
  return 'Apakah istri atau suami almarhum masih hidup?'
})

const sudahDiketahui = computed(() => {
  const d = props.bubble?.data_saat_ini || {}
  const aw = d.ahli_waris || {}
  const sk = d.sudah_diketahui || {}
  return {
    pasangan: sk.pasangan === true || Number(aw.istri) > 0 || Number(aw.suami) > 0,
    anak:
      sk.anak === true ||
      Number(aw.anak_laki_laki) > 0 ||
      Number(aw.anak_perempuan) > 0,
    orangTua: sk.orang_tua === true || Number(aw.ayah) > 0 || Number(aw.ibu) > 0,
    harta: sk.harta === true || Number(d.harta_total) > 0,
    hutang: sk.hutang === true || Number(d.hutang) > 0,
    wasiat: sk.wasiat === true || Number(d.wasiat) > 0,
  }
})

// Sinkronisasi awal bila backend sudah mengekstrak sebagian data dari percakapan
watch(
  () => props.bubble?.data_saat_ini,
  (d) => {
    if (!d) return
    const aw = d.ahli_waris || {}
    const sk = d.sudah_diketahui || {}

    if (Number(aw.istri) > 0) {
      formLanjutan.pasangan = 'istri'
      formLanjutan.jumlahIstri = Math.max(1, Math.min(4, Math.floor(Number(aw.istri))))
    } else if (Number(aw.suami) > 0) {
      formLanjutan.pasangan = 'suami'
    } else if (sk.pasangan === true) {
      formLanjutan.pasangan = 'tidak_ada'
    }

    if (Number(aw.anak_laki_laki) > 0) {
      formLanjutan.anakLaki = Math.max(0, Math.min(20, Math.floor(Number(aw.anak_laki_laki))))
    }
    if (Number(aw.anak_perempuan) > 0) {
      formLanjutan.anakPerempuan = Math.max(0, Math.min(20, Math.floor(Number(aw.anak_perempuan))))
    }

    if (Number(aw.ayah) > 0) {
      formLanjutan.ayahHidup = 'hidup'
    } else if (sk.orang_tua === true) {
      formLanjutan.ayahHidup = 'wafat'
    }

    if (Number(aw.ibu) > 0) {
      formLanjutan.ibuHidup = 'hidup'
    } else if (sk.orang_tua === true) {
      formLanjutan.ibuHidup = 'wafat'
    }

    if (Number(d.hutang) > 0) {
      formLanjutan.adaHutang = 'ada'
      formLanjutan.nominalHutang = formatInputRupiah(Math.round(Number(d.hutang)))
    } else {
      formLanjutan.adaHutang = 'tidak'
      formLanjutan.nominalHutang = ''
    }

    if (Number(d.wasiat) > 0) {
      formLanjutan.adaWasiat = 'ada'
      formLanjutan.nominalWasiat = formatInputRupiah(Math.round(Number(d.wasiat)))
    } else {
      formLanjutan.adaWasiat = 'tidak'
      formLanjutan.nominalWasiat = ''
    }

    if (Number(d.harta_total) > 0) {
      formLanjutan.nominalHarta = formatInputRupiah(Math.round(Number(d.harta_total)))
    }
  },
  { immediate: true },
)

const ringkasanSudahDiketahui = computed(() => {
  const d = props.bubble?.data_saat_ini || {}
  const aw = d.ahli_waris || {}
  const item = []
  if (Number(aw.istri) > 0) item.push(`${Number(aw.istri)} istri`)
  else if (Number(aw.suami) > 0) item.push('suami')
  if (Number(aw.anak_laki_laki) > 0) item.push(`${Number(aw.anak_laki_laki)} anak laki-laki`)
  if (Number(aw.anak_perempuan) > 0) item.push(`${Number(aw.anak_perempuan)} anak perempuan`)
  if (Number(aw.ayah) > 0) item.push('ayah kandung')
  if (Number(aw.ibu) > 0) item.push('ibu kandung')
  if (Number(d.harta_total) > 0) {
    item.push(`harta ${formatRupiahLabel(d.harta_total)}`)
  }
  if (Number(d.hutang) > 0) {
    item.push(`utang ${formatRupiahLabel(d.hutang)}`)
  }
  if (Number(d.wasiat) > 0) {
    item.push(`wasiat ${formatRupiahLabel(d.wasiat)}`)
  }
  return item
})

const tampilKartuPelengkap = computed(() => {
  return (
    props.interaktif &&
    props.adalahTerakhir &&
    props.bubble.peran === 'bot' &&
    props.bubble.tampilkan_formulir === true &&
    !props.bubble.formTerkirim &&
    !sedangStream.value &&
    !props.bubble.terputus &&
    !props.bubble.hasil &&
    !props.bubble.selesai &&
    props.bubble.mode !== 'qna' &&
    props.bubble.mode !== 'out_of_scope' &&
    props.bubble.mode !== 'mock'
  )
})

const daftarPertanyaanKlik = computed(() => {
  if (sedangStream.value || props.bubble.terputus) return []
  if (props.bubble.tampilkan_formulir === true || props.bubble.mode === 'simulasi_form') return []
  if (!Array.isArray(props.bubble.tanya_lanjutan)) return []
  return props.bubble.tanya_lanjutan.filter((t) => typeof t === 'string' && t.trim())
})

function pilihPasangan(jenis) {
  formLanjutan.pasangan = jenis
  galatFormulir.value = ''
  if (jenis === 'istri' && formLanjutan.jumlahIstri < 1) {
    formLanjutan.jumlahIstri = 1
  }
}

function ubahIstri(delta) {
  formLanjutan.pasangan = 'istri'
  galatFormulir.value = ''
  const baru = formLanjutan.jumlahIstri + delta
  if (baru >= 1 && baru <= 4) formLanjutan.jumlahIstri = baru
}

function ubahAnak(jenis, delta) {
  galatFormulir.value = ''
  if (jenis === 'laki') {
    formLanjutan.anakLaki = Math.max(0, Math.min(20, formLanjutan.anakLaki + delta))
  } else {
    formLanjutan.anakPerempuan = Math.max(0, Math.min(20, formLanjutan.anakPerempuan + delta))
  }
}

function padaInputRupiah(field, event) {
  galatFormulir.value = ''
  formLanjutan[field] = formatInputRupiah(event?.target?.value ?? formLanjutan[field])
}

function pilihHartaCepat(nominal) {
  galatFormulir.value = ''
  formLanjutan.nominalHarta = formatInputRupiah(nominal)
}

function susunPayloadFormulir() {
  const konteksAwal = props.bubble?.data_saat_ini || {}
  const awDasar = { ...(konteksAwal.ahli_waris || {}) }

  awDasar.istri = formLanjutan.pasangan === 'istri' ? formLanjutan.jumlahIstri : 0
  awDasar.suami = formLanjutan.pasangan === 'suami' ? 1 : 0
  awDasar.anak_laki_laki = formLanjutan.anakLaki
  awDasar.anak_perempuan = formLanjutan.anakPerempuan
  awDasar.ayah = formLanjutan.ayahHidup === 'hidup' ? 1 : 0
  awDasar.ibu = formLanjutan.ibuHidup === 'hidup' ? 1 : 0

  const hartaTotal = parseInputRupiah(formLanjutan.nominalHarta)
  const hutang = formLanjutan.adaHutang === 'ada' ? parseInputRupiah(formLanjutan.nominalHutang) : 0
  const wasiat = formLanjutan.adaWasiat === 'ada' ? parseInputRupiah(formLanjutan.nominalWasiat) : 0

  const bagianTeks = []
  if (formLanjutan.pasangan === 'istri') {
    bagianTeks.push(
      formLanjutan.jumlahIstri > 1 ? `${formLanjutan.jumlahIstri} istri masih hidup` : 'istri masih hidup',
    )
  } else if (formLanjutan.pasangan === 'suami') {
    bagianTeks.push('suami masih hidup')
  } else {
    bagianTeks.push('tidak ada pasangan hidup')
  }

  if (formLanjutan.anakLaki > 0 || formLanjutan.anakPerempuan > 0) {
    const anakList = []
    if (formLanjutan.anakLaki > 0) anakList.push(`${formLanjutan.anakLaki} anak laki-laki`)
    if (formLanjutan.anakPerempuan > 0) anakList.push(`${formLanjutan.anakPerempuan} anak perempuan`)
    bagianTeks.push(anakList.join(' dan '))
  } else {
    bagianTeks.push('tidak ada anak')
  }

  bagianTeks.push(formLanjutan.ayahHidup === 'hidup' ? 'ayah masih hidup' : 'ayah sudah wafat')
  bagianTeks.push(formLanjutan.ibuHidup === 'hidup' ? 'ibu masih hidup' : 'ibu sudah wafat')
  bagianTeks.push(hutang > 0 ? `utang ${formatRupiahLabel(hutang)}` : 'tidak ada utang')
  bagianTeks.push(wasiat > 0 ? `wasiat ${formatRupiahLabel(wasiat)}` : 'tidak ada wasiat')
  bagianTeks.push(`total harta ${formatRupiahLabel(hartaTotal)}`)

  const teks = `Data pelengkap waris: ${bagianTeks.join(', ')}.`

  const data_formulir = {
    jenis_kelamin_pewaris: jenisKelaminPewaris.value,
    ahli_waris: awDasar,
    harta_total: hartaTotal,
    harta_bersama: Number(konteksAwal.harta_bersama) || 0,
    biaya_jenazah: Number(konteksAwal.biaya_jenazah) || 0,
    hutang,
    wasiat,
  }

  return { teks, data_formulir }
}

function kirimDataPelengkap() {
  galatFormulir.value = ''

  if (!formLanjutan.pasangan) {
    galatFormulir.value = 'Pilih status pasangan almarhum terlebih dahulu.'
    return
  }
  if (!formLanjutan.ayahHidup || !formLanjutan.ibuHidup) {
    galatFormulir.value = 'Pilih status ayah dan ibu pewaris terlebih dahulu.'
    return
  }

  const hartaTotal = parseInputRupiah(formLanjutan.nominalHarta)
  if (hartaTotal <= 0) {
    galatFormulir.value = 'Masukkan nominal harta peninggalan yang valid (lebih dari Rp0).'
    return
  }

  if (formLanjutan.adaHutang === 'ada' && parseInputRupiah(formLanjutan.nominalHutang) <= 0) {
    galatFormulir.value = 'Masukkan nominal utang almarhum, atau pilih "Tidak ada".'
    return
  }

  if (formLanjutan.adaWasiat === 'ada' && parseInputRupiah(formLanjutan.nominalWasiat) <= 0) {
    galatFormulir.value = 'Masukkan nominal wasiat, atau pilih "Tidak ada".'
    return
  }

  const { teks, data_formulir } = susunPayloadFormulir()
  const adaAhliWarisHidup = Object.values(data_formulir.ahli_waris).some((n) => Number(n) > 0)
  if (!adaAhliWarisHidup) {
    galatFormulir.value = 'Minimal satu ahli waris harus masih hidup untuk menghitung pembagian waris.'
    return
  }

  emit('kirim-formulir', {
    bubbleId: props.bubble.id,
    teks,
    data_formulir,
  })
}

function klikPertanyaanLanjutan(teks) {
  if (!teks) return
  emit('kirim-lanjut', teks)
}

// Salin teks jawaban AI
async function salinTeks() {
  const teks = String(props.bubble.teks ?? '')
  if (!teks) return

  let berhasil = false
  try {
    await navigator.clipboard.writeText(teks)
    berhasil = true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = teks
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      berhasil = document.execCommand('copy')
      document.body.removeChild(area)
    } catch {
      berhasil = false
    }
  }

  if (!berhasil) return
  tersalin.value = true
  clearTimeout(timerSalin)
  timerSalin = setTimeout(() => {
    tersalin.value = false
  }, 2000)
}

onUnmounted(() => clearTimeout(timerSalin))
</script>

<template>
  <!-- Bubble USER: Kanan, Deep Forest Green -->
  <div v-if="bubble.peran === 'user'" class="flex justify-end my-3">
    <div
      class="max-w-[88%] sm:max-w-[75%] bg-forest-900 text-white rounded-2xl rounded-tr-sm px-5 py-3.5 text-sm leading-relaxed shadow-subtle whitespace-pre-line break-words"
    >
      {{ bubble.teks }}
    </div>
  </div>

  <!-- Bubble BOT: Kiri, Clean White Card + Logo -->
  <div v-else class="flex justify-start gap-3 my-3" :data-streaming="sedangStream ? 'true' : 'false'">
    <BrandLogo class="w-8 h-8 sm:w-9 sm:h-9 shrink-0 mt-1" />
    <div
      class="max-w-[94%] sm:max-w-[85%] min-w-0 bg-white text-ink-900 border border-forest-900/10 rounded-2xl rounded-tl-sm p-4 sm:p-6 shadow-card space-y-4"
    >
      <!-- Indikator aktif saat streaming nyata sedang berjalan -->
      <div
        v-if="sedangStream"
        data-testid="stream-status"
        class="inline-flex items-center gap-2 rounded-lg bg-forest-50 border border-forest-900/15 px-3 py-1 text-[11px] font-bold text-forest-800"
        role="status"
      >
        <span class="w-2 h-2 rounded-full bg-forest-600 animate-pulse"></span>
        <span>Sedang menuliskan jawaban...</span>
      </div>

      <!-- Pemberitahuan bila aliran terputus di tengah -->
      <div
        v-else-if="bubble.terputus"
        class="inline-flex items-center gap-2 rounded-lg bg-danger-soft border border-danger/25 px-3 py-1.5 text-xs font-bold text-danger"
      >
        <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
        <span>Jawaban sempat terputus sebelum selesai</span>
      </div>

      <!-- Mode mock notice bila AI menggunakan fallback otomatis -->
      <div
        v-else-if="bubble.mock"
        class="inline-flex items-center gap-2 rounded-lg bg-dalil-50 border border-dalil-200 px-3 py-1.5 text-xs font-bold text-dalil-700"
      >
        <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
        <span>Jawaban cadangan otomatis (layanan AI utama sedang sibuk)</span>
      </div>

      <!-- Teks Jawaban Naratif AI -->
      <p
        v-if="bubble.teks || sedangStream"
        data-testid="chat-bubble-teks"
        class="text-sm text-ink-800 leading-relaxed whitespace-pre-line font-normal break-words"
      >
        <template v-for="(seg, i) in segmenTeks" :key="i">
          <strong v-if="seg.tebal" class="font-bold text-ink-950">{{ seg.teks }}</strong>
          <template v-else>{{ seg.teks }}</template>
        </template>
        <span
          v-if="sedangStream"
          data-testid="stream-cursor"
          aria-hidden="true"
          class="inline-block w-2 h-4 ml-0.5 align-middle bg-forest-700 animate-pulse rounded-[2px]"
        ></span>
      </p>

      <!-- FORMULIR INLINE PELENGKAP DATA AHLI WARIS (MUNCUL LANGSUNG DI BAWAH JAWABAN AI SAAT KASUS BELUM LENGKAP) -->
      <div
        v-if="tampilKartuPelengkap"
        data-testid="chat-form-pelengkap"
        class="pt-3 border-t border-forest-900/10 space-y-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display font-bold text-base text-forest-950 flex items-center gap-2">
            <span class="w-7 h-7 rounded-lg bg-forest-50 border border-forest-900/15 text-forest-800 grid place-items-center text-xs shrink-0">
              <i class="fa-solid fa-users-line" aria-hidden="true"></i>
            </span>
            <span>Lengkapi Data Ahli Waris</span>
          </h3>
          <span
            v-if="ringkasanSudahDiketahui.length"
            data-testid="chat-data-tercatat"
            class="text-[11px] font-semibold text-forest-800 bg-forest-50 border border-forest-900/15 rounded-full px-2.5 py-0.5"
          >
            Tercatat: {{ ringkasanSudahDiketahui.join(', ') }}
          </span>
        </div>

        <div class="space-y-3 text-left">
          <!-- A. Pasangan -->
          <div
            data-testid="form-card-pasangan"
            class="p-3.5 sm:p-4 rounded-xl border transition-all duration-200"
            :class="
              formLanjutan.pasangan
                ? 'border-forest-900/30 bg-forest-50/50'
                : 'border-forest-900/12 bg-canvas/70'
            "
          >
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold text-xs text-forest-950">A. Pasangan</p>
              <span
                v-if="sudahDiketahui.pasangan"
                class="text-[10px] font-bold text-forest-700 bg-white border border-forest-900/15 rounded-full px-2 py-0.5"
              >
                Sudah tercatat
              </span>
            </div>
            <p class="text-xs text-ink-600 mt-1">{{ labelPertanyaanPasangan }}</p>

            <div class="flex flex-wrap gap-2 mt-2.5">
              <!-- Adaptif: Pewaris laki-laki -->
              <template v-if="jenisKelaminPewaris === 'laki_laki'">
                <button
                  type="button"
                  data-testid="btn-pasangan-istri"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                  :class="
                    formLanjutan.pasangan === 'istri'
                      ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                      : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                  "
                  @click="pilihPasangan('istri')"
                >
                  Masih hidup (Istri)
                </button>
              </template>
              <!-- Adaptif: Pewaris perempuan -->
              <template v-else-if="jenisKelaminPewaris === 'perempuan'">
                <button
                  type="button"
                  data-testid="btn-pasangan-suami"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                  :class="
                    formLanjutan.pasangan === 'suami'
                      ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                      : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                  "
                  @click="pilihPasangan('suami')"
                >
                  Masih hidup (Suami)
                </button>
              </template>
              <!-- Netral: Jenis kelamin pewaris belum disebut -->
              <template v-else>
                <button
                  type="button"
                  data-testid="btn-pasangan-istri"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                  :class="
                    formLanjutan.pasangan === 'istri'
                      ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                      : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                  "
                  @click="pilihPasangan('istri')"
                >
                  Istri masih hidup
                </button>
                <button
                  type="button"
                  data-testid="btn-pasangan-suami"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                  :class="
                    formLanjutan.pasangan === 'suami'
                      ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                      : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                  "
                  @click="pilihPasangan('suami')"
                >
                  Suami masih hidup
                </button>
              </template>

              <button
                type="button"
                data-testid="btn-pasangan-tidak-ada"
                class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                :class="
                  formLanjutan.pasangan === 'tidak_ada'
                    ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                    : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                "
                @click="pilihPasangan('tidak_ada')"
              >
                Sudah wafat / tidak ada
              </button>
            </div>

            <div
              v-if="formLanjutan.pasangan === 'istri'"
              class="mt-3 pt-2.5 border-t border-forest-900/10 flex items-center justify-between text-xs"
            >
              <span class="text-ink-700 font-medium">Jumlah istri sah:</span>
              <div class="inline-flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Kurangi jumlah istri"
                  class="w-7 h-7 rounded-lg border border-forest-900/20 bg-white font-bold text-ink-800 hover:bg-forest-100 active:scale-95"
                  @click="ubahIstri(-1)"
                >
                  −
                </button>
                <span class="w-6 text-center font-mono font-bold text-forest-950">
                  {{ formLanjutan.jumlahIstri }}
                </span>
                <button
                  type="button"
                  aria-label="Tambah jumlah istri"
                  class="w-7 h-7 rounded-lg border border-forest-900/20 bg-white font-bold text-ink-800 hover:bg-forest-100 active:scale-95"
                  @click="ubahIstri(1)"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <!-- B. Anak -->
          <div
            data-testid="form-card-anak"
            class="p-3.5 sm:p-4 rounded-xl border border-forest-900/12 bg-canvas/70 transition-all duration-200"
          >
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold text-xs text-forest-950">B. Anak Kandung</p>
              <span
                v-if="sudahDiketahui.anak"
                class="text-[10px] font-bold text-forest-700 bg-white border border-forest-900/15 rounded-full px-2 py-0.5"
              >
                Sudah tercatat
              </span>
            </div>
            <p class="text-xs text-ink-600 mt-1">
              Tentukan jumlah anak laki-laki dan anak perempuan kandung yang masih hidup (isi 0 jika tidak ada).
            </p>
            <div class="grid sm:grid-cols-2 gap-2.5 mt-3">
              <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-forest-900/12 text-xs">
                <span class="font-semibold text-ink-800">Anak Laki-laki</span>
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-anak-laki-minus"
                    aria-label="Kurangi anak laki-laki"
                    :disabled="formLanjutan.anakLaki <= 0"
                    class="w-7 h-7 rounded-lg border border-forest-900/20 bg-canvas font-bold text-ink-800 hover:bg-forest-100 disabled:opacity-40 active:scale-95"
                    @click="ubahAnak('laki', -1)"
                  >
                    −
                  </button>
                  <span data-testid="val-anak-laki" class="w-6 text-center font-mono font-bold text-forest-950">
                    {{ formLanjutan.anakLaki }}
                  </span>
                  <button
                    type="button"
                    data-testid="btn-anak-laki-plus"
                    aria-label="Tambah anak laki-laki"
                    class="w-7 h-7 rounded-lg border border-forest-900/20 bg-canvas font-bold text-ink-800 hover:bg-forest-100 active:scale-95"
                    @click="ubahAnak('laki', 1)"
                  >
                    +
                  </button>
                </div>
              </div>

              <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-forest-900/12 text-xs">
                <span class="font-semibold text-ink-800">Anak Perempuan</span>
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="btn-anak-perempuan-minus"
                    aria-label="Kurangi anak perempuan"
                    :disabled="formLanjutan.anakPerempuan <= 0"
                    class="w-7 h-7 rounded-lg border border-forest-900/20 bg-canvas font-bold text-ink-800 hover:bg-forest-100 disabled:opacity-40 active:scale-95"
                    @click="ubahAnak('perempuan', -1)"
                  >
                    −
                  </button>
                  <span data-testid="val-anak-perempuan" class="w-6 text-center font-mono font-bold text-forest-950">
                    {{ formLanjutan.anakPerempuan }}
                  </span>
                  <button
                    type="button"
                    data-testid="btn-anak-perempuan-plus"
                    aria-label="Tambah anak perempuan"
                    class="w-7 h-7 rounded-lg border border-forest-900/20 bg-canvas font-bold text-ink-800 hover:bg-forest-100 active:scale-95"
                    @click="ubahAnak('perempuan', 1)"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- C. Orang Tua -->
          <div
            data-testid="form-card-orang-tua"
            class="p-3.5 sm:p-4 rounded-xl border transition-all duration-200"
            :class="
              formLanjutan.ayahHidup && formLanjutan.ibuHidup
                ? 'border-forest-900/30 bg-forest-50/50'
                : 'border-forest-900/12 bg-canvas/70'
            "
          >
            <div class="flex items-center justify-between gap-2">
              <p class="font-bold text-xs text-forest-950">C. Orang Tua Pewaris</p>
              <span
                v-if="sudahDiketahui.orangTua"
                class="text-[10px] font-bold text-forest-700 bg-white border border-forest-900/15 rounded-full px-2 py-0.5"
              >
                Sudah tercatat
              </span>
            </div>
            <div class="grid sm:grid-cols-2 gap-3 mt-2.5">
              <div class="space-y-1.5">
                <p class="text-xs text-ink-700 font-medium">Apakah ayah pewaris masih hidup?</p>
                <div class="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-ayah-hidup"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.ayahHidup === 'hidup'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.ayahHidup = 'hidup'; galatFormulir = ''"
                  >
                    Masih hidup
                  </button>
                  <button
                    type="button"
                    data-testid="btn-ayah-wafat"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.ayahHidup === 'wafat'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.ayahHidup = 'wafat'; galatFormulir = ''"
                  >
                    Sudah wafat
                  </button>
                </div>
              </div>

              <div class="space-y-1.5">
                <p class="text-xs text-ink-700 font-medium">Apakah ibu pewaris masih hidup?</p>
                <div class="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-ibu-hidup"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.ibuHidup === 'hidup'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.ibuHidup = 'hidup'; galatFormulir = ''"
                  >
                    Masih hidup
                  </button>
                  <button
                    type="button"
                    data-testid="btn-ibu-wafat"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.ibuHidup === 'wafat'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.ibuHidup = 'wafat'; galatFormulir = ''"
                  >
                    Sudah wafat
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- D. Utang dan Wasiat -->
          <div
            data-testid="form-card-kewajiban"
            class="p-3.5 sm:p-4 rounded-xl border border-forest-900/12 bg-canvas/70 transition-all duration-200"
          >
            <p class="font-bold text-xs text-forest-950">D. Utang dan Wasiat</p>
            <div class="grid sm:grid-cols-2 gap-3 mt-2.5">
              <!-- Utang -->
              <div class="space-y-2">
                <p class="text-xs text-ink-700 font-medium">Apakah almarhum memiliki utang?</p>
                <div class="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-utang-tidak"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.adaHutang === 'tidak'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.adaHutang = 'tidak'; formLanjutan.nominalHutang = ''; galatFormulir = ''"
                  >
                    Tidak ada
                  </button>
                  <button
                    type="button"
                    data-testid="btn-utang-ada"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.adaHutang === 'ada'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.adaHutang = 'ada'; galatFormulir = ''"
                  >
                    Ada utang
                  </button>
                </div>
                <div v-if="formLanjutan.adaHutang === 'ada'" class="flex items-center gap-1.5">
                  <span class="text-xs font-bold text-ink-500">Rp</span>
                  <input
                    :value="formLanjutan.nominalHutang"
                    data-testid="input-nominal-utang"
                    type="text"
                    inputmode="numeric"
                    placeholder="Contoh: 10.000.000"
                    class="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-forest-900/20 bg-white text-xs font-mono text-ink-900 outline-none focus:border-forest-800"
                    @input="padaInputRupiah('nominalHutang', $event)"
                  />
                </div>
              </div>

              <!-- Wasiat -->
              <div class="space-y-2">
                <p class="text-xs text-ink-700 font-medium">Apakah terdapat wasiat?</p>
                <div class="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="btn-wasiat-tidak"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.adaWasiat === 'tidak'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.adaWasiat = 'tidak'; formLanjutan.nominalWasiat = ''; galatFormulir = ''"
                  >
                    Tidak ada
                  </button>
                  <button
                    type="button"
                    data-testid="btn-wasiat-ada"
                    class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95"
                    :class="
                      formLanjutan.adaWasiat === 'ada'
                        ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                        : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                    "
                    @click="formLanjutan.adaWasiat = 'ada'; galatFormulir = ''"
                  >
                    Ada wasiat
                  </button>
                </div>
                <div v-if="formLanjutan.adaWasiat === 'ada'" class="space-y-1">
                  <div class="flex items-center gap-1.5">
                    <span class="text-xs font-bold text-ink-500">Rp</span>
                    <input
                      :value="formLanjutan.nominalWasiat"
                      data-testid="input-nominal-wasiat"
                      type="text"
                      inputmode="numeric"
                      placeholder="Contoh: 5.000.000"
                      class="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-forest-900/20 bg-white text-xs font-mono text-ink-900 outline-none focus:border-forest-800"
                      @input="padaInputRupiah('nominalWasiat', $event)"
                    />
                  </div>
                  <p class="text-[10px] text-ink-500">Maksimal 1/3 dari harta bersih setelah utang.</p>
                </div>
              </div>
            </div>
          </div>

          <!-- E. Data Harta -->
          <div
            data-testid="form-card-harta"
            class="p-3.5 sm:p-4 rounded-xl border transition-all duration-200"
            :class="
              parseInputRupiah(formLanjutan.nominalHarta) > 0
                ? 'border-forest-900/30 bg-forest-50/50'
                : 'border-forest-900/12 bg-canvas/70'
            "
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="font-bold text-xs text-forest-950">E. Data Harta Peninggalan</p>
              <span
                v-if="sudahDiketahui.harta"
                class="text-[10px] font-bold text-forest-700 bg-white border border-forest-900/15 rounded-full px-2 py-0.5"
              >
                Dikenali dari percakapan — dapat dikoreksi
              </span>
            </div>
            <p class="text-xs text-ink-600 mt-1">
              Total nilai harta peninggalan almarhum sebelum dikurangi utang dan wasiat:
            </p>
            <div class="mt-2.5 flex items-center gap-2">
              <span class="text-xs font-bold text-forest-900 bg-white border border-forest-900/15 rounded-lg px-2.5 h-9 grid place-items-center shrink-0">
                Rp
              </span>
              <input
                :value="formLanjutan.nominalHarta"
                data-testid="input-nominal-harta"
                type="text"
                inputmode="numeric"
                placeholder="Contoh: 100.000.000"
                class="flex-1 min-w-0 h-9 px-3 rounded-lg border border-forest-900/20 bg-white text-sm font-mono font-bold text-forest-950 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-900/15"
                @input="padaInputRupiah('nominalHarta', $event)"
              />
            </div>
            <div class="flex flex-wrap gap-1.5 mt-2">
              <button
                v-for="preset in [
                  { label: 'Rp50 Jt', val: 50_000_000 },
                  { label: 'Rp100 Jt', val: 100_000_000 },
                  { label: 'Rp250 Jt', val: 250_000_000 },
                  { label: 'Rp500 Jt', val: 500_000_000 },
                  { label: 'Rp1 M', val: 1_000_000_000 },
                ]"
                :key="preset.val"
                type="button"
                class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all active:scale-95"
                :class="
                  parseInputRupiah(formLanjutan.nominalHarta) === preset.val
                    ? 'bg-forest-900 text-white border-forest-900'
                    : 'bg-white text-ink-700 border-forest-900/15 hover:bg-forest-50'
                "
                @click="pilihHartaCepat(preset.val)"
              >
                {{ preset.label }}
              </button>
            </div>
          </div>
        </div>

        <!-- Validasi inline bila ada field wajib belum dipilih -->
        <p
          v-if="galatFormulir"
          data-testid="form-pelengkap-error"
          role="alert"
          class="text-xs font-semibold text-danger bg-danger-soft border border-danger/25 rounded-xl px-3.5 py-2 flex items-center gap-2"
        >
          <i class="fa-solid fa-circle-exclamation shrink-0" aria-hidden="true"></i>
          <span>{{ galatFormulir }}</span>
        </p>

        <!-- Tombol Submit Utama -->
        <div class="flex justify-end pt-1">
          <button
            type="button"
            data-testid="btn-kirim-form-waris"
            class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-forest-900 text-white text-xs sm:text-sm font-bold hover:bg-forest-800 active:scale-[0.99] transition-all shadow-subtle"
            @click="kirimDataPelengkap"
          >
            <i class="fa-solid fa-calculator text-xs" aria-hidden="true"></i>
            <span>Kirim Data &amp; Hitung Waris</span>
          </button>
        </div>
      </div>

      <!-- Status ringkas bila formulir pada pesan ini sudah dikirim -->
      <div
        v-else-if="bubble.tampilkan_formulir && bubble.formTerkirim"
        data-testid="chat-form-terkirim-badge"
        class="inline-flex items-center gap-2 rounded-xl bg-forest-50 border border-forest-900/15 px-3 py-1.5 text-xs font-semibold text-forest-800"
      >
        <i class="fa-solid fa-circle-check text-forest-700" aria-hidden="true"></i>
        <span>Data ahli waris telah dikirim untuk perhitungan.</span>
      </div>

      <!-- KARTU PERTANYAAN TERKAIT Q&A (HANYA UNTUK EDUKASI / NON-FORMULIR) -->
      <div
        v-else-if="daftarPertanyaanKlik.length"
        data-testid="chat-pertanyaan-terkait"
        class="pt-2 space-y-2.5"
      >
        <p class="text-xs font-bold text-forest-900 flex items-center gap-1.5">
          <i class="fa-regular fa-compass text-forest-700"></i>
          <span>Pertanyaan Terkait (Klik untuk langsung bertanya):</span>
        </p>
        <div class="grid sm:grid-cols-2 gap-2.5 text-left">
          <button
            v-for="(tanya, idx) in daftarPertanyaanKlik"
            :key="idx"
            type="button"
            class="p-3.5 rounded-xl border border-forest-900/15 bg-canvas/60 hover:bg-forest-50/80 hover:border-forest-900/30 transition-all duration-200 active:scale-[0.98] shadow-subtle group text-left"
            @click="klikPertanyaanLanjutan(tanya)"
          >
            <p class="font-bold text-xs text-forest-900 group-hover:text-forest-700 flex items-center justify-between gap-2">
              <span>Topik {{ idx + 1 }}</span>
              <i class="fa-solid fa-arrow-right text-[10px] opacity-70 group-hover:opacity-100 transition-opacity"></i>
            </p>
            <p class="text-xs text-ink-700 mt-1 leading-relaxed">
              {{ tanya }}
            </p>
          </button>
        </div>
      </div>

      <!-- Hasil Perhitungan Tabular / Rich Card -->
      <div v-if="bubble.hasil" class="mt-4">
        <template v-if="Array.isArray(bubble.hasil.bagian) && bubble.hasil.bagian.length">
          <div class="rounded-xl border border-forest-900/15 overflow-hidden bg-canvas/50 p-4">
            <p class="text-xs font-bold uppercase tracking-wider text-forest-900 mb-3 flex items-center gap-2">
              <i class="fa-solid fa-calculator text-forest-700"></i>
              {{ bubble.hasil.judul || 'Rincian Pembagian Waris' }}
            </p>

            <div class="space-y-2">
              <div
                v-for="b in bubble.hasil.bagian"
                :key="b.nama"
                class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 p-3 rounded-lg bg-white border border-forest-900/10 text-xs"
              >
                <div class="min-w-0">
                  <p class="font-bold text-ink-900 break-words">{{ b.nama }}</p>
                  <p class="text-ink-500 font-mono text-[11px] break-words">{{ b.porsi }}</p>
                </div>
                <p class="font-bold text-forest-900 font-mono tabular-nums text-sm break-words">
                  {{ b.nominal }}
                </p>
              </div>
            </div>

            <p v-if="bubble.hasil.catatan" class="mt-3 text-[11px] text-ink-500 italic leading-relaxed">
              {{ bubble.hasil.catatan }}
            </p>
          </div>
        </template>
      </div>

      <!-- Sumber Hukum -->
      <div
        v-if="!sedangStream && bubble.sumber"
        class="text-xs text-ink-600 bg-forest-50/70 border border-forest-900/10 rounded-xl px-4 py-2.5 flex items-center gap-2.5"
      >
        <i class="fa-solid fa-book-quran text-forest-700 text-sm shrink-0"></i>
        <span class="min-w-0 break-words"><strong>Dasar Hukum:</strong> {{ bubble.sumber }}</span>
      </div>

      <!-- Disclaimer Syariat -->
      <div
        v-if="!sedangStream && bubble.disclaimer"
        class="text-xs text-ink-700 bg-dalil-50/80 border border-dalil-200/80 rounded-xl px-4 py-3 leading-relaxed flex items-start gap-2.5"
      >
        <i class="fa-solid fa-circle-exclamation text-dalil-600 mt-0.5 shrink-0 text-sm"></i>
        <div class="min-w-0 break-words">
          <strong class="font-bold text-ink-900">Perhatian:</strong> {{ bubble.disclaimer }}
        </div>
      </div>

      <!-- Action Footer: Laporkan & Salin -->
      <div
        v-if="!sedangStream && bubble.teks"
        class="pt-2 border-t border-forest-900/10 flex items-center justify-end gap-2"
      >
        <button
          v-if="bubble.hasil"
          type="button"
          class="text-xs font-bold rounded-lg px-3 py-1.5 border transition-all duration-200 active:scale-95"
          :class="
            bubble.dilapor
              ? 'bg-forest-100 border-forest-300 text-forest-900'
              : 'border-forest-900/15 text-ink-500 hover:text-forest-900 hover:bg-forest-50'
          "
          @click="$emit('laporkan', bubble.id)"
        >
          <i class="fa-solid fa-flag mr-1.5 text-xs"></i>
          <span>{{ bubble.dilapor ? 'Dilaporkan' : 'Laporkan' }}</span>
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-forest-900/15 text-xs font-bold text-ink-600 hover:text-forest-900 hover:bg-forest-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-900/30"
          :title="tersalin ? 'Tersalin ke clipboard' : 'Salin teks jawaban'"
          @click="salinTeks"
        >
          <i :class="tersalin ? 'fa-solid fa-check text-forest-700' : 'fa-regular fa-copy'" class="text-xs"></i>
          <span>{{ tersalin ? 'Tersalin' : 'Salin Jawaban' }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DonasiStatusCard from '../components/DonasiStatusCard.vue'
import { ambilPengguna } from '../lib/akun.js'
import {
  ambilStatusDonasi,
  buatIdempotencyKey,
  ekstrakOrderIdDariLokasi,
  formatRupiah,
  kirimBuatDonasi,
  konfigurasiSnapFrontend,
  MAKS_NAMA_DONATUR,
  MAKS_PESAN_DONATUR,
  MAX_DONASI,
  MIN_DONASI,
  muatSnapScript,
  NAMA_DONATUR_DEFAULT,
  PRESET_DONASI,
} from '../lib/midtransSnap.js'

const route = useRoute()
const router = useRouter()

const pengguna = ref(ambilPengguna())
const nominalTerpilih = ref(10_000)
const inputNominalCustom = ref('')
const namaDonatur = ref('')
const pesanDonatur = ref('')
const idempotencyKey = ref(buatIdempotencyKey())

const sedangMemproses = ref(false)
const galatForm = ref('')

// State tampilan hasil transaksi terverifikasi backend
const orderIdAktif = ref('')
const snapTokenSesi = ref('')
const redirectUrlSesi = ref('')
const transaksiTerverifikasi = ref(null)
const sedangCekStatus = ref(false)
const galatStatus = ref('')

let timerPolling = null
let jumlahPolling = 0
const MAKS_POLLING = 10
const INTERVAL_POLLING_MS = 3_000

const nominalAktif = computed(() => {
  if (inputNominalCustom.value.trim() !== '') {
    const bersih = inputNominalCustom.value.replace(/[^\d]/g, '')
    return bersih ? Number(bersih) : 0
  }
  return nominalTerpilih.value
})

const validasiNominalPesan = computed(() => {
  const n = nominalAktif.value
  if (!n) return 'Pilih atau masukkan nominal donasi terlebih dahulu.'
  if (n < MIN_DONASI) return `Nominal donasi minimal ${formatRupiah(MIN_DONASI)}.`
  if (n > MAX_DONASI) return `Nominal donasi maksimal ${formatRupiah(MAX_DONASI)}.`
  return ''
})

const namaTampil = computed(() => namaDonatur.value.trim() || NAMA_DONATUR_DEFAULT)
const panjangPesan = computed(() => pesanDonatur.value.length)
const pesanTerlaluPanjang = computed(() => panjangPesan.value > MAKS_PESAN_DONATUR)
const namaTerlaluPanjang = computed(() => namaDonatur.value.trim().length > MAKS_NAMA_DONATUR)

const tombolSiap = computed(
  () =>
    !sedangMemproses.value &&
    !validasiNominalPesan.value &&
    !pesanTerlaluPanjang.value &&
    !namaTerlaluPanjang.value,
)

function resetKunciIdempotensi() {
  idempotencyKey.value = buatIdempotencyKey()
}

function pilihPreset(nilai) {
  nominalTerpilih.value = nilai
  inputNominalCustom.value = ''
  galatForm.value = ''
  resetKunciIdempotensi()
}

function saatInputCustom(event) {
  const digit = String(event?.target?.value || '').replace(/[^\d]/g, '').slice(0, 9)
  inputNominalCustom.value = digit ? Number(digit).toLocaleString('id-ID') : ''
  if (digit) {
    nominalTerpilih.value = 0
  }
  galatForm.value = ''
  resetKunciIdempotensi()
}

function pakaiNamaAkun() {
  if (pengguna.value?.nama) {
    namaDonatur.value = String(pengguna.value.nama).slice(0, MAKS_NAMA_DONATUR)
  }
}

function hentikanPolling() {
  if (timerPolling) {
    clearTimeout(timerPolling)
    timerPolling = null
  }
}

async function periksaStatusBackend(orderId, { lanjutPolling = false } = {}) {
  if (!orderId) return
  sedangCekStatus.value = true
  galatStatus.value = ''
  const res = await ambilStatusDonasi(orderId)
  sedangCekStatus.value = false

  if (!res.ok) {
    galatStatus.value = res.data?.error || 'Belum dapat memuat status transaksi dari server.'
    return
  }

  transaksiTerverifikasi.value = res.data
  if (res.data?.paymentStatus === 'pending' && lanjutPolling && jumlahPolling < MAKS_POLLING) {
    jumlahPolling += 1
    hentikanPolling()
    timerPolling = setTimeout(() => {
      periksaStatusBackend(orderId, { lanjutPolling: true })
    }, INTERVAL_POLLING_MS)
  } else {
    hentikanPolling()
  }
}

function masukModeStatus(orderId, { polling = true } = {}) {
  orderIdAktif.value = orderId
  jumlahPolling = 0
  if (route.query.order_id !== orderId) {
    router.replace({ path: '/donasi', query: { order_id: orderId } }).catch(() => {})
  }
  periksaStatusBackend(orderId, { lanjutPolling: polling })
}

async function bukaSnapCheckout(token, orderId, redirectUrl = '') {
  const { clientKey, isProduction } = konfigurasiSnapFrontend()
  if (!clientKey) {
    if (redirectUrl) {
      window.location.assign(redirectUrl)
      return
    }
    galatForm.value =
      'Client Key Midtrans belum dikonfigurasi pada lingkungan ini. Hubungi pengelola untuk mengaktifkan checkout Sandbox.'
    return
  }

  try {
    const snap = await muatSnapScript({ clientKey, isProduction })
    snap.pay(token, {
      // PENTING: Callback frontend TIDAK dianggap bukti lunas.
      // Seluruh status akhir diverifikasi melalui backend (/api/donasi/status & webhook).
      onSuccess() {
        masukModeStatus(orderId, { polling: true })
      },
      onPending() {
        masukModeStatus(orderId, { polling: true })
      },
      onError() {
        // Jika popup Snap gagal diinisialisasi namun redirectUrl resmi Midtrans tersedia,
        // arahkan ke halaman checkout Midtrans resmi agar pengguna tetap bisa menyelesaikan pembayaran.
        if (redirectUrl) {
          window.location.assign(redirectUrl)
          return
        }
        masukModeStatus(orderId, { polling: false })
      },
      onClose() {
        masukModeStatus(orderId, { polling: false })
      },
    })
  } catch (err) {
    if (redirectUrl) {
      window.location.assign(redirectUrl)
      return
    }
    galatForm.value = err?.message || 'Gagal membuka jendela pembayaran Midtrans Snap.'
  }
}

async function lanjutkanDonasi() {
  galatForm.value = ''
  if (validasiNominalPesan.value) {
    galatForm.value = validasiNominalPesan.value
    return
  }
  if (namaTerlaluPanjang.value) {
    galatForm.value = `Nama donatur maksimal ${MAKS_NAMA_DONATUR} karakter.`
    return
  }
  if (pesanTerlaluPanjang.value) {
    galatForm.value = `Pesan atau doa maksimal ${MAKS_PESAN_DONATUR} karakter.`
    return
  }

  sedangMemproses.value = true
  try {
    const res = await kirimBuatDonasi({
      amount: nominalAktif.value,
      donorName: namaDonatur.value.trim(),
      donorMessage: pesanDonatur.value.trim(),
      idempotencyKey: idempotencyKey.value,
    })

    if (!res.ok || !res.data?.orderId || !res.data?.snapToken) {
      galatForm.value = res.data?.error || 'Belum dapat menyiapkan transaksi donasi. Silakan coba lagi.'
      return
    }

    orderIdAktif.value = res.data.orderId
    snapTokenSesi.value = res.data.snapToken
    redirectUrlSesi.value = res.data.redirectUrl || ''
    await bukaSnapCheckout(res.data.snapToken, res.data.orderId, res.data.redirectUrl)
  } finally {
    sedangMemproses.value = false
  }
}

function mulaiDonasiBaru() {
  hentikanPolling()
  orderIdAktif.value = ''
  snapTokenSesi.value = ''
  redirectUrlSesi.value = ''
  transaksiTerverifikasi.value = null
  galatStatus.value = ''
  galatForm.value = ''
  resetKunciIdempotensi()
  router.replace({ path: '/donasi' }).catch(() => {})
}

function cekOrderDariUrl() {
  const oid = ekstrakOrderIdDariLokasi(route)
  if (oid && oid !== orderIdAktif.value) {
    // Bersihkan query string sebelum hash jika Midtrans me-redirect ke /?order_id=...#/donasi
    if (typeof window !== 'undefined' && window.location.search) {
      try {
        window.history.replaceState({}, '', `${window.location.pathname}#/donasi?order_id=${encodeURIComponent(oid)}`)
      } catch {
        /* abaikan */
      }
    }
    masukModeStatus(oid, { polling: true })
  }
}

onMounted(() => {
  pengguna.value = ambilPengguna()
  cekOrderDariUrl()
  // Pra-muat Snap.js secara lazy hanya di halaman /donasi bila Client Key sudah tersedia
  const cfg = konfigurasiSnapFrontend()
  if (cfg.clientKey && !orderIdAktif.value) {
    muatSnapScript(cfg).catch(() => {})
  }
})

watch(
  () => route.query.order_id,
  () => {
    cekOrderDariUrl()
  },
)

onUnmounted(() => {
  hentikanPolling()
})
</script>

<template>
  <div class="w-full bg-canvas py-10 sm:py-16">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <!-- Header Editorial -->
      <div class="max-w-3xl mb-10 sm:mb-12">
        <span class="text-xs font-bold uppercase tracking-wider text-forest-800">
          Dukungan Sukarela
        </span>
        <h1 class="font-display text-3xl sm:text-5xl font-bold text-forest-950 mt-2 tracking-tight leading-[1.12]">
          Dukung Pengembangan WarisMu
        </h1>
        <p class="mt-4 text-base sm:text-lg text-ink-600 leading-relaxed">
          Seluruh fitur utama WarisMu — Kalkulator Faraid, Konsultasi AI, dan Panduan Waris — dapat digunakan secara gratis tanpa paywall. Donasi bersifat sukarela untuk membantu biaya server, layanan AI, dan keberlanjutan edukasi hukum waris Islam.
        </p>
        <div
          class="mt-5 inline-flex flex-wrap items-center gap-2 px-3.5 py-2 rounded-xl bg-forest-50 border border-forest-900/10 text-xs font-semibold text-forest-900"
        >
          <i class="fa-solid fa-heart text-dalil-500" aria-hidden="true"></i>
          <span>100% Sukarela · Tanpa login wajib · Tidak ada biaya langganan berulang</span>
        </div>
      </div>

      <!-- Mode Tampilan Hasil Transaksi Terverifikasi -->
      <DonasiStatusCard
        v-if="orderIdAktif"
        :transaksi="transaksiTerverifikasi"
        :sedang-memverifikasi="sedangCekStatus"
        :galat="galatStatus"
        :bisa-lanjutkan-snap="Boolean(snapTokenSesi)"
        @cek-ulang="periksaStatusBackend(orderIdAktif, { lanjutPolling: false })"
        @lanjutkan-snap="bukaSnapCheckout(snapTokenSesi, orderIdAktif, redirectUrlSesi)"
        @donasi-baru="mulaiDonasiBaru"
      />

      <!-- Mode Formulir Donasi: 2 Kolom (7 Form + 5 Ringkasan & Keamanan) -->
      <div v-else class="grid gap-8 lg:grid-cols-12 items-start">
        <!-- Kolom Kiri: Formulir Donasi -->
        <form
          class="lg:col-span-7 p-6 sm:p-8 rounded-3xl bg-white border border-forest-900/10 shadow-card space-y-6"
          novalidate
          @submit.prevent="lanjutkanDonasi"
        >
          <!-- 1. Pilih Nominal -->
          <div class="space-y-3">
            <label class="block text-xs font-bold uppercase tracking-wider text-forest-800">
              1. Pilih Nominal Dukungan
            </label>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                v-for="nilai in PRESET_DONASI"
                :key="nilai"
                type="button"
                class="py-3 px-3 rounded-xl border text-sm font-bold transition-all active:scale-95"
                :class="
                  nominalTerpilih === nilai && !inputNominalCustom
                    ? 'bg-forest-900 text-white border-forest-900 shadow-subtle'
                    : 'bg-white text-forest-950 border-forest-900/15 hover:border-forest-900/35 hover:bg-forest-50'
                "
                @click="pilihPreset(nilai)"
              >
                {{ formatRupiah(nilai) }}
              </button>
            </div>
          </div>

          <!-- 2. Input Nominal Sendiri -->
          <div class="space-y-2">
            <label for="donasi-nominal-custom" class="block text-xs font-bold uppercase tracking-wider text-ink-600">
              Atau Masukkan Nominal Sendiri
            </label>
            <div
              class="flex items-center rounded-xl border bg-paper focus-within:bg-white focus-within:border-forest-800 focus-within:ring-2 focus-within:ring-forest-900/15 transition-all"
              :class="validasiNominalPesan && inputNominalCustom ? 'border-danger' : 'border-forest-900/15'"
            >
              <span class="pl-4 pr-2 text-sm font-bold text-ink-500 select-none">Rp</span>
              <input
                id="donasi-nominal-custom"
                :value="inputNominalCustom"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                placeholder="Contoh: 15.000"
                class="w-full py-3 pr-4 bg-transparent text-sm font-bold text-forest-950 placeholder:font-normal placeholder:text-ink-400 focus:outline-none"
                @input="saatInputCustom"
              />
            </div>
            <p class="text-[11px] text-ink-500">
              Minimal {{ formatRupiah(MIN_DONASI) }} dan maksimal {{ formatRupiah(MAX_DONASI) }}.
            </p>
          </div>

          <!-- 3. Nama Donatur (Opsional) -->
          <div class="space-y-2 pt-2 border-t border-forest-900/10">
            <div class="flex items-center justify-between gap-2">
              <label for="donasi-nama" class="block text-xs font-bold uppercase tracking-wider text-ink-600">
                Nama Donatur <span class="font-normal normal-case text-ink-400">(opsional)</span>
              </label>
              <button
                v-if="pengguna?.nama && namaDonatur !== pengguna.nama"
                type="button"
                class="text-[11px] font-bold text-forest-800 hover:underline"
                @click="pakaiNamaAkun"
              >
                Gunakan nama akun
              </button>
            </div>
            <input
              id="donasi-nama"
              v-model="namaDonatur"
              type="text"
              :maxlength="MAKS_NAMA_DONATUR + 5"
              placeholder="Kosongkan untuk tercatat sebagai Hamba Allah"
              class="w-full px-4 py-3 rounded-xl border border-forest-900/15 bg-paper text-sm text-forest-950 placeholder:text-ink-400 focus:bg-white focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-900/15 transition-all"
            />
            <p v-if="namaTerlaluPanjang" class="text-xs text-danger font-semibold">
              Nama donatur maksimal {{ MAKS_NAMA_DONATUR }} karakter.
            </p>
          </div>

          <!-- 4. Pesan / Doa (Opsional) -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label for="donasi-pesan" class="block text-xs font-bold uppercase tracking-wider text-ink-600">
                Pesan atau Doa <span class="font-normal normal-case text-ink-400">(opsional)</span>
              </label>
              <span
                class="text-[11px] font-semibold"
                :class="pesanTerlaluPanjang ? 'text-danger' : 'text-ink-400'"
              >
                {{ panjangPesan }}/{{ MAKS_PESAN_DONATUR }}
              </span>
            </div>
            <textarea
              id="donasi-pesan"
              v-model="pesanDonatur"
              rows="3"
              placeholder="Tulis doa, harapan, atau masukan untuk pengembangan WarisMu..."
              class="w-full px-4 py-3 rounded-xl border border-forest-900/15 bg-paper text-sm text-forest-950 placeholder:text-ink-400 focus:bg-white focus:border-forest-800 focus:outline-none focus:ring-2 focus:ring-forest-900/15 transition-all resize-y"
            ></textarea>
            <p v-if="pesanTerlaluPanjang" class="text-xs text-danger font-semibold">
              Pesan maksimal {{ MAKS_PESAN_DONATUR }} karakter.
            </p>
          </div>

          <!-- Pesan Galat -->
          <div
            v-if="galatForm"
            role="alert"
            class="p-4 rounded-xl bg-danger-soft border border-danger/20 text-xs sm:text-sm text-danger font-semibold flex items-start gap-2.5"
          >
            <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0" aria-hidden="true"></i>
            <span>{{ galatForm }}</span>
          </div>

          <!-- Tombol Lanjutkan Donasi -->
          <button
            type="submit"
            data-testid="btn-lanjutkan-donasi"
            :disabled="!tombolSiap"
            class="w-full py-3.5 px-6 rounded-xl bg-forest-900 text-white font-bold text-sm hover:bg-forest-800 transition-all shadow-subtle active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <i
              :class="sedangMemproses ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-hand-holding-heart'"
              aria-hidden="true"
            ></i>
            <span>{{ sedangMemproses ? 'Menyiapkan Pembayaran...' : 'Lanjutkan Donasi' }}</span>
          </button>
        </form>

        <!-- Kolom Kanan: Ringkasan Donasi & Informasi Keamanan -->
        <div class="lg:col-span-5 space-y-5 lg:sticky lg:top-24">
          <!-- Ringkasan Donasi -->
          <div class="p-6 sm:p-8 rounded-3xl bg-forest-950 text-white shadow-float space-y-5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold uppercase tracking-widest text-forest-400">
                Ringkasan Donasi
              </span>
              <span class="px-2.5 py-0.5 rounded-md bg-white/10 text-[11px] font-bold text-forest-200">
                Sukarela
              </span>
            </div>

            <div>
              <p class="text-xs text-forest-300">Total Dukungan</p>
              <p data-testid="ringkasan-nominal" class="font-display text-3xl sm:text-4xl font-bold text-white mt-1">
                {{ formatRupiah(nominalAktif) }}
              </p>
            </div>

            <div class="pt-4 border-t border-forest-900 space-y-2.5 text-xs sm:text-sm">
              <div class="flex items-center justify-between gap-4">
                <span class="text-forest-300">Donatur</span>
                <span class="font-bold text-white text-right truncate max-w-[14rem]">{{ namaTampil }}</span>
              </div>
              <div v-if="pesanDonatur.trim()" class="space-y-1">
                <span class="text-forest-300 block">Pesan / Doa</span>
                <p class="text-forest-100/90 text-xs leading-relaxed bg-white/5 rounded-xl p-3 break-words">
                  “{{ pesanDonatur.trim().slice(0, 180) }}{{ pesanDonatur.trim().length > 180 ? '...' : '' }}”
                </p>
              </div>
              <div class="flex items-center justify-between gap-4">
                <span class="text-forest-300">Peruntukan</span>
                <span class="font-semibold text-forest-100 text-right">Pengembangan WarisMu</span>
              </div>
            </div>
          </div>

          <!-- Informasi Keamanan Pembayaran -->
          <div class="p-6 rounded-2xl bg-white border border-forest-900/10 shadow-card space-y-3.5">
            <div class="flex items-center gap-3">
              <span class="w-10 h-10 rounded-xl bg-forest-50 text-forest-900 grid place-items-center text-base shrink-0">
                <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
              </span>
              <div>
                <h2 class="font-display font-bold text-base text-forest-950">Keamanan Pembayaran</h2>
                <p class="text-xs text-ink-500">Diproses melalui Midtrans Snap</p>
              </div>
            </div>
            <ul class="space-y-2 text-xs text-ink-600 leading-relaxed">
              <li class="flex items-start gap-2">
                <i class="fa-solid fa-check text-forest-700 mt-0.5 shrink-0" aria-hidden="true"></i>
                <span>Pembayaran diproses secara terenkripsi oleh <strong>Midtrans</strong> (QRIS, e-wallet, Virtual Account, dan kanal resmi lainnya).</span>
              </li>
              <li class="flex items-start gap-2">
                <i class="fa-solid fa-check text-forest-700 mt-0.5 shrink-0" aria-hidden="true"></i>
                <span>WarisMu <strong>tidak pernah meminta atau menyimpan</strong> nomor kartu, CVV, PIN, maupun kata sandi perbankan Anda.</span>
              </li>
              <li class="flex items-start gap-2">
                <i class="fa-solid fa-check text-forest-700 mt-0.5 shrink-0" aria-hidden="true"></i>
                <span>Status donasi diverifikasi otomatis melalui notifikasi server-to-server resmi Midtrans.</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

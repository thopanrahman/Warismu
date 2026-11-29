<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import BrandLogo from '../components/BrandLogo.vue'

const route = useRoute()
const statusVerifikasi = ref('memuat') // 'memuat' | 'sukses' | 'gagal'
const pesan = ref('Sedang memverifikasi tautan email Anda…')
const kodeGalat = ref('')

// Form kirim ulang bila token kedaluwarsa / tidak valid
const emailUlang = ref(String(route.query.email || ''))
const sedangKirimUlang = ref(false)
const pesanKirimUlang = ref('')
const galatKirimUlang = ref('')
const cooldownDetik = ref(0)
let timerCooldown = null

function mulaiCooldown(detik = 60) {
  cooldownDetik.value = detik
  clearInterval(timerCooldown)
  timerCooldown = setInterval(() => {
    if (cooldownDetik.value > 1) {
      cooldownDetik.value -= 1
    } else {
      cooldownDetik.value = 0
      clearInterval(timerCooldown)
    }
  }, 1000)
}

onUnmounted(() => clearInterval(timerCooldown))

async function verifikasiToken() {
  const token = String(route.query.token || '').trim()
  if (!token) {
    statusVerifikasi.value = 'gagal'
    kodeGalat.value = 'MISSING_TOKEN'
    pesan.value = 'Tautan verifikasi tidak lengkap. Silakan periksa kembali tautan di email Anda atau minta tautan baru.'
    return
  }

  statusVerifikasi.value = 'memuat'
  try {
    const res = await fetch('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    const data = await res.json().catch(() => ({}))

    if (!res.ok) {
      statusVerifikasi.value = 'gagal'
      kodeGalat.value = data.code || 'INVALID_TOKEN'
      pesan.value = data.error || 'Tautan verifikasi tidak valid atau sudah kedaluwarsa.'
      return
    }

    statusVerifikasi.value = 'sukses'
    pesan.value = data.message || 'Email Anda berhasil diverifikasi. Akun WarisMu Anda kini sudah aktif.'
  } catch {
    statusVerifikasi.value = 'gagal'
    kodeGalat.value = 'NETWORK_ERROR'
    pesan.value = 'Gagal menghubungi server verifikasi. Silakan periksa koneksi internet Anda.'
  }
}

async function kirimUlang() {
  galatKirimUlang.value = ''
  pesanKirimUlang.value = ''
  const surel = emailUlang.value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(surel)) {
    galatKirimUlang.value = 'Masukkan alamat email akun Anda yang valid.'
    return
  }

  sedangKirimUlang.value = true
  try {
    const res = await fetch('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: surel }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (res.status === 429 && data.retryAfterSeconds) {
        mulaiCooldown(data.retryAfterSeconds)
      }
      galatKirimUlang.value = data.error || 'Gagal mengirim ulang email verifikasi.'
      return
    }
    pesanKirimUlang.value = data.message || 'Tautan verifikasi baru telah dikirim ke email Anda.'
    mulaiCooldown(data.cooldownSeconds || 60)
  } catch {
    galatKirimUlang.value = 'Gagal terhubung ke server. Coba lagi nanti.'
  } finally {
    sedangKirimUlang.value = false
  }
}

onMounted(verifikasiToken)
watch(
  () => route.query.token,
  (baru, lama) => {
    if (baru && baru !== lama) verifikasiToken()
  },
)
</script>

<template>
  <div class="flex-1 flex items-center justify-center px-4 sm:px-6 py-12 sm:py-20 bg-canvas">
    <div class="w-full max-w-md bg-white border border-forest-900/10 rounded-3xl shadow-card p-6 sm:p-8 text-center">
      <BrandLogo class="w-12 h-12 mx-auto mb-4" />

      <!-- STATE: MEMUAT -->
      <div v-if="statusVerifikasi === 'memuat'" class="py-6 space-y-3">
        <i class="fa-solid fa-circle-notch fa-spin text-2xl text-forest-800"></i>
        <h1 class="font-display font-bold text-xl text-forest-950">Memverifikasi Email…</h1>
        <p class="text-xs text-ink-600">{{ pesan }}</p>
      </div>

      <!-- STATE: SUKSES -->
      <div v-else-if="statusVerifikasi === 'sukses'" class="space-y-4">
        <span class="w-16 h-16 rounded-2xl bg-forest-100 text-forest-900 grid place-items-center text-3xl mx-auto">
          <i class="fa-solid fa-circle-check"></i>
        </span>
        <h1 class="font-display font-bold text-2xl text-forest-950">Verifikasi Berhasil!</h1>
        <p class="text-xs sm:text-sm text-ink-600 leading-relaxed">
          {{ pesan }}
        </p>
        <div class="pt-2">
          <RouterLink
            to="/masuk?verified=1"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 transition-all flex items-center justify-center gap-2"
          >
            <span>Masuk ke Akun Sekarang</span>
            <i class="fa-solid fa-arrow-right text-xs"></i>
          </RouterLink>
        </div>
      </div>

      <!-- STATE: GAGAL / KEDALUWARSA -->
      <div v-else class="space-y-4">
        <span class="w-16 h-16 rounded-2xl bg-danger-soft text-danger grid place-items-center text-3xl mx-auto">
          <i class="fa-solid fa-circle-exclamation"></i>
        </span>
        <h1 class="font-display font-bold text-2xl text-forest-950">
          {{ kodeGalat === 'TOKEN_ALREADY_USED' ? 'Tautan Sudah Digunakan' : 'Verifikasi Belum Berhasil' }}
        </h1>
        <p class="text-xs sm:text-sm text-ink-600 leading-relaxed">
          {{ pesan }}
        </p>

        <!-- Jika token sudah pernah dipakai, arahkan langsung ke login -->
        <div v-if="kodeGalat === 'TOKEN_ALREADY_USED'" class="pt-2">
          <RouterLink
            to="/masuk"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 transition-all flex items-center justify-center gap-2"
          >
            <span>Masuk ke Akun</span>
            <i class="fa-solid fa-arrow-right text-xs"></i>
          </RouterLink>
        </div>

        <!-- Form Kirim Ulang untuk token kedaluwarsa / tidak valid -->
        <form v-else class="pt-3 border-t border-forest-900/10 text-left space-y-3" @submit.prevent="kirimUlang">
          <label for="resendEmail" class="block text-xs font-bold uppercase tracking-wider text-ink-700">
            Kirim Ulang Tautan Verifikasi Baru
          </label>
          <input
            id="resendEmail"
            v-model="emailUlang"
            type="email"
            placeholder="Masukkan alamat email Anda"
            class="w-full h-11 px-4 rounded-xl border border-forest-900/15 bg-canvas outline-none text-xs text-ink-900 focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20"
          />

          <p
            v-if="pesanKirimUlang"
            class="text-xs font-bold text-forest-900 bg-forest-50 border border-forest-900/15 rounded-xl px-4 py-2.5"
          >
            <i class="fa-solid fa-circle-check mr-1.5 text-forest-700"></i>
            {{ pesanKirimUlang }}
          </p>

          <p
            v-if="galatKirimUlang"
            class="text-xs font-bold text-danger bg-danger-soft border border-danger/20 rounded-xl px-4 py-2.5"
          >
            <i class="fa-solid fa-circle-exclamation mr-1.5"></i>
            {{ galatKirimUlang }}
          </p>

          <button
            type="submit"
            :disabled="sedangKirimUlang || cooldownDetik > 0"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <i v-if="sedangKirimUlang" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
            <i v-else class="fa-solid fa-paper-plane text-xs"></i>
            <span>
              {{
                cooldownDetik > 0
                  ? `Tunggu ${cooldownDetik} detik…`
                  : 'Kirim Tautan Verifikasi Baru'
              }}
            </span>
          </button>

          <div class="text-center pt-2">
            <RouterLink to="/masuk" class="text-xs font-bold text-forest-900 hover:underline">
              &larr; Kembali ke Halaman Masuk
            </RouterLink>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

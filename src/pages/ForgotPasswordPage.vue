<script setup>
import { onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import BrandLogo from '../components/BrandLogo.vue'

const email = ref('')
const sibuk = ref(false)
const galat = ref('')
const terkirim = ref(false)
const pesanSukses = ref('')
const cooldownDetik = ref(0)
let timerCooldown = null

const BATAS_WAKTU_API = 20_000
const PESAN_KONEKSI = 'Gagal terhubung ke server. Coba lagi nanti.'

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

async function kirimReset() {
  galat.value = ''
  const emailBersih = email.value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBersih)) {
    galat.value = 'Silakan masukkan alamat email yang valid.'
    return
  }
  if (cooldownDetik.value > 0) return

  sibuk.value = true
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), BATAS_WAKTU_API)

  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailBersih }),
      signal: kendali.signal,
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (res.status === 429 && data.retryAfterSeconds) {
        mulaiCooldown(data.retryAfterSeconds)
      }
      throw new Error(data.error || 'Gagal memproses permintaan reset password.')
    }

    terkirim.value = true
    pesanSukses.value =
      data.message ||
      'Jika alamat email tersebut terdaftar di WarisMu, kami telah mengirimkan tautan untuk mengatur ulang password Anda.'
    mulaiCooldown(data.cooldownSeconds || 60)
  } catch (e) {
    const gagalKoneksi = e?.name === 'AbortError' || e?.name === 'TypeError'
    galat.value = gagalKoneksi ? PESAN_KONEKSI : e?.message || PESAN_KONEKSI
  } finally {
    clearTimeout(batas)
    sibuk.value = false
  }
}
</script>

<template>
  <div class="flex-1 flex items-center justify-center px-4 sm:px-6 py-12 sm:py-20 bg-canvas">
    <div class="w-full max-w-md bg-white border border-forest-900/10 rounded-3xl shadow-card p-6 sm:p-8">
      <div class="text-center mb-6">
        <BrandLogo class="w-12 h-12 mx-auto mb-3" />
        <h1 class="font-display font-bold text-2xl text-forest-950">Lupa Password?</h1>
        <p class="text-xs text-ink-500 mt-1 leading-relaxed">
          Masukkan alamat email akun Anda. Kami akan mengirimkan tautan untuk mengatur ulang password.
        </p>
      </div>

      <!-- Konfirmasi Terkirim -->
      <div v-if="terkirim" class="space-y-4 text-center">
        <div class="p-4 rounded-2xl bg-forest-50 border border-forest-900/15 text-xs text-forest-950 leading-relaxed">
          <i class="fa-solid fa-envelope-circle-check text-lg text-forest-700 block mb-2"></i>
          {{ pesanSukses }}
        </div>

        <p
          v-if="galat"
          class="text-xs font-bold text-danger bg-danger-soft border border-danger/20 rounded-xl px-4 py-2.5"
        >
          <i class="fa-solid fa-circle-exclamation mr-1.5"></i>
          {{ galat }}
        </p>

        <button
          type="button"
          :disabled="sibuk || cooldownDetik > 0"
          class="w-full h-11 rounded-xl border border-forest-900/20 bg-white text-forest-900 text-xs font-bold hover:bg-forest-50 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          @click="kirimReset"
        >
          <i v-if="sibuk" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
          <i v-else class="fa-solid fa-rotate-right text-xs"></i>
          <span>
            {{
              cooldownDetik > 0
                ? `Kirim Ulang Tautan (${cooldownDetik}d)`
                : 'Kirim Ulang Tautan Reset'
            }}
          </span>
        </button>

        <div class="pt-2">
          <RouterLink to="/masuk" class="text-xs font-bold text-forest-900 hover:underline">
            &larr; Kembali ke Halaman Masuk
          </RouterLink>
        </div>
      </div>

      <!-- Form Input Email -->
      <form v-else class="space-y-4" @submit.prevent="kirimReset">
        <div>
          <label for="forgotEmail" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
            Alamat Email
          </label>
          <input
            id="forgotEmail"
            v-model="email"
            type="email"
            placeholder="nama@email.com"
            autocomplete="email"
            class="w-full h-11 px-4 rounded-xl border border-forest-900/15 bg-canvas outline-none text-xs text-ink-900 focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all placeholder:text-ink-400"
          />
        </div>

        <p
          v-if="galat"
          class="text-xs font-bold text-danger bg-danger-soft border border-danger/20 rounded-xl px-4 py-2.5 flex items-center gap-2"
        >
          <i class="fa-solid fa-circle-exclamation shrink-0"></i>
          <span>{{ galat }}</span>
        </p>

        <button
          type="submit"
          :disabled="sibuk || cooldownDetik > 0"
          class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <i v-if="sibuk" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
          <i v-else class="fa-solid fa-paper-plane text-xs"></i>
          <span>{{ sibuk ? 'Mengirim…' : 'Kirim Tautan Reset Password' }}</span>
        </button>

        <div class="mt-6 pt-4 border-t border-forest-900/10 text-center">
          <RouterLink to="/masuk" class="text-xs font-bold text-forest-900 hover:underline">
            &larr; Ingat password Anda? Masuk di sini
          </RouterLink>
        </div>
      </form>
    </div>
  </div>
</template>

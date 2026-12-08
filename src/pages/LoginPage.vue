<script setup>
import { computed, onUnmounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { migrasiSesiTamu, simpanLogin } from '../lib/akun.js'
import { ruteRedirectAman } from '../lib/routeGuard.js'
import BrandLogo from '../components/BrandLogo.vue'

const route = useRoute()
const router = useRouter()
const email = ref(String(route.query.email || ''))
const password = ref('')
const lihatSandi = ref(false)
const galat = ref('')
const sibuk = ref(false)

// Penanganan khusus bila login ditolak karena email belum diverifikasi (HTTP 403)
const butuhVerifikasi = ref(false)
const emailBelumVerifikasi = ref('')
const sedangKirimUlang = ref(false)
const pesanInfo = ref('')
const cooldownDetik = ref(0)
let timerCooldown = null

// Notifikasi sukses jika diarahkan dari halaman Verifikasi Email atau Reset Password
const infoDariQuery = computed(() => {
  if (route.query.verified === '1') {
    return 'Email Anda berhasil diverifikasi. Silakan masuk menggunakan akun Anda.'
  }
  if (route.query.reset === '1') {
    return 'Password baru berhasil disimpan dan seluruh sesi lama telah dicabut. Silakan masuk.'
  }
  return ''
})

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

async function masuk() {
  galat.value = ''
  pesanInfo.value = ''
  butuhVerifikasi.value = false

  const emailBersih = email.value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBersih) || !password.value) {
    galat.value = 'Silakan isi alamat email yang valid dan password.'
    return
  }

  sibuk.value = true
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), BATAS_WAKTU_API)

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailBersih, password: password.value }),
      signal: kendali.signal,
    })

    let data = {}
    try {
      data = await res.json()
    } catch {
      /* respons non-json */
    }

    if (!res.ok) {
      if (res.status === 403 && data.code === 'EMAIL_NOT_VERIFIED') {
        butuhVerifikasi.value = true
        emailBelumVerifikasi.value = data.email || emailBersih
        galat.value = data.error || 'Email Anda belum diverifikasi.'
        return
      }
      if (res.status >= 500) throw new Error(data.error || PESAN_KONEKSI)
      throw new Error(data.error || 'Gagal masuk akun, periksa kembali email & password.')
    }

    const tokenMasuk = data.accessToken || data.token
    if (!tokenMasuk || !data.user) throw new Error(PESAN_KONEKSI)

    simpanLogin(tokenMasuk, data.user)
    await migrasiSesiTamu(tokenMasuk)
    router.push(ruteRedirectAman(route.query.redirect, '/chat'))
  } catch (e) {
    const gagalKoneksi =
      e?.name === 'AbortError' || e?.name === 'TypeError' || e?.message === PESAN_KONEKSI
    galat.value = gagalKoneksi ? PESAN_KONEKSI : e?.message || PESAN_KONEKSI
  } finally {
    clearTimeout(batas)
    sibuk.value = false
  }
}

async function kirimUlangVerifikasi() {
  const target = emailBelumVerifikasi.value || email.value.trim().toLowerCase()
  if (!target || sedangKirimUlang.value || cooldownDetik.value > 0) return

  sedangKirimUlang.value = true
  pesanInfo.value = ''
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), BATAS_WAKTU_API)

  try {
    const res = await fetch('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: target }),
      signal: kendali.signal,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (res.status === 429 && data.retryAfterSeconds) {
        mulaiCooldown(data.retryAfterSeconds)
      }
      galat.value = data.error || 'Gagal mengirim ulang email verifikasi.'
      return
    }
    galat.value = ''
    pesanInfo.value = data.message || 'Tautan verifikasi baru telah dikirim ke email Anda.'
    mulaiCooldown(data.cooldownSeconds || 60)
  } catch {
    galat.value = PESAN_KONEKSI
  } finally {
    clearTimeout(batas)
    sedangKirimUlang.value = false
  }
}
</script>

<template>
  <div class="flex-1 flex items-center justify-center px-4 sm:px-6 py-12 sm:py-20 bg-canvas">
    <div class="w-full max-w-md bg-white border border-forest-900/10 rounded-3xl shadow-card p-6 sm:p-8">
      <div class="text-center mb-6">
        <BrandLogo class="w-12 h-12 mx-auto mb-3" />
        <h1 class="font-display font-bold text-2xl text-forest-950">Masuk ke WarisMu</h1>
        <p class="text-xs text-ink-500 mt-1">
          Akses riwayat konsultasi dan perhitungan waris Anda
        </p>
      </div>

      <!-- Banner Sukses Verifikasi / Reset Password -->
      <div
        v-if="infoDariQuery || pesanInfo"
        class="mb-4 text-xs font-bold text-forest-900 bg-forest-50 border border-forest-900/15 rounded-xl px-4 py-3 flex items-start gap-2.5"
      >
        <i class="fa-solid fa-circle-check text-forest-700 mt-0.5 shrink-0"></i>
        <span>{{ pesanInfo || infoDariQuery }}</span>
      </div>

      <form class="space-y-4" @submit.prevent="masuk">
        <div>
          <label for="loginEmail" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
            Email
          </label>
          <input
            id="loginEmail"
            v-model="email"
            type="email"
            placeholder="nama@email.com"
            autocomplete="email"
            class="w-full h-11 px-4 rounded-xl border border-forest-900/15 bg-canvas outline-none text-xs text-ink-900 focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all placeholder:text-ink-400"
          />
        </div>

        <div>
          <div class="flex items-center justify-between mb-1.5">
            <label for="loginPassword" class="block text-xs font-bold uppercase tracking-wider text-ink-700">
              Password
            </label>
            <RouterLink
              to="/lupa-password"
              class="text-xs font-bold text-forest-800 hover:text-forest-950 hover:underline"
            >
              Lupa Password?
            </RouterLink>
          </div>
          <div class="relative">
            <input
              id="loginPassword"
              v-model="password"
              :type="lihatSandi ? 'text' : 'password'"
              placeholder="Masukkan password Anda"
              autocomplete="current-password"
              class="w-full h-11 pl-4 pr-11 rounded-xl border border-forest-900/15 bg-canvas outline-none text-xs text-ink-900 focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all placeholder:text-ink-400"
            />
            <button
              type="button"
              class="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-ink-500 hover:text-forest-900 transition-colors"
              :aria-label="lihatSandi ? 'Sembunyikan password' : 'Lihat password'"
              @click="lihatSandi = !lihatSandi"
            >
              <i :class="lihatSandi ? 'fa-solid fa-eye-slash text-xs' : 'fa-solid fa-eye text-xs'"></i>
            </button>
          </div>
        </div>

        <!-- Error notification -->
        <div
          v-if="galat"
          class="text-xs font-bold text-danger bg-danger-soft border border-danger/20 rounded-xl px-4 py-3 space-y-2.5"
        >
          <div class="flex items-start gap-2">
            <i class="fa-solid fa-circle-exclamation shrink-0 mt-0.5"></i>
            <span>{{ galat }}</span>
          </div>

          <button
            v-if="butuhVerifikasi"
            type="button"
            :disabled="sedangKirimUlang || cooldownDetik > 0"
            class="w-full h-9 rounded-lg bg-white text-forest-900 border border-forest-900/20 text-xs font-bold hover:bg-forest-50 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
            @click="kirimUlangVerifikasi"
          >
            <i v-if="sedangKirimUlang" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
            <i v-else class="fa-solid fa-paper-plane text-xs"></i>
            <span>
              {{
                cooldownDetik > 0
                  ? `Kirim Ulang Email (${cooldownDetik}d)`
                  : 'Kirim Ulang Tautan Verifikasi'
              }}
            </span>
          </button>
        </div>

        <button
          type="submit"
          :disabled="sibuk"
          class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <i v-if="sibuk" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
          <span>{{ sibuk ? 'Memverifikasi…' : 'Masuk Sekarang' }}</span>
        </button>
      </form>

      <div class="mt-6 pt-4 border-t border-forest-900/10 text-center">
        <p class="text-xs text-ink-600">
          Belum memiliki akun?
          <RouterLink to="/daftar" class="text-forest-900 font-bold hover:underline ml-1">
            Daftar gratis di sini
          </RouterLink>
        </p>
      </div>
    </div>
  </div>
</template>

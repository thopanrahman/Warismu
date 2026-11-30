<script setup>
import { computed, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import BrandLogo from '../components/BrandLogo.vue'

const nama = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const lihatSandi = ref(false)
const lihatKonfirmasi = ref(false)
const galat = ref('')
const sibuk = ref(false)

// State setelah registrasi berhasil (menunggu verifikasi email)
const menungguVerifikasi = ref(false)
const emailTerdaftar = ref('')
const emailTerkirim = ref(true)
const pesanSukses = ref('')
const sedangKirimUlang = ref(false)
const pesanKirimUlang = ref('')
const cooldownDetik = ref(0)
let timerCooldown = null

const BATAS_WAKTU_API = 10_000
const PESAN_KONEKSI = 'Gagal terhubung ke server. Coba lagi nanti.'
const SANDI_KUAT = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/
const EMAIL_VALID = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const sandiTidakValid = computed(
  () => password.value.length > 0 && !SANDI_KUAT.test(password.value),
)

const konfirmasiTidakCocok = computed(
  () => confirmPassword.value.length > 0 && confirmPassword.value !== password.value,
)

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

async function daftar() {
  galat.value = ''
  pesanKirimUlang.value = ''

  const namaBersih = nama.value.trim()
  const emailBersih = email.value.trim().toLowerCase()

  if (namaBersih.length < 2 || !EMAIL_VALID.test(emailBersih)) {
    galat.value = 'Silakan isi nama lengkap (min. 2 karakter) dan alamat email yang valid.'
    return
  }
  if (!SANDI_KUAT.test(password.value)) {
    galat.value = 'Password minimal 8 karakter (maks. 72), wajib kombinasi huruf dan angka.'
    return
  }
  if (password.value !== confirmPassword.value) {
    galat.value = 'Konfirmasi password tidak cocok dengan password.'
    return
  }

  sibuk.value = true
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), BATAS_WAKTU_API)

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: namaBersih,
        email: emailBersih,
        password: password.value,
        confirmPassword: confirmPassword.value,
      }),
      signal: kendali.signal,
    })

    let data = {}
    try {
      data = await res.json()
    } catch {
      /* respons non-json */
    }

    if (!res.ok) {
      if (res.status === 409 && data.code === 'EMAIL_NOT_VERIFIED') {
        emailTerdaftar.value = data.email || emailBersih
        emailTerkirim.value = false
        pesanSukses.value = data.error
        menungguVerifikasi.value = true
        return
      }
      if (res.status >= 500) throw new Error(data.error || PESAN_KONEKSI)
      throw new Error(data.error || 'Pendaftaran gagal, coba gunakan email lain.')
    }

    emailTerdaftar.value = data.email || emailBersih
    emailTerkirim.value = data.emailSent !== false
    pesanSukses.value =
      data.message ||
      'Pendaftaran berhasil. Silakan periksa kotak masuk email Anda untuk memverifikasi akun.'
    menungguVerifikasi.value = true
    if (emailTerkirim.value) mulaiCooldown(60)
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
  if (!emailTerdaftar.value || sedangKirimUlang.value || cooldownDetik.value > 0) return
  galat.value = ''
  pesanKirimUlang.value = ''
  sedangKirimUlang.value = true
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), BATAS_WAKTU_API)

  try {
    const res = await fetch('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailTerdaftar.value }),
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

    emailTerkirim.value = true
    pesanKirimUlang.value =
      data.message || 'Tautan verifikasi baru telah dikirim ke alamat email Anda.'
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
      <!-- STATE 1: INSTRUKSI VERIFIKASI EMAIL SETELAH REGISTRASI -->
      <div v-if="menungguVerifikasi" class="text-center space-y-4 py-2">
        <span
          class="w-16 h-16 rounded-2xl mx-auto grid place-items-center text-2xl"
          :class="
            emailTerkirim
              ? 'bg-forest-100 text-forest-900'
              : 'bg-dalil-50 text-dalil-700 border border-dalil-200'
          "
        >
          <i :class="emailTerkirim ? 'fa-solid fa-envelope-circle-check' : 'fa-solid fa-triangle-exclamation'"></i>
        </span>

        <h1 class="font-display font-bold text-2xl text-forest-950">
          {{ emailTerkirim ? 'Verifikasi Email Anda' : 'Kirim Ulang Verifikasi' }}
        </h1>

        <p class="text-xs sm:text-sm text-ink-600 leading-relaxed">
          {{ pesanSukses }}
        </p>

        <div class="p-3.5 rounded-xl bg-forest-50 border border-forest-900/10 text-xs text-forest-900 font-semibold break-all">
          <i class="fa-regular fa-envelope mr-1.5 text-forest-700"></i>
          {{ emailTerdaftar }}
        </div>

        <p
          v-if="pesanKirimUlang"
          class="text-xs font-bold text-forest-900 bg-forest-50 border border-forest-900/15 rounded-xl px-4 py-2.5"
        >
          <i class="fa-solid fa-circle-check mr-1.5 text-forest-700"></i>
          {{ pesanKirimUlang }}
        </p>

        <p
          v-if="galat"
          class="text-xs font-bold text-danger bg-danger-soft border border-danger/20 rounded-xl px-4 py-2.5"
        >
          <i class="fa-solid fa-circle-exclamation mr-1.5"></i>
          {{ galat }}
        </p>

        <div class="pt-2 space-y-2.5">
          <button
            type="button"
            :disabled="sedangKirimUlang || cooldownDetik > 0"
            class="w-full h-11 rounded-xl border border-forest-900/20 bg-white text-forest-900 text-xs font-bold hover:bg-forest-50 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            @click="kirimUlangVerifikasi"
          >
            <i v-if="sedangKirimUlang" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
            <i v-else class="fa-solid fa-paper-plane text-xs"></i>
            <span>
              {{
                cooldownDetik > 0
                  ? `Kirim Ulang Email (${cooldownDetik}d)`
                  : 'Kirim Ulang Email Verifikasi'
              }}
            </span>
          </button>

          <RouterLink
            to="/masuk"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 transition-all flex items-center justify-center gap-2"
          >
            <span>Sudah Verifikasi? Masuk ke Akun</span>
            <i class="fa-solid fa-arrow-right text-xs"></i>
          </RouterLink>
        </div>
      </div>

      <!-- STATE 2: FORMULIR PENDAFTARAN -->
      <template v-else>
        <div class="text-center mb-6">
          <BrandLogo class="w-12 h-12 mx-auto mb-3" />
          <h1 class="font-display font-bold text-2xl text-forest-950">Daftar Akun WarisMu</h1>
          <p class="text-xs text-ink-500 mt-1">
            Simpan riwayat konsultasi faraid dan akses kapan saja
          </p>
        </div>

        <!-- Migration benefit note -->
        <div class="mb-5 p-3 rounded-xl bg-forest-50 border border-forest-900/10 text-[11px] text-forest-800 flex items-center gap-2">
          <i class="fa-solid fa-cloud-arrow-up text-forest-700"></i>
          <span>Konsultasi yang sedang berjalan otomatis tersimpan saat Anda masuk setelah verifikasi.</span>
        </div>

        <form class="space-y-4" @submit.prevent="daftar">
          <div>
            <label for="regNama" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
              Nama Lengkap
            </label>
            <input
              id="regNama"
              v-model="nama"
              type="text"
              placeholder="Contoh: Muhammad Ilham"
              autocomplete="name"
              class="w-full h-11 px-4 rounded-xl border border-forest-900/15 bg-canvas outline-none text-xs text-ink-900 focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all placeholder:text-ink-400"
            />
          </div>

          <div>
            <label for="regEmail" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
              Alamat Email
            </label>
            <input
              id="regEmail"
              v-model="email"
              type="email"
              placeholder="nama@email.com"
              autocomplete="email"
              class="w-full h-11 px-4 rounded-xl border border-forest-900/15 bg-canvas outline-none text-xs text-ink-900 focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all placeholder:text-ink-400"
            />
          </div>

          <div>
            <label for="regPassword" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
              Password (Min. 8 Karakter)
            </label>
            <div class="relative">
              <input
                id="regPassword"
                v-model="password"
                :type="lihatSandi ? 'text' : 'password'"
                placeholder="Kombinasi huruf dan angka"
                autocomplete="new-password"
                class="w-full h-11 pl-4 pr-11 rounded-xl border bg-canvas outline-none text-xs text-ink-900 focus:ring-2 transition-all placeholder:text-ink-400"
                :class="
                  sandiTidakValid
                    ? 'border-danger focus:border-danger focus:ring-danger/20'
                    : 'border-forest-900/15 focus:border-forest-800 focus:ring-forest-800/20'
                "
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
            <p v-if="sandiTidakValid" class="text-[11px] text-danger font-bold mt-1">
              Password minimal 8 karakter, wajib kombinasi huruf dan angka.
            </p>
          </div>

          <div>
            <label for="regConfirmPassword" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
              Konfirmasi Password
            </label>
            <div class="relative">
              <input
                id="regConfirmPassword"
                v-model="confirmPassword"
                :type="lihatKonfirmasi ? 'text' : 'password'"
                placeholder="Ketik ulang password Anda"
                autocomplete="new-password"
                class="w-full h-11 pl-4 pr-11 rounded-xl border bg-canvas outline-none text-xs text-ink-900 focus:ring-2 transition-all placeholder:text-ink-400"
                :class="
                  konfirmasiTidakCocok
                    ? 'border-danger focus:border-danger focus:ring-danger/20'
                    : 'border-forest-900/15 focus:border-forest-800 focus:ring-forest-800/20'
                "
              />
              <button
                type="button"
                class="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center text-ink-500 hover:text-forest-900 transition-colors"
                :aria-label="lihatKonfirmasi ? 'Sembunyikan konfirmasi password' : 'Lihat konfirmasi password'"
                @click="lihatKonfirmasi = !lihatKonfirmasi"
              >
                <i :class="lihatKonfirmasi ? 'fa-solid fa-eye-slash text-xs' : 'fa-solid fa-eye text-xs'"></i>
              </button>
            </div>
            <p v-if="konfirmasiTidakCocok" class="text-[11px] text-danger font-bold mt-1">
              Konfirmasi password belum sama dengan password di atas.
            </p>
          </div>

          <!-- Error notification -->
          <p
            v-if="galat"
            class="text-xs font-bold text-danger bg-danger-soft border border-danger/20 rounded-xl px-4 py-2.5 flex items-center gap-2"
          >
            <i class="fa-solid fa-circle-exclamation shrink-0"></i>
            <span>{{ galat }}</span>
          </p>

          <button
            type="submit"
            :disabled="sibuk"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <i v-if="sibuk" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
            <span>{{ sibuk ? 'Mendaftarkan…' : 'Daftar Sekarang' }}</span>
          </button>
        </form>

        <div class="mt-6 pt-4 border-t border-forest-900/10 text-center">
          <p class="text-xs text-ink-600">
            Sudah memiliki akun?
            <RouterLink to="/masuk" class="text-forest-900 font-bold hover:underline ml-1">
              Masuk di sini
            </RouterLink>
          </p>
        </div>
      </template>
    </div>
  </div>
</template>

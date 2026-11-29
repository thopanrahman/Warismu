<script setup>
import { computed, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { bersihkanSesiLokal } from '../lib/akun.js'
import BrandLogo from '../components/BrandLogo.vue'

const route = useRoute()
const router = useRouter()

const token = computed(() => String(route.query.token || '').trim())
const password = ref('')
const confirmPassword = ref('')
const lihatSandi = ref(false)
const lihatKonfirmasi = ref(false)
const galat = ref('')
const kodeGalat = ref('')
const sibuk = ref(false)
const berhasil = ref(false)

const BATAS_WAKTU_API = 10_000
const PESAN_KONEKSI = 'Gagal terhubung ke server. Coba lagi nanti.'
const SANDI_KUAT = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/

const sandiTidakValid = computed(
  () => password.value.length > 0 && !SANDI_KUAT.test(password.value),
)

const konfirmasiTidakCocok = computed(
  () => confirmPassword.value.length > 0 && confirmPassword.value !== password.value,
)

const tokenRusakAtauKedaluwarsa = computed(() =>
  ['INVALID_TOKEN', 'TOKEN_EXPIRED', 'TOKEN_ALREADY_USED'].includes(kodeGalat.value),
)

async function simpanPasswordBaru() {
  galat.value = ''
  kodeGalat.value = ''

  if (!token.value) {
    kodeGalat.value = 'INVALID_TOKEN'
    galat.value = 'Tautan reset password tidak lengkap atau tidak valid.'
    return
  }
  if (!SANDI_KUAT.test(password.value)) {
    galat.value = 'Password baru minimal 8 karakter (maks. 72), wajib kombinasi huruf dan angka.'
    return
  }
  if (password.value !== confirmPassword.value) {
    galat.value = 'Konfirmasi password tidak cocok.'
    return
  }

  sibuk.value = true
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), BATAS_WAKTU_API)

  try {
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: token.value,
        password: password.value,
        confirmPassword: confirmPassword.value,
      }),
      signal: kendali.signal,
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      kodeGalat.value = data.code || ''
      throw new Error(data.error || 'Gagal memperbarui password.')
    }

    // Pastikan tidak ada sesi lokal lama yang tertinggal (tidak ada auto-login)
    bersihkanSesiLokal()
    berhasil.value = true
    setTimeout(() => {
      router.push('/masuk?reset=1')
    }, 1800)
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
      <!-- STATE 1: RESET BERHASIL -->
      <div v-if="berhasil" class="text-center space-y-4 py-2">
        <span class="w-16 h-16 rounded-2xl bg-forest-100 text-forest-900 grid place-items-center text-3xl mx-auto">
          <i class="fa-solid fa-circle-check"></i>
        </span>
        <h1 class="font-display font-bold text-2xl text-forest-950">Password Berhasil Diperbarui</h1>
        <p class="text-xs sm:text-sm text-ink-600 leading-relaxed">
          Seluruh sesi perangkat lama telah dikeluarkan demi keamanan akun Anda. Mengarahkan ke halaman masuk…
        </p>
        <RouterLink
          to="/masuk?reset=1"
          class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 transition-all flex items-center justify-center gap-2"
        >
          <span>Masuk dengan Password Baru</span>
          <i class="fa-solid fa-arrow-right text-xs"></i>
        </RouterLink>
      </div>

      <!-- STATE 2: TOKEN TIDAK ADA / KEDALUWARSA -->
      <div v-else-if="!token || tokenRusakAtauKedaluwarsa" class="text-center space-y-4 py-2">
        <span class="w-16 h-16 rounded-2xl bg-danger-soft text-danger grid place-items-center text-3xl mx-auto">
          <i class="fa-solid fa-link-slash"></i>
        </span>
        <h1 class="font-display font-bold text-2xl text-forest-950">Tautan Reset Tidak Berlaku</h1>
        <p class="text-xs sm:text-sm text-ink-600 leading-relaxed">
          {{
            galat ||
            'Tautan pengaturan ulang password ini tidak valid, sudah pernah digunakan, atau telah melewati batas waktu 45 menit.'
          }}
        </p>
        <div class="pt-2 space-y-2.5">
          <RouterLink
            to="/lupa-password"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 transition-all flex items-center justify-center gap-2"
          >
            <i class="fa-solid fa-paper-plane text-xs"></i>
            <span>Minta Tautan Reset Baru</span>
          </RouterLink>
          <RouterLink
            to="/masuk"
            class="block text-xs font-bold text-forest-900 hover:underline pt-1"
          >
            &larr; Kembali ke Halaman Masuk
          </RouterLink>
        </div>
      </div>

      <!-- STATE 3: FORM PASSWORD BARU -->
      <template v-else>
        <div class="text-center mb-6">
          <BrandLogo class="w-12 h-12 mx-auto mb-3" />
          <h1 class="font-display font-bold text-2xl text-forest-950">Buat Password Baru</h1>
          <p class="text-xs text-ink-500 mt-1">
            Masukkan password baru untuk akun WarisMu Anda
          </p>
        </div>

        <form class="space-y-4" @submit.prevent="simpanPasswordBaru">
          <div>
            <label for="newPassword" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
              Password Baru (Min. 8 Karakter)
            </label>
            <div class="relative">
              <input
                id="newPassword"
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
            <label for="confirmNewPassword" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
              Konfirmasi Password Baru
            </label>
            <div class="relative">
              <input
                id="confirmNewPassword"
                v-model="confirmPassword"
                :type="lihatKonfirmasi ? 'text' : 'password'"
                placeholder="Ketik ulang password baru"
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
              Konfirmasi password belum sama dengan password baru.
            </p>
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
            :disabled="sibuk"
            class="w-full h-11 rounded-xl bg-forest-900 text-white text-xs font-bold shadow-subtle hover:bg-forest-800 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <i v-if="sibuk" class="fa-solid fa-circle-notch fa-spin text-xs"></i>
            <span>{{ sibuk ? 'Menyimpan…' : 'Simpan Password Baru' }}</span>
          </button>
        </form>
      </template>
    </div>
  </div>
</template>

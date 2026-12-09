<script setup>
import { computed, onUnmounted, reactive, ref } from 'vue'

const EMAIL_RESMI = 'warisanmu12@gmail.com'
const MAKS_PESAN = 1000

const form = reactive({
  nama: '',
  email: '',
  topik: 'Keluhan & kendala layanan',
  pesan: '',
  website: '', // Honeypot anti-spam tersembunyi
})

const error = reactive({
  nama: '',
  email: '',
  pesan: '',
})

const sedangMengirim = ref(false)
const terkirim = ref(false)
const pesanSukses = ref('')
const galatServer = ref('')
const sisaCooldown = ref(0)
let intervalCooldown = null

const bolehKirim = computed(
  () =>
    !sedangMengirim.value &&
    sisaCooldown.value <= 0 &&
    form.nama.trim().length >= 3 &&
    form.email.trim().length > 0 &&
    form.pesan.trim().length >= 10 &&
    !error.nama &&
    !error.email &&
    !error.pesan,
)

function mulaiCooldown(detik) {
  if (intervalCooldown) clearInterval(intervalCooldown)
  const durasi = Math.max(1, Math.min(180, Math.ceil(Number(detik) || 30)))
  sisaCooldown.value = durasi
  intervalCooldown = setInterval(() => {
    sisaCooldown.value -= 1
    if (sisaCooldown.value <= 0) {
      sisaCooldown.value = 0
      clearInterval(intervalCooldown)
      intervalCooldown = null
    }
  }, 1000)
}

onUnmounted(() => {
  if (intervalCooldown) clearInterval(intervalCooldown)
})

function validasiNama() {
  const v = form.nama.trim()
  error.nama =
    v.length < 3 ? 'Nama minimal 3 karakter.' : v.length > 100 ? 'Nama maksimal 100 karakter.' : ''
}

function validasiEmail() {
  const pola = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const v = form.email.trim()
  error.email = !v ? 'Email wajib diisi.' : !pola.test(v) ? 'Format email tidak valid.' : ''
}

function validasiPesan() {
  const v = form.pesan.trim()
  error.pesan =
    v.length < 10
      ? 'Pesan minimal 10 karakter.'
      : v.length > MAKS_PESAN
        ? `Pesan maksimal ${MAKS_PESAN} karakter.`
        : ''
}

async function kirim() {
  if (sedangMengirim.value || sisaCooldown.value > 0) return
  galatServer.value = ''
  validasiNama()
  validasiEmail()
  validasiPesan()
  if (error.nama || error.email || error.pesan) return

  sedangMengirim.value = true
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), 15_000)

  try {
    const res = await fetch('/api/kontak', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        nama: form.nama.trim(),
        email: form.email.trim(),
        topik: form.topik,
        pesan: form.pesan.trim(),
        website: form.website,
      }),
      signal: kendali.signal,
    })

    const data = await res.json().catch(() => ({}))

    if (!res.ok || !data?.ok) {
      if (res.status === 429 && data?.retryAfterSeconds) {
        mulaiCooldown(data.retryAfterSeconds)
      }
      galatServer.value =
        data?.error ||
        'Gagal mengirim pesan ke server. Silakan coba lagi beberapa saat lagi.'
      return
    }

    pesanSukses.value =
      data.message || `Pesan Anda telah berhasil dikirim ke ${EMAIL_RESMI}.`
    terkirim.value = true
    mulaiCooldown(30)
  } catch (err) {
    galatServer.value =
      err?.name === 'AbortError'
        ? 'Waktu tunggu pengiriman habis. Periksa koneksi internet Anda lalu coba lagi.'
        : 'Tidak dapat terhubung ke layanan pengiriman pesan. Silakan coba lagi beberapa saat lagi.'
  } finally {
    clearTimeout(batas)
    sedangMengirim.value = false
  }
}

function ulangi() {
  form.nama = ''
  form.email = ''
  form.topik = 'Keluhan & kendala layanan'
  form.pesan = ''
  form.website = ''
  error.nama = ''
  error.email = ''
  error.pesan = ''
  galatServer.value = ''
  pesanSukses.value = ''
  terkirim.value = false
}
</script>

<template>
  <div class="bg-white rounded-3xl border border-forest-900/10 shadow-card p-6 sm:p-8 lg:p-10">
    <!-- State Pesan Terkirim Sukses -->
    <div v-if="terkirim" data-testid="kontak-sukses" role="status" class="text-center py-8">
      <span
        class="w-16 h-16 rounded-2xl bg-forest-100 text-forest-900 grid place-items-center text-3xl mx-auto mb-4"
      >
        <i class="fa-solid fa-circle-check" aria-hidden="true"></i>
      </span>
      <h3 class="font-display font-bold text-2xl text-forest-950">Pesan Berhasil Terkirim</h3>
      <p class="text-xs sm:text-sm text-ink-600 mt-2 max-w-md mx-auto leading-relaxed">
        Terima kasih, <strong class="text-ink-900">{{ form.nama }}</strong>. {{ pesanSukses }}
        Keluhan atau pertanyaan Anda mengenai topik “{{ form.topik }}” telah diteruskan ke
        <strong class="text-forest-900">{{ EMAIL_RESMI }}</strong> dan balasan akan dikirim ke
        <strong class="text-ink-900">{{ form.email }}</strong>.
      </p>
      <button
        type="button"
        class="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-forest-900 px-6 text-xs font-bold text-white shadow-subtle hover:bg-forest-800 active:scale-95 transition-all"
        @click="ulangi"
      >
        <i class="fa-solid fa-rotate-left" aria-hidden="true"></i>
        <span>Kirim Pesan Lain</span>
      </button>
    </div>

    <!-- Formulir Kontak -->
    <form v-else novalidate class="space-y-4" @submit.prevent="kirim">
      <!-- Honeypot tersembunyi untuk mencegah spam bot -->
      <div class="sr-only" aria-hidden="true">
        <label for="inputWebsite">Jangan isi kolom ini</label>
        <input
          id="inputWebsite"
          v-model="form.website"
          type="text"
          name="website"
          tabindex="-1"
          autocomplete="off"
        />
      </div>

      <!-- Notifikasi Galat Server -->
      <div
        v-if="galatServer"
        data-testid="kontak-error"
        role="alert"
        class="p-4 rounded-xl bg-danger-soft border border-danger/25 text-xs text-danger space-y-1.5"
      >
        <div class="flex items-start gap-2 font-bold">
          <i class="fa-solid fa-circle-exclamation mt-0.5 shrink-0" aria-hidden="true"></i>
          <span>{{ galatServer }}</span>
        </div>
        <p class="text-[11px] text-ink-700 pl-5">
          Anda juga dapat mengirim keluhan langsung lewat aplikasi email ke
          <a
            :href="`mailto:${EMAIL_RESMI}?subject=${encodeURIComponent('[WarisMu] ' + form.topik)}`"
            class="font-bold text-forest-900 underline"
          >{{ EMAIL_RESMI }}</a>.
        </p>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label for="inputNama" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
            Nama Lengkap
          </label>
          <input
            id="inputNama"
            v-model="form.nama"
            type="text"
            maxlength="100"
            placeholder="Contoh: Ahmad Fauzan"
            :disabled="sedangMengirim"
            class="w-full h-11 px-4 rounded-xl border bg-canvas text-xs text-ink-900 placeholder:text-ink-400 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all disabled:opacity-60"
            :class="error.nama ? 'border-danger' : 'border-forest-900/15'"
            @input="validasiNama"
          />
          <p v-if="error.nama" class="text-[11px] text-danger font-bold mt-1">{{ error.nama }}</p>
        </div>

        <div>
          <label for="inputEmail" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
            Alamat Email Anda
          </label>
          <input
            id="inputEmail"
            v-model="form.email"
            type="email"
            maxlength="160"
            placeholder="contoh@domain.com"
            :disabled="sedangMengirim"
            class="w-full h-11 px-4 rounded-xl border bg-canvas text-xs text-ink-900 placeholder:text-ink-400 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 transition-all disabled:opacity-60"
            :class="error.email ? 'border-danger' : 'border-forest-900/15'"
            @input="validasiEmail"
          />
          <p v-if="error.email" class="text-[11px] text-danger font-bold mt-1">{{ error.email }}</p>
        </div>
      </div>

      <div>
        <label for="inputTopik" class="block text-xs font-bold uppercase tracking-wider text-ink-700 mb-1.5">
          Topik Pesan / Keluhan
        </label>
        <select
          id="inputTopik"
          v-model="form.topik"
          :disabled="sedangMengirim"
          class="w-full h-11 px-4 rounded-xl border border-forest-900/15 bg-canvas text-xs text-ink-900 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 disabled:opacity-60"
        >
          <option>Keluhan &amp; kendala layanan</option>
          <option>Pertanyaan umum seputar faraid</option>
          <option>Konsultasi perhitungan khusus</option>
          <option>Koreksi atau masukan dalil</option>
          <option>Kerja sama &amp; kemitraan</option>
        </select>
      </div>

      <div>
        <div class="flex items-center justify-between mb-1.5">
          <label for="inputPesan" class="text-xs font-bold uppercase tracking-wider text-ink-700">
            Isi Pesan atau Keluhan
          </label>
          <span class="text-[11px] font-mono text-ink-400">{{ form.pesan.length }}/{{ MAKS_PESAN }}</span>
        </div>
        <textarea
          id="inputPesan"
          v-model="form.pesan"
          rows="5"
          :maxlength="MAKS_PESAN"
          placeholder="Tuliskan keluhan, pertanyaan, atau saran Anda dengan jelas…"
          :disabled="sedangMengirim"
          class="w-full p-4 rounded-xl border bg-canvas text-xs text-ink-900 placeholder:text-ink-400 outline-none focus:border-forest-800 focus:ring-2 focus:ring-forest-800/20 resize-none transition-all disabled:opacity-60"
          :class="error.pesan ? 'border-danger' : 'border-forest-900/15'"
          @input="validasiPesan"
        ></textarea>
        <p v-if="error.pesan" class="text-[11px] text-danger font-bold mt-1">{{ error.pesan }}</p>
      </div>

      <button
        type="submit"
        :disabled="!bolehKirim"
        class="w-full h-11 rounded-xl text-xs font-bold transition-all duration-200 flex items-center justify-center gap-2"
        :class="
          bolehKirim
            ? 'bg-forest-900 text-white shadow-subtle hover:bg-forest-800 active:scale-95'
            : 'bg-forest-100 text-forest-800/40 cursor-not-allowed'
        "
      >
        <i
          :class="sedangMengirim ? 'fa-solid fa-spinner fa-spin text-xs' : 'fa-solid fa-paper-plane text-xs'"
          aria-hidden="true"
        ></i>
        <span v-if="sedangMengirim">Mengirim Pesan…</span>
        <span v-else-if="sisaCooldown > 0">Tunggu {{ sisaCooldown }} detik untuk kirim lagi</span>
        <span v-else>Kirim Pesan ke Tim WarisMu</span>
      </button>
    </form>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { formatRupiah } from '../lib/midtransSnap.js'

const props = defineProps({
  transaksi: { type: Object, default: null },
  sedangMemverifikasi: { type: Boolean, default: false },
  galat: { type: String, default: '' },
  bisaLanjutkanSnap: { type: Boolean, default: false },
  modeSimulasi: { type: Boolean, default: false },
})

const emit = defineEmits(['cek-ulang', 'lanjutkan-snap', 'donasi-baru'])

const status = computed(() => props.transaksi?.paymentStatus || '')

const tampilan = computed(() => {
  if (props.sedangMemverifikasi && !props.transaksi) {
    return {
      ikon: 'fa-solid fa-spinner fa-spin',
      badge: 'MEMVERIFIKASI',
      badgeKelas: 'bg-forest-100 text-forest-900',
      ikonKelas: 'bg-forest-50 text-forest-800',
      judul: 'Memverifikasi Status Pembayaran...',
      deskripsi:
        'Kami sedang memastikan status transaksi langsung dari server pembayaran resmi Midtrans. Mohon tunggu sebentar.',
    }
  }
  if (status.value === 'paid') {
    if (props.modeSimulasi) {
      return {
        ikon: 'fa-solid fa-circle-check',
        badge: 'SIMULASI TERVERIFIKASI',
        badgeKelas: 'bg-forest-100 text-forest-900',
        ikonKelas: 'bg-forest-900 text-white',
        judul: 'Simulasi Pembayaran Berhasil Diverifikasi',
        deskripsi:
          'Transaksi simulasi Midtrans Sandbox telah terverifikasi melalui notifikasi webhook resmi server. Tidak ada uang sungguhan yang berpindah.',
      }
    }
    return {
      ikon: 'fa-solid fa-circle-check',
      badge: 'BERHASIL TERVERIFIKASI',
      badgeKelas: 'bg-forest-100 text-forest-900',
      ikonKelas: 'bg-forest-900 text-white',
      judul: 'Jazakumullahu Khairan — Donasi Berhasil Diterima',
      deskripsi:
        'Terima kasih atas dukungan sukarela Anda untuk keberlanjutan dan pengembangan literasi hukum waris Islam di WarisMu.',
    }
  }
  if (status.value === 'pending') {
    return {
      ikon: 'fa-solid fa-clock',
      badge: 'MENUNGGU PEMBAYARAN',
      badgeKelas: 'bg-dalil-100 text-dalil-700',
      ikonKelas: 'bg-dalil-50 text-dalil-600 border border-dalil-200',
      judul: 'Menunggu Penyelesaian Pembayaran',
      deskripsi:
        'Transaksi Anda telah tercatat. Silakan selesaikan pembayaran melalui metode yang dipilih sebelum batas waktu berakhir, lalu klik Perbarui Status.',
    }
  }
  if (status.value === 'expired') {
    return {
      ikon: 'fa-solid fa-hourglass-end',
      badge: 'KEDALUWARSA',
      badgeKelas: 'bg-sage-100 text-ink-700',
      ikonKelas: 'bg-sage-100 text-ink-700',
      judul: 'Batas Waktu Pembayaran Telah Berakhir',
      deskripsi:
        'Sesi pembayaran ini telah melewati batas waktu dan ditutup otomatis oleh sistem pembayaran. Anda dapat membuat transaksi donasi baru kapan saja.',
    }
  }
  return {
    ikon: 'fa-solid fa-circle-xmark',
    badge: 'GAGAL / DIBATALKAN',
    badgeKelas: 'bg-danger-soft text-danger',
    ikonKelas: 'bg-danger-soft text-danger',
    judul: 'Pembayaran Belum Berhasil Diproses',
    deskripsi:
      'Transaksi dibatalkan atau tidak dapat diselesaikan oleh penyedia pembayaran. Tidak ada dana yang berhasil ditarik.',
  }
})

const labelMetode = computed(() => {
  const m = String(props.transaksi?.paymentType || '').trim()
  if (!m) return '—'
  return m
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
})

const waktuBayar = computed(() => {
  const iso = props.transaksi?.paidAt || props.transaksi?.createdAt
  if (!iso) return '—'
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso))
  } catch {
    return String(iso)
  }
})
</script>

<template>
  <div
    data-testid="donasi-status-card"
    class="max-w-2xl mx-auto p-6 sm:p-10 rounded-3xl bg-white border border-forest-900/10 shadow-card space-y-6"
  >
    <div class="flex flex-col sm:flex-row sm:items-start gap-4">
      <div
        class="w-14 h-14 rounded-2xl grid place-items-center text-2xl shrink-0"
        :class="tampilan.ikonKelas"
      >
        <i :class="tampilan.ikon" aria-hidden="true"></i>
      </div>
      <div class="min-w-0 space-y-2">
        <span
          class="inline-block px-2.5 py-1 rounded-lg text-[11px] font-extrabold uppercase tracking-wider"
          :class="tampilan.badgeKelas"
        >
          {{ tampilan.badge }}
        </span>
        <h2 class="font-display text-2xl sm:text-3xl font-bold text-forest-950 leading-tight">
          {{ tampilan.judul }}
        </h2>
        <p class="text-sm text-ink-600 leading-relaxed">
          {{ tampilan.deskripsi }}
        </p>
      </div>
    </div>

    <div
      v-if="galat"
      role="alert"
      class="p-4 rounded-xl bg-danger-soft border border-danger/20 text-xs sm:text-sm text-danger font-semibold"
    >
      {{ galat }}
    </div>

    <!-- Rincian Transaksi Terverifikasi Server -->
    <div
      v-if="transaksi"
      class="p-5 rounded-2xl bg-paper border border-forest-900/10 divide-y divide-forest-900/10 text-sm"
    >
      <div class="flex items-center justify-between gap-4 pb-3">
        <span class="text-ink-500">Nomor Referensi</span>
        <span class="font-mono font-bold text-forest-950 text-xs sm:text-sm break-all text-right">
          {{ transaksi.orderId }}
        </span>
      </div>
      <div class="flex items-center justify-between gap-4 py-3">
        <span class="text-ink-500">Nominal Donasi</span>
        <span class="font-display font-bold text-lg text-forest-950">
          {{ formatRupiah(transaksi.amount) }}
        </span>
      </div>
      <div class="flex items-center justify-between gap-4 py-3">
        <span class="text-ink-500">Nama Donatur</span>
        <span class="font-semibold text-ink-900 text-right">{{ transaksi.donorName || 'Hamba Allah' }}</span>
      </div>
      <div v-if="transaksi.paymentType" class="flex items-center justify-between gap-4 py-3">
        <span class="text-ink-500">Metode Pembayaran</span>
        <span class="font-semibold text-ink-900 text-right">{{ labelMetode }}</span>
      </div>
      <div class="flex items-center justify-between gap-4 pt-3">
        <span class="text-ink-500">{{ status === 'paid' ? 'Waktu Terverifikasi' : 'Waktu Dibuat' }}</span>
        <span class="font-semibold text-ink-700 text-right">{{ waktuBayar }}</span>
      </div>
    </div>

    <!-- Catatan Verifikasi Server & Mode Simulasi -->
    <div class="space-y-2">
      <p
        v-if="modeSimulasi"
        data-testid="status-sandbox-note"
        class="text-xs text-dalil-700 bg-dalil-50 border border-dalil-200/80 rounded-xl px-3.5 py-2.5 flex items-start gap-2 leading-relaxed"
      >
        <i class="fa-solid fa-circle-info text-dalil-600 mt-0.5 shrink-0" aria-hidden="true"></i>
        <span>
          <strong>Mode Simulasi Midtrans Sandbox:</strong> Transaksi ini bersifat simulasi untuk demonstrasi dan tidak melibatkan perpindahan uang sungguhan.
        </span>
      </p>
      <p class="text-xs text-ink-500 flex items-start gap-2 leading-relaxed">
        <i class="fa-solid fa-shield-halved text-forest-700 mt-0.5 shrink-0" aria-hidden="true"></i>
        <span>
          Status pembayaran di atas diverifikasi langsung dari catatan server backend WarisMu dan notifikasi webhook resmi Midtrans.
        </span>
      </p>
    </div>

    <!-- Tombol Aksi -->
    <div class="flex flex-wrap items-center gap-3 pt-2">
      <button
        v-if="status === 'pending' && bisaLanjutkanSnap"
        type="button"
        class="px-5 py-3 rounded-xl bg-forest-900 text-white text-sm font-bold hover:bg-forest-800 transition-all shadow-subtle active:scale-95"
        @click="emit('lanjutkan-snap')"
      >
        <i class="fa-solid fa-credit-card mr-2" aria-hidden="true"></i>Lanjutkan Pembayaran
      </button>

      <button
        v-if="status === 'pending' || (!transaksi && !sedangMemverifikasi)"
        type="button"
        :disabled="sedangMemverifikasi"
        class="px-5 py-3 rounded-xl border border-forest-900/20 bg-white text-forest-900 text-sm font-bold hover:bg-forest-50 transition-all disabled:opacity-60"
        @click="emit('cek-ulang')"
      >
        <i
          :class="sedangMemverifikasi ? 'fa-solid fa-spinner fa-spin mr-2' : 'fa-solid fa-rotate mr-2'"
          aria-hidden="true"
        ></i>
        {{ sedangMemverifikasi ? 'Memeriksa...' : 'Perbarui Status' }}
      </button>

      <button
        type="button"
        class="px-5 py-3 rounded-xl text-sm font-bold transition-all"
        :class="
          status === 'paid'
            ? 'border border-forest-900/20 bg-white text-forest-900 hover:bg-forest-50'
            : 'bg-forest-900 text-white hover:bg-forest-800 shadow-subtle'
        "
        @click="emit('donasi-baru')"
      >
        {{ status === 'paid' ? 'Donasi Lagi' : 'Buat Donasi Baru' }}
      </button>

      <RouterLink
        to="/"
        class="px-5 py-3 rounded-xl text-sm font-bold text-ink-700 hover:text-forest-950 hover:bg-forest-50 transition-all"
      >
        Kembali ke Beranda
      </RouterLink>
    </div>
  </div>
</template>

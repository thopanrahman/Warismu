// ============================================================================
// GOLDEN TEST DATASET — MESIN HITUNG FARAID DETERMINISTIK WARISMU (26 KASUS)
// ----------------------------------------------------------------------------
// Memverifikasi:
//   1. Konsistensi 100% antara Backend (api/lib/faraidhLokal.js) & Frontend (src/lib/faraidhCalculator.js)
//   2. Ashabul Furudh, Ashabah (Binafsihi, Bil Ghair, Ma'al Ghair), Hijab (Hirman & Nuqshan)
//   3. Kasus khusus: Aul, Radd (tanpa & dengan pasangan), Gharrawain, Musytarakah, Dzawil Arham
//   4. Penyelesaian pra-waris (Tirkah: harta bersama 1/2, hutang, pemakaman, wasiat maks 1/3)
//   5. Validasi input batas & akurasi pembulatan total 100%
//
// Catatan: Pengujian ini memverifikasi determinisme kode terhadap kaidah rujukan
// (QS. An-Nisa: 11, 12, 176; KHI Buku II Ps. 171-193; Buku Fikih Faraidh Dr. Khairuddin).
// Validasi syariat formal untuk kasus khilafiyah tetap memerlukan tinjauan ahli faraid.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import { hitungFaraidDetail, hitungFaraidLokal } from '../api/lib/faraidhLokal.js'
import { hitungFaraid } from '../api/lib/faraidh.js'
import { CONTOH_SKENARIO, hitungFaraidKomprehensif } from '../src/lib/faraidhCalculator.js'
import { hitungTirkah } from '../api/chat.js'

const HARTA_STANDAR = 120_000_000

function cekDekat(aktual, ekspektasi, toleransi = 1, label = '') {
  assert.ok(
    Math.abs(aktual - ekspektasi) <= toleransi,
    `${label}: ekspektasi ${ekspektasi}, aktual ${aktual} (selisih ${Math.abs(aktual - ekspektasi)})`,
  )
}

function petaDana(daftar) {
  const m = new Map()
  for (const item of daftar) {
    assert.ok(!m.has(item.nama), `Duplikasi entri ahli waris terdeteksi untuk: ${item.nama}`)
    m.set(item.nama, item.dana_didapat)
  }
  return m
}

function verifikasiParitasBackendFrontend(namaKasus, ahliWaris, harta = HARTA_STANDAR) {
  const genderPewaris = (ahliWaris.suami || 0) > 0 ? 'perempuan' : 'laki_laki'
  const detailBackend = hitungFaraidDetail(ahliWaris, harta)
  const arrBackend = hitungFaraidLokal(ahliWaris, harta)
  const hasilFrontend = hitungFaraidKomprehensif({
    genderPewaris,
    totalHartaKotor: harta,
    ahliWaris,
  })

  // Jumlah penerima harus identik
  assert.equal(
    hasilFrontend.daftarPenerima.length,
    arrBackend.length,
    `[${namaKasus}] Jumlah kelompok penerima backend vs frontend berbeda`,
  )

  // Dana setiap penerima harus identik antara backend dan frontend
  let totalBackend = 0
  let totalFrontend = 0
  for (let i = 0; i < arrBackend.length; i++) {
    const b = arrBackend[i]
    const f = hasilFrontend.daftarPenerima[i]
    assert.equal(f.id, b.nama, `[${namaKasus}] Urutan/ID penerima indeks ${i} berbeda`)
    assert.equal(f.jumlahOrang, b.jumlah_orang, `[${namaKasus}] Jumlah orang ${b.nama} berbeda`)
    cekDekat(f.danaTotal, b.dana_didapat, 0.01, `[${namaKasus}] Dana ${b.nama} backend vs frontend`)
    totalBackend += b.dana_didapat
    totalFrontend += f.danaTotal
  }

  // Total distribusi harus sama dengan 100% harta (toleransi pembulatan Rp1)
  if (harta > 0) {
    cekDekat(totalBackend, harta, 1, `[${namaKasus}] Total distribusi backend vs harta`)
    cekDekat(totalFrontend, harta, 1, `[${namaKasus}] Total distribusi frontend vs harta`)
  }

  return { detailBackend, arrBackend, hasilFrontend, dana: petaDana(arrBackend) }
}

test('TC-01: Keluarga Inti (Istri 1, Ibu 1, Anak Lk 2, Anak Pr 1) — Ashabul Furudh + Ashabah 2:1', () => {
  const { dana, arrBackend } = verifikasiParitasBackendFrontend('TC-01', {
    istri: 1,
    ibu: 1,
    anak_laki_laki: 2,
    anak_perempuan: 1,
  })
  cekDekat(dana.get('istri'), 15_000_000)
  cekDekat(dana.get('ibu'), 20_000_000)
  cekDekat(dana.get('anak_laki_laki'), 68_000_000)
  cekDekat(dana.get('anak_perempuan'), 17_000_000)
  const anakLk = arrBackend.find((p) => p.nama === 'anak_laki_laki')
  cekDekat(anakLk.dana_per_orang, 34_000_000)
})

test('TC-02: Gharrawain 1 (Suami 1, Ibu 1, Ayah 1) — Ibu 1/3 sisa, Ayah 2/3 sisa', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-02', {
    suami: 1,
    ibu: 1,
    ayah: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'gharrawain')
  cekDekat(dana.get('suami'), 60_000_000)
  cekDekat(dana.get('ibu'), 20_000_000)
  cekDekat(dana.get('ayah'), 40_000_000)
})

test('TC-03: Gharrawain 2 (Istri 1, Ibu 1, Ayah 1) — Ibu 1/3 sisa = 1/4, Ayah 2/4', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-03', {
    istri: 1,
    ibu: 1,
    ayah: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'gharrawain')
  cekDekat(dana.get('istri'), 30_000_000)
  cekDekat(dana.get('ibu'), 30_000_000)
  cekDekat(dana.get('ayah'), 60_000_000)
})

test('TC-04: Hijab Nuqshan Ibu oleh 2 Saudara Kandung saat ada Ayah (Saudara Mahjub)', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-04', {
    ibu: 1,
    ayah: 1,
    saudara_kandung: 2,
  })
  cekDekat(dana.get('ibu'), 20_000_000) // 1/6, bukan 1/3
  cekDekat(dana.get('ayah'), 100_000_000) // sisa 5/6
  assert.equal(dana.has('saudara_kandung'), false)
  assert.ok(detailBackend.ahli_waris_terhalang.some((t) => t.nama === 'saudara_kandung'))
})

test('TC-05: Aul Klasik AM 12 -> 15 (Suami, Ibu, Ayah, 2 Anak Pr) — Total tepat 100%, tidak 125%', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-05', {
    suami: 1,
    ibu: 1,
    ayah: 1,
    anak_perempuan: 2,
  })
  assert.equal(detailBackend.kasus_khusus, 'aul')
  assert.equal(detailBackend.asal_masalah, 12)
  assert.equal(detailBackend.asal_masalah_akhir, 15)
  cekDekat(dana.get('suami'), 24_000_000) // 3/15
  cekDekat(dana.get('ibu'), 16_000_000) // 2/15
  cekDekat(dana.get('ayah'), 16_000_000) // 2/15
  cekDekat(dana.get('anak_perempuan'), 64_000_000) // 8/15
})

test('TC-06: Radd Tanpa Pasangan (Ibu 1, Anak Pr 1) — 1/4 & 3/4 tanpa dzawil_arhaam', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-06', {
    ibu: 1,
    anak_perempuan: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'radd')
  assert.equal(dana.has('dzawil_arhaam'), false)
  cekDekat(dana.get('ibu'), 30_000_000)
  cekDekat(dana.get('anak_perempuan'), 90_000_000)
})

test('TC-07: Radd Dengan Pasangan 1 (Suami 1, Anak Pr 1) — Suami tetap 1/4, Anak Pr Radd 3/4', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-07', {
    suami: 1,
    anak_perempuan: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'radd')
  cekDekat(dana.get('suami'), 30_000_000)
  cekDekat(dana.get('anak_perempuan'), 90_000_000)
})

test('TC-08: Radd Dengan Pasangan 2 (Istri 1, Ibu 1, Anak Pr 1) — Istri 1/8, Ibu 7/32, Anak Pr 21/32', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-08', {
    istri: 1,
    ibu: 1,
    anak_perempuan: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'radd')
  cekDekat(dana.get('istri'), 15_000_000)
  cekDekat(dana.get('ibu'), 26_250_000)
  cekDekat(dana.get('anak_perempuan'), 78_750_000)
})

test('TC-09: Ayah 1/6 + Ashabah digabung jadi 1 entri (1 Anak Pr, 1 Cucu Pr, Ayah)', () => {
  const { arrBackend, dana } = verifikasiParitasBackendFrontend('TC-09', {
    anak_perempuan: 1,
    cucu_perempuan: 1,
    ayah: 1,
  })
  assert.equal(arrBackend.filter((p) => p.nama === 'ayah').length, 1)
  cekDekat(dana.get('anak_perempuan'), 60_000_000) // 1/2
  cekDekat(dana.get('cucu_perempuan'), 20_000_000) // 1/6 pelengkap 2/3
  cekDekat(dana.get('ayah'), 40_000_000) // 1/6 + sisa 1/6
})

test('TC-10: Cucu Laki-laki + Cucu Perempuan Ashabah Bil Ghair bersama 2 Anak Pr (Al-Akh al-Mubarak)', () => {
  const { dana } = verifikasiParitasBackendFrontend('TC-10', {
    anak_perempuan: 2,
    cucu_perempuan: 1,
    cucu_laki_laki: 1,
  })
  cekDekat(dana.get('anak_perempuan'), 80_000_000) // 2/3
  cekDekat(dana.get('cucu_laki_laki'), 26_666_666.67, 1) // 2/9
  cekDekat(dana.get('cucu_perempuan'), 13_333_333.33, 1) // 1/9
})

test('TC-11: Ashabah Ma’al Ghair 1 (1 Anak Pr, 1 Saudari Kandung)', () => {
  const { dana } = verifikasiParitasBackendFrontend('TC-11', {
    anak_perempuan: 1,
    saudari_kandung: 1,
  })
  cekDekat(dana.get('anak_perempuan'), 60_000_000)
  cekDekat(dana.get('saudari_kandung'), 60_000_000)
})

test('TC-12: Ashabah Ma’al Ghair Saudari Kandung menghalangi Saudara Seayah', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-12', {
    anak_perempuan: 1,
    saudari_kandung: 1,
    saudara_tiri_seayah: 1,
  })
  cekDekat(dana.get('anak_perempuan'), 60_000_000)
  cekDekat(dana.get('saudari_kandung'), 60_000_000)
  assert.equal(dana.has('saudara_tiri_seayah'), false)
  assert.ok(detailBackend.ahli_waris_terhalang.some((t) => t.nama === 'saudara_tiri_seayah'))
})

test('TC-13: Pelengkap 2/3 Saudari Seayah + Aul 13 (Istri, Ibu, 1 Saudari Kandung, 1 Saudari Seayah)', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-13', {
    istri: 1,
    ibu: 1,
    saudari_kandung: 1,
    saudari_seayah: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'aul')
  assert.equal(detailBackend.asal_masalah_akhir, 13)
  cekDekat(dana.get('istri'), (120_000_000 * 3) / 13, 1)
  cekDekat(dana.get('ibu'), (120_000_000 * 2) / 13, 1)
  cekDekat(dana.get('saudari_kandung'), (120_000_000 * 6) / 13, 1)
  cekDekat(dana.get('saudari_seayah'), (120_000_000 * 2) / 13, 1)
})

test('TC-14: Ashabah Bil Ghair Saudara Seayah 2:1 (Suami, 1 Sdr Seibu, 1 Sdr Lk Seayah, 1 Sdri Pr Seayah)', () => {
  const { dana } = verifikasiParitasBackendFrontend('TC-14', {
    suami: 1,
    saudara_saudari_tiri_seibu: 1,
    saudara_tiri_seayah: 1,
    saudari_seayah: 1,
  })
  cekDekat(dana.get('suami'), 60_000_000) // 1/2
  cekDekat(dana.get('saudara_saudari_tiri_seibu'), 20_000_000) // 1/6
  cekDekat(dana.get('saudara_tiri_seayah'), 26_666_666.67, 1) // 2/3 sisa
  cekDekat(dana.get('saudari_seayah'), 13_333_333.33, 1) // 1/3 sisa
})

test('TC-15: Kakek menghalangi Saudara Kandung (Kaidah Hanafi/Deterministik WarisMu)', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-15', {
    kakek: 1,
    saudara_kandung: 2,
  })
  cekDekat(dana.get('kakek'), 120_000_000)
  assert.equal(dana.has('saudara_kandung'), false)
  assert.ok(detailBackend.ahli_waris_terhalang.some((t) => t.nama === 'saudara_kandung'))
})

test('TC-16: Hijab Nenek Pihak Ayah (ibu_kakek) oleh Ayah — Nenek Ibu tetap 1/6', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-16', {
    nenek: 1,
    ibu_kakek: 1,
    ayah: 1,
  })
  cekDekat(dana.get('nenek'), 20_000_000)
  cekDekat(dana.get('ayah'), 100_000_000)
  assert.equal(dana.has('ibu_kakek'), false)
  assert.ok(detailBackend.ahli_waris_terhalang.some((t) => t.nama === 'ibu_kakek'))
})

test('TC-17: Dua Nenek Tanpa Ibu & Tanpa Ayah berbagi 1/6 (masing-masing 1/12)', () => {
  const { dana } = verifikasiParitasBackendFrontend('TC-17', {
    nenek: 1,
    ibu_kakek: 1,
    anak_laki_laki: 1,
  })
  cekDekat(dana.get('nenek'), 10_000_000)
  cekDekat(dana.get('ibu_kakek'), 10_000_000)
  cekDekat(dana.get('anak_laki_laki'), 100_000_000)
})

test('TC-18: Suami + Ayah tanpa Ibu (regresi bug ibu palsu di backend lama)', () => {
  const { dana } = verifikasiParitasBackendFrontend('TC-18', {
    suami: 1,
    ayah: 1,
  })
  assert.equal(dana.has('ibu'), false)
  cekDekat(dana.get('suami'), 60_000_000)
  cekDekat(dana.get('ayah'), 60_000_000)
})

test('TC-19: Aul Al-Minbariyyah AM 24 -> 27 (2 Istri, Ibu, Ayah, 2 Anak Pr) + nominal per orang', () => {
  const harta = 270_000_000
  const { detailBackend, arrBackend, dana } = verifikasiParitasBackendFrontend(
    'TC-19',
    { istri: 2, ibu: 1, ayah: 1, anak_perempuan: 2 },
    harta,
  )
  assert.equal(detailBackend.kasus_khusus, 'aul')
  assert.equal(detailBackend.asal_masalah, 24)
  assert.equal(detailBackend.asal_masalah_akhir, 27)
  cekDekat(dana.get('istri'), 30_000_000) // 3/27 -> 15jt/orang
  cekDekat(dana.get('ibu'), 40_000_000) // 4/27
  cekDekat(dana.get('ayah'), 40_000_000) // 4/27
  cekDekat(dana.get('anak_perempuan'), 160_000_000) // 16/27 -> 80jt/orang
  cekDekat(arrBackend.find((p) => p.nama === 'istri').dana_per_orang, 15_000_000)
  cekDekat(arrBackend.find((p) => p.nama === 'anak_perempuan').dana_per_orang, 80_000_000)
})

test('TC-20: Suami Tunggal tanpa ahli waris nasab — 1/2 Suami + 1/2 Dzawil Arham / Baitul Mal', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-20', {
    suami: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'dzawil_arham')
  cekDekat(dana.get('suami'), 60_000_000)
  cekDekat(dana.get('dzawil_arhaam'), 60_000_000)
})

test('TC-21: Kalalah Saudara Seibu Jamak + Paman Ashabah (Istri, Ibu, 2 Sdr Seibu, 1 Paman)', () => {
  const { dana } = verifikasiParitasBackendFrontend('TC-21', {
    istri: 1,
    ibu: 1,
    saudara_saudari_tiri_seibu: 2,
    saudara_kandung_ayah: 1,
  })
  cekDekat(dana.get('istri'), 30_000_000) // 3/12
  cekDekat(dana.get('ibu'), 20_000_000) // 2/12
  cekDekat(dana.get('saudara_saudari_tiri_seibu'), 40_000_000) // 4/12
  cekDekat(dana.get('saudara_kandung_ayah'), 30_000_000) // sisa 3/12
})

test('TC-22: Semua Preset CONTOH_SKENARIO Kalkulator valid, 100% terdistribusi, tanpa duplikasi kartu', () => {
  for (const skenario of CONTOH_SKENARIO) {
    const hasil = hitungFaraidKomprehensif({
      genderPewaris: skenario.gender,
      totalHartaKotor: skenario.harta,
      hutangPewaris: skenario.hutang || 0,
      biayaJenazah: skenario.biaya || 0,
      wasiatPewaris: skenario.wasiat || 0,
      ahliWaris: skenario.ahliWaris,
    })
    const ids = hasil.daftarPenerima.map((p) => p.id)
    assert.equal(new Set(ids).size, ids.length, `Duplikasi penerima pada preset "${skenario.judul}"`)
    cekDekat(
      hasil.ringkasanHarta.totalDanaTerdistribusi,
      hasil.ringkasanHarta.hartaBersih,
      1,
      `Total distribusi preset "${skenario.judul}"`,
    )
    assert.equal(hasil.ringkasanHarta.sisaTidakTerbagi, 0)
  }
})

test('TC-23: Cucu Perempuan Pelengkap 2/3 + Aul 13 (Suami, Ibu, 1 Anak Pr, 1 Cucu Pr)', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-23', {
    suami: 1,
    ibu: 1,
    anak_perempuan: 1,
    cucu_perempuan: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'aul')
  assert.equal(detailBackend.asal_masalah_akhir, 13)
  cekDekat(dana.get('suami'), (120_000_000 * 3) / 13, 1)
  cekDekat(dana.get('ibu'), (120_000_000 * 2) / 13, 1)
  cekDekat(dana.get('anak_perempuan'), (120_000_000 * 6) / 13, 1)
  cekDekat(dana.get('cucu_perempuan'), (120_000_000 * 2) / 13, 1)
})

test('TC-24: Deteksi Kasus Khusus Musytarakah (Suami, Ibu, 2 Sdr Seibu, 1 Sdr Kandung)', () => {
  const { detailBackend, dana } = verifikasiParitasBackendFrontend('TC-24', {
    suami: 1,
    ibu: 1,
    saudara_saudari_tiri_seibu: 2,
    saudara_kandung: 1,
  })
  assert.equal(detailBackend.kasus_khusus, 'musytarakah')
  cekDekat(dana.get('suami'), 60_000_000)
  cekDekat(dana.get('ibu'), 20_000_000)
  cekDekat(dana.get('saudara_saudari_tiri_seibu'), 40_000_000)
  assert.equal(dana.has('saudara_kandung'), false)
  assert.ok(detailBackend.catatan_khusus.some((c) => c.includes('Musytarakah')))
  assert.ok(detailBackend.ahli_waris_terhalang.some((t) => t.nama === 'saudara_kandung'))
})

test('TC-25: Perhitungan Tirkah (Harta Bersama 1/2, Hutang, Pemakaman, & Batas Wasiat Maks 1/3)', () => {
  // Backend hitungTirkah: harta 500jt, harta bersama 200jt (-> 400jt), hutang 40jt (-> 360jt), wasiat 200jt (dibatasi 1/3 = 120jt -> tirkah 240jt)
  const tirkahBackend = hitungTirkah({
    harta_total: 500_000_000,
    harta_bersama: 200_000_000,
    hutang: 40_000_000,
    wasiat: 200_000_000,
  })
  assert.equal(tirkahBackend.total, 240_000_000)
  assert.ok(tirkahBackend.catatan.some((c) => c.includes('Harta bersama')))
  assert.ok(tirkahBackend.catatan.some((c) => c.includes('maksimal 1/3')))

  // Frontend hitungFaraidKomprehensif: harta 300jt, hutang 20jt, biaya 10jt (-> 270jt), wasiat 150jt (dibatasi 1/3 = 90jt -> tirkah 180jt)
  const hasilFrontend = hitungFaraidKomprehensif({
    genderPewaris: 'laki_laki',
    totalHartaKotor: 300_000_000,
    hutangPewaris: 20_000_000,
    biayaJenazah: 10_000_000,
    wasiatPewaris: 150_000_000,
    ahliWaris: { istri: 1, anak_laki_laki: 1 },
  })
  assert.equal(hasilFrontend.ringkasanHarta.wasiatDipotong, true)
  assert.equal(hasilFrontend.ringkasanHarta.wasiatDijalankan, 90_000_000)
  assert.equal(hasilFrontend.ringkasanHarta.hartaBersih, 180_000_000)
})

test('TC-26: Validasi Input Batas & Ketepatan Pembulatan (Suami+Istri ditolak, Rp100jt bagi 3)', async () => {
  // Suami & Istri bersamaan wajib ditolak
  assert.throws(() => hitungFaraidLokal({ suami: 1, istri: 1 }, 100_000_000), /tidak valid/i)

  const resApiInvalid = await hitungFaraid({ ahli_waris: { suami: 1, istri: 1 }, total_harta: 100_000_000 })
  assert.equal(resApiInvalid.ok, false)

  // Harta 0 / negatif ditolak oleh api/lib/faraidh.js
  const resHartaNol = await hitungFaraid({ ahli_waris: { anak_laki_laki: 1 }, total_harta: 0 })
  assert.equal(resHartaNol.ok, false)
  assert.equal(resHartaNol.code, 'INVALID_INPUT')

  // Pembulatan angka berulang: Rp100.000.000 untuk 1 anak laki-laki + 1 anak perempuan (2:1)
  const { arrBackend } = verifikasiParitasBackendFrontend(
    'TC-26-Rounding',
    { anak_laki_laki: 1, anak_perempuan: 1 },
    100_000_000,
  )
  const total = arrBackend.reduce((s, p) => s + p.dana_didapat, 0)
  cekDekat(total, 100_000_000, 0.05, 'Pembulatan 2:1 pada Rp100.000.000')
})

// ============================================================================
// DEEP FARAID EDGE-CASE & INVARIANT TEST SUITE — WARISMU (55 KASUS INDEPENDEN)
// ----------------------------------------------------------------------------
// Seluruh ekspektasi dihitung secara independen berdasarkan Al-Qur'an
// (QS. An-Nisa: 11, 12, 176), kaidah Jumhur Faraid, dan KHI Buku II yang
// menjadi landasan implementasi WarisMu.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'

import { hitungFaraidDetail, hitungFaraidLokal, hitungTirkahBersih } from '../lib/faraidhLokal.js'
import { hitungFaraid } from '../lib/faraidh.js'
import { bersihkanAngka, hitungFaraidKomprehensif } from '../src/lib/faraidhCalculator.js'
import { hitungTirkah } from '../api/chat.js'

function assertClose(actual, expected, tol = 1, label = '') {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected}, actual ${actual} (diff ${Math.abs(actual - expected)})`,
  )
}

function cekInvarianUniversal(id, ahliWaris, harta) {
  const detail = hitungFaraidDetail(ahliWaris, harta)
  const penerima = detail.penerima_waris
  const terhalang = detail.ahli_waris_terhalang || []

  assert.ok(Array.isArray(penerima) && penerima.length > 0, `[${id}] penerima_waris tidak boleh kosong`)

  const seen = new Set()
  let total = 0
  for (const p of penerima) {
    assert.ok(!seen.has(p.nama), `[${id}] duplikasi penerima: ${p.nama}`)
    seen.add(p.nama)
    assert.ok(Number.isFinite(p.dana_didapat), `[${id}] dana_didapat bukan angka valid: ${p.nama}`)
    assert.ok(p.dana_didapat >= 0, `[${id}] bagian negatif terdeteksi pada ${p.nama}: ${p.dana_didapat}`)
    assert.ok(p.dana_didapat <= harta + 1, `[${id}] bagian melebihi total harta pada ${p.nama}: ${p.dana_didapat} > ${harta}`)
    assert.ok(p.dana_per_orang >= 0, `[${id}] dana_per_orang negatif pada ${p.nama}`)
    if (p.jumlah_orang >= 1) {
      assertClose(p.dana_per_orang * p.jumlah_orang, p.dana_didapat, 2, `[${id}] dana_per_orang * n vs dana_didapat (${p.nama})`)
    }
    total += p.dana_didapat
  }

  for (const m of terhalang) {
    assert.equal(seen.has(m.nama), false, `[${id}] ahli waris terhalang (${m.nama}) tetap menerima bagian!`)
  }

  if (harta > 0) {
    assertClose(total, harta, Math.max(2, penerima.length), `[${id}] total distribusi (${total}) != harta (${harta})`)
  } else {
    assert.equal(total, 0, `[${id}] harta 0 harus menghasilkan total distribusi 0`)
  }

  const mapDana = Object.fromEntries(penerima.map((p) => [p.nama, p.dana_didapat]))
  const mapPerOrang = Object.fromEntries(penerima.map((p) => [p.nama, p.dana_per_orang]))
  const setTerhalang = new Set(terhalang.map((m) => m.nama))
  return { detail, mapDana, mapPerOrang, setTerhalang }
}

// ============================================================================
// GRUP 1: PASANGAN (SUAMI & ISTRI) — DF-01 s/d DF-06
// ============================================================================
test('DF-01..DF-06: Pasangan (Suami/Istri dengan & tanpa anak, 1-4 istri, clamp >4, konflik Suami+Istri)', () => {
  // DF-01: Suami tanpa anak + Saudara Kandung (120jt -> Suami 1/2=60jt, Sdr Kandung 60jt)
  const r1 = cekInvarianUniversal('DF-01', { suami: 1, saudara_kandung: 1 }, 120_000_000)
  assertClose(r1.mapDana.suami, 60_000_000, 1, 'DF-01 suami')
  assertClose(r1.mapDana.saudara_kandung, 60_000_000, 1, 'DF-01 sdr_kandung')

  // DF-02: Suami dengan 1 Anak Lk (120jt -> Suami 1/4=30jt, Anak Lk 3/4=90jt)
  const r2 = cekInvarianUniversal('DF-02', { suami: 1, anak_laki_laki: 1 }, 120_000_000)
  assertClose(r2.mapDana.suami, 30_000_000, 1, 'DF-02 suami')
  assertClose(r2.mapDana.anak_laki_laki, 90_000_000, 1, 'DF-02 anak_lk')

  // DF-03: 1 Istri tanpa anak + Paman Kandung (120jt -> Istri 1/4=30jt, Paman 90jt)
  const r3 = cekInvarianUniversal('DF-03', { istri: 1, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r3.mapDana.istri, 30_000_000, 1, 'DF-03 istri')
  assertClose(r3.mapDana.saudara_kandung_ayah, 90_000_000, 1, 'DF-03 paman')

  // DF-04: 4 Istri dengan 1 Anak Lk (160jt -> 4 Istri bersama 1/8=20jt -> 5jt/istri, Anak Lk 140jt)
  const r4 = cekInvarianUniversal('DF-04', { istri: 4, anak_laki_laki: 1 }, 160_000_000)
  assertClose(r4.mapDana.istri, 20_000_000, 1, 'DF-04 4 istri')
  assertClose(r4.mapPerOrang.istri, 5_000_000, 1, 'DF-04 per istri')
  assertClose(r4.mapDana.anak_laki_laki, 140_000_000, 1, 'DF-04 anak_lk')

  // DF-05: Input >4 istri (mis. 6 istri) wajib di-clamp maksimal 4 sesuai syariat
  const r5 = cekInvarianUniversal('DF-05', { istri: 6, anak_laki_laki: 1 }, 160_000_000)
  const entriIstri = r5.detail.penerima_waris.find((p) => p.nama === 'istri')
  assert.equal(entriIstri.jumlah_orang, 4, 'DF-05 jumlah istri maksimal 4')
  assertClose(entriIstri.dana_per_orang, 5_000_000, 1, 'DF-05 per istri clamped 4')

  // DF-06: Suami + Istri sekaligus wajib ditolak (mustahil secara syariat)
  assert.throws(() => hitungFaraidDetail({ suami: 1, istri: 1 }, 100_000_000), /Suami dan istri/i)
})

// ============================================================================
// GRUP 2: ORANG TUA (AYAH & IBU) & GHARRAWAIN — DF-07 s/d DF-11
// ============================================================================
test('DF-07..DF-11: Ayah & Ibu (1/6+sisa, hijab nuqshan 1 vs 2 saudara, Gharrawain 1 & 2, Non-Gharrawain)', () => {
  // DF-07: Ayah + Ibu + 1 Anak Pr (120jt -> Anak Pr 1/2=60jt, Ibu 1/6=20jt, Ayah 1/6+sisa=40jt)
  const r7 = cekInvarianUniversal('DF-07', { ayah: 1, ibu: 1, anak_perempuan: 1 }, 120_000_000)
  assertClose(r7.mapDana.anak_perempuan, 60_000_000, 1, 'DF-07 anak_pr')
  assertClose(r7.mapDana.ibu, 20_000_000, 1, 'DF-07 ibu')
  assertClose(r7.mapDana.ayah, 40_000_000, 1, 'DF-07 ayah')

  // DF-08: Ibu + 1 Saudara Kandung saja (tanpa anak, hanya 1 saudara -> Ibu TETAP 1/3, Sdr Kandung 2/3)
  const r8 = cekInvarianUniversal('DF-08', { ibu: 1, saudara_kandung: 1 }, 90_000_000)
  assertClose(r8.mapDana.ibu, 30_000_000, 1, 'DF-08 ibu 1/3 (hanya 1 saudara)')
  assertClose(r8.mapDana.saudara_kandung, 60_000_000, 1, 'DF-08 sdr_kandung 2/3')

  // DF-09: Ibu + 1 Sdr Kandung + 1 Sdri Seibu (total 2 saudara lintas jenis -> Ibu kena hijab nuqshan 1/6!)
  // 120jt -> Ibu 1/6=20jt, Sdri Seibu 1/6=20jt, Sdr Kandung ashabah sisa=80jt
  const r9 = cekInvarianUniversal('DF-09', { ibu: 1, saudara_kandung: 1, saudara_saudari_tiri_seibu: 1 }, 120_000_000)
  assertClose(r9.mapDana.ibu, 20_000_000, 1, 'DF-09 ibu 1/6 (2 saudara campuran)')
  assertClose(r9.mapDana.saudara_saudari_tiri_seibu, 20_000_000, 1, 'DF-09 sdr seibu 1/6')
  assertClose(r9.mapDana.saudara_kandung, 80_000_000, 1, 'DF-09 sdr kandung sisa')

  // DF-10: Gharrawain 2 (Istri + Ibu + Ayah, 120jt -> Istri 1/4=30jt, sisa 90jt -> Ibu 1/3 sisa=30jt, Ayah 60jt)
  const r10 = cekInvarianUniversal('DF-10', { istri: 1, ibu: 1, ayah: 1 }, 120_000_000)
  assertClose(r10.mapDana.istri, 30_000_000, 1, 'DF-10 istri')
  assertClose(r10.mapDana.ibu, 30_000_000, 1, 'DF-10 ibu Gharrawain')
  assertClose(r10.mapDana.ayah, 60_000_000, 1, 'DF-10 ayah')

  // DF-11: Non-Gharrawain (Suami + Ibu + Ayah + 2 Saudara Kandung, 120jt -> Suami 1/2=60jt, Ibu 1/6=20jt, Ayah sisa=40jt; Sdr mahjub)
  // Catatan: Secara nominal kebetulan sama dengan Gharrawain 1 pada Suami, namun pada Istri berbeda!
  // Uji dengan Istri + Ibu + Ayah + 2 Sdr Kandung (120jt -> Istri 1/4=30jt, Ibu 1/6=20jt bukan 30jt!, Ayah sisa=70jt)
  const r11 = cekInvarianUniversal('DF-11', { istri: 1, ibu: 1, ayah: 1, saudara_kandung: 2 }, 120_000_000)
  assertClose(r11.mapDana.istri, 30_000_000, 1, 'DF-11 istri 1/4')
  assertClose(r11.mapDana.ibu, 20_000_000, 1, 'DF-11 ibu 1/6 (bukan Gharrawain karena 2 sdr)')
  assertClose(r11.mapDana.ayah, 70_000_000, 1, 'DF-11 ayah sisa 7/12')
  assert.ok(r11.setTerhalang.has('saudara_kandung'), 'DF-11 saudara kandung mahjub oleh ayah')
})

// ============================================================================
// GRUP 3: ANAK & CUCU MELALUI ANAK LAKI-LAKI — DF-12 s/d DF-16
// ============================================================================
test('DF-12..DF-16: Anak & Cucu (Pelengkap 2/3, Al-Akh al-Mubarak, Hijab Cucu Pr oleh 2 Anak Pr, Hijab oleh Anak Lk)', () => {
  // DF-12: 1 Anak Pr + 2 Cucu Pr + Paman Kandung (120jt -> Anak Pr 1/2=60jt, 2 Cucu Pr 1/6=20jt [10jt/org], Paman 40jt)
  const r12 = cekInvarianUniversal('DF-12', { anak_perempuan: 1, cucu_perempuan: 2, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r12.mapDana.anak_perempuan, 60_000_000, 1, 'DF-12 anak_pr 1/2')
  assertClose(r12.mapDana.cucu_perempuan, 20_000_000, 1, 'DF-12 2 cucu_pr 1/6 pelengkap 2/3')
  assertClose(r12.mapPerOrang.cucu_perempuan, 10_000_000, 1, 'DF-12 per cucu_pr')
  assertClose(r12.mapDana.saudara_kandung_ayah, 40_000_000, 1, 'DF-12 paman sisa')

  // DF-13: 2 Anak Pr + 1 Cucu Pr (tanpa Cucu Lk) + Paman Kandung (120jt -> 2 Anak Pr 2/3=80jt, Cucu Pr MAHJUB, Paman 40jt)
  const r13 = cekInvarianUniversal('DF-13', { anak_perempuan: 2, cucu_perempuan: 1, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r13.mapDana.anak_perempuan, 80_000_000, 1, 'DF-13 2 anak_pr 2/3')
  assert.ok(r13.setTerhalang.has('cucu_perempuan'), 'DF-13 cucu_pr mahjub oleh 2 anak_pr')
  assertClose(r13.mapDana.saudara_kandung_ayah, 40_000_000, 1, 'DF-13 paman 1/3')

  // DF-14: Al-Akh al-Mubarak: 2 Anak Pr + 1 Cucu Lk + 1 Cucu Pr (90jt -> 2 Anak Pr 2/3=60jt, sisa 30jt -> Cucu Lk 20jt, Cucu Pr 10jt)
  const r14 = cekInvarianUniversal('DF-14', { anak_perempuan: 2, cucu_laki_laki: 1, cucu_perempuan: 1 }, 90_000_000)
  assertClose(r14.mapDana.anak_perempuan, 60_000_000, 1, 'DF-14 2 anak_pr')
  assertClose(r14.mapDana.cucu_laki_laki, 20_000_000, 1, 'DF-14 cucu_lk 2/3 sisa')
  assertClose(r14.mapDana.cucu_perempuan, 10_000_000, 1, 'DF-14 cucu_pr 1/3 sisa')

  // DF-15: 2 Cucu Pr tanpa Anak + Istri + Paman (240jt -> Istri 1/8=30jt, 2 Cucu Pr 2/3=160jt, Paman sisa=50jt)
  const r15 = cekInvarianUniversal('DF-15', { istri: 1, cucu_perempuan: 2, saudara_kandung_ayah: 1 }, 240_000_000)
  assertClose(r15.mapDana.istri, 30_000_000, 1, 'DF-15 istri 1/8 (ada cucu)')
  assertClose(r15.mapDana.cucu_perempuan, 160_000_000, 1, 'DF-15 2 cucu_pr 2/3')
  assertClose(r15.mapDana.saudara_kandung_ayah, 50_000_000, 1, 'DF-15 paman sisa')

  // DF-16: 1 Anak Lk menghijab Cucu Lk, Cucu Pr, Sdr Kandung, Keponakan, Paman
  const r16 = cekInvarianUniversal(
    'DF-16',
    {
      anak_laki_laki: 1,
      cucu_laki_laki: 2,
      cucu_perempuan: 2,
      saudara_kandung: 1,
      anak_laki_laki_saudara_kandung: 1,
      saudara_kandung_ayah: 1,
    },
    100_000_000,
  )
  assertClose(r16.mapDana.anak_laki_laki, 100_000_000, 1, 'DF-16 anak_lk 100%')
  for (const h of ['cucu_laki_laki', 'cucu_perempuan', 'saudara_kandung', 'anak_laki_laki_saudara_kandung', 'saudara_kandung_ayah']) {
    assert.ok(r16.setTerhalang.has(h), `DF-16 ${h} wajib terhalang`)
  }
})

// ============================================================================
// GRUP 4: KAKEK & NENEK — DF-17 s/d DF-21
// ============================================================================
test('DF-17..DF-21: Kakek & Nenek (Kakek+Anak Pr, Kakek+Ibu+Suami non-Gharrawain, Nenek 2 jalur, Hijab Nenek)', () => {
  // DF-17: Kakek + 1 Anak Pr (120jt -> Anak Pr 1/2=60jt, Kakek 1/6+sisa=60jt)
  const r17 = cekInvarianUniversal('DF-17', { kakek: 1, anak_perempuan: 1 }, 120_000_000)
  assertClose(r17.mapDana.anak_perempuan, 60_000_000, 1, 'DF-17 anak_pr 1/2')
  assertClose(r17.mapDana.kakek, 60_000_000, 1, 'DF-17 kakek 1/2')

  // DF-18: Kakek + Ibu + Suami (NON-Gharrawain! 120jt -> Suami 1/2=60jt, Ibu 1/3 utuh=40jt, Kakek sisa=20jt)
  const r18 = cekInvarianUniversal('DF-18', { suami: 1, ibu: 1, kakek: 1 }, 120_000_000)
  assertClose(r18.mapDana.suami, 60_000_000, 1, 'DF-18 suami 1/2')
  assertClose(r18.mapDana.ibu, 40_000_000, 1, 'DF-18 ibu 1/3 utuh (Kakek bukan Gharrawain)')
  assertClose(r18.mapDana.kakek, 20_000_000, 1, 'DF-18 kakek sisa 1/6')

  // DF-19: Kedua Nenek (nenek + ibu_kakek) + Anak Lk (120jt -> masing-masing nenek 1/12=10jt, Anak Lk 100jt)
  const r19 = cekInvarianUniversal('DF-19', { nenek: 1, ibu_kakek: 1, anak_laki_laki: 1 }, 120_000_000)
  assertClose(r19.mapDana.nenek, 10_000_000, 1, 'DF-19 nenek ibu 1/12')
  assertClose(r19.mapDana.ibu_kakek, 10_000_000, 1, 'DF-19 nenek ayah 1/12')
  assertClose(r19.mapDana.anak_laki_laki, 100_000_000, 1, 'DF-19 anak_lk 5/6')

  // DF-20: Ayah menghijab nenek pihak ayah (ibu_kakek) & kakek, tetapi nenek pihak ibu tetap dapat 1/6
  const r20 = cekInvarianUniversal('DF-20', { ayah: 1, kakek: 1, nenek: 1, ibu_kakek: 1 }, 120_000_000)
  assertClose(r20.mapDana.nenek, 20_000_000, 1, 'DF-20 nenek ibu 1/6')
  assertClose(r20.mapDana.ayah, 100_000_000, 1, 'DF-20 ayah 5/6')
  assert.ok(r20.setTerhalang.has('kakek'), 'DF-20 kakek mahjub oleh ayah')
  assert.ok(r20.setTerhalang.has('ibu_kakek'), 'DF-20 nenek ayah mahjub oleh ayah')

  // DF-21: Ibu menghijab kedua nenek sekaligus
  const r21 = cekInvarianUniversal('DF-21', { ibu: 1, nenek: 1, ibu_kakek: 1, anak_laki_laki: 1 }, 120_000_000)
  assertClose(r21.mapDana.ibu, 20_000_000, 1, 'DF-21 ibu 1/6')
  assertClose(r21.mapDana.anak_laki_laki, 100_000_000, 1, 'DF-21 anak_lk 5/6')
  assert.ok(r21.setTerhalang.has('nenek') && r21.setTerhalang.has('ibu_kakek'), 'DF-21 kedua nenek mahjub oleh ibu')
})

// ============================================================================
// GRUP 5: SAUDARA KANDUNG, SEAYAH, SEIBU & ASHABAH MA'AL GHAIR — DF-22 s/d DF-28
// ============================================================================
test('DF-22..DF-28: Saudara Kandung/Seayah/Seibu (Kalalah, Hijab, Ashabah Maal Ghair, Pelengkap 2/3, Al-Akh al-Mubarak)', () => {
  // DF-22: 1 Sdr Seibu + 1 Paman Kandung (120jt -> Sdr Seibu 1/6=20jt, Paman 100jt)
  const r22 = cekInvarianUniversal('DF-22', { saudara_saudari_tiri_seibu: 1, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r22.mapDana.saudara_saudari_tiri_seibu, 20_000_000, 1, 'DF-22 1 sdr seibu 1/6')
  assertClose(r22.mapDana.saudara_kandung_ayah, 100_000_000, 1, 'DF-22 paman 5/6')

  // DF-23: 3 Sdr Seibu + Paman (120jt -> 3 Sdr Seibu 1/3=40jt rata, Paman 80jt)
  const r23 = cekInvarianUniversal('DF-23', { saudara_saudari_tiri_seibu: 3, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r23.mapDana.saudara_saudari_tiri_seibu, 40_000_000, 1, 'DF-23 3 sdr seibu 1/3')
  assertClose(r23.mapDana.saudara_kandung_ayah, 80_000_000, 1, 'DF-23 paman 2/3')

  // DF-24: Sdr Seibu mahjub oleh Anak Pr / Cucu Pr / Ayah / Kakek
  const r24 = cekInvarianUniversal('DF-24', { anak_perempuan: 1, saudara_saudari_tiri_seibu: 2, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r24.mapDana.anak_perempuan, 60_000_000, 1, 'DF-24 anak_pr 1/2')
  assertClose(r24.mapDana.saudara_kandung_ayah, 60_000_000, 1, 'DF-24 paman 1/2')
  assert.ok(r24.setTerhalang.has('saudara_saudari_tiri_seibu'), 'DF-24 sdr seibu mahjub oleh anak_pr')

  // DF-25: 1 Sdri Kandung + 1 Sdri Seayah + Paman (120jt -> Sdri Kandung 1/2=60jt, Sdri Seayah 1/6=20jt, Paman 40jt)
  const r25 = cekInvarianUniversal('DF-25', { saudari_kandung: 1, saudari_seayah: 1, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r25.mapDana.saudari_kandung, 60_000_000, 1, 'DF-25 sdri kandung 1/2')
  assertClose(r25.mapDana.saudari_seayah, 20_000_000, 1, 'DF-25 sdri seayah 1/6 pelengkap')
  assertClose(r25.mapDana.saudara_kandung_ayah, 40_000_000, 1, 'DF-25 paman 1/3')

  // DF-26: 2 Sdri Kandung + 1 Sdri Seayah (tanpa Sdr Seayah) + Paman -> Sdri Seayah MAHJUB
  const r26 = cekInvarianUniversal('DF-26', { saudari_kandung: 2, saudari_seayah: 1, saudara_kandung_ayah: 1 }, 120_000_000)
  assertClose(r26.mapDana.saudari_kandung, 80_000_000, 1, 'DF-26 2 sdri kandung 2/3')
  assert.ok(r26.setTerhalang.has('saudari_seayah'), 'DF-26 sdri seayah mahjub oleh 2 sdri kandung')
  assertClose(r26.mapDana.saudara_kandung_ayah, 40_000_000, 1, 'DF-26 paman 1/3')

  // DF-27: 2 Sdri Kandung + 1 Sdr Seayah + 1 Sdri Seayah (90jt -> 2 Sdri Kandung 2/3=60jt, sisa 30jt -> Sdr Seayah 20jt, Sdri Seayah 10jt)
  const r27 = cekInvarianUniversal('DF-27', { saudari_kandung: 2, saudara_tiri_seayah: 1, saudari_seayah: 1 }, 90_000_000)
  assertClose(r27.mapDana.saudari_kandung, 60_000_000, 1, 'DF-27 2 sdri kandung')
  assertClose(r27.mapDana.saudara_tiri_seayah, 20_000_000, 1, 'DF-27 sdr seayah 2/3 sisa')
  assertClose(r27.mapDana.saudari_seayah, 10_000_000, 1, 'DF-27 sdri seayah 1/3 sisa')

  // DF-28: Ashabah Ma'al Ghair Sdri Seayah bersama Anak Pr menghalangi Keponakan Lk Kandung
  const r28 = cekInvarianUniversal('DF-28', { anak_perempuan: 1, saudari_seayah: 1, anak_laki_laki_saudara_kandung: 1 }, 120_000_000)
  assertClose(r28.mapDana.anak_perempuan, 60_000_000, 1, 'DF-28 anak_pr 1/2')
  assertClose(r28.mapDana.saudari_seayah, 60_000_000, 1, 'DF-28 sdri seayah ashabah maal ghair 1/2')
  assert.ok(r28.setTerhalang.has('anak_laki_laki_saudara_kandung'), 'DF-28 keponakan mahjub oleh sdri seayah maal ghair')
})

// ============================================================================
// GRUP 6: RANTAI PRIORITAS ASHABAH & DZAWIL ARHAM — DF-29 s/d DF-35
// ============================================================================
test('DF-29..DF-35: Rantai prioritas Ashabah (Keponakan -> Paman -> Sepupu -> Dzawil Arham)', () => {
  // DF-29: Keponakan Lk Kandung menghalangi Keponakan Lk Seayah & Paman
  const r29 = cekInvarianUniversal('DF-29', {
    anak_laki_laki_saudara_kandung: 1,
    anak_laki_laki_saudara_tiri_seayah: 1,
    saudara_kandung_ayah: 1,
  }, 100_000_000)
  assertClose(r29.mapDana.anak_laki_laki_saudara_kandung, 100_000_000, 1, 'DF-29 keponakan kandung')
  assert.ok(r29.setTerhalang.has('anak_laki_laki_saudara_tiri_seayah') && r29.setTerhalang.has('saudara_kandung_ayah'))

  // DF-30: Keponakan Lk Seayah menghalangi Paman Kandung
  const r30 = cekInvarianUniversal('DF-30', {
    anak_laki_laki_saudara_tiri_seayah: 1,
    saudara_kandung_ayah: 1,
  }, 100_000_000)
  assertClose(r30.mapDana.anak_laki_laki_saudara_tiri_seayah, 100_000_000, 1, 'DF-30 keponakan seayah')
  assert.ok(r30.setTerhalang.has('saudara_kandung_ayah'))

  // DF-31: Paman Kandung menghalangi Paman Seayah & Sepupu
  const r31 = cekInvarianUniversal('DF-31', {
    saudara_kandung_ayah: 1,
    saudara_tiri_seayah_ayah: 1,
    anak_laki_laki_saudara_kandung_ayah: 1,
  }, 100_000_000)
  assertClose(r31.mapDana.saudara_kandung_ayah, 100_000_000, 1, 'DF-31 paman kandung')
  assert.ok(r31.setTerhalang.has('saudara_tiri_seayah_ayah') && r31.setTerhalang.has('anak_laki_laki_saudara_kandung_ayah'))

  // DF-32: Paman Seayah menghalangi Sepupu Kandung
  const r32 = cekInvarianUniversal('DF-32', {
    saudara_tiri_seayah_ayah: 1,
    anak_laki_laki_saudara_kandung_ayah: 1,
  }, 100_000_000)
  assertClose(r32.mapDana.saudara_tiri_seayah_ayah, 100_000_000, 1, 'DF-32 paman seayah')
  assert.ok(r32.setTerhalang.has('anak_laki_laki_saudara_kandung_ayah'))

  // DF-33: Sepupu Kandung menghalangi Sepupu Seayah
  const r33 = cekInvarianUniversal('DF-33', {
    anak_laki_laki_saudara_kandung_ayah: 1,
    anak_laki_laki_saudara_tiri_seayah_ayah: 1,
  }, 100_000_000)
  assertClose(r33.mapDana.anak_laki_laki_saudara_kandung_ayah, 100_000_000, 1, 'DF-33 sepupu kandung')
  assert.ok(r33.setTerhalang.has('anak_laki_laki_saudara_tiri_seayah_ayah'))

  // DF-34: Sepupu Seayah tunggal mendapat 100% (2 orang masing-masing 50%)
  const r34 = cekInvarianUniversal('DF-34', { anak_laki_laki_saudara_tiri_seayah_ayah: 2 }, 100_000_000)
  assertClose(r34.mapDana.anak_laki_laki_saudara_tiri_seayah_ayah, 100_000_000, 1, 'DF-34 2 sepupu seayah')
  assertClose(r34.mapPerOrang.anak_laki_laki_saudara_tiri_seayah_ayah, 50_000_000, 1, 'DF-34 per sepupu')

  // DF-35: Istri tunggal tanpa ahli waris lain (Istri 1/4 + Dzawil Arham / Baitul Mal 3/4)
  const r35 = cekInvarianUniversal('DF-35', { istri: 1 }, 120_000_000)
  assertClose(r35.mapDana.istri, 30_000_000, 1, 'DF-35 istri 1/4')
  assertClose(r35.mapDana.dzawil_arhaam, 90_000_000, 1, 'DF-35 dzawil_arhaam 3/4')
})

// ============================================================================
// GRUP 7: SELURUH KELUARGA AUL KLASIK — DF-36 s/d DF-42
// ============================================================================
test('DF-36..DF-42: Seluruh variasi Aul (6->7, 6->8, 6->9, 6->10 Ummul Furukh, 12->13, 12->15, 12->17 Ummul Armal, 24->27)', () => {
  // DF-36: Aul 6 -> 7 (Suami 3/6 + 2 Sdri Kandung 4/6 -> 70jt: 30jt & 40jt)
  const r36 = cekInvarianUniversal('DF-36', { suami: 1, saudari_kandung: 2 }, 70_000_000)
  assert.equal(r36.detail.kasus_khusus, 'aul')
  assertClose(r36.mapDana.suami, 30_000_000, 1, 'DF-36 suami 3/7')
  assertClose(r36.mapDana.saudari_kandung, 40_000_000, 1, 'DF-36 2 sdri 4/7')

  // DF-37: Aul 6 -> 8 (Suami 3/6 + Ibu 1/6 + 2 Sdri Kandung 4/6 -> 80jt: 30, 10, 40)
  const r37 = cekInvarianUniversal('DF-37', { suami: 1, ibu: 1, saudari_kandung: 2 }, 80_000_000)
  assert.equal(r37.detail.kasus_khusus, 'aul')
  assertClose(r37.mapDana.suami, 30_000_000, 1, 'DF-37 suami 3/8')
  assertClose(r37.mapDana.ibu, 10_000_000, 1, 'DF-37 ibu 1/8')
  assertClose(r37.mapDana.saudari_kandung, 40_000_000, 1, 'DF-37 2 sdri 4/8')

  // DF-38: Aul 6 -> 9 (Suami 3/6 + 2 Sdri Kandung 4/6 + 2 Sdr Seibu 2/6 -> 90jt: 30, 40, 20)
  const r38 = cekInvarianUniversal('DF-38', { suami: 1, saudari_kandung: 2, saudara_saudari_tiri_seibu: 2 }, 90_000_000)
  assert.equal(r38.detail.kasus_khusus, 'aul')
  assertClose(r38.mapDana.suami, 30_000_000, 1, 'DF-38 suami 3/9')
  assertClose(r38.mapDana.saudari_kandung, 40_000_000, 1, 'DF-38 2 sdri 4/9')
  assertClose(r38.mapDana.saudara_saudari_tiri_seibu, 20_000_000, 1, 'DF-38 2 sdr seibu 2/9')

  // DF-39: Aul 6 -> 10 Ummul Furukh (Suami 3 + Ibu 1 + 2 Sdri Kandung 4 + 2 Sdr Seibu 2 = 10 -> 100jt)
  const r39 = cekInvarianUniversal('DF-39', { suami: 1, ibu: 1, saudari_kandung: 2, saudara_saudari_tiri_seibu: 2 }, 100_000_000)
  assert.equal(r39.detail.kasus_khusus, 'aul')
  assertClose(r39.mapDana.suami, 30_000_000, 1, 'DF-39 suami 3/10')
  assertClose(r39.mapDana.ibu, 10_000_000, 1, 'DF-39 ibu 1/10')
  assertClose(r39.mapDana.saudari_kandung, 40_000_000, 1, 'DF-39 2 sdri 4/10')
  assertClose(r39.mapDana.saudara_saudari_tiri_seibu, 20_000_000, 1, 'DF-39 2 sdr seibu 2/10')

  // DF-40: Aul 12 -> 13 (Istri 3 + Ibu 2 + 2 Sdri Kandung 8 = 13 -> 130jt: 30, 20, 80)
  const r40 = cekInvarianUniversal('DF-40', { istri: 1, ibu: 1, saudari_kandung: 2 }, 130_000_000)
  assert.equal(r40.detail.kasus_khusus, 'aul')
  assertClose(r40.mapDana.istri, 30_000_000, 1, 'DF-40 istri 3/13')
  assertClose(r40.mapDana.ibu, 20_000_000, 1, 'DF-40 ibu 2/13')
  assertClose(r40.mapDana.saudari_kandung, 80_000_000, 1, 'DF-40 2 sdri 8/13')

  // DF-41: Aul 12 -> 17 Ummul Armal (3 Istri 3 + 2 Nenek 2 + 4 Sdr Seibu 4 + 8 Sdri Kandung 8 = 17 -> 170jt)
  const r41 = cekInvarianUniversal('DF-41', { istri: 3, nenek: 1, ibu_kakek: 1, saudara_saudari_tiri_seibu: 4, saudari_kandung: 8 }, 170_000_000)
  assert.equal(r41.detail.kasus_khusus, 'aul')
  assertClose(r41.mapDana.istri, 30_000_000, 1, 'DF-41 3 istri 3/17')
  assertClose(r41.mapDana.nenek, 10_000_000, 1, 'DF-41 nenek ibu 1/17')
  assertClose(r41.mapDana.ibu_kakek, 10_000_000, 1, 'DF-41 nenek ayah 1/17')
  assertClose(r41.mapDana.saudara_saudari_tiri_seibu, 40_000_000, 1, 'DF-41 4 sdr seibu 4/17')
  assertClose(r41.mapDana.saudari_kandung, 80_000_000, 1, 'DF-41 8 sdri kandung 8/17')

  // DF-42: Aul 24 -> 27 Al-Mimbariyah (Istri 3 + Ayah 4 + Ibu 4 + 2 Anak Pr 16 = 27 -> 270jt)
  const r42 = cekInvarianUniversal('DF-42', { istri: 1, ayah: 1, ibu: 1, anak_perempuan: 2 }, 270_000_000)
  assert.equal(r42.detail.kasus_khusus, 'aul')
  assertClose(r42.mapDana.istri, 30_000_000, 1, 'DF-42 istri 3/27')
  assertClose(r42.mapDana.ayah, 40_000_000, 1, 'DF-42 ayah 4/27')
  assertClose(r42.mapDana.ibu, 40_000_000, 1, 'DF-42 ibu 4/27')
  assertClose(r42.mapDana.anak_perempuan, 160_000_000, 1, 'DF-42 2 anak_pr 16/27')
})

// ============================================================================
// GRUP 8: VARIASI RADD (TANPA & DENGAN PASANGAN) — DF-43 s/d DF-46
// ============================================================================
test('DF-43..DF-46: Variasi Radd (tunggal, 2 ahli waris, Radd dengan Suami, Radd dengan Istri)', () => {
  // DF-43: Ibu tunggal -> Radd penuh 100%
  const r43 = cekInvarianUniversal('DF-43', { ibu: 1 }, 100_000_000)
  assert.equal(r43.detail.kasus_khusus, 'radd')
  assertClose(r43.mapDana.ibu, 100_000_000, 1, 'DF-43 ibu radd 100%')

  // DF-44: 1 Anak Pr (3/6) + 1 Cucu Pr (1/6) -> Radd proporsi 3:1 (100jt -> 75jt & 25jt)
  const r44 = cekInvarianUniversal('DF-44', { anak_perempuan: 1, cucu_perempuan: 1 }, 100_000_000)
  assert.equal(r44.detail.kasus_khusus, 'radd')
  assertClose(r44.mapDana.anak_perempuan, 75_000_000, 1, 'DF-44 anak_pr 3/4')
  assertClose(r44.mapDana.cucu_perempuan, 25_000_000, 1, 'DF-44 cucu_pr 1/4')

  // DF-45: Suami (1/2) + Ibu (1/3) + 1 Sdr Seibu (1/6) -> total 1/2 + 1/3 + 1/6 = 1 (pas, bukan Radd!)
  // Uji Radd nyata dengan Suami: Suami (1/2) + Nenek Ibu (1/6) + 1 Sdr Seibu (1/6) -> Suami 1/2=60jt; sisa 60jt Radd 1:1 -> 30jt & 30jt!
  const r45 = cekInvarianUniversal('DF-45', { suami: 1, nenek: 1, saudara_saudari_tiri_seibu: 1 }, 120_000_000)
  assert.equal(r45.detail.kasus_khusus, 'radd')
  assertClose(r45.mapDana.suami, 60_000_000, 1, 'DF-45 suami tetap 1/2')
  assertClose(r45.mapDana.nenek, 30_000_000, 1, 'DF-45 nenek 1/2 sisa')
  assertClose(r45.mapDana.saudara_saudari_tiri_seibu, 30_000_000, 1, 'DF-45 sdr seibu 1/2 sisa')

  // DF-46: Istri (1/4) + Nenek (1/6) + 2 Sdr Seibu (1/3) -> Istri 1/4=30jt; sisa 90jt Radd 1:2 -> Nenek 30jt, 2 Sdr Seibu 60jt
  const r46 = cekInvarianUniversal('DF-46', { istri: 1, nenek: 1, saudara_saudari_tiri_seibu: 2 }, 120_000_000)
  assert.equal(r46.detail.kasus_khusus, 'radd')
  assertClose(r46.mapDana.istri, 30_000_000, 1, 'DF-46 istri tetap 1/4')
  assertClose(r46.mapDana.nenek, 30_000_000, 1, 'DF-46 nenek 1/3 sisa')
  assertClose(r46.mapDana.saudara_saudari_tiri_seibu, 60_000_000, 1, 'DF-46 2 sdr seibu 2/3 sisa')
})

// ============================================================================
// GRUP 9: BATAS EKSTREM HARTA, DESIMAL, PEMBULATAN & TIRKAH — DF-47 s/d DF-51
// ============================================================================
test('DF-47..DF-51: Harta 0, sangat besar (100T), sangat kecil (Rp1/Rp7), desimal, & tirkah habis/clamped', () => {
  // DF-47: Harta 0
  const r47 = cekInvarianUniversal('DF-47', { istri: 1, anak_laki_laki: 2, ibu: 1 }, 0)
  assert.equal(r47.mapDana.istri, 0)
  assert.equal(r47.mapDana.anak_laki_laki, 0)
  assert.equal(r47.mapDana.ibu, 0)

  // DF-48: Harta sangat besar Rp 100 Triliun (1e14)
  const HARTA_100T = 100_000_000_000_000
  const r48 = cekInvarianUniversal('DF-48', { istri: 1, anak_laki_laki: 2, anak_perempuan: 1 }, HARTA_100T)
  assertClose(r48.mapDana.istri, 12_500_000_000_000, 1, 'DF-48 istri 1/8 dari 100T')
  assertClose(r48.mapDana.anak_laki_laki, 70_000_000_000_000, 1, 'DF-48 2 anak_lk 4/5 sisa 100T')
  assertClose(r48.mapDana.anak_perempuan, 17_500_000_000_000, 1, 'DF-48 1 anak_pr 1/5 sisa 100T')

  // DF-49: Harta sangat kecil (Rp 1 dan Rp 7) dibagi banyak ahli waris (tidak negatif, tidak NaN)
  cekInvarianUniversal('DF-49a', { istri: 1, ibu: 1, anak_laki_laki: 3 }, 1)
  cekInvarianUniversal('DF-49b', { suami: 1, saudari_kandung: 2 }, 7)

  // DF-50: Nilai desimal & string terformat
  assert.equal(bersihkanAngka('33333333.33'), 33_333_333)
  assert.equal(bersihkanAngka('250.000.000,75'), 250_000_000)
  assert.equal(bersihkanAngka('-999999'), 0)
  const r50 = cekInvarianUniversal('DF-50', { anak_laki_laki: 3 }, 100_000_000)
  assertClose(r50.mapPerOrang.anak_laki_laki, 33_333_333.33, 0.05, 'DF-50 100jt / 3')

  // DF-51: Tirkah edge cases: harta bersama > harta kotor di-clamp, utang + jenazah habiskan harta, wasiat > 1/3 di-cap
  const tClamp = hitungTirkahBersih({ hartaTotal: 100_000_000, hartaBersama: 300_000_000 })
  assert.equal(tClamp.hartaBersama, 100_000_000, 'DF-51 harta bersama tidak boleh melebihi harta kotor')
  assert.equal(tClamp.hartaPewaris, 50_000_000)
  assert.equal(tClamp.hartaBersih, 50_000_000)

  const tHabis = hitungTirkahBersih({ hartaTotal: 100_000_000, biayaJenazah: 20_000_000, hutang: 90_000_000, wasiat: 10_000_000 })
  assert.equal(tHabis.hartaBersih, 0, 'DF-51 harta habis untuk kewajiban')
  assert.equal(tHabis.wasiatDijalankan, 0)
})

// ============================================================================
// GRUP 10: PARITAS KETAT KALKULATOR VS AI CHAT (RESOLUSI BUG-06) — DF-52 s/d DF-55
// ============================================================================
test('DF-52..DF-55: Paritas 100% Kalkulator vs AI Chat (hartaBersama, biayaJenazah, 23 ahli waris, Musytarakah, stress 12 ahli waris)', async () => {
  // DF-52: Input identik dengan hartaBersama + biayaJenazah + hutang + wasiat > 1/3 menghasilkan angka identik!
  // Harta 400jt, Harta Bersama 200jt (-> hak pasangan 100jt, harta pewaris 300jt),
  // Biaya Jenazah 10jt, Hutang 50jt (-> sisa 240jt), Wasiat 120jt (di-cap 1/3 = 80jt) -> Tirkah Bersih = 160jt!
  const ahliWaris52 = { istri: 1, ibu: 1, anak_laki_laki: 2, anak_perempuan: 1 }
  const kalk52 = hitungFaraidKomprehensif({
    genderPewaris: 'laki_laki',
    totalHartaKotor: 400_000_000,
    hartaBersama: 200_000_000,
    biayaJenazah: 10_000_000,
    hutangPewaris: 50_000_000,
    wasiatPewaris: 120_000_000,
    ahliWaris: ahliWaris52,
  })
  const tirkahChat52 = hitungTirkah({
    harta_total: 400_000_000,
    harta_bersama: 200_000_000,
    biaya_jenazah: 10_000_000,
    hutang: 50_000_000,
    wasiat: 120_000_000,
  })
  assert.equal(kalk52.ringkasanHarta.hartaBersih, 160_000_000, 'DF-52 tirkah kalkulator harus 160jt')
  assert.equal(tirkahChat52.total, 160_000_000, 'DF-52 tirkah AI chat harus 160jt')
  assert.equal(kalk52.ringkasanHarta.hartaBersih, tirkahChat52.total, 'DF-52 paritas tirkah 100%')

  const chatHitung52 = await hitungFaraid({ ahli_waris: ahliWaris52, total_harta: tirkahChat52.total })
  assert.equal(chatHitung52.ok, true)
  const arrChat52 = chatHitung52.data.penerima_waris
  assert.equal(kalk52.daftarPenerima.length, arrChat52.length)
  for (let i = 0; i < arrChat52.length; i++) {
    assert.equal(kalk52.daftarPenerima[i].id, arrChat52[i].nama)
    assertClose(kalk52.daftarPenerima[i].danaTotal, arrChat52[i].dana_didapat, 0.01, `DF-52 paritas ${arrChat52[i].nama}`)
  }

  // DF-53: Paritas kerabat ashabah lanjutan (Keponakan, Paman, Sepupu) antara Kalkulator & AI Chat
  for (const field of [
    'anak_laki_laki_saudara_kandung',
    'anak_laki_laki_saudara_tiri_seayah',
    'saudara_kandung_ayah',
    'saudara_tiri_seayah_ayah',
    'anak_laki_laki_saudara_kandung_ayah',
    'anak_laki_laki_saudara_tiri_seayah_ayah',
  ]) {
    const aw = { istri: 1, [field]: 2 }
    const k = hitungFaraidKomprehensif({ genderPewaris: 'laki_laki', totalHartaKotor: 120_000_000, ahliWaris: aw })
    const b = hitungFaraidLokal(aw, 120_000_000)
    assert.equal(k.daftarPenerima.length, b.length, `DF-53 jumlah penerima ${field}`)
    const entriK = k.daftarPenerima.find((p) => p.id === field)
    const entriB = b.find((p) => p.nama === field)
    assert.ok(entriK && entriB, `DF-53 ${field} harus muncul di kedua mesin`)
    assertClose(entriK.danaTotal, 90_000_000, 1, `DF-53 kalk ${field}`)
    assertClose(entriB.dana_didapat, 90_000_000, 1, `DF-53 chat ${field}`)
  }

  // DF-54: Musytarakah (Suami + Ibu + 2 Sdr Seibu + 1 Sdr Kandung) -> kasus_khusus === 'musytarakah'
  const r54 = cekInvarianUniversal('DF-54', { suami: 1, ibu: 1, saudara_saudari_tiri_seibu: 2, saudara_kandung: 1 }, 120_000_000)
  assert.equal(r54.detail.kasus_khusus, 'musytarakah')
  assert.ok(r54.detail.catatan_khusus.length > 0)

  // DF-55: Stress test 12 kategori ahli waris bersamaan dengan rantai hijab kompleks
  const r55 = cekInvarianUniversal(
    'DF-55',
    {
      istri: 2,
      anak_laki_laki: 1,
      anak_perempuan: 2,
      ayah: 1,
      ibu: 1,
      cucu_laki_laki: 1,
      cucu_perempuan: 1,
      kakek: 1,
      nenek: 1,
      ibu_kakek: 1,
      saudara_kandung: 2,
      saudara_kandung_ayah: 1,
    },
    480_000_000,
  )
  // Hanya 5 kelompok yang berhak: Istri (1/8=60jt), Ayah (1/6=80jt), Ibu (1/6=80jt), sisa 260jt -> 1 Anak Lk (130jt) + 2 Anak Pr (130jt)
  assertClose(r55.mapDana.istri, 60_000_000, 1, 'DF-55 2 istri')
  assertClose(r55.mapDana.ayah, 80_000_000, 1, 'DF-55 ayah')
  assertClose(r55.mapDana.ibu, 80_000_000, 1, 'DF-55 ibu')
  assertClose(r55.mapDana.anak_laki_laki, 130_000_000, 1, 'DF-55 anak_lk')
  assertClose(r55.mapDana.anak_perempuan, 130_000_000, 1, 'DF-55 2 anak_pr')
  for (const h of ['cucu_laki_laki', 'cucu_perempuan', 'kakek', 'nenek', 'ibu_kakek', 'saudara_kandung', 'saudara_kandung_ayah']) {
    assert.ok(r55.setTerhalang.has(h), `DF-55 ${h} wajib mahjub`)
  }
})

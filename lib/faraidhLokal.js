// ============================================================================
// MESIN HITUNG FARAID DETERMINISTIK TERPADU — WARISMU (SINGLE SOURCE OF TRUTH)
// ----------------------------------------------------------------------------
// Dipakai bersama oleh:
//   - Backend Serverless (/api/chat -> api/lib/faraidh.js -> api/lib/faraidhLokal.js)
//   - Frontend Kalkulator (/kalkulator -> src/lib/faraidhCalculator.js)
//
// KREDIT / ATRIBUSI:
// Struktur payload 23 ahli waris & model keluaran PenerimaWaris diadaptasi dari
// proyek open source Faraidh-API oleh alamrumambi
// (https://github.com/alamrumambi/Faraidh-API), kemudian diselaraskan dan
// diperbaiki terhadap kaidah QS. An-Nisa: 11, 12, 176, KHI Buku II Pasal 171-193,
// dan rujukan Fikih Faraidh (Dr. Khairuddin, M.Ag) untuk menyatukan perilaku
// frontend dan backend (lihat docs/maintenance/FARAID_ENGINE_ALIGNMENT.md).
//
// Catatan Fikih:
// - Kasus Kakek + Saudara mengikuti pendapat Hanafi / Abu Bakar (Kakek menghalangi
//   saudara) untuk determinisme konsisten.
// - Kasus khusus seperti Musytarakah, Munasakhat, dan Khuntsa/Janin diberi catatan
//   edukatif untuk validasi ulama / ahli faraid / Pengadilan Agama.
// ============================================================================

class PenerimaWaris {
  constructor(nama, bagianHukumWaris, jumlahOrang) {
    this.nama = nama
    this.bagian_hukum_waris = bagianHukumWaris
    this.jumlah_orang = jumlahOrang
    this.bagian_terhitung = ''
    this.dana_didapat = 0
    this.dana_per_orang = 0
  }

  updateFunds(nilai) {
    const bersih = Number.isFinite(nilai) ? Math.max(0, nilai) : 0
    const orang = Math.max(1, Number(this.jumlah_orang) || 1)
    this.dana_didapat = Number(bersih.toFixed(2))
    this.dana_per_orang = Number((bersih / orang).toFixed(2))
  }

  updateCountPart(nilai) {
    this.bagian_terhitung = nilai
  }
}

function fpb(a, b) {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y !== 0) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

function kpkDua(a, b) {
  if (!a || !b) return Math.max(a || 0, b || 0) || 1
  return Math.abs(a * b) / fpb(a, b)
}

function kpkDaftar(daftarPenyebut) {
  if (!daftarPenyebut.length) return 1
  return daftarPenyebut.reduce((acc, val) => kpkDua(acc, val), 1)
}

function sederhanakanPecahan(pembilang, penyebut) {
  const p = Math.round(pembilang)
  const q = Math.round(penyebut)
  if (!q) return `${p}/1`
  const g = fpb(p, q)
  return `${p / g}/${q / g}`
}

function bilanganCacah(nilai, maks = 100) {
  const n = Math.floor(Number(nilai) || 0)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(n, maks)
}

function normalisasiDataAhliWaris(raw = {}) {
  return {
    anak_laki_laki: bilanganCacah(raw.anak_laki_laki),
    cucu_laki_laki: bilanganCacah(raw.cucu_laki_laki),
    anak_perempuan: bilanganCacah(raw.anak_perempuan),
    cucu_perempuan: bilanganCacah(raw.cucu_perempuan),
    ayah: bilanganCacah(raw.ayah, 1),
    kakek: bilanganCacah(raw.kakek, 1),
    saudara_saudari_tiri_seibu: bilanganCacah(raw.saudara_saudari_tiri_seibu),
    saudara_kandung: bilanganCacah(raw.saudara_kandung),
    saudara_tiri_seayah: bilanganCacah(raw.saudara_tiri_seayah),
    anak_laki_laki_saudara_kandung: bilanganCacah(raw.anak_laki_laki_saudara_kandung),
    anak_laki_laki_saudara_tiri_seayah: bilanganCacah(raw.anak_laki_laki_saudara_tiri_seayah),
    saudara_kandung_ayah: bilanganCacah(raw.saudara_kandung_ayah),
    saudara_tiri_seayah_ayah: bilanganCacah(raw.saudara_tiri_seayah_ayah),
    anak_laki_laki_saudara_kandung_ayah: bilanganCacah(raw.anak_laki_laki_saudara_kandung_ayah),
    anak_laki_laki_saudara_tiri_seayah_ayah: bilanganCacah(raw.anak_laki_laki_saudara_tiri_seayah_ayah),
    saudari_kandung: bilanganCacah(raw.saudari_kandung),
    saudari_seayah: bilanganCacah(raw.saudari_seayah),
    ibu: bilanganCacah(raw.ibu, 1),
    nenek: bilanganCacah(raw.nenek, 1),
    ibu_kakek: bilanganCacah(raw.ibu_kakek, 1),
    suami: bilanganCacah(raw.suami, 1),
    istri: bilanganCacah(raw.istri, 4),
    pria_wanita_yang_memerdekakan_budak: bilanganCacah(raw.pria_wanita_yang_memerdekakan_budak),
  }
}

const KANDIDAT_ASHABAH_JAUH = [
  'anak_laki_laki_saudara_kandung',
  'anak_laki_laki_saudara_tiri_seayah',
  'saudara_kandung_ayah',
  'saudara_tiri_seayah_ayah',
  'anak_laki_laki_saudara_kandung_ayah',
  'anak_laki_laki_saudara_tiri_seayah_ayah',
  'pria_wanita_yang_memerdekakan_budak',
]

function deteksiTerhalang(d, penerimaAktif, infoTambahan = {}) {
  const dapat = new Set(penerimaAktif.map((p) => p.nama))
  const terhalang = []

  const catatJikaTerhalang = (nama, alasan) => {
    if (d[nama] > 0 && !dapat.has(nama)) {
      terhalang.push({ nama, jumlah_orang: d[nama], alasan })
    }
  }

  catatJikaTerhalang('cucu_laki_laki', 'Terhalang (mahjub) oleh anak laki-laki kandung.')
  catatJikaTerhalang(
    'cucu_perempuan',
    d.anak_laki_laki > 0
      ? 'Terhalang (mahjub) oleh anak laki-laki kandung.'
      : 'Terhalang karena dua anak perempuan atau lebih telah mengambil jatah penuh 2/3 dan tidak ada cucu laki-laki.',
  )
  catatJikaTerhalang('kakek', 'Terhalang (mahjub) oleh ayah kandung.')
  catatJikaTerhalang('nenek', 'Terhalang (mahjub) oleh ibu kandung.')
  catatJikaTerhalang(
    'ibu_kakek',
    d.ibu > 0 ? 'Terhalang (mahjub) oleh ibu kandung.' : 'Terhalang (mahjub) oleh ayah kandung.',
  )

  const penghalangSaudaraSeibu =
    d.anak_laki_laki || d.anak_perempuan || d.cucu_laki_laki || d.cucu_perempuan
      ? 'Terhalang (mahjub) oleh keturunan pewaris (anak/cucu).'
      : d.ayah > 0
        ? 'Terhalang (mahjub) oleh ayah kandung.'
        : 'Terhalang (mahjub) oleh kakek dari pihak ayah.'
  catatJikaTerhalang('saudara_saudari_tiri_seibu', penghalangSaudaraSeibu)

  const penghalangSdrKandung =
    d.anak_laki_laki > 0
      ? 'Terhalang (mahjub) oleh anak laki-laki kandung.'
      : d.cucu_laki_laki > 0
        ? 'Terhalang (mahjub) oleh cucu laki-laki.'
        : d.ayah > 0
          ? 'Terhalang (mahjub) oleh ayah kandung.'
          : d.kakek > 0
            ? 'Terhalang (mahjub) oleh kakek (kaidah deterministik Hanafi/Abu Bakar; kasus kakek bersama saudara disarankan ditinjau ahli faraid).'
            : infoTambahan.musytarakah
              ? 'Tidak memperoleh sisa karena harta telah habis oleh Ashabul Furudh (kasus khusus Musytarakah — konsultasikan ke ahli faraid/PA).'
              : 'Tidak memperoleh sisa karena harta telah habis dibagi kepada Ashabul Furudh.'
  catatJikaTerhalang('saudara_kandung', penghalangSdrKandung)
  catatJikaTerhalang('saudari_kandung', penghalangSdrKandung)

  const penghalangSdrSeayah =
    d.anak_laki_laki > 0 || d.cucu_laki_laki > 0 || d.ayah > 0 || d.kakek > 0
      ? penghalangSdrKandung
      : d.saudara_kandung > 0
        ? 'Terhalang (mahjub) oleh saudara laki-laki kandung.'
        : infoTambahan.saudariKandungMaalGhair
          ? 'Terhalang (mahjub) oleh saudari kandung yang menjadi Ashabah Ma’al Ghair.'
          : d.saudari_kandung >= 2 && d.saudara_tiri_seayah === 0
            ? 'Terhalang karena dua saudari kandung atau lebih telah mengambil jatah 2/3 dan tidak ada saudara laki-laki seayah.'
            : 'Tidak memperoleh sisa karena harta telah habis dibagi kepada Ashabul Furudh.'
  catatJikaTerhalang('saudara_tiri_seayah', penghalangSdrSeayah)
  catatJikaTerhalang('saudari_seayah', penghalangSdrSeayah)

  for (const nama of KANDIDAT_ASHABAH_JAUH) {
    catatJikaTerhalang(nama, 'Terhalang (mahjub) oleh ahli waris Ashabah yang lebih dekat derajat nasabnya atau sisa harta telah habis.')
  }

  return terhalang
}

class SolverFaraidTerpadu {
  constructor(rawData, totalHarta) {
    this.data = normalisasiDataAhliWaris(rawData)
    this.dana = Number.isFinite(Number(totalHarta)) ? Math.max(0, Number(totalHarta)) : 0
    this.beneficiaries = []
    this.ashabah = []
    this.ashabahMaaFurudh = null // 'ayah' | 'kakek' (menerima 1/6 + sisa bila ada)
    this.saudariKandungMaalGhair = false
    this.saudariSeayahMaalGhair = false
    this.kasusKhusus = 'normal' // 'normal' | 'gharrawain' | 'aul' | 'radd' | 'dzawil_arham' | 'musytarakah'
    this.catatanKhusus = []
    this.asalMasalah = 1
    this.asalMasalahAkhir = 1
  }

  selesaikan() {
    const d = this.data
    if (d.suami > 0 && d.istri > 0) {
      throw new Error('Input ahli waris tidak valid: suami dan istri tidak dapat ada bersamaan.')
    }

    const adaAnakLk = d.anak_laki_laki > 0
    const adaAnakPr = d.anak_perempuan > 0
    const adaCucuLk = d.cucu_laki_laki > 0
    const adaCucuPr = d.cucu_perempuan > 0
    const adaKeturunanLk = adaAnakLk || adaCucuLk
    const adaKeturunanPr = adaAnakPr || adaCucuPr
    const adaKeturunan = adaKeturunanLk || adaKeturunanPr
    const adaAyah = d.ayah > 0
    const adaKakek = d.kakek > 0
    const adaIbu = d.ibu > 0
    const totalSaudara =
      d.saudara_kandung +
      d.saudari_kandung +
      d.saudara_tiri_seayah +
      d.saudari_seayah +
      d.saudara_saudari_tiri_seibu

    // -----------------------------------------------------------------------
    // 1. KASUS KHUSUS GHARRAWAIN / UMARIYATAIN
    //    Pasangan (Suami/Istri) + Ibu + Ayah, tanpa keturunan & saudara < 2.
    //    Ibu mendapat 1/3 dari SISA setelah pasangan, Ayah mengambil sisa.
    // -----------------------------------------------------------------------
    if ((d.suami > 0 || d.istri > 0) && adaIbu && adaAyah && !adaKeturunan && totalSaudara < 2) {
      this.kasusKhusus = 'gharrawain'
      this.catatanKhusus.push(
        'Kasus Gharrawain (Umariyatain): Ibu menerima 1/3 dari sisa setelah bagian pasangan agar bagian Ayah tetap 2 kali bagian Ibu.',
      )

      if (d.suami > 0) {
        this.asalMasalah = 6
        this.asalMasalahAkhir = 6
        const pSuami = new PenerimaWaris('suami', '1/2', 1)
        pSuami.updateCountPart('3/6')
        pSuami.updateFunds((this.dana * 3) / 6)

        const pIbu = new PenerimaWaris('ibu', '1/3 sisa (Gharrawain)', 1)
        pIbu.updateCountPart('1/6')
        pIbu.updateFunds((this.dana * 1) / 6)

        const pAyah = new PenerimaWaris('ayah', 'Sisa (Ashabah)', 1)
        pAyah.updateCountPart('2/6')
        pAyah.updateFunds((this.dana * 2) / 6)

        this.beneficiaries.push(pSuami, pIbu, pAyah)
      } else {
        this.asalMasalah = 4
        this.asalMasalahAkhir = 4
        const pIstri = new PenerimaWaris('istri', '1/4', d.istri)
        pIstri.updateCountPart('1/4')
        pIstri.updateFunds((this.dana * 1) / 4)

        const pIbu = new PenerimaWaris('ibu', '1/3 sisa (Gharrawain)', 1)
        pIbu.updateCountPart('1/4')
        pIbu.updateFunds((this.dana * 1) / 4)

        const pAyah = new PenerimaWaris('ayah', 'Sisa (Ashabah)', 1)
        pAyah.updateCountPart('2/4')
        pAyah.updateFunds((this.dana * 2) / 4)

        this.beneficiaries.push(pIstri, pIbu, pAyah)
      }

      return this.bangunKeluaran()
    }

    // -----------------------------------------------------------------------
    // 2. PENENTUAN ASHABUL FURUDH & ASHABAH
    // -----------------------------------------------------------------------

    // 2a. Pasangan
    if (d.suami > 0) {
      this.beneficiaries.push(new PenerimaWaris('suami', adaKeturunan ? '1/4' : '1/2', 1))
    } else if (d.istri > 0) {
      this.beneficiaries.push(new PenerimaWaris('istri', adaKeturunan ? '1/8' : '1/4', d.istri))
    }

    // 2b. Ayah
    if (adaAyah) {
      if (adaKeturunanLk) {
        this.beneficiaries.push(new PenerimaWaris('ayah', '1/6', 1))
      } else if (adaKeturunanPr) {
        this.beneficiaries.push(new PenerimaWaris('ayah', '1/6', 1))
        this.ashabahMaaFurudh = 'ayah'
      } else {
        this.ashabah.push('ayah')
      }
    }

    // 2c. Ibu
    if (adaIbu) {
      const porsiIbu = adaKeturunan || totalSaudara >= 2 ? '1/6' : '1/3'
      this.beneficiaries.push(new PenerimaWaris('ibu', porsiIbu, 1))
    }

    // 2d. Anak & Cucu
    if (adaAnakLk) {
      if (adaAnakPr) {
        this.ashabah.push('anak_laki_laki', 'anak_perempuan')
      } else {
        this.ashabah.push('anak_laki_laki')
      }
    } else {
      if (d.anak_perempuan === 1) {
        this.beneficiaries.push(new PenerimaWaris('anak_perempuan', '1/2', 1))
      } else if (d.anak_perempuan >= 2) {
        this.beneficiaries.push(new PenerimaWaris('anak_perempuan', '2/3', d.anak_perempuan))
      }

      if (adaCucuLk) {
        // Cucu laki-laki menarik cucu perempuan menjadi Ashabah Bil Ghair
        // sekalipun ada 2+ anak perempuan (Al-Akh al-Mubarak).
        if (adaCucuPr) {
          this.ashabah.push('cucu_laki_laki', 'cucu_perempuan')
        } else {
          this.ashabah.push('cucu_laki_laki')
        }
      } else if (adaCucuPr) {
        if (d.anak_perempuan === 0) {
          this.beneficiaries.push(
            new PenerimaWaris('cucu_perempuan', d.cucu_perempuan === 1 ? '1/2' : '2/3', d.cucu_perempuan),
          )
        } else if (d.anak_perempuan === 1) {
          this.beneficiaries.push(new PenerimaWaris('cucu_perempuan', '1/6', d.cucu_perempuan))
        }
      }
    }

    // 2e. Kakek (jika tidak ada Ayah)
    if (!adaAyah && adaKakek) {
      if (adaKeturunanLk) {
        this.beneficiaries.push(new PenerimaWaris('kakek', '1/6', 1))
      } else if (adaKeturunanPr) {
        this.beneficiaries.push(new PenerimaWaris('kakek', '1/6', 1))
        this.ashabahMaaFurudh = 'kakek'
      } else {
        this.ashabah.push('kakek')
      }
    }

    // 2f. Nenek pihak Ibu & Nenek pihak Ayah (jika tidak ada Ibu; Ayah menghalangi ibu_kakek)
    if (!adaIbu) {
      const nenekIbuBerhak = d.nenek > 0
      const nenekAyahBerhak = d.ibu_kakek > 0 && !adaAyah
      if (nenekIbuBerhak && nenekAyahBerhak) {
        this.beneficiaries.push(new PenerimaWaris('nenek', '1/12', 1))
        this.beneficiaries.push(new PenerimaWaris('ibu_kakek', '1/12', 1))
      } else if (nenekIbuBerhak) {
        this.beneficiaries.push(new PenerimaWaris('nenek', '1/6', 1))
      } else if (nenekAyahBerhak) {
        this.beneficiaries.push(new PenerimaWaris('ibu_kakek', '1/6', 1))
      }
    }

    // 2g. Saudara/i Kandung (jika tidak ada keturunan laki-laki, ayah, atau kakek)
    const bebasPenghalangSaudara = !adaKeturunanLk && !adaAyah && !adaKakek
    if (bebasPenghalangSaudara) {
      if (d.saudara_kandung > 0) {
        if (d.saudari_kandung > 0) {
          this.ashabah.push('saudara_kandung', 'saudari_kandung')
        } else {
          this.ashabah.push('saudara_kandung')
        }
      } else if (d.saudari_kandung > 0) {
        if (adaKeturunanPr) {
          this.ashabah.push('saudari_kandung')
          this.saudariKandungMaalGhair = true
        } else {
          this.beneficiaries.push(
            new PenerimaWaris('saudari_kandung', d.saudari_kandung === 1 ? '1/2' : '2/3', d.saudari_kandung),
          )
        }
      }
    }

    // 2h. Saudara/i Seayah (terhalang oleh keturunan lk, ayah, kakek, saudara kandung, atau saudari kandung ma'al ghair)
    if (bebasPenghalangSaudara && d.saudara_kandung === 0 && !this.saudariKandungMaalGhair) {
      if (d.saudara_tiri_seayah > 0) {
        if (d.saudari_seayah > 0) {
          this.ashabah.push('saudara_tiri_seayah', 'saudari_seayah')
        } else {
          this.ashabah.push('saudara_tiri_seayah')
        }
      } else if (d.saudari_seayah > 0) {
        if (adaKeturunanPr) {
          if (d.saudari_kandung === 0) {
            this.ashabah.push('saudari_seayah')
            this.saudariSeayahMaalGhair = true
          }
        } else if (d.saudari_kandung === 0) {
          this.beneficiaries.push(
            new PenerimaWaris('saudari_seayah', d.saudari_seayah === 1 ? '1/2' : '2/3', d.saudari_seayah),
          )
        } else if (d.saudari_kandung === 1) {
          this.beneficiaries.push(new PenerimaWaris('saudari_seayah', '1/6', d.saudari_seayah))
        }
      }
    }

    // 2i. Saudara/i Seibu (Kalalah: tidak ada keturunan, ayah, atau kakek)
    if (!adaKeturunan && !adaAyah && !adaKakek && d.saudara_saudari_tiri_seibu > 0) {
      this.beneficiaries.push(
        new PenerimaWaris(
          'saudara_saudari_tiri_seibu',
          d.saudara_saudari_tiri_seibu === 1 ? '1/6' : '1/3',
          d.saudara_saudari_tiri_seibu,
        ),
      )
    }

    // 2j. Ashabah kerabat lebih jauh (hanya bila belum ada ashabah utama & tidak diblokir)
    if (
      this.ashabah.length === 0 &&
      !this.ashabahMaaFurudh &&
      bebasPenghalangSaudara &&
      d.saudara_kandung === 0 &&
      d.saudara_tiri_seayah === 0 &&
      !this.saudariKandungMaalGhair &&
      !this.saudariSeayahMaalGhair
    ) {
      for (const kandidat of KANDIDAT_ASHABAH_JAUH) {
        if (d[kandidat] > 0) {
          this.ashabah.push(kandidat)
          break
        }
      }
    }

    // -----------------------------------------------------------------------
    // 3. RESOLUSI DISTRIBUSI (DZAWIL ARHAM / AUL / RADD / NORMAL + ASHABAH)
    // -----------------------------------------------------------------------
    if (this.beneficiaries.length === 0 && this.ashabah.length === 0) {
      this.kasusKhusus = 'dzawil_arham'
      this.catatanKhusus.push(
        'Tidak terdapat ahli waris Ashabul Furudh maupun Ashabah; harta diarahkan kepada Dzawil Arham / Baitul Mal.',
      )
      const dz = new PenerimaWaris('dzawil_arhaam', '1/1', 1)
      dz.updateCountPart('1/1')
      dz.updateFunds(this.dana)
      this.beneficiaries.push(dz)
      return this.bangunKeluaran()
    }

    if (this.beneficiaries.length === 0 && this.ashabah.length > 0) {
      this.asalMasalah = 1
      this.asalMasalahAkhir = 1
      this.distribusiAshabah(this.dana, 1, 1)
      return this.bangunKeluaran()
    }

    // Hitung KPK penyebut seluruh Ashabul Furudh
    const penyebut = this.beneficiaries.map((b) => Number(b.bagian_hukum_waris.split('/')[1]))
    const am = kpkDaftar(penyebut)
    this.asalMasalah = am
    this.asalMasalahAkhir = am

    const sahamList = this.beneficiaries.map((b) => {
      const [num, den] = b.bagian_hukum_waris.split('/').map(Number)
      return (am / den) * num
    })
    const totalSaham = sahamList.reduce((sum, s) => sum + s, 0)

    // 3a. KASUS AUL (totalSaham > am) — berlaku mutlak sekalipun ada ashabah / ayah 1/6+sisa
    if (totalSaham > am) {
      this.kasusKhusus = 'aul'
      this.asalMasalahAkhir = totalSaham
      this.catatanKhusus.push(
        `Kasus Aul (KHI Pasal 192): total bagian Ashabul Furudh (${totalSaham}/${am}) melebihi 100%, sehingga penyebut dinaikkan dari ${am} menjadi ${totalSaham} secara proporsional.`,
      )
      this.beneficiaries.forEach((b, idx) => {
        const saham = sahamList[idx]
        b.updateCountPart(`${saham}/${totalSaham} (Aul)`)
        b.updateFunds((this.dana * saham) / totalSaham)
      })
      return this.bangunKeluaran()
    }

    // 3b. KASUS PAS (totalSaham === am)
    if (totalSaham === am) {
      this.beneficiaries.forEach((b, idx) => {
        const saham = sahamList[idx]
        b.updateCountPart(`${saham}/${am}`)
        b.updateFunds((this.dana * saham) / am)
      })
      // Deteksi catatan kasus khusus Musytarakah (Suami + Ibu/Nenek + 2+ Sdr Seibu + Sdr Kandung)
      if (
        d.suami > 0 &&
        (d.ibu > 0 || d.nenek > 0) &&
        d.saudara_saudari_tiri_seibu >= 2 &&
        d.saudara_kandung > 0
      ) {
        this.kasusKhusus = 'musytarakah'
        this.catatanKhusus.push(
          'Kasus khusus Musytarakah (Al-Himariyyah): sisa habis oleh Ashabul Furudh sehingga Saudara Kandung mendapat 0 (pendapat Hanafi/Hanbali). Menurut mazhab Syafi’i, Saudara Kandung berbagi 1/3 bersama Saudara Seibu — disarankan konsultasi ahli faraid.',
        )
      }
      return this.bangunKeluaran()
    }

    // 3c. KASUS SISA (totalSaham < am)
    const sisaSaham = am - totalSaham
    const adaPenerimaSisa = this.ashabah.length > 0 || Boolean(this.ashabahMaaFurudh)

    if (adaPenerimaSisa) {
      // Berikan hak Ashabul Furudh terlebih dahulu
      this.beneficiaries.forEach((b, idx) => {
        const saham = sahamList[idx]
        b.updateCountPart(`${saham}/${am}`)
        b.updateFunds((this.dana * saham) / am)
      })

      const sisaDana = (this.dana * sisaSaham) / am

      if (this.ashabah.length > 0) {
        this.distribusiAshabah(sisaDana, sisaSaham, am)
      } else if (this.ashabahMaaFurudh) {
        // Gabungkan 1/6 + Sisa pada satu entri Ayah atau Kakek (tidak duplikasi kartu)
        const idxEntri = this.beneficiaries.findIndex((b) => b.nama === this.ashabahMaaFurudh)
        if (idxEntri !== -1) {
          const entri = this.beneficiaries[idxEntri]
          const sahamFurudh = sahamList[idxEntri]
          const sahamTotal = sahamFurudh + sisaSaham
          entri.bagian_hukum_waris = '1/6 + Sisa (Ashabah)'
          entri.updateCountPart(`${sahamFurudh}/${am} + Sisa ${sisaSaham}/${am} (${sahamTotal}/${am})`)
          entri.updateFunds((this.dana * sahamTotal) / am)
        }
      }
      return this.bangunKeluaran()
    }

    // 3d. KASUS RADD (totalSaham < am dan TIDAK ada Ashabah — KHI Pasal 193)
    const idxPasangan = this.beneficiaries.findIndex((b) => b.nama === 'suami' || b.nama === 'istri')
    const daftarNasabIdx = this.beneficiaries
      .map((b, idx) => ({ b, idx }))
      .filter(({ b }) => b.nama !== 'suami' && b.nama !== 'istri')

    if (idxPasangan === -1 && daftarNasabIdx.length > 0) {
      // Radd tanpa pasangan: seluruh harta dibagi proporsional ke Ashabul Furudh Nasabiyah
      this.kasusKhusus = 'radd'
      this.asalMasalahAkhir = totalSaham
      this.catatanKhusus.push(
        `Kasus Radd (KHI Pasal 193): terdapat sisa tanpa Ashabah, sehingga seluruh harta dikembalikan secara proporsional kepada ahli waris nasabiyah (penyebut turun dari ${am} menjadi ${totalSaham}).`,
      )
      this.beneficiaries.forEach((b, idx) => {
        const saham = sahamList[idx]
        b.updateCountPart(`${saham}/${totalSaham} (Radd)`)
        b.updateFunds((this.dana * saham) / totalSaham)
      })
      return this.bangunKeluaran()
    }

    if (idxPasangan !== -1 && daftarNasabIdx.length > 0) {
      // Radd dengan pasangan: pasangan mengambil porsi tetapnya, sisa di-Radd ke ahli waris nasabiyah
      this.kasusKhusus = 'radd'
      const pasangan = this.beneficiaries[idxPasangan]
      const sahamPasangan = sahamList[idxPasangan]
      const danaPasangan = (this.dana * sahamPasangan) / am
      pasangan.updateCountPart(`${sahamPasangan}/${am}`)
      pasangan.updateFunds(danaPasangan)

      const sisaSetelahPasangan = this.dana - danaPasangan
      const pembilangSisa = am - sahamPasangan
      const totalSahamNasab = daftarNasabIdx.reduce((sum, item) => sum + sahamList[item.idx], 0)

      this.catatanKhusus.push(
        'Kasus Radd dengan pasangan (KHI Pasal 193 & Jumhur): pasangan menerima bagian tetapnya, lalu sisa harta dikembalikan secara proporsional kepada ahli waris nasabiyah.',
      )

      for (const { b, idx } of daftarNasabIdx) {
        const saham = sahamList[idx]
        const danaRadd = (sisaSetelahPasangan * saham) / totalSahamNasab
        const pecahanAkhir = sederhanakanPecahan(pembilangSisa * saham, am * totalSahamNasab)
        b.updateCountPart(`${pecahanAkhir} (Radd)`)
        b.updateFunds(danaRadd)
      }
      return this.bangunKeluaran()
    }

    // Hanya pasangan tunggal tanpa ahli waris nasab lain
    this.kasusKhusus = 'dzawil_arham'
    const pasangan = this.beneficiaries[idxPasangan]
    const sahamPasangan = sahamList[idxPasangan]
    pasangan.updateCountPart(`${sahamPasangan}/${am}`)
    pasangan.updateFunds((this.dana * sahamPasangan) / am)

    const sisaDana = (this.dana * sisaSaham) / am
    const dz = new PenerimaWaris('dzawil_arhaam', 'Sisa (Dzawil Arham / Baitul Mal)', 1)
    dz.updateCountPart(`${sisaSaham}/${am}`)
    dz.updateFunds(sisaDana)
    this.beneficiaries.push(dz)
    this.catatanKhusus.push(
      'Hanya pasangan yang menjadi ahli waris utama; sisa setelah bagian tetap pasangan dicatat untuk Dzawil Arham / Baitul Mal (konsultasikan ke Pengadilan Agama terkait penerapan Radd/KHI Pasal 193).',
    )
    return this.bangunKeluaran()
  }

  distribusiAshabah(sisaDana, sisaSaham, baseAm) {
    if (!this.ashabah.length) return

    const pasangan2Banding1 = [
      ['anak_laki_laki', 'anak_perempuan', '2 kali lipat anak perempuan', '1/2 bagian anak laki-laki'],
      ['cucu_laki_laki', 'cucu_perempuan', '2 kali lipat cucu perempuan', '1/2 bagian cucu laki-laki'],
      ['saudara_kandung', 'saudari_kandung', '2 kali lipat saudari kandung', '1/2 bagian saudara kandung'],
      ['saudara_tiri_seayah', 'saudari_seayah', '2 kali lipat saudari seayah', '1/2 bagian saudara seayah'],
    ]

    for (const [kunciLk, kunciPr, labelLk, labelPr] of pasangan2Banding1) {
      if (this.ashabah.includes(kunciLk) && this.ashabah.includes(kunciPr)) {
        const nL = this.data[kunciLk] || 0
        const nP = this.data[kunciPr] || 0
        const totalPorsi = nL * 2 + nP
        if (totalPorsi > 0) {
          const danaPerPorsi = sisaDana / totalPorsi
          const labelSisa = baseAm === 1 ? 'seluruh harta' : `sisa ${sisaSaham}/${baseAm}`

          const pL = new PenerimaWaris(kunciLk, labelLk, nL)
          pL.updateFunds(danaPerPorsi * 2 * nL)
          pL.updateCountPart(`${nL * 2}/${totalPorsi} dari ${labelSisa}`)
          this.beneficiaries.push(pL)

          const pP = new PenerimaWaris(kunciPr, labelPr, nP)
          pP.updateFunds(danaPerPorsi * nP)
          pP.updateCountPart(`${nP}/${totalPorsi} dari ${labelSisa}`)
          this.beneficiaries.push(pP)
        }
        return
      }
    }

    // Tunggal Ashabah (binafsihi atau ma'al ghair)
    const nama = this.ashabah[0]
    const orang = Math.max(1, Number(this.data[nama]) || 1)
    const labelHukum =
      (nama === 'saudari_kandung' && this.saudariKandungMaalGhair) ||
      (nama === 'saudari_seayah' && this.saudariSeayahMaalGhair)
        ? 'Sisa (Ashabah Ma’al Ghair)'
        : 'Sisa (Ashabah)'
    const p = new PenerimaWaris(nama, labelHukum, orang)
    p.updateFunds(sisaDana)
    p.updateCountPart(baseAm === 1 ? '1/1' : `Sisa ${sisaSaham}/${baseAm}`)
    this.beneficiaries.push(p)
  }

  bangunKeluaran() {
    const musytarakah = this.kasusKhusus === 'musytarakah'
    const ahliWarisTerhalang = deteksiTerhalang(this.data, this.beneficiaries, {
      saudariKandungMaalGhair: this.saudariKandungMaalGhair,
      musytarakah,
    })

    return {
      penerima_waris: this.beneficiaries,
      ahli_waris_terhalang: ahliWarisTerhalang,
      kasus_khusus: this.kasusKhusus,
      catatan_khusus: this.catatanKhusus,
      asal_masalah: this.asalMasalah,
      asal_masalah_akhir: this.asalMasalahAkhir,
    }
  }
}

// API lengkap untuk kalkulator frontend & pengujian audit (menyertakan daftar terhalang & kasus khusus)
export function hitungFaraidDetail(ahliWaris, totalHarta) {
  const solver = new SolverFaraidTerpadu(ahliWaris, totalHarta)
  return solver.selesaikan()
}

// Kontrak publik lama (kompatibel 100% dengan api/lib/faraidh.js dan Faraidh-API):
// mengembalikan array PenerimaWaris.
export function hitungFaraidLokal(ahliWaris, totalHarta) {
  return hitungFaraidDetail(ahliWaris, totalHarta).penerima_waris
}

// ============================================================================
// KONTRAK TUNGGAL PERHITUNGAN TIRKAH (HARTA BERSIH SIAP BAGI) — WARISMU
// ----------------------------------------------------------------------------
// Digunakan bersama oleh Kalkulator Faraid (src/lib/faraidhCalculator.js) dan
// Konsultasi AI (api/chat.js) agar input yang sama SELALU menghasilkan tirkah
// bersih dan pembagian waris yang 100% identik (resolusi BUG-06).
// ============================================================================
const formatRupiahTirkah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

function rupiahRingkasTirkah(nilai) {
  const n = Number(nilai)
  return Number.isFinite(n) ? formatRupiahTirkah.format(Math.round(n)) : 'Rp 0'
}

export function parseAngkaBersih(teks) {
  if (typeof teks === 'number') return Number.isFinite(teks) ? Math.max(0, Math.floor(teks)) : 0
  const mentah = String(teks ?? '').trim()
  if (!mentah) return 0
  if (/^-|^rp\.?\s*-/i.test(mentah)) return 0
  const tanpaKomaDesimal = mentah.replace(/,\d+$/, '')
  const intiAngka = tanpaKomaDesimal.replace(/^rp\.?\s*/i, '')
  const tanpaDesimal = /^\d+\.\d{1,2}$/.test(intiAngka)
    ? intiAngka.replace(/\.\d{1,2}$/, '')
    : tanpaKomaDesimal
  const bersih = tanpaDesimal.replace(/[^\d]/g, '')
  return Math.max(0, parseInt(bersih, 10) || 0)
}

export function hitungTirkahBersih(input = {}) {
  const catatan = []

  const hartaKotor = parseAngkaBersih(
    input.hartaTotal ?? input.totalHartaKotor ?? input.harta_total ?? 0,
  )
  const hartaBersamaMentah = parseAngkaBersih(
    input.hartaBersama ?? input.harta_bersama ?? 0,
  )
  const hartaBersama = Math.min(hartaBersamaMentah, hartaKotor)
  const hutang = parseAngkaBersih(
    input.hutang ?? input.hutangPewaris ?? 0,
  )
  const biayaPengurusan = parseAngkaBersih(
    input.biayaJenazah ?? input.biaya_jenazah ?? input.biayaPengurusan ?? 0,
  )
  const wasiatInput = parseAngkaBersih(
    input.wasiat ?? input.wasiatPewaris ?? 0,
  )

  if (hartaKotor <= 0) {
    return {
      hartaKotor: 0,
      hartaBersama: 0,
      bagianPasanganGonoGini: 0,
      hartaPewaris: 0,
      hutang,
      biayaPengurusan,
      sisaSebelumWasiat: 0,
      batasMaksWasiat: 0,
      wasiatInput,
      wasiatDijalankan: 0,
      wasiatDipotong: false,
      totalPengurang: 0,
      hartaBersih: 0,
      total: 0,
      catatan: ['Nilai harta belum diketahui.'],
    }
  }

  const bagianPasanganGonoGini = hartaBersama > 0 ? hartaBersama / 2 : 0
  const hartaPewaris = Math.max(0, hartaKotor - bagianPasanganGonoGini)
  if (hartaBersama > 0) {
    catatan.push(
      `Harta bersama dipisahkan lebih dulu: 1/2 (${rupiahRingkasTirkah(bagianPasanganGonoGini)}) menjadi bagian pasangan yang masih hidup.`,
    )
  }

  const sisaSebelumWasiat = Math.max(0, hartaPewaris - hutang - biayaPengurusan)
  if (biayaPengurusan > 0) {
    catatan.push(`Biaya pengurusan jenazah dikurangkan sebesar ${rupiahRingkasTirkah(biayaPengurusan)}.`)
  }
  if (hutang > 0) {
    catatan.push(`Hutang pewaris dikurangkan sebesar ${rupiahRingkasTirkah(hutang)}.`)
  }

  const batasMaksWasiat = sisaSebelumWasiat / 3
  const wasiatDijalankan = Math.min(wasiatInput, batasMaksWasiat)
  const wasiatDipotong = wasiatInput > batasMaksWasiat
  if (wasiatInput > 0) {
    if (wasiatDipotong) {
      catatan.push('Wasiat dibatasi maksimal 1/3 dari harta setelah biaya jenazah dan hutang.')
    } else {
      catatan.push(`Wasiat dikurangkan sebesar ${rupiahRingkasTirkah(wasiatInput)}.`)
    }
  }

  const hartaBersih = Math.max(0, Math.round(sisaSebelumWasiat - wasiatDijalankan))
  const totalPengurang = bagianPasanganGonoGini + hutang + biayaPengurusan + wasiatDijalankan

  return {
    hartaKotor,
    hartaBersama,
    bagianPasanganGonoGini,
    hartaPewaris,
    hutang,
    biayaPengurusan,
    sisaSebelumWasiat,
    batasMaksWasiat,
    wasiatInput,
    wasiatDijalankan,
    wasiatDipotong,
    totalPengurang,
    hartaBersih,
    total: hartaBersih,
    catatan,
  }
}

export default hitungFaraidLokal

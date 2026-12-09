// ============================================================================
// MESIN KALKULATOR FARAID LOKAL & KOMPREHENSIF — WARISMU
// ============================================================================
// Menggunakan SATU sumber kebenaran mesin hitung deterministik bersama backend
// (../../lib/faraidhLokal.js) agar hasil di halaman /kalkulator dan /chat
// 100% konsisten, bebas duplikasi algoritma, dan mudah diuji.
// ============================================================================
import { hitungFaraidDetail, hitungTirkahBersih, parseAngkaBersih } from '../../lib/faraidhLokal.js'

// Metadata informasi & dalil syariat per ahli waris
export const INFO_AHLI_WARIS = {
  suami: {
    label: 'Suami',
    kategori: 'Pasangan',
    dalil: 'QS. An-Nisa: 12',
    khi: 'KHI Pasal 179',
    penjelasanAdaAnak: 'Mendapat 1/4 bagian karena pewaris meninggalkan anak/cucu.',
    penjelasanTanpaAnak: 'Mendapat 1/2 bagian karena pewaris tidak meninggalkan keturunan.',
  },
  istri: {
    label: 'Istri',
    kategori: 'Pasangan',
    dalil: 'QS. An-Nisa: 12',
    khi: 'KHI Pasal 180',
    penjelasanAdaAnak: 'Mendapat 1/8 bagian (dibagi bersama bila lebih dari 1 istri) karena ada anak/cucu.',
    penjelasanTanpaAnak: 'Mendapat 1/4 bagian karena pewaris tidak meninggalkan keturunan.',
  },
  anak_laki_laki: {
    label: 'Anak Laki-Laki',
    kategori: 'Keturunan Utama',
    dalil: 'QS. An-Nisa: 11',
    khi: 'KHI Pasal 176',
    penjelasan: 'Mendapat bagian sisa (Ashabah). Bagian 1 anak laki-laki setara dengan 2 bagian anak perempuan.',
  },
  anak_perempuan: {
    label: 'Anak Perempuan',
    kategori: 'Keturunan Utama',
    dalil: 'QS. An-Nisa: 11',
    khi: 'KHI Pasal 176',
    penjelasan: 'Mendapat 1/2 jika tunggal, 2/3 jika 2 orang atau lebih, atau menjadi ashabah bersama anak laki-laki.',
  },
  ayah: {
    label: 'Ayah Kandung',
    kategori: 'Orang Tua',
    dalil: 'QS. An-Nisa: 11',
    khi: 'KHI Pasal 177',
    penjelasan: 'Mendapat 1/6 pasti bila ada anak laki-laki, 1/6 + sisa bila hanya ada anak perempuan, atau seluruh sisa bila tanpa anak.',
  },
  ibu: {
    label: 'Ibu Kandung',
    kategori: 'Orang Tua',
    dalil: 'QS. An-Nisa: 11',
    khi: 'KHI Pasal 178',
    penjelasan: 'Mendapat 1/6 bila ada anak/cucu atau 2 saudara atau lebih. Mendapat 1/3 bila tidak ada anak dan saudara (atau 1/3 sisa pada kasus Gharrawain).',
  },
  cucu_laki_laki: {
    label: 'Cucu Laki-Laki (dari anak laki-laki)',
    kategori: 'Keturunan Sekunder',
    dalil: 'Ijma Ulama & KHI',
    khi: 'KHI Pasal 185',
    penjelasan: 'Mewarisi bagian sisa jika tidak terhalang (mahjub) oleh adanya anak laki-laki kandung.',
  },
  cucu_perempuan: {
    label: 'Cucu Perempuan (dari anak laki-laki)',
    kategori: 'Keturunan Sekunder',
    dalil: 'Ijma Ulama & KHI',
    khi: 'KHI Pasal 185',
    penjelasan: 'Mewarisi 1/6 sebagai pelengkap 2/3 jika ada 1 anak perempuan, atau ashabah bersama cucu laki-laki.',
  },
  kakek: {
    label: 'Kakek (dari pihak ayah)',
    kategori: 'Leluhur',
    dalil: 'Kompilasi Hukum Islam',
    khi: 'KHI Pasal 177',
    penjelasan: 'Menggantikan posisi ayah jika ayah telah wafat terlebih dahulu.',
  },
  nenek: {
    label: 'Nenek (pihak ibu)',
    kategori: 'Leluhur',
    dalil: 'Hadis Riwayat Abu Dawud',
    khi: 'KHI Pasal 178',
    penjelasan: 'Mendapatkan 1/6 jika ibu telah wafat (berbagi 1/12 jika bersama nenek dari pihak ayah).',
  },
  ibu_kakek: {
    label: 'Nenek (pihak ayah)',
    kategori: 'Leluhur',
    dalil: 'Hadis Riwayat Ibnu Majah',
    khi: 'KHI Pasal 178',
    penjelasan: 'Mendapatkan bagian jika ibu dan ayah telah tiada (berbagi 1/12 jika bersama nenek dari pihak ibu).',
  },
  saudara_kandung: {
    label: 'Saudara Laki-Laki Kandung',
    kategori: 'Saudara',
    dalil: 'QS. An-Nisa: 176',
    khi: 'KHI Pasal 181-182',
    penjelasan: 'Ashabah bila pewaris tidak memiliki keturunan laki-laki, ayah, maupun kakek.',
  },
  saudari_kandung: {
    label: 'Saudari Perempuan Kandung',
    kategori: 'Saudara',
    dalil: 'QS. An-Nisa: 176',
    khi: 'KHI Pasal 182',
    penjelasan: 'Mendapat 1/2 jika tunggal, 2/3 jika jamak, ashabah bersama saudara laki-laki, atau ashabah ma’al ghair bersama anak/cucu perempuan.',
  },
  saudara_tiri_seayah: {
    label: 'Saudara Laki-Laki Seayah',
    kategori: 'Saudara',
    dalil: 'QS. An-Nisa: 176',
    khi: 'KHI Pasal 181',
    penjelasan: 'Mewarisi sisa jika tidak ada keturunan laki-laki, ayah, kakek, saudara kandung, atau saudari kandung ma’al ghair.',
  },
  saudari_seayah: {
    label: 'Saudari Perempuan Seayah',
    kategori: 'Saudara',
    dalil: 'QS. An-Nisa: 176',
    khi: 'KHI Pasal 182',
    penjelasan: 'Mendapat 1/6 pelengkap 2/3 jika ada 1 saudari kandung, 1/2 jika tunggal tanpa saudari kandung, atau 2/3 jika jamak.',
  },
  saudara_saudari_tiri_seibu: {
    label: 'Saudara/i Seibu',
    kategori: 'Saudara',
    dalil: 'QS. An-Nisa: 12',
    khi: 'KHI Pasal 181',
    penjelasan: 'Mendapat 1/6 jika 1 orang, atau 1/3 dibagi rata laki-laki dan perempuan jika lebih dari 1 orang (kalalah).',
  },
  anak_laki_laki_saudara_kandung: {
    label: 'Keponakan Laki-Laki (dari Sdr Kandung)',
    kategori: 'Kerabat Lanjutan',
    dalil: 'Hadis Riwayat Bukhari-Muslim (Ashabah)',
    khi: 'KHI Buku II',
    penjelasan: 'Mewarisi sisa (Ashabah) bila tidak terhalang keturunan laki-laki, ayah, kakek, atau saudara laki-laki kandung/seayah.',
  },
  anak_laki_laki_saudara_tiri_seayah: {
    label: 'Keponakan Laki-Laki (dari Sdr Seayah)',
    kategori: 'Kerabat Lanjutan',
    dalil: 'Hadis Riwayat Bukhari-Muslim (Ashabah)',
    khi: 'KHI Buku II',
    penjelasan: 'Mewarisi sisa (Ashabah) bila tidak ada ahli waris ashabah yang lebih dekat darinya.',
  },
  saudara_kandung_ayah: {
    label: 'Paman Kandung (Sdr Lk Kandung Ayah)',
    kategori: 'Kerabat Lanjutan',
    dalil: 'Hadis Riwayat Bukhari-Muslim (Ashabah)',
    khi: 'KHI Buku II',
    penjelasan: 'Mewarisi sisa (Ashabah) bila tidak ada keturunan laki-laki, ayah, kakek, saudara, maupun keponakan laki-laki.',
  },
  saudara_tiri_seayah_ayah: {
    label: 'Paman Seayah (Sdr Lk Seayah Ayah)',
    kategori: 'Kerabat Lanjutan',
    dalil: 'Hadis Riwayat Bukhari-Muslim (Ashabah)',
    khi: 'KHI Buku II',
    penjelasan: 'Mewarisi sisa (Ashabah) bila tidak ada paman kandung atau kerabat ashabah yang lebih dekat.',
  },
  anak_laki_laki_saudara_kandung_ayah: {
    label: 'Sepupu Laki-Laki (Anak Paman Kandung)',
    kategori: 'Kerabat Lanjutan',
    dalil: 'Hadis Riwayat Bukhari-Muslim (Ashabah)',
    khi: 'KHI Buku II',
    penjelasan: 'Mewarisi sisa (Ashabah) bila tidak ada paman atau kerabat ashabah yang lebih dekat.',
  },
  anak_laki_laki_saudara_tiri_seayah_ayah: {
    label: 'Sepupu Laki-Laki (Anak Paman Seayah)',
    kategori: 'Kerabat Lanjutan',
    dalil: 'Hadis Riwayat Bukhari-Muslim (Ashabah)',
    khi: 'KHI Buku II',
    penjelasan: 'Mewarisi sisa (Ashabah) bila tidak ada sepupu dari paman kandung atau kerabat ashabah yang lebih dekat.',
  },
  pria_wanita_yang_memerdekakan_budak: {
    label: 'Mu’tiq / Mu’tiqah (Wala’)',
    kategori: 'Kerabat Lain / Lembaga',
    dalil: 'Kaidah Faraid Klasik',
    khi: 'KHI Buku II',
    penjelasan: 'Tidak relevan di Indonesia modern dan selalu bernilai 0 pada simulasi standar.',
  },
  dzawil_arhaam: {
    label: 'Zawil Arham / Baitul Mal',
    kategori: 'Kerabat Lain / Lembaga',
    dalil: 'Kaidah Faraid & KHI',
    khi: 'KHI Buku II',
    penjelasan:
      'Kerabat di luar penerima bagian pasti (Ashabul Furudh) dan penerima sisa (Ashabah), seperti cucu dari anak perempuan atau paman dari pihak ibu. Jika tidak ada kerabat yang berhak menerima sisa harta, pengelolaannya diarahkan ke Baitul Mal (lembaga pengelola harta umat Islam) atau ditetapkan melalui Pengadilan Agama.',
  },
}

// Formatter Rupiah
export function formatRupiah(nilai) {
  const n = Math.round(Number(nilai) || 0)
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(n)
}

// Parser input nominal angka bersih (delegasi ke kontrak tunggal lib/tirkah.js)
export function bersihkanAngka(teks) {
  return parseAngkaBersih(teks)
}

// Fungsi Utama: Hitung Faraid Komprehensif
export function hitungFaraidKomprehensif({
  genderPewaris = 'laki_laki',
  totalHartaKotor = 0,
  hartaBersama = 0,
  hutangPewaris = 0,
  biayaJenazah = 0,
  wasiatPewaris = 0,
  ahliWaris = {},
}) {
  const tirkah = hitungTirkahBersih({
    totalHartaKotor,
    hartaBersama,
    hutangPewaris,
    biayaJenazah,
    wasiatPewaris,
  })
  const {
    hartaKotor,
    hartaBersama: hartaBersamaValid,
    bagianPasanganGonoGini,
    hartaPewaris,
    hutang,
    biayaPengurusan,
    batasMaksWasiat,
    wasiatInput: inputWasiat,
    wasiatDijalankan,
    wasiatDipotong,
    totalPengurang,
    hartaBersih,
  } = tirkah

  // Normalisasi data ahli waris sesuai gender pewaris (23 field seragam dengan backend)
  const dataAhliWaris = {
    anak_laki_laki: bersihkanAngka(ahliWaris.anak_laki_laki),
    cucu_laki_laki: bersihkanAngka(ahliWaris.cucu_laki_laki),
    anak_perempuan: bersihkanAngka(ahliWaris.anak_perempuan),
    cucu_perempuan: bersihkanAngka(ahliWaris.cucu_perempuan),
    ayah: bersihkanAngka(ahliWaris.ayah),
    kakek: bersihkanAngka(ahliWaris.kakek),
    saudara_saudari_tiri_seibu: bersihkanAngka(ahliWaris.saudara_saudari_tiri_seibu),
    saudara_kandung: bersihkanAngka(ahliWaris.saudara_kandung),
    saudara_tiri_seayah: bersihkanAngka(ahliWaris.saudara_tiri_seayah),
    anak_laki_laki_saudara_kandung: bersihkanAngka(ahliWaris.anak_laki_laki_saudara_kandung),
    anak_laki_laki_saudara_tiri_seayah: bersihkanAngka(ahliWaris.anak_laki_laki_saudara_tiri_seayah),
    saudara_kandung_ayah: bersihkanAngka(ahliWaris.saudara_kandung_ayah),
    saudara_tiri_seayah_ayah: bersihkanAngka(ahliWaris.saudara_tiri_seayah_ayah),
    anak_laki_laki_saudara_kandung_ayah: bersihkanAngka(ahliWaris.anak_laki_laki_saudara_kandung_ayah),
    anak_laki_laki_saudara_tiri_seayah_ayah: bersihkanAngka(ahliWaris.anak_laki_laki_saudara_tiri_seayah_ayah),
    saudari_kandung: bersihkanAngka(ahliWaris.saudari_kandung),
    saudari_seayah: bersihkanAngka(ahliWaris.saudari_seayah),
    ibu: bersihkanAngka(ahliWaris.ibu),
    nenek: bersihkanAngka(ahliWaris.nenek),
    ibu_kakek: bersihkanAngka(ahliWaris.ibu_kakek),
    suami: genderPewaris === 'perempuan' ? bersihkanAngka(ahliWaris.suami) : 0,
    istri: genderPewaris === 'laki_laki' ? bersihkanAngka(ahliWaris.istri) : 0,
    pria_wanita_yang_memerdekakan_budak: 0,
  }

  const adaKeturunan = Boolean(
    dataAhliWaris.anak_laki_laki ||
      dataAhliWaris.anak_perempuan ||
      dataAhliWaris.cucu_laki_laki ||
      dataAhliWaris.cucu_perempuan,
  )

  // Jalankan solver deterministik terpadu (sama persis dengan backend)
  let detailSolver = {
    penerima_waris: [],
    ahli_waris_terhalang: [],
    kasus_khusus: 'normal',
    catatan_khusus: [],
    asal_masalah: 1,
    asal_masalah_akhir: 1,
  }
  try {
    detailSolver = hitungFaraidDetail(dataAhliWaris, hartaBersih)
  } catch (err) {
    console.error('[FaraidhCalculator Error]:', err)
  }

  const solverHasil = detailSolver.penerima_waris || []

  // Palet warna yang harmonis untuk chart/bar visualisasi proporsi waris
  const paletWarna = [
    '#1d3e32', // forest-900
    '#2f614e', // forest-700
    '#4f9578', // forest-500
    '#72b095', // forest-400
    '#3c7a61', // forest-600
    '#596e57', // sage-600
    '#728b6f', // sage-500
    '#8ea68b', // sage-400
    '#b47a18', // dalil amber
    '#213a2d', // ink-800
  ]

  let totalDanaTerdistribusi = 0
  const daftarPenerima = solverHasil.map((item, idx) => {
    totalDanaTerdistribusi += item.dana_didapat
    const meta = INFO_AHLI_WARIS[item.nama] || {
      label: item.nama.replace(/_/g, ' '),
      kategori: 'Ahli Waris',
      dalil: 'QS. An-Nisa',
      khi: 'KHI Buku II',
      penjelasan: 'Mendapat bagian sesuai ketentuan hukum faraid.',
    }

    const porsiPersen = hartaBersih > 0 ? (item.dana_didapat / hartaBersih) * 100 : 0
    const penjelasanPasangan =
      item.nama === 'suami' || item.nama === 'istri'
        ? adaKeturunan
          ? meta.penjelasanAdaAnak
          : meta.penjelasanTanpaAnak
        : meta.penjelasan

    return {
      id: item.nama,
      label: meta.label,
      kategori: meta.kategori,
      jumlahOrang: item.jumlah_orang || 1,
      bagianHukum: item.bagian_hukum_waris,
      bagianTerhitung: item.bagian_terhitung,
      danaTotal: item.dana_didapat,
      danaPerOrang: item.dana_per_orang,
      porsiPersen: Number(porsiPersen.toFixed(2)),
      warna: paletWarna[idx % paletWarna.length],
      dalil: meta.dalil,
      khi: meta.khi,
      penjelasan: penjelasanPasangan || 'Ketentuan pembagian menurut syariat faraid.',
    }
  })

  const daftarTerhalang = (detailSolver.ahli_waris_terhalang || []).map((t) => {
    const meta = INFO_AHLI_WARIS[t.nama]
    return {
      id: t.nama,
      label: meta ? meta.label : t.nama.replace(/_/g, ' '),
      jumlahOrang: t.jumlah_orang,
      alasan: t.alasan,
    }
  })

  const sisaTidakTerbagi = Math.max(0, Number((hartaBersih - totalDanaTerdistribusi).toFixed(2)))

  return {
    ringkasanHarta: {
      hartaKotor,
      hartaBersama: hartaBersamaValid,
      bagianPasanganGonoGini,
      hartaPewaris,
      hutang,
      biayaPengurusan,
      wasiatInput: inputWasiat,
      wasiatDijalankan,
      wasiatDipotong,
      batasMaksWasiat,
      totalPengurang,
      hartaBersih,
      totalDanaTerdistribusi: Number(totalDanaTerdistribusi.toFixed(2)),
      sisaTidakTerbagi: sisaTidakTerbagi < 1 ? 0 : sisaTidakTerbagi,
    },
    daftarPenerima,
    daftarTerhalang,
    kasusKhusus: detailSolver.kasus_khusus || 'normal',
    catatanKhusus: detailSolver.catatan_khusus || [],
    asalMasalah: detailSolver.asal_masalah,
    asalMasalahAkhir: detailSolver.asal_masalah_akhir,
    totalPenerima: daftarPenerima.reduce((sum, p) => sum + p.jumlahOrang, 0),
    adaPenerima: daftarPenerima.length > 0,
  }
}

// Skenario Preset / Contoh Kasus Nyata
export const CONTOH_SKENARIO = [
  {
    judul: 'Keluarga Inti (Istri, Anak & Ibu)',
    deskripsi: 'Suami wafat meninggalkan istri, 2 anak laki-laki, 1 anak perempuan, dan seorang ibu.',
    gender: 'laki_laki',
    harta: 240000000,
    hutang: 10000000,
    biaya: 5000000,
    wasiat: 15000000,
    ahliWaris: {
      istri: 1,
      anak_laki_laki: 2,
      anak_perempuan: 1,
      ibu: 1,
      ayah: 0,
    },
  },
  {
    judul: 'Istri Wafat (Suami, Anak Pr & Ayah)',
    deskripsi: 'Istri wafat meninggalkan suami, 1 anak perempuan tunggal, dan ayah kandung (1/6 + sisa).',
    gender: 'perempuan',
    harta: 120000000,
    hutang: 0,
    biaya: 4000000,
    wasiat: 0,
    ahliWaris: {
      suami: 1,
      anak_perempuan: 1,
      ayah: 1,
      ibu: 0,
    },
  },
  {
    judul: 'Pewaris Tanpa Anak (Kalalah)',
    deskripsi: 'Suami wafat tanpa anak, meninggalkan istri, ibu, dan 2 saudara laki-laki kandung.',
    gender: 'laki_laki',
    harta: 180000000,
    hutang: 0,
    biaya: 5000000,
    wasiat: 0,
    ahliWaris: {
      istri: 1,
      ibu: 1,
      saudara_kandung: 2,
    },
  },
]

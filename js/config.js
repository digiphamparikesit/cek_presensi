// ============================================================
// js/config.js
// ============================================================

export const DEFAULT_RULES = {
  // Jendela pencarian scan (detik diubah ke menit)
  toleransi_awal_masuk:   { menit: 240 },
  toleransi_akhir_masuk:  { menit: 240 },
  toleransi_awal_keluar:  { menit: 60  },
  toleransi_akhir_keluar: { menit: 240 },

  // Ambang keterlambatan (TL)
  tl1_max_menit: { menit: 30 },
  tl2_max_menit: { menit: 60 },
  tl3_max_menit: { menit: 90 },
  tl4_max_menit: { menit: 120 },

  // Ambang pulang cepat (PSW)
  psw1_max_menit: { menit: 30 },
  psw2_max_menit: { menit: 60 },
  psw3_max_menit: { menit: 90 },
  psw4_max_menit: { menit: 120 },

  // Perilaku
  abaikan_keluar_kosong: { aktif: true },
  telat_lebih_120:  'TMK',
  cepat_lebih_120:  'PSW4',
  kombinasi_telat_cepat: 'PILIH_TERBESAR',
};

export const STATUS = {
  HN:   { kode: 'HN',   label: 'Hadir Normal',             potongan: 0.00 },
  TL1:  { kode: 'TL1',  label: 'Terlambat 1-30 menit',     potongan: 0.50 },
  TL2:  { kode: 'TL2',  label: 'Terlambat 31-60 menit',    potongan: 1.00 },
  TL3:  { kode: 'TL3',  label: 'Terlambat 61-90 menit',    potongan: 1.25 },
  TL4:  { kode: 'TL4',  label: 'Terlambat 91-120 menit',   potongan: 1.50 },
  PSW1: { kode: 'PSW1', label: 'Pulang Cepat 1-30 menit',  potongan: 0.50 },
  PSW2: { kode: 'PSW2', label: 'Pulang Cepat 31-60 menit', potongan: 1.00 },
  PSW3: { kode: 'PSW3', label: 'Pulang Cepat 61-90 menit', potongan: 1.25 },
  PSW4: { kode: 'PSW4', label: 'Pulang Cepat 91-120 menit',potongan: 1.50 },
  SKT:  { kode: 'SKT',  label: 'Sakit',                    potongan: 0.00 },
  TMK:  { kode: 'TMK',  label: 'Tidak Masuk Kerja',        potongan: 3.00 },
  LIBUR:{ kode: 'LIBUR',label: 'Libur Rutin',              potongan: 0.00 },
  IZIN: { kode: 'IZIN', label: 'Izin',                     potongan: 0.00 },
  CUTI: { kode: 'CUTI', label: 'Cuti',                     potongan: 0.00 },
  DL:   { kode: 'DL',   label: 'Dinas Luar',               potongan: 0.00 },
};

export const NILAI_KOSONG = new Set([
  '', '-', 'No Record', 'Libur Rutin', 'LIBUR RUTIN',
  'null', 'NULL', 'undefined',
]);

export const SHIFT_MAP = {
  'SHIF PAGI':   'PAGI',
  'SHIF SORE':   'SORE',
  'SHIF MALAM':  'MALAM',
  'REGULER':     'REG',
  'REG':         'REG',
  'NON SHIFT':   'REG',
  'LIBUR RUTIN': 'LIBUR',
};

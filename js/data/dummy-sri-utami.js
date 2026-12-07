// ============================================================
// js/data/dummy-sri-utami.js
// Data contoh FIKTIF untuk mode DEMO (tampil bila belum ada data tersimpan).
// Nama file dan nama export dipertahankan supaya import di
// perbandinganUI.js tidak perlu diubah.
// ============================================================

export const SRI_UTAMI = {
  nip:        '199001012020012001',
  nama:       'PEGAWAI CONTOH',
  opd:        'RSUD Contoh',
  unor:       'Bidang Contoh',
  groupShift: 'Instalasi Contoh',
  periode:    '2026-11',
};

const LIBUR = {
  praktis:  { masuk: null, keluar: null, jadwalMasuk: null, jadwalKeluar: null, status: '-', potongan: 0 },
  presensi: { masuk: 'Libur Rutin', keluar: 'Libur Rutin', jadwalMasuk: null, jadwalKeluar: null },
};

export const SRI_UTAMI_ROWS = [
  { tanggal: '2026-11-01', shiftNama: 'SHIF SORE', shiftKode: 'REG', shiftSelesai: true,
    praktis:  { masuk: '14:36', keluar: '21:40', jadwalMasuk: '14:30', jadwalKeluar: '21:30', status: 'TL1', potongan: 0.50 },
    presensi: { masuk: '14:36:10', keluar: '21:41:02', jadwalMasuk: '14:30', jadwalKeluar: '21:30' } },

  { tanggal: '2026-11-02', shiftNama: 'SHIF PAGI', shiftKode: 'REG', shiftSelesai: true,
    praktis:  { masuk: null, keluar: '14:45', jadwalMasuk: '07:30', jadwalKeluar: '14:30', status: 'TL4', potongan: 1.50 },
    presensi: { masuk: '07:41:20', keluar: '14:45:11', jadwalMasuk: '07:30', jadwalKeluar: '14:30' } },

  { tanggal: '2026-11-03', shiftNama: 'SHIF MALAM', shiftKode: 'MALAM', shiftSelesai: true,
    praktis:  { masuk: '21:25', keluar: '07:40', jadwalMasuk: '21:30', jadwalKeluar: '07:30', status: 'HN', potongan: 0 },
    presensi: { masuk: '21:25:44', keluar: '07:40:30', jadwalMasuk: '21:30', jadwalKeluar: '07:30' } },

  { tanggal: '2026-11-04', shiftNama: 'LIBUR RUTIN', shiftKode: 'LIBUR', shiftSelesai: false, ...LIBUR },
  { tanggal: '2026-11-05', shiftNama: 'LIBUR RUTIN', shiftKode: 'LIBUR', shiftSelesai: false, ...LIBUR },

  { tanggal: '2026-11-06', shiftNama: 'SHIF PAGI', shiftKode: 'REG', shiftSelesai: true,
    praktis:  { masuk: '08:05', keluar: '14:35', jadwalMasuk: '07:30', jadwalKeluar: '14:30', status: 'TL2', potongan: 1.00 },
    presensi: { masuk: '08:05:30', keluar: '14:36:00', jadwalMasuk: '07:30', jadwalKeluar: '14:30' } },

  { tanggal: '2026-11-07', shiftNama: 'SHIF SORE', shiftKode: 'REG', shiftSelesai: true,
    praktis:  { masuk: '14:25', keluar: '21:38', jadwalMasuk: '14:30', jadwalKeluar: '21:30', status: 'HN', potongan: 0 },
    presensi: { masuk: '14:26:15', keluar: null, jadwalMasuk: '14:30', jadwalKeluar: '21:30' } },

  { tanggal: '2026-11-08', shiftNama: 'SHIF SORE', shiftKode: 'REG', shiftSelesai: true,
    praktis:  { masuk: null, keluar: null, jadwalMasuk: '14:30', jadwalKeluar: '21:30', status: 'TMK', potongan: 3.00 },
    presensi: { masuk: 'No Record', keluar: 'No Record', jadwalMasuk: '14:30', jadwalKeluar: '21:30' } },
];

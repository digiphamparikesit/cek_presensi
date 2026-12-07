// ============================================================
// js/core/norecord.js   (Modul 10b)
// "No Record" di PRESENSI = staf tidak ceklok pada hari itu atau ada
// kendala server. Teks ini DITAMPILKAN dan DIHITUNG sebagai informasi.
// Tidak memengaruhi status maupun potongan (HN/TL/PSW/TMK tetap sama).
//
// Aturan hitung (per hari, bukan per sel):
//   - satu baris dihitung 1 hari bila scan masuk ATAU scan keluar No Record
//   - scan masuk No Record hanya dihitung bila shift sudah mulai
//   - scan keluar No Record hanya dihitung bila shift sudah selesai
//   - baris LIBUR tidak pernah dihitung
// ============================================================

import { normalisasiJam } from './normalize.js';

export function adalahNoRecord(nilai) {
  return String(nilai ?? '').trim().toLowerCase() === 'no record';
}

/** Apakah shift pada tanggal itu sudah mulai (jadwal masuk sudah lewat)? */
export function shiftSudahMulai(tanggal, jadwalMasuk, sekarang = new Date()) {
  const [y, m, d] = String(tanggal).split('-').map(Number);
  if (!y || !m || !d) return false;
  const jam = normalisasiJam(jadwalMasuk);
  if (jam == null) return new Date(y, m - 1, d) <= sekarang;    // tanpa jadwal: hari itu sudah dimulai
  const [hh, mm, ss] = jam.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, ss) <= sekarang;
}

/**
 * row: baris data mentah ({ tanggal, shiftKode, shiftSelesai, praktis, presensi }).
 * Hasil: { masuk, keluar }     -> teks sumber memang "No Record" (untuk ditampilkan)
 *        { hitungMasuk, hitungKeluar, hari } -> yang ikut dihitung
 */
export function analisaNoRecord(row, sekarang = new Date()) {
  const r = row.presensi ?? {};
  const masuk = adalahNoRecord(r.masuk);
  const keluar = adalahNoRecord(r.keluar);

  if (row.shiftKode === 'LIBUR') {
    return { masuk, keluar, hitungMasuk: false, hitungKeluar: false, hari: false };
  }

  const jadwalMasuk = row.praktis?.jadwalMasuk ?? r.jadwalMasuk;
  const hitungMasuk = masuk && shiftSudahMulai(row.tanggal, jadwalMasuk, sekarang);
  const hitungKeluar = keluar && row.shiftSelesai !== false;
  return { masuk, keluar, hitungMasuk, hitungKeluar, hari: hitungMasuk || hitungKeluar };
}

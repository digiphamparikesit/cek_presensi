// ============================================================
// js/core/temuan.js   (Modul 11a)
// Mengumpulkan semua hari yang bermasalah (konflik K1-K7) dalam satu
// bulan menjadi daftar kerja, dan mengubahnya ke teks tab untuk Excel.
// ============================================================

import { prosesBaris } from './hitung.js';
import { bangunPetaShift } from './jadwal.js';

export const LABEL_TEMUAN = Object.freeze({
  K1: 'Kedua sumber kosong padahal ada jadwal',
  K2: 'Scan masuk hanya ada di satu sumber',
  K3: 'Scan keluar hanya ada di satu sumber',
  K4: 'Status PRAKTIS berbeda dengan hasil',
  K5: 'Potongan PRAKTIS berbeda dengan hasil',
  K6: 'Jadwal PRAKTIS dan PRESENSI berbeda',
  K7: 'Jam scan tidak sesuai jadwal (kemungkinan tukar shift)',
  K8: 'Jadwal libur tetapi ada scan jam (kemungkinan tukar shift)',
});

export const URUTAN_KODE = Object.keys(LABEL_TEMUAN);

const jam = v => (v == null || String(v).trim() === '' ? '—' : String(v));

/**
 * @param data       { periode, rows } satu bulan
 * @param overrides  { nip: { tanggal: { masuk, keluar } } }
 * @returns daftar temuan, satu entri per (hari, jenis), urut nama lalu tanggal
 */
export function kumpulkanTemuan(data, overrides = {}, sekarang = new Date(), koreksi = {}) {
  const petaShift = bangunPetaShift(data.rows);
  const hasil = [];
  for (const row of data.rows) {
    const h = prosesBaris(row, overrides[row.nip] ?? {}, sekarang, { petaShift, koreksi: koreksi[row.nip] ?? {} });
    for (const k of h.konflik) {
      hasil.push({
        periode: data.periode,
        nip: row.nip,
        nama: row.nama ?? '-',
        unor: row.praktis?.unor || '-',
        tanggal: row.tanggal,
        shift: row.shiftNama ?? '',
        kode: k.kode,
        jenis: LABEL_TEMUAN[k.kode] ?? k.kode,
        pesan: k.pesan ?? '',
        praktisMasuk: jam(row.praktis?.masuk ?? row.praktis?.ketMasuk),
        praktisKeluar: jam(row.praktis?.keluar ?? row.praktis?.ketKeluar),
        presensiMasuk: jam(row.presensi?.masuk ?? row.presensi?.ketMasuk),
        presensiKeluar: jam(row.presensi?.keluar ?? row.presensi?.ketKeluar),
        dipilihMasuk: jam(h.hasilMasuk?.waktu),
        dipilihKeluar: jam(h.hasilKeluar?.waktu ?? (h.hasilKeluar?.diabaikan ? '(diabaikan)' : null)),
      });
    }
  }
  return hasil.sort((a, b) =>
    a.nama.localeCompare(b.nama, 'id') || a.tanggal.localeCompare(b.tanggal) ||
    a.kode.localeCompare(b.kode));
}

/** { K1: n, ..., K7: n } untuk daftar yang diberikan. */
export function hitungPerKode(daftar) {
  const h = {};
  URUTAN_KODE.forEach(k => { h[k] = 0; });
  daftar.forEach(t => { h[t.kode] = (h[t.kode] ?? 0) + 1; });
  return h;
}

const KOLOM_TSV = [
  ['Periode', t => t.periode],
  ['Tanggal', t => t.tanggal],
  ['Nama', t => t.nama],
  ['NIP', t => t.nip],
  ['UNOR', t => t.unor],
  ['Shift', t => t.shift],
  ['Kode', t => t.kode],
  ['Jenis', t => t.jenis],
  ['Penjelasan', t => t.pesan],
  ['PRAKTIS Masuk', t => t.praktisMasuk],
  ['PRAKTIS Keluar', t => t.praktisKeluar],
  ['PRESENSI Masuk', t => t.presensiMasuk],
  ['PRESENSI Keluar', t => t.presensiKeluar],
  ['Dipilih Masuk', t => t.dipilihMasuk],
  ['Dipilih Keluar', t => t.dipilihKeluar],
];

/** Teks dipisah tab dengan baris judul; siap ditempel ke Excel. */
export function temuanKeTsv(daftar) {
  const bersih = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const baris = [KOLOM_TSV.map(([judul]) => judul).join('\t')];
  for (const t of daftar) baris.push(KOLOM_TSV.map(([, f]) => bersih(f(t))).join('\t'));
  return baris.join('\n');
}

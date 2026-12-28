// ============================================================
// js/core/ringkasPegawai.js
// Ringkasan kehadiran per pegawai untuk satu bulan (dipakai halaman Tren).
// Aturannya sama persis dengan Dashboard: prosesBaris + ringkasBaris dari hitung.js.
// ============================================================

import { prosesBaris, ringkasBaris } from './hitung.js';
import { bangunPetaShift } from './jadwal.js';
import { jenisDari } from './jenisPegawai.js';

/** data = hasil muatPeriode; overrides dan koreksi = hasil muatSemuaOverride / muatSemuaKoreksi. */
export function hitungPegawai(data, overrides = {}, koreksi = {}, petaJenis = new Map()) {
  const sekarang = new Date();
  const petaShift = bangunPetaShift(data.rows);
  const peta = new Map();
  for (const row of data.rows) {
    if (!peta.has(row.nip)) peta.set(row.nip, { nip: row.nip, nama: row.nama ?? '-', unor: row.praktis?.unor || '-', rows: [] });
    peta.get(row.nip).rows.push(row);
  }
  return [...peta.values()].map(p => {
    const ov = overrides[p.nip] ?? {};
    const hasil = p.rows.map(r => prosesBaris(r, ov, sekarang, { petaShift, koreksi: koreksi[p.nip] ?? {} }));
    return {
      nip: p.nip, nama: p.nama, unor: p.unor, jenis: jenisDari(p.nip, petaJenis),
      adaPraktis: p.rows.some(r => r.adaPraktis !== false),
      // Pegawai yang hanya ada di PRAKTIS tetap punya baris PRESENSI kosong di database, bertanda
      // nama shift "(tidak ada di PRESENSI)". Baris seperti itu tidak dihitung sebagai data PRESENSI.
      adaPresensi: p.rows.some(r => r.adaPresensi !== false && !String(r.shiftNama ?? '').startsWith('(')),
      ...ringkasBaris(hasil),
    };
  });
}

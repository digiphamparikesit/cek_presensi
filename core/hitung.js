// ============================================================
// js/core/hitung.js   (Modul 10c)
// Perhitungan bersama untuk halaman Perbandingan dan Dashboard.
// Satu sumber aturan supaya angka di kedua halaman selalu sama.
// ============================================================

import { pilihMasuk, pilihKeluar, deteksiKonflik } from './pilih.js';
import { hitungStatus, hitungMenitTelat, hitungMenitCepat } from './status.js';
import { DEFAULT_RULES } from '../config.js';
import { normalisasiJam } from './normalize.js';
import { analisaNoRecord } from './norecord.js';

/** Status yang punya hitungan sendiri di kartu ringkasan / kolom dashboard. */
export const STATUS_DIHITUNG = ['HN', 'TL1', 'TL2', 'TL3', 'TL4', 'PSW1', 'PSW2', 'PSW3', 'PSW4', 'TMK', 'LIBUR'];

/**
 * Proses satu baris data mentah menjadi baris hasil (jam terpilih, status, konflik, No Record).
 * @param row         baris mentah { tanggal, shiftKode, shiftNama, shiftSelesai, praktis, presensi }
 * @param overridePeg override pegawai itu: { 'YYYY-MM-DD': { masuk, keluar } }
 * @param sekarang    waktu acuan untuk aturan No Record
 */
export function prosesBaris(row, overridePeg = {}, sekarang = new Date()) {
  const { tanggal, shiftKode, shiftSelesai } = row;
  const p = row.praktis  ?? {};
  const r = row.presensi ?? {};

  const jamMasukP  = normalisasiJam(p.masuk);
  const jamKeluarP = normalisasiJam(p.keluar);
  const jamMasukR  = normalisasiJam(r.masuk);
  const jamKeluarR = normalisasiJam(r.keluar);

  const ov = overridePeg[tanggal] ?? {};

  // ---- Pilih masuk
  let hasilMasuk;
  if (ov.masuk) {
    hasilMasuk = {
      sumber: ov.masuk,
      waktu: ov.masuk === 'PRAKTIS' ? jamMasukP : jamMasukR,
      override: true,
    };
  } else {
    hasilMasuk = pilihMasuk(jamMasukP, jamMasukR);
  }

  // ---- Pilih keluar
  let hasilKeluar;
  if (ov.keluar) {
    hasilKeluar = {
      sumber: ov.keluar,
      waktu: ov.keluar === 'PRAKTIS' ? jamKeluarP : jamKeluarR,
      override: true,
    };
  } else {
    hasilKeluar = pilihKeluar(jamKeluarP, jamKeluarR, shiftSelesai);
  }

  // ---- Telat & cepat
  const menitTelat = hitungMenitTelat(p.jadwalMasuk, hasilMasuk.waktu, shiftKode);
  const menitCepat = hitungMenitCepat(
    p.jadwalKeluar ?? r.jadwalKeluar,
    hasilKeluar.waktu,
    shiftKode,
    p.jadwalMasuk ?? r.jadwalMasuk
  );

  // ---- Keterangan dari teks di kolom scan PRESENSI (mis. "Cuti", "Sakit")
  const keterangan = [r.masuk, r.keluar]
    .filter(v => typeof v === 'string' && /cuti|sakit|izin|dinas/i.test(v))
    .join(' ');

  // ---- Status final
  const statusFinal = hitungStatus({
    adaMasuk: !!hasilMasuk.waktu,
    adaKeluar: !!hasilKeluar.waktu,
    menitTelat,
    menitCepat,
    shiftKode,
    shiftSelesai,
    keterangan,
    aturan: DEFAULT_RULES,
  });

  // ---- Konflik
  const konflik = deteksiKonflik({
    praktis: p,
    presensi: r,
    hasilMasuk,
    hasilKeluar,
    statusPraktis: p.status && p.status !== '-' ? p.status : null,
    statusFinal: statusFinal.kode,
    potonganPraktis: Number(p.potongan ?? 0),
    potonganFinal: statusFinal.potongan,
  });

  return {
    ...row,
    jamMasukP, jamKeluarP, jamMasukR, jamKeluarR,
    hasilMasuk, hasilKeluar,
    menitTelat, menitCepat,
    statusFinal, konflik,
    noRecord: analisaNoRecord(row, sekarang),     // hanya informasi, tidak memengaruhi status
    adaOverride: !!(ov.masuk || ov.keluar),
  };
}

/**
 * Ringkasan dari baris-baris hasil prosesBaris (satu pegawai, satu bulan).
 * Kunci: hadir, HN, TL1..TL4, PSW1..PSW4, TMK, LIBUR, noRecord, potongan, konflik.
 */
export function ringkasBaris(rowsHasil) {
  const h = { hadir: 0 };
  STATUS_DIHITUNG.forEach(k => { h[k] = 0; });
  h.noRecord = 0;
  h.potongan = 0;
  h.konflik = 0;

  for (const x of rowsHasil) {
    if (x.hasilMasuk.waktu) h.hadir++;
    const kode = x.statusFinal.kode;
    if (STATUS_DIHITUNG.includes(kode)) h[kode]++;
    h.potongan += x.statusFinal.potongan;
    if (x.konflik.length > 0) h.konflik++;
    if (x.noRecord?.hari) h.noRecord++;
  }
  h.potongan = Math.round(h.potongan * 100) / 100;
  return h;
}

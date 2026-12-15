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
import { deteksiJadwal, kodeIzinBaris } from './jadwal.js';

/** Status yang punya hitungan sendiri di kartu ringkasan / kolom dashboard. */
export const STATUS_DIHITUNG = [
  'HN', 'TL1', 'TL2', 'TL3', 'TL4', 'PSW1', 'PSW2', 'PSW3', 'PSW4',
  'TMK', 'LIBUR', 'CUTI', 'SKT', 'IZIN', 'DL',
];

// Status yang memang tidak punya scan, sehingga K1 tidak relevan
const TANPA_SCAN = ['LIBUR', 'CUTI', 'SKT', 'IZIN', 'DL'];

const hhmmDari = jam => (jam ? String(jam).slice(0, 5) : null);

function keteranganIzin(row) {
  const p = row.praktis ?? {};
  const r = row.presensi ?? {};
  return [kodeIzinBaris(row), p.keterangan, r.keterangan].filter(Boolean).join(' ');
}

/**
 * Keadaan koreksi dibanding data terbaru (membandingkan sampai menit):
 *   'aktif'      data masih seperti saat dikoreksi, koreksi dipakai
 *   'tercermin'  data terbaru sudah memuat jam yang sama dengan koreksi (koreksi bisa dihapus)
 *   'berubah'    data berubah sejak dikoreksi dan belum sama dengan koreksi (periksa ulang)
 */
export function keadaanKoreksi(kr, waktuAsliMasuk, waktuAsliKeluar) {
  const bagian = [];
  for (const sisi of ['masuk', 'keluar']) {
    if (!kr?.[sisi]) continue;
    const kini = hhmmDari(sisi === 'masuk' ? waktuAsliMasuk : waktuAsliKeluar);
    const asal = hhmmDari(kr.asal?.[sisi]);
    const koreksi = hhmmDari(kr[sisi]);
    if (kini != null && kini === koreksi) bagian.push('tercermin');
    else if (kini !== asal) bagian.push('berubah');
    else bagian.push('aktif');
  }
  if (bagian.length && bagian.every(b => b === 'tercermin')) return 'tercermin';
  if (bagian.includes('berubah')) return 'berubah';
  return 'aktif';
}

/**
 * Proses satu baris data mentah menjadi baris hasil (jam terpilih, status, konflik, No Record).
 * @param row         baris mentah { tanggal, shiftKode, shiftNama, shiftSelesai, praktis, presensi }
 * @param overridePeg override pegawai itu: { 'YYYY-MM-DD': { masuk, keluar } }
 * @param sekarang    waktu acuan untuk aturan No Record
 * @param konteks     { petaShift, koreksi }  petaShift = hasil bangunPetaShift(...) untuk menebak tukar shift;
 *                    koreksi = koreksi jam pegawai itu { 'YYYY-MM-DD': { masuk, keluar, catatan, asal } }
 */
export function prosesBaris(row, overridePeg = {}, sekarang = new Date(), konteks = {}) {
  const { tanggal, shiftKode, shiftSelesai } = row;
  const p = row.praktis  ?? {};
  const r = row.presensi ?? {};

  const jamMasukP  = normalisasiJam(p.masuk);
  const jamKeluarP = normalisasiJam(p.keluar);
  const jamMasukR  = normalisasiJam(r.masuk);
  const jamKeluarR = normalisasiJam(r.keluar);

  const ov = overridePeg[tanggal] ?? {};
  const kr = konteks.koreksi?.[tanggal] ?? null;
  const krMasuk = kr?.masuk ? normalisasiJam(kr.masuk) : null;
  const krKeluar = kr?.keluar ? normalisasiJam(kr.keluar) : null;

  // Jam data sendiri (tanpa override/koreksi), untuk membandingkan koreksi dengan data terbaru
  const asliMasuk = pilihMasuk(jamMasukP, jamMasukR).waktu ?? null;
  const asliKeluar = pilihKeluar(jamKeluarP, jamKeluarR, shiftSelesai).waktu ?? null;

  // ---- Pilih masuk (koreksi > pilihan sumber > otomatis)
  let hasilMasuk;
  if (krMasuk) {
    hasilMasuk = { sumber: 'KOREKSI', waktu: krMasuk, koreksi: true };
  } else if (ov.masuk) {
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
  if (krKeluar) {
    hasilKeluar = { sumber: 'KOREKSI', waktu: krKeluar, koreksi: true };
  } else if (ov.keluar) {
    hasilKeluar = {
      sumber: ov.keluar,
      waktu: ov.keluar === 'PRAKTIS' ? jamKeluarP : jamKeluarR,
      override: true,
    };
  } else {
    // Hari libur yang ternyata ada scan masuk (tukar shift): jam keluarnya ikut ditampilkan,
    // bukan "(diabaikan)". Status tetap LIBUR; hanya penanda K8 yang muncul.
    const masukDiHariLibur = shiftKode === 'LIBUR' && (jamMasukP || jamMasukR);
    hasilKeluar = pilihKeluar(jamKeluarP, jamKeluarR, shiftSelesai || !!masukDiHariLibur);
  }

  // ---- Telat & cepat
  const menitTelat = hitungMenitTelat(p.jadwalMasuk, hasilMasuk.waktu, shiftKode);
  const menitCepat = hitungMenitCepat(
    p.jadwalKeluar ?? r.jadwalKeluar,
    hasilKeluar.waktu,
    shiftKode
  );

  // ---- Status final
  const statusFinal = hitungStatus({
    adaMasuk: !!hasilMasuk.waktu,
    adaKeluar: !!hasilKeluar.waktu,
    menitTelat,
    menitCepat,
    shiftKode,
    shiftSelesai,
    keterangan: keteranganIzin(row),
    aturan: DEFAULT_RULES,
  });

  // ---- Konflik: K1-K5 (hasil/scan berbeda) + K6-K7 (jadwal dan jam scan janggal)
  const konflik = [
    ...deteksiKonflik({
      praktis: p,
      presensi: r,
      hasilMasuk,
      hasilKeluar,
      statusPraktis: p.status && p.status !== '-' ? p.status : null,
      statusFinal: statusFinal.kode,
      potonganPraktis: Number(p.potongan ?? 0),
      potonganFinal: statusFinal.potongan,
    }),
    ...deteksiJadwal({ row, hasilMasuk, hasilKeluar, petaShift: konteks.petaShift }),
  ].filter(k => !(k.kode === 'K1' && TANPA_SCAN.includes(statusFinal.kode)));

  return {
    ...row,
    jamMasukP, jamKeluarP, jamMasukR, jamKeluarR,
    hasilMasuk, hasilKeluar,
    menitTelat, menitCepat,
    statusFinal, konflik,
    noRecord: noRecordSetelahKoreksi(analisaNoRecord(row, sekarang), krMasuk, krKeluar),
    waktuAsli: { masuk: asliMasuk, keluar: asliKeluar },
    koreksi: kr ? {
      masuk: krMasuk, keluar: krKeluar,
      catatan: kr.catatan ?? '', diubahPada: kr.diubahPada ?? null,
      asal: kr.asal ?? null,
      keadaan: keadaanKoreksi({ ...kr, masuk: krMasuk, keluar: krKeluar }, asliMasuk, asliKeluar),
    } : null,
    adaOverride: !!(ov.masuk || ov.keluar),
  };
}

// Sisi yang sudah dikoreksi tidak lagi dihitung sebagai No Record (masalahnya sudah diperbaiki)
function noRecordSetelahKoreksi(nr, krMasuk, krKeluar) {
  const hitungMasuk = nr.hitungMasuk && !krMasuk;
  const hitungKeluar = nr.hitungKeluar && !krKeluar;
  return { ...nr, hitungMasuk, hitungKeluar, hari: hitungMasuk || hitungKeluar };
}

/**
 * Ringkasan dari baris-baris hasil prosesBaris (satu pegawai, satu bulan).
 * Kunci: hadir, HN, TL1..TL4, PSW1..PSW4, TMK, LIBUR, noRecord, potongan, konflik,
 *        jadwalBerbeda (hari dengan K6), scanMenyimpang (hari dengan K7 atau K8),
 *        dikoreksi (hari yang punya koreksi jam).
 */
export function ringkasBaris(rowsHasil) {
  const h = { hadir: 0 };
  STATUS_DIHITUNG.forEach(k => { h[k] = 0; });
  h.noRecord = 0;
  h.potongan = 0;
  h.konflik = 0;
  h.jadwalBerbeda = 0;
  h.scanMenyimpang = 0;
  h.dikoreksi = 0;

  for (const x of rowsHasil) {
    if (x.hasilMasuk.waktu) h.hadir++;
    const kode = x.statusFinal.kode;
    if (STATUS_DIHITUNG.includes(kode)) h[kode]++;
    h.potongan += x.statusFinal.potongan;
    if (x.konflik.length > 0) h.konflik++;
    if (x.konflik.some(k => k.kode === 'K6')) h.jadwalBerbeda++;
    if (x.konflik.some(k => k.kode === 'K7' || k.kode === 'K8')) h.scanMenyimpang++;
    if (x.noRecord?.hari) h.noRecord++;
    if (x.koreksi) h.dikoreksi++;
  }
  h.potongan = Math.round(h.potongan * 100) / 100;
  return h;
}

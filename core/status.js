// ============================================================
// js/core/status.js
// ============================================================

import { DEFAULT_RULES, STATUS } from '../config.js';
import { kosong } from './normalize.js';

export function hitungStatus({ adaMasuk, adaKeluar, menitTelat = 0, menitCepat = 0, shiftKode, keterangan = '', shiftSelesai = true, aturan = DEFAULT_RULES }) {
  if (shiftKode === 'LIBUR') return status('LIBUR');

  const ket = String(keterangan || '').toUpperCase();
  if (ket.includes('SAKIT') || ket.includes('SKT')) return status('SKT');
  if (ket.includes('IZIN')) return status('IZIN');
  if (ket.includes('CUTI')) return status('CUTI');
  if (ket.includes('DINAS') || /\bDL\b/.test(ket)) return status('DL');

  if (!adaMasuk && !adaKeluar) {
    if (!shiftSelesai) return { ...status('HN'), catatan: 'shift belum selesai, diabaikan' };
    return status('TMK');
  }

  if (adaMasuk && !adaKeluar) {
    if (menitTelat <= 0) return { ...status('HN'), catatan: 'scan keluar kosong, diabaikan' };
    return statusDariTelat(menitTelat, aturan);
  }

  if (!adaMasuk && adaKeluar) {
    if (!shiftSelesai) return { ...status('HN'), catatan: 'scan masuk kosong, shift belum selesai' };
    return status('TMK'); 
  }

  const adaTelat = menitTelat > 0;
  const adaCepat = menitCepat > 0;

  if (!adaTelat && !adaCepat) return status('HN');

  const sTelat = adaTelat ? statusDariTelat(menitTelat, aturan) : null;
  const sCepat = adaCepat ? statusDariCepat(menitCepat, aturan) : null;

  if (sTelat && !sCepat) return sTelat;
  if (!sTelat && sCepat) return sCepat;

  const kebijakan = aturan.kombinasi_telat_cepat ?? 'PILIH_TERBESAR';

  if (kebijakan === 'JUMLAHKAN') {
    return { kode: 'MIX', potongan: +(sTelat.potongan + sCepat.potongan).toFixed(2), catatan: `Gabungan ${sTelat.kode} + ${sCepat.kode}`, gabungan: { telat: sTelat.kode, cepat: sCepat.kode } };
  }

  const menang = sCepat.potongan > sTelat.potongan ? sCepat : sTelat;
  const kalah  = menang === sTelat ? sCepat : sTelat;
  return {
    ...menang,
    catatan: `Kombinasi ${sTelat.kode} + ${sCepat.kode}; dipilih ${menang.kode}`,
    gabungan: { telat: sTelat.kode, cepat: sCepat.kode, dipilih: menang.kode, diabaikan: kalah.kode },
  };
}

function statusDariTelat(menit, aturan) {
  if (menit <= 0) return status('HN');
  if (menit <= aturan.tl1_max_menit.menit) return status('TL1');
  if (menit <= aturan.tl2_max_menit.menit) return status('TL2');
  if (menit <= aturan.tl3_max_menit.menit) return status('TL3');
  if (menit <= aturan.tl4_max_menit.menit) return status('TL4');
  const kebijakan = aturan.telat_lebih_120 ?? 'TMK';
  return kebijakan === 'TL4' ? status('TL4') : { ...status('TMK'), catatan: `telat ${Math.round(menit)} menit (>120)` };
}

function statusDariCepat(menit, aturan) {
  if (menit <= 0) return status('HN');
  if (menit <= aturan.psw1_max_menit.menit) return status('PSW1');
  if (menit <= aturan.psw2_max_menit.menit) return status('PSW2');
  if (menit <= aturan.psw3_max_menit.menit) return status('PSW3');
  if (menit <= aturan.psw4_max_menit.menit) return status('PSW4');
  const kebijakan = aturan.cepat_lebih_120 ?? 'PSW4';
  return kebijakan === 'TMK' ? { ...status('TMK'), catatan: `pulang cepat ${Math.round(menit)} menit (>120)` } : status('PSW4');
}

function status(kode) {
  const s = STATUS[kode];
  if (!s) throw new Error(`Kode status tidak dikenal: ${kode}`);
  return { kode: s.kode, potongan: s.potongan };
}

export function hitungMenitTelat(jadwalMasuk, masukFinal, shiftKode) {
  if (kosong(jadwalMasuk) || kosong(masukFinal)) return 0;
  const a = toMenit(jadwalMasuk);
  const b = toMenit(masukFinal);
  if (a == null || b == null) return 0;
  return Math.max(0, +(b - a).toFixed(2));
}

export function hitungMenitCepat(jadwalKeluar, keluarFinal, shiftKode, jadwalMasuk) {
  if (kosong(jadwalKeluar) || kosong(keluarFinal)) return 0;
  let a = toMenit(jadwalKeluar);
  let b = toMenit(keluarFinal);
  if (a == null || b == null) return 0;

  if (shiftKode === 'MALAM') {
    const m = toMenit(jadwalMasuk);
    if (m != null) {
      // shift melewati tengah malam: jadwal keluar jatuh di hari berikutnya
      a += 24 * 60;
      if (b < m) b += 24 * 60;
    } else {
      if (a < 12 * 60) a += 24 * 60;
      if (b < 12 * 60) b += 24 * 60;
    }
  }
  return Math.max(0, +(a - b).toFixed(2));
}

function toMenit(val) {
  if (kosong(val)) return null;
  const s = String(val);
  const timePart = s.includes('T') ? s.split('T')[1] : s;
  const m = timePart.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return (+m[1]) * 60 + (+m[2]) + (+(m[3] ?? 0)) / 60;
}

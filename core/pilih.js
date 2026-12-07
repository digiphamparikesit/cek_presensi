// ============================================================
// js/core/pilih.js
// ============================================================

import { kosong } from './normalize.js';

export const SUMBER = Object.freeze({
  PRAKTIS:  'PRAKTIS',
  PRESENSI: 'PRESENSI',
  MANUAL:   'MANUAL',
});

export function isLibur(praktis) {
  if (!praktis) return false;
  return kosong(praktis.jadwalMasuk) && kosong(praktis.jadwalKeluar);
}

function keMenit(jam) {
  if (!jam) return 0;
  const parts = String(jam).split(':');
  const h = Number(parts[0]) || 0;
  const m = Number(parts[1]) || 0;
  const s = Number(parts[2]) || 0;
  return h * 60 + m + s / 60;
}

export function pilihMasuk(jamPraktis, jamPresensi) {
  const kandidat = [];
  if (!kosong(jamPraktis))  kandidat.push({ sumber: SUMBER.PRAKTIS,  waktu: jamPraktis,  raw: jamPraktis });
  if (!kosong(jamPresensi)) kandidat.push({ sumber: SUMBER.PRESENSI, waktu: jamPresensi, raw: jamPresensi });

  if (kandidat.length === 0) return { waktu: null, sumber: null, kandidat };

  kandidat.sort((a, b) => keMenit(a.waktu) - keMenit(b.waktu)); 
  return { waktu: kandidat[0].waktu, sumber: kandidat[0].sumber, kandidat };
}

export function pilihKeluar(jamPraktis, jamPresensi, shiftSelesai = true) {
  if (!shiftSelesai) {
    return { waktu: null, sumber: null, kandidat: [], diabaikan: true, alasan: 'shift belum selesai' };
  }

  const kandidat = [];
  if (!kosong(jamPraktis))  kandidat.push({ sumber: SUMBER.PRAKTIS,  waktu: jamPraktis,  raw: jamPraktis });
  if (!kosong(jamPresensi)) kandidat.push({ sumber: SUMBER.PRESENSI, waktu: jamPresensi, raw: jamPresensi });

  if (kandidat.length === 0) return { waktu: null, sumber: null, kandidat, diabaikan: false };

  kandidat.sort((a, b) => keMenit(b.waktu) - keMenit(a.waktu)); 
  return { waktu: kandidat[0].waktu, sumber: kandidat[0].sumber, kandidat, diabaikan: false };
}

export function deteksiKonflik({ praktis, presensi, hasilMasuk, hasilKeluar, statusPraktis, statusFinal, potonganPraktis, potonganFinal }) {
  const konflik = [];
  const jadwalAda = praktis && !kosong(praktis.jadwalMasuk);

  if (jadwalAda && !hasilMasuk.sumber && !hasilKeluar.sumber && !hasilKeluar.diabaikan) {
    konflik.push({ kode: 'K1', pesan: 'Kedua sumber kosong padahal ada jadwal (TMK)' });
  }

  const adaP = praktis  && !kosong(praktis.masuk);
  const adaR = presensi && !kosong(presensi.masuk);
  if (adaP !== adaR && hasilMasuk.sumber) {
    konflik.push({ kode: 'K2', pesan: `Scan masuk hanya ada di ${adaP ? 'PRAKTIS' : 'PRESENSI'}` });
  }

  if (!hasilKeluar.diabaikan && hasilKeluar.sumber) {
    const adaPK = praktis  && !kosong(praktis.keluar);
    const adaRK = presensi && !kosong(presensi.keluar);
    if (adaPK !== adaRK) {
      konflik.push({ kode: 'K3', pesan: `Scan keluar hanya ada di ${adaPK ? 'PRAKTIS' : 'PRESENSI'}` });
    }
  }

  if (statusPraktis && statusFinal && statusPraktis !== statusFinal) {
    konflik.push({ kode: 'K4', pesan: `Status PRAKTIS (${statusPraktis}) ≠ FINAL (${statusFinal})` });
  }

  if (Number.isFinite(potonganPraktis) && Number.isFinite(potonganFinal) && Math.abs(potonganPraktis - potonganFinal) > 0.001) {
    konflik.push({ kode: 'K5', pesan: `Potongan PRAKTIS (${potonganPraktis}%) ≠ FINAL (${potonganFinal}%)` });
  }
  return konflik;
}

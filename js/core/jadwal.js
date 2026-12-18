// ============================================================
// js/core/jadwal.js   (Modul 11a)
// Mendeteksi data yang berbeda atau janggal pada JADWAL dan JAM SCAN,
// misalnya staf yang tukar shift sehingga jam otomatisnya tidak sesuai.
//
//   K6  Jadwal PRAKTIS tidak sama dengan jadwal PRESENSI
//   K7  Scan masuk/keluar jauh menyimpang dari jadwal hari itu
//       (disertai tebakan shift yang cocok dengan jam scan)
//   K8  Jadwal tertulis LIBUR tetapi ada scan masuk (mis. tukar shift)
//
// Ambang bisa diubah dengan menambahkan ATURAN_JADWAL di js/config.js
// (hanya kunci yang ingin diubah). Tanpa itu dipakai nilai bawaan di bawah.
// ============================================================

import * as konfig from '../config.js';
import { normalisasiJam } from './normalize.js';

export const ATURAN_JADWAL_BAWAAN = Object.freeze({
  selisih_jadwal_menit: 1,        // K6: jadwal dianggap berbeda mulai selisih ini
  masuk_menyimpang_menit: 120,    // K7: scan masuk lebih awal/lambat dari jadwal lebih dari ini
  keluar_lebih_awal_menit: 120,   // K7: scan keluar lebih awal dari jadwal lebih dari ini
  keluar_lebih_lama_menit: 180,   // K7: scan keluar lebih lama dari jadwal lebih dari ini
  cocok_shift_menit: 90,          // scan dianggap cocok dengan shift lain bila selisihnya sampai ini
});

export function aturanJadwal() {
  return { ...ATURAN_JADWAL_BAWAAN, ...(konfig.ATURAN_JADWAL ?? {}) };
}

// ------------------------------------------------------------
// Pembantu waktu (menit sejak 00:00)
// ------------------------------------------------------------
function keMenit(jam) {
  const n = normalisasiJam(jam);
  if (!n) return null;
  const [h, m, s] = n.split(':').map(Number);
  return h * 60 + m + s / 60;
}

const mod = (x, n) => ((x % n) + n) % n;

/** Selisih a - b pada lingkar 24 jam, hasil di antara -720 dan +720 menit. */
export function selisihMenit(a, b) {
  return mod(a - b + 720, 1440) - 720;
}

function hhmm(menit) {
  const t = Math.round(mod(menit, 1440));
  return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}

const bertanda = n => (n > 0 ? '+' : '') + Math.round(n);

/** Kode izin pada baris ini: 'CUTI' | 'SAKIT' | 'SKT' | 'IZIN' | '' */
export function kodeIzinBaris(row) {
  const p = row?.praktis ?? {};
  const r = row?.presensi ?? {};
  const teks = [
    row?.shiftKode, row?.shiftNama,
    p.jadwalMasuk, p.jadwalKeluar,
    r.jadwalMasuk, r.jadwalKeluar,
  ].filter(v => v != null && v !== '').join(' ').toUpperCase();
  return teks.match(/\b(CUTI|SAKIT|SKT|IZIN)\b/)?.[1] ?? '';
}

function uraikanJadwal(masuk, keluar) {
  if (masuk == null && keluar == null) return 'libur/tanpa jadwal';
  return `${masuk != null ? hhmm(masuk) : '?'}–${keluar != null ? hhmm(keluar) : '?'}`;
}

// ------------------------------------------------------------
// Peta shift: jam jadwal tiap nama shift, dipelajari dari data itu sendiri
// (jadwal yang paling sering muncul untuk nama shift tersebut)
// ------------------------------------------------------------
export function bangunPetaShift(rows) {
  const hitung = new Map();      // nama -> Map(kunci -> { masuk, keluar, n })
  for (const r of rows ?? []) {
    const nama = String(r.shiftNama ?? '').trim();
    if (!nama || r.shiftKode === 'LIBUR' || nama.startsWith('(')) continue;
    const masuk = keMenit(r.presensi?.jadwalMasuk ?? r.praktis?.jadwalMasuk);
    const keluar = keMenit(r.presensi?.jadwalKeluar ?? r.praktis?.jadwalKeluar);
    if (masuk == null || keluar == null) continue;
    const kunci = Math.round(masuk) + '-' + Math.round(keluar);
    if (!hitung.has(nama)) hitung.set(nama, new Map());
    const peta = hitung.get(nama);
    if (!peta.has(kunci)) peta.set(kunci, { masuk, keluar, n: 0 });
    peta.get(kunci).n++;
  }
  const hasil = {};
  for (const [nama, peta] of hitung) {
    const terbanyak = [...peta.values()].sort((a, b) => b.n - a.n)[0];
    hasil[nama] = { nama, masuk: terbanyak.masuk, keluar: terbanyak.keluar, n: terbanyak.n };
  }
  return hasil;
}

function tebakShift(scanMasuk, scanKeluar, petaShift, namaSekarang, A) {
  let terbaik = null;
  for (const s of Object.values(petaShift ?? {})) {
    if (s.nama === namaSekarang) continue;
    const bm = scanMasuk != null ? Math.abs(selisihMenit(scanMasuk, s.masuk)) : null;
    const bk = scanKeluar != null ? Math.abs(selisihMenit(scanKeluar, s.keluar)) : null;
    if (bm == null && bk == null) continue;
    if ((bm != null && bm > A.cocok_shift_menit) || (bk != null && bk > A.cocok_shift_menit)) continue;
    const skor = (bm ?? 0) + (bk ?? 0);
    if (!terbaik || skor < terbaik.skor) terbaik = { s, skor };
  }
  return terbaik?.s ?? null;
}

// ------------------------------------------------------------
// Deteksi untuk satu baris
// row: baris data mentah; hasilMasuk/hasilKeluar: jam terpilih (sesudah override)
// ------------------------------------------------------------
export function deteksiJadwal({ row, hasilMasuk, hasilKeluar, petaShift }) {
  const temuan = [];
  if (!row) return temuan;
  const A = aturanJadwal();
  const p = row.praktis ?? {};
  const r = row.presensi ?? {};

  // ---- K8: jadwal libur tetapi ada scan MASUK jam sungguhan di salah satu sumber.
  // (Scan keluar saja tidak cukup: bisa sisa shift malam kemarin.)
  if (row.shiftKode === 'LIBUR') {
    const mP = keMenit(p.masuk), mR = keMenit(r.masuk);
    if (mP == null && mR == null) return temuan;
    const kP = keMenit(p.keluar), kR = keMenit(r.keluar);
    const masukTerawal = Math.min(...[mP, mR].filter(x => x != null));
    const keluarTerakhir = [kP, kR].filter(x => x != null);
    const keluarTerlama = keluarTerakhir.length ? Math.max(...keluarTerakhir) : null;
    const sumber = (m, k) => `${m != null ? hhmm(m) : '?'}–${k != null ? hhmm(k) : '?'}`;
    const bagian = [];
    if (mP != null || kP != null) bagian.push(`PRAKTIS ${sumber(mP, kP)}`);
    if (mR != null || kR != null) bagian.push(`PRESENSI ${sumber(mR, kR)}`);
    let pesan = `Jadwal libur (${row.shiftNama || 'LIBUR'}) tetapi ada scan: ${bagian.join(', ')}`;
    if (petaShift && Object.keys(petaShift).length) {
      const cocok = tebakShift(masukTerawal, keluarTerlama, petaShift, row.shiftNama, A);
      pesan += cocok
        ? `. Kemungkinan tukar shift: jam scan cocok dengan ${cocok.nama} (${hhmm(cocok.masuk)}–${hhmm(cocok.keluar)})`
        : '. Jam scan tidak cocok dengan shift mana pun yang dikenal';
    }
    temuan.push({ kode: 'K8', pesan });
    return temuan;
  }

  // Hari cuti/sakit/izin: tidak ada jam jadwal yang bisa dibandingkan, lewati K6 dan K7
  if (kodeIzinBaris(row)) return temuan;
  const pm = keMenit(p.jadwalMasuk), pk = keMenit(p.jadwalKeluar);
  const rm = keMenit(r.jadwalMasuk), rk = keMenit(r.jadwalKeluar);

  // ---- K6: jadwal PRAKTIS berbeda dengan jadwal PRESENSI
  // Baris yang tidak punya sisi PRESENSI sama sekali dilewati (sudah dilaporkan saat input).
  const tanpaPresensi = String(row.shiftNama ?? '').startsWith('(');
  if (!tanpaPresensi) {
    const beda = (a, b) => (a == null) !== (b == null) ||
      (a != null && b != null && Math.abs(selisihMenit(a, b)) >= A.selisih_jadwal_menit);
    if (beda(pm, rm) || beda(pk, rk)) {
      temuan.push({
        kode: 'K6',
        pesan: `Jadwal PRAKTIS ${uraikanJadwal(pm, pk)} ≠ PRESENSI ${uraikanJadwal(rm, rk)}` +
               (row.shiftNama ? ` (${row.shiftNama})` : ''),
      });
    }
  }

  // ---- K7: scan jauh dari jadwal (jadwal acuan = PRAKTIS bila ada, sama dengan perhitungan status)
  const jm = pm ?? rm;
  const jk = pk ?? rk;
  const sm = keMenit(hasilMasuk?.waktu);
  const sk = keMenit(hasilKeluar?.waktu);
  const dm = sm != null && jm != null ? selisihMenit(sm, jm) : null;
  const dk = sk != null && jk != null ? selisihMenit(sk, jk) : null;
  const masukAneh = dm != null && Math.abs(dm) > A.masuk_menyimpang_menit;
  const keluarAneh = dk != null && (dk < -A.keluar_lebih_awal_menit || dk > A.keluar_lebih_lama_menit);

  if (masukAneh || keluarAneh) {
    const bagian = [];
    if (masukAneh) bagian.push(`scan masuk ${hhmm(sm)} (${bertanda(dm)} menit dari jadwal ${hhmm(jm)})`);
    if (keluarAneh) bagian.push(`scan keluar ${hhmm(sk)} (${bertanda(dk)} menit dari jadwal ${hhmm(jk)})`);
    let pesan = `Jam scan tidak sesuai jadwal ${row.shiftNama || ''}: ${bagian.join(', ')}`.replace('jadwal :', 'jadwal:');

    if (petaShift && Object.keys(petaShift).length) {
      const cocok = tebakShift(sm, sk, petaShift, row.shiftNama, A);
      pesan += cocok
        ? `. Kemungkinan tukar shift: jam scan cocok dengan ${cocok.nama} (${hhmm(cocok.masuk)}–${hhmm(cocok.keluar)})`
        : '. Jam scan tidak cocok dengan shift mana pun yang dikenal';
    }
    temuan.push({ kode: 'K7', pesan });
  }
  return temuan;
}

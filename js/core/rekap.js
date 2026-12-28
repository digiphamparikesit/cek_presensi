// ============================================================
// js/core/rekap.js
// Perhitungan murni (tanpa tampilan, tanpa database) untuk halaman Rekap:
// ringkasan masalah kehadiran per kelompok (UNOR atau jenis pegawai) untuk satu bulan,
// dengan pembanding bulan lain bila ada.
// ============================================================

import { UKURAN } from './tren.js';

export const DASAR = {
  unor:  { label: 'UNOR' },
  jenis: { label: 'Jenis pegawai' },
};
const LABEL_JENIS = { ASN: 'ASN', BLUD: 'BLUD (non-ASN)' };
export const TANPA_UNOR = 'Tanpa UNOR';

const bulat = n => Math.round(n * 100) / 100;

/** Kunci (dipakai tautan ke Dashboard) dan label tampilan satu pegawai untuk dasar tertentu. */
export function kelompokDari(p, dasar) {
  if (dasar === 'jenis') { const j = p.jenis === 'BLUD' ? 'BLUD' : 'ASN'; return { kunci: j, label: LABEL_JENIS[j] }; }
  const u = p.unor && p.unor !== '-' ? p.unor : '-';
  return { kunci: u, label: u === '-' ? TANPA_UNOR : u };
}

/**
 * Rekap per kelompok. `pegawai` = ringkasan per pegawai (unor dan jenis sudah terisi).
 * Tiap kelompok: pegawai, bermasalah (orang), persen, terlambat/pulang/tmk/noRecord (hari),
 * total (hari), rata (total per pegawai), potongan (rata-rata % per pegawai).
 */
export function rekapKelompok(pegawai, dasar = 'unor') {
  const peta = new Map();
  for (const p of pegawai) {
    const { kunci, label } = kelompokDari(p, dasar);
    if (!peta.has(kunci)) peta.set(kunci, { kunci, label, pegawai: 0, bermasalah: 0, terlambat: 0, pulang: 0, tmk: 0, noRecord: 0, total: 0, _potongan: 0 });
    const g = peta.get(kunci);
    const tl = UKURAN.terlambat.nilai(p), psw = UKURAN.pulang.nilai(p), tmk = UKURAN.tmk.nilai(p), nr = UKURAN.noRecord.nilai(p);
    g.pegawai++; g.terlambat += tl; g.pulang += psw; g.tmk += tmk; g.noRecord += nr;
    g.total += tl + psw + tmk + nr; g._potongan += p.potongan || 0;
    if (tl + psw + tmk + nr > 0) g.bermasalah++;
  }
  return [...peta.values()].map(g => {
    const { _potongan, ...h } = g;
    return { ...h, persen: bulat((100 * g.bermasalah) / g.pegawai), rata: bulat(g.total / g.pegawai), potongan: bulat(_potongan / g.pegawai) };
  });
}

/** Jumlah seluruh kelompok yang diberikan (bukan rata-rata dari rata-rata). */
export function totalRekap(daftar) {
  const t = { pegawai: 0, bermasalah: 0, terlambat: 0, pulang: 0, tmk: 0, noRecord: 0, total: 0 };
  let potongan = 0;
  for (const g of daftar) {
    for (const k of Object.keys(t)) t[k] += g[k];
    potongan += g.potongan * g.pegawai;
  }
  return { ...t, kelompok: daftar.length, persen: t.pegawai ? bulat((100 * t.bermasalah) / t.pegawai) : 0,
    rata: t.pegawai ? bulat(t.total / t.pegawai) : 0, potongan: t.pegawai ? bulat(potongan / t.pegawai) : 0 };
}

/**
 * Tambahkan data bulan pembanding ke tiap kelompok: pegawaiB, rataB, totalB, selisihRata
 * (rata bulan ini dikurangi rata pembanding; null bila kelompok itu tidak ada di pembanding).
 * Kelompok yang hanya ada di pembanding tidak ditambahkan.
 */
export function gabungPembanding(a, b) {
  const petaB = new Map((b ?? []).map(g => [g.kunci, g]));
  return a.map(g => {
    const q = petaB.get(g.kunci);
    return { ...g, pegawaiB: q ? q.pegawai : null, totalB: q ? q.total : null, rataB: q ? q.rata : null,
      selisihRata: q ? bulat(g.rata - q.rata) : null };
  });
}

const urutTeks = (a, b) => String(a).localeCompare(String(b), 'id');
/** Urutkan menurut kolom. Seri diurutkan menurut label. `arah`: 1 naik, -1 turun. Nilai null selalu di bawah. */
export function urutkanRekap(daftar, kolom = 'total', arah = -1) {
  return [...daftar].sort((x, y) => {
    const a = x[kolom], b = y[kolom];
    if (a == null || b == null) return a == null && b == null ? urutTeks(x.label, y.label) : a == null ? 1 : -1;
    const d = typeof a === 'string' ? urutTeks(a, b) : a - b;
    return d * arah || urutTeks(x.label, y.label);
  });
}

/** Teks tab-terpisah untuk ditempel ke Excel. */
export function rekapKeTsv(daftar, total, { adaPembanding = false, labelA = 'Bulan ini', labelB = 'Pembanding', dasar = 'unor' } = {}) {
  const bersih = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  const judul = [DASAR[dasar]?.label ?? 'Kelompok', 'Pegawai', 'Bermasalah (orang)', '% bermasalah', 'Terlambat (hari)', 'Pulang cepat (hari)',
    'TMK (hari)', 'No Record (hari)', 'Total masalah (hari)', `Rata-rata per pegawai ${labelA}`, 'Rata-rata potongan (%)',
    ...(adaPembanding ? [`Rata-rata per pegawai ${labelB}`, 'Selisih rata-rata'] : [])];
  const baris = g => [g.label, g.pegawai, g.bermasalah, g.persen, g.terlambat, g.pulang, g.tmk, g.noRecord, g.total, g.rata, g.potongan,
    ...(adaPembanding ? [g.rataB ?? '', g.selisihRata ?? ''] : [])].map(bersih).join('\t');
  const jumlah = ['Jumlah', total.pegawai, total.bermasalah, total.persen, total.terlambat, total.pulang, total.tmk, total.noRecord, total.total, total.rata, total.potongan,
    ...(adaPembanding ? ['', ''] : [])].map(bersih).join('\t');
  return [judul.join('\t'), ...daftar.map(baris), jumlah].join('\r\n');
}

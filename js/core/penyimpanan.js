// ============================================================
// js/core/penyimpanan.js   (Modul 10a)
// Lapisan penyimpanan data kehadiran per bulan (periode) di localStorage.
// Semua fungsi async supaya saat pindah ke Supabase (Modul 9) hanya file
// ini yang diganti; halaman lain tidak perlu berubah.
//
// Kunci di localStorage:
//   kehadiran:p:YYYY-MM   data bulan itu (format padat)
//   kehadiran:m:YYYY-MM   ringkasan kecil bulan itu (untuk daftar)
//   overrides_per_nip     override manual admin (dikelola perbandinganUI.js)
//   input_current         format lama; dipindahkan otomatis oleh migrasiLama()
// ============================================================

import { normalisasiJam } from './normalize.js';

const PREFIX_DATA = 'kehadiran:p:';
const KUNCI_KOREKSI = 'kehadiran:koreksi';
const PREFIX_META = 'kehadiran:m:';
const KUNCI_LAMA = 'input_current';
const BATAS_KB = 5000;          // perkiraan batas localStorage per alamat (berbeda tiap browser)

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const periodeValid = p => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p ?? ''));

/** '2026-11' -> 'November 2026' */
export function namaPeriode(periode) {
  if (!periodeValid(periode)) return String(periode ?? '-');
  const [y, m] = periode.split('-').map(Number);
  return `${NAMA_BULAN[m - 1]} ${y}`;
}

// ------------------------------------------------------------
// Format padat: pegawai disimpan sekali, baris berupa larik
// ------------------------------------------------------------
export function padatkan(data) {
  const pegawai = [];
  const urut = new Map();
  for (const r of data.rows) {
    if (!urut.has(r.nip)) {
      urut.set(r.nip, pegawai.length);
      pegawai.push([r.nip, r.nama, r.praktis?.unor ?? null, r.praktis?.group_shift ?? null]);
    }
  }
  const rows = data.rows.map(r => {
    const p = r.praktis ?? {};
    const q = r.presensi ?? {};
    return [
      urut.get(r.nip), r.tanggal, r.shiftNama ?? null, r.shiftKode ?? null, r.shiftSelesai ? 1 : 0,
      p.masuk ?? null, p.keluar ?? null, p.jadwalMasuk ?? null, p.jadwalKeluar ?? null,
      p.status ?? null, p.potongan ?? 0,
      q.masuk ?? null, q.keluar ?? null, q.jadwalMasuk ?? null, q.jadwalKeluar ?? null,
      p.ketMasuk ?? null, p.ketKeluar ?? null, q.ketMasuk ?? null, q.ketKeluar ?? null,
    ];
  });
  return { v: 1, periode: data.periode, tanggalTarik: data.tanggalTarik ?? null, pegawai, rows };
}

export function bentangkan(padat) {
  if (!padat || padat.v !== 1 || !Array.isArray(padat.pegawai) || !Array.isArray(padat.rows)) return null;
  const rows = padat.rows.map(a => {
    const peg = padat.pegawai[a[0]];
    return {
      nip: peg[0],
      nama: peg[1],
      tanggal: a[1],
      shiftNama: a[2],
      shiftKode: a[3],
      shiftSelesai: a[4] === 1,
      praktis: {
        masuk: a[5], keluar: a[6], jadwalMasuk: a[7], jadwalKeluar: a[8],
        status: a[9], potongan: a[10], unor: peg[2], group_shift: peg[3],
        ketMasuk: a[15] ?? null, ketKeluar: a[16] ?? null,      // data lama (tanpa kolom ini) tetap terbaca
      },
      presensi: {
        masuk: a[11], keluar: a[12], jadwalMasuk: a[13], jadwalKeluar: a[14],
        ketMasuk: a[17] ?? null, ketKeluar: a[18] ?? null,
      },
    };
  });
  return { periode: padat.periode, tanggalTarik: padat.tanggalTarik ?? null, rows };
}

// ------------------------------------------------------------
// Operasi utama
// ------------------------------------------------------------
function bacaMeta(periode) {
  try {
    const m = JSON.parse(localStorage.getItem(PREFIX_META + periode));
    return m && m.periode === periode ? m : null;
  } catch (_) {
    return null;
  }
}

/** Daftar bulan tersimpan, terbaru di atas. */
export async function daftarPeriode() {
  const hasil = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX_META)) {
      const m = bacaMeta(k.slice(PREFIX_META.length));
      if (m) hasil.push(m);
    }
  }
  return hasil.sort((a, b) => b.periode.localeCompare(a.periode));
}

/** Data satu bulan: { periode, tanggalTarik, rows } atau null bila tidak ada/rusak. */
export async function muatPeriode(periode) {
  try {
    const mentah = localStorage.getItem(PREFIX_DATA + periode);
    if (!mentah) return null;
    return bentangkan(JSON.parse(mentah));
  } catch (_) {
    return null;
  }
}

/**
 * Simpan satu bulan. Menimpa bulan yang sama. Melempar galat bila penyimpanan penuh
 * (data lama tetap utuh). Mengembalikan ringkasan bulan itu.
 */
export async function simpanPeriode(data, { disimpanPada } = {}) {
  if (!data || !periodeValid(data.periode)) throw new Error('Periode tidak valid');
  if (!Array.isArray(data.rows) || data.rows.length === 0) throw new Error('Tidak ada baris untuk disimpan');

  const padat = padatkan(data);
  const teks = JSON.stringify(padat);
  const meta = {
    periode: data.periode,
    disimpanPada: disimpanPada ?? new Date().toISOString(),
    tanggalTarik: data.tanggalTarik ?? null,
    pegawai: padat.pegawai.length,
    baris: padat.rows.length,
    ukuranKB: Math.max(1, Math.round(teks.length / 1024)),
  };

  const kunciData = PREFIX_DATA + data.periode;
  const kunciMeta = PREFIX_META + data.periode;
  const dataLama = localStorage.getItem(kunciData);
  const metaLama = localStorage.getItem(kunciMeta);
  try {
    localStorage.setItem(kunciData, teks);
    localStorage.setItem(kunciMeta, JSON.stringify(meta));
  } catch (e) {
    // kembalikan keadaan semula supaya tidak ada data setengah tersimpan
    try {
      if (dataLama != null) localStorage.setItem(kunciData, dataLama); else localStorage.removeItem(kunciData);
      if (metaLama != null) localStorage.setItem(kunciMeta, metaLama); else localStorage.removeItem(kunciMeta);
    } catch (_) { /* diabaikan */ }
    throw e;
  }
  return meta;
}

export async function hapusPeriode(periode) {
  localStorage.removeItem(PREFIX_META + periode);
  localStorage.removeItem(PREFIX_DATA + periode);
}

/** Hapus semua bulan dan data format lama. Override manual tidak disentuh. */
export async function hapusSemua() {
  const kunci = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (k.startsWith(PREFIX_DATA) || k.startsWith(PREFIX_META) || k === KUNCI_LAMA)) kunci.push(k);
  }
  kunci.forEach(k => localStorage.removeItem(k));
}

/** Override manual semua pegawai: { nip: { 'YYYY-MM-DD': { masuk, keluar } } } (baca saja). */
export async function muatSemuaOverride() {
  try {
    const o = JSON.parse(localStorage.getItem('overrides_per_nip') || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (_) {
    return {};
  }
}

// ------------------------------------------------------------
// Koreksi jam manual (menggantikan jam terpilih untuk satu pegawai pada satu hari)
// Bentuk: { nip: { 'YYYY-MM-DD': { masuk, keluar, catatan, asal:{masuk,keluar}, diubahPada } } }
// Terpisah dari data tempelan, jadi menempel ulang bulan yang sama tidak menghapusnya.
// ------------------------------------------------------------
export async function muatSemuaKoreksi() {
  try {
    const o = JSON.parse(localStorage.getItem(KUNCI_KOREKSI) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (_) {
    return {};
  }
}

const POLA_JAM = /^\d{1,2}[:.]\d{2}([:.]\d{2})?$/;

/** Rapikan isian jam: '' -> null; '7.30' -> '07:30:00'; tidak valid -> melempar galat. */
export function rapikanJamKoreksi(teks) {
  const s = String(teks ?? '').trim();
  if (s === '') return null;
  const n = POLA_JAM.test(s) ? normalisasiJam(s) : null;
  if (!n) throw new Error(`Jam tidak valid: "${s}". Contoh: 07:30 atau 07:30:15`);
  return n;
}

export async function simpanKoreksi(nip, tanggal, { masuk, keluar, catatan, asal } = {}) {
  if (!/^\d+$/.test(String(nip ?? ''))) throw new Error('NIP tidak valid');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal ?? ''))) throw new Error('Tanggal tidak valid');
  const m = rapikanJamKoreksi(masuk);
  const k = rapikanJamKoreksi(keluar);
  if (m == null && k == null) throw new Error('Isi minimal salah satu: jam masuk atau jam keluar');
  const cat = String(catatan ?? '').trim();
  if (!cat) throw new Error('Catatan alasan wajib diisi');

  const semua = await muatSemuaKoreksi();
  semua[nip] = semua[nip] ?? {};
  semua[nip][tanggal] = {
    masuk: m, keluar: k, catatan: cat,
    asal: { masuk: asal?.masuk ?? null, keluar: asal?.keluar ?? null },
    diubahPada: new Date().toISOString(),
  };
  localStorage.setItem(KUNCI_KOREKSI, JSON.stringify(semua));     // melempar galat bila penuh
  return semua[nip][tanggal];
}

export async function hapusKoreksi(nip, tanggal) {
  const semua = await muatSemuaKoreksi();
  if (!semua[nip]?.[tanggal]) return false;
  delete semua[nip][tanggal];
  if (Object.keys(semua[nip]).length === 0) delete semua[nip];
  localStorage.setItem(KUNCI_KOREKSI, JSON.stringify(semua));
  return true;
}

// ------------------------------------------------------------
// Hapus satu pegawai dari satu bulan (dipakai Dashboard)
// Menghapus data bulan itu milik pegawai tersebut, beserta override dan koreksi jamnya
// PADA BULAN ITU SAJA. Bulan lain dan pegawai lain tidak disentuh.
// ------------------------------------------------------------
const KUNCI_OVERRIDE = 'overrides_per_nip';
const dalamBulan = periode => tanggal => String(tanggal).startsWith(periode + '-');

/** Yang akan ikut terhapus, untuk ditampilkan di dialog konfirmasi. */
export async function dampakHapusPegawai(periode, nip) {
  const data = await muatPeriode(periode);
  const baris = data ? data.rows.filter(r => r.nip === nip) : [];
  const [override, koreksi] = await Promise.all([muatSemuaOverride(), muatSemuaKoreksi()]);
  return {
    nama: baris[0]?.nama ?? null,
    hari: baris.length,
    override: Object.keys(override[nip] ?? {}).filter(dalamBulan(periode)).length,
    koreksi: Object.keys(koreksi[nip] ?? {}).filter(dalamBulan(periode)).length,
  };
}

function buangDariPeta(peta, nip, periode) {
  const bulanIni = dalamBulan(periode);
  const tanggal = Object.keys(peta[nip] ?? {}).filter(bulanIni);
  tanggal.forEach(t => { delete peta[nip][t]; });
  if (peta[nip] && Object.keys(peta[nip]).length === 0) delete peta[nip];
  return tanggal.length;
}

/**
 * Hapus pegawai dari satu bulan. Bila dialah pegawai terakhir, bulan itu ikut terhapus.
 * Urutan aman: data ditulis dulu; bila gagal, override dan koreksi belum disentuh.
 */
export async function hapusPegawaiDariPeriode(periode, nip) {
  const data = await muatPeriode(periode);
  if (!data) throw new Error('Data bulan itu tidak bisa dibaca');
  const sisa = data.rows.filter(r => r.nip !== nip);
  const hari = data.rows.length - sisa.length;
  if (hari === 0) throw new Error('Pegawai itu tidak ada pada bulan tersebut');

  const periodeHabis = sisa.length === 0;
  if (periodeHabis) {
    await hapusPeriode(periode);
  } else {
    const disimpanPada = bacaMeta(periode)?.disimpanPada;       // waktu tempelan asli dipertahankan
    await simpanPeriode({ ...data, rows: sisa }, { disimpanPada });
  }

  const override = await muatSemuaOverride();
  const nOverride = buangDariPeta(override, nip, periode);
  if (nOverride) localStorage.setItem(KUNCI_OVERRIDE, JSON.stringify(override));

  const koreksi = await muatSemuaKoreksi();
  const nKoreksi = buangDariPeta(koreksi, nip, periode);
  if (nKoreksi) localStorage.setItem(KUNCI_KOREKSI, JSON.stringify(koreksi));

  return { hari, override: nOverride, koreksi: nKoreksi, periodeHabis };
}

/** Perkiraan ruang yang terpakai di browser (semua kunci alamat ini). */
export async function ruangTerpakai() {
  let karakter = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    karakter += (k ?? '').length + (localStorage.getItem(k) ?? '').length;
  }
  return { terpakaiKB: Math.round(karakter / 1024), batasKB: BATAS_KB };
}

/**
 * Pindahkan data format lama ('input_current') ke format per bulan.
 * Mengembalikan periode yang dipindahkan, atau null bila tidak ada yang dipindahkan.
 */
export async function migrasiLama() {
  const mentah = localStorage.getItem(KUNCI_LAMA);
  if (!mentah) return null;

  let d;
  try { d = JSON.parse(mentah); } catch (_) { return null; }
  if (!d || !Array.isArray(d.rows) || d.rows.length === 0) return null;

  let periode = periodeValid(d.periode) ? d.periode : null;
  if (!periode) {
    const hitung = new Map();
    for (const r of d.rows) {
      const p = String(r.tanggal ?? '').slice(0, 7);
      if (periodeValid(p)) hitung.set(p, (hitung.get(p) ?? 0) + 1);
    }
    periode = [...hitung.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  if (!periode) return null;
  if (bacaMeta(periode)) return null;        // bulan itu sudah ada di format baru: jangan ditimpa

  try {
    await simpanPeriode(
      { periode, tanggalTarik: d.tanggalTarik ?? null, rows: d.rows },
      { disimpanPada: d.disimpanPada },
    );
  } catch (e) {
    console.warn('Migrasi data lama gagal, data lama dibiarkan:', e);
    return null;
  }
  localStorage.removeItem(KUNCI_LAMA);
  return periode;
}

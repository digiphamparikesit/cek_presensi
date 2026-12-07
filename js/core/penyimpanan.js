// ============================================================
// js/core/penyimpanan.js   (Modul 7 - versi Supabase)
// Lapisan penyimpanan data kehadiran per bulan (periode) di Supabase.
// Nama fungsi sama dengan versi localStorage, jadi halaman lain hampir
// tidak berubah. Tambahan: simpanOverride() dan hapusOverride().
//
// Tabel yang dipakai (lihat supabase_modul7.sql):
//   pegawai, praktis_harian, presensi_harian, override_manual, log_impor
// Semua tabel hanya bisa diakses admin yang sudah login (RLS).
// ============================================================

import { supabase } from './supabase.js';
import { kosong, jamKeMenit, normalisasiJam, normalisasiShiftNama } from './normalize.js';

const UKURAN_HALAMAN = 1000;      // batas baris per permintaan Supabase
const UKURAN_BATCH = 500;         // baris per permintaan saat menulis
const TANPA_PRESENSI = '(tidak ada di PRESENSI)';

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const periodeValid = p => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p ?? ''));
const pad2 = n => String(n).padStart(2, '0');

/** '2026-11' -> 'November 2026' */
export function namaPeriode(periode) {
  if (!periodeValid(periode)) return String(periode ?? '-');
  const [y, m] = periode.split('-').map(Number);
  return `${NAMA_BULAN[m - 1]} ${y}`;
}

/** '2026-11' -> { awal: '2026-11-01', akhir: '2026-12-01' } (akhir tidak ikut) */
function rentang(periode) {
  const [y, m] = periode.split('-').map(Number);
  return {
    awal: `${y}-${pad2(m)}-01`,
    akhir: m === 12 ? `${y + 1}-01-01` : `${y}-${pad2(m + 1)}-01`,
  };
}

// ------------------------------------------------------------
// Pembantu Supabase
// ------------------------------------------------------------
function cek(hasil) {
  if (hasil.error) throw hasil.error;
  return hasil;
}

/** Ambil semua baris (Supabase membatasi 1000 baris per permintaan). */
async function ambilSemua(bangun) {
  const semua = [];
  for (let dari = 0; ; dari += UKURAN_HALAMAN) {
    const { data, error } = await bangun().range(dari, dari + UKURAN_HALAMAN - 1);
    if (error) throw error;
    semua.push(...data);
    if (data.length < UKURAN_HALAMAN) break;
  }
  return semua;
}

async function tulis(tabel, baris, onConflict) {
  for (let i = 0; i < baris.length; i += UKURAN_BATCH) {
    cek(await supabase.from(tabel).upsert(baris.slice(i, i + UKURAN_BATCH), { onConflict }));
  }
}

// ------------------------------------------------------------
// shiftSelesai: dihitung saat data dimuat (tidak disimpan di tabel)
// ------------------------------------------------------------
function keTanggalJam(tanggal, jam) {
  const [y, m, d] = tanggal.split('-').map(Number);
  const [hh, mm, ss] = normalisasiJam(jam).split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, ss);
}

function hitungShiftSelesai(tanggal, shiftKode, jadwalMasuk, jadwalKeluar, sekarang) {
  if (shiftKode === 'LIBUR') return false;
  if (normalisasiJam(jadwalMasuk) == null || normalisasiJam(jadwalKeluar) == null) {
    const [y, m, d] = tanggal.split('-').map(Number);
    return new Date(y, m - 1, d + 1) <= sekarang;        // hari itu sudah lewat
  }
  const mulai = keTanggalJam(tanggal, jadwalMasuk);
  const akhir = keTanggalJam(tanggal, jadwalKeluar);
  if (akhir <= mulai) akhir.setDate(akhir.getDate() + 1);   // shift malam melewati tengah malam
  return sekarang >= akhir;
}

/**
 * Kode shift dari jam jadwal (bukan dari nama shift, karena ada puluhan nama):
 * jadwal keluar <= jadwal masuk berarti shift melewati tengah malam -> 'MALAM'.
 */
function kodeDariJadwal(jadwalMasuk, jadwalKeluar) {
  const a = jamKeMenit(jadwalMasuk);
  const b = jamKeMenit(jadwalKeluar);
  if (a == null || b == null) return null;
  return b <= a ? 'MALAM' : 'REG';
}

// ------------------------------------------------------------
// Daftar bulan tersimpan
// ------------------------------------------------------------
/** Daftar bulan tersimpan, terbaru di atas. */
export async function daftarPeriode() {
  const { data } = cek(await supabase
    .from('log_impor')
    .select('periode, tanggal_tarik, jumlah_pegawai, jumlah_baris, diimpor_pada')
    .order('diimpor_pada', { ascending: false }));

  const unik = new Map();
  for (const x of data) {
    if (unik.has(x.periode)) continue;
    unik.set(x.periode, {
      periode: x.periode,
      tanggalTarik: x.tanggal_tarik ?? null,
      pegawai: x.jumlah_pegawai,
      baris: x.jumlah_baris,
      disimpanPada: x.diimpor_pada,
      ukuranKB: null,
    });
  }
  return [...unik.values()].sort((a, b) => b.periode.localeCompare(a.periode));
}

// ------------------------------------------------------------
// Muat satu bulan -> { periode, tanggalTarik, rows } atau null
// Bentuk baris sama dengan versi lama (dipakai hitung.js)
// ------------------------------------------------------------
export async function muatPeriode(periode) {
  if (!periodeValid(periode)) return null;
  try {
    const { awal, akhir } = rentang(periode);

    const [pegawai, praktis, presensi, log] = await Promise.all([
      ambilSemua(() => supabase.from('pegawai')
        .select('nip, nama, unor, group_shift').order('nip')),
      ambilSemua(() => supabase.from('praktis_harian').select('*')
        .gte('tanggal', awal).lt('tanggal', akhir).order('nip').order('tanggal')),
      ambilSemua(() => supabase.from('presensi_harian').select('*')
        .gte('tanggal', awal).lt('tanggal', akhir).order('nip').order('tanggal')),
      supabase.from('log_impor').select('tanggal_tarik').eq('periode', periode)
        .order('diimpor_pada', { ascending: false }).limit(1),
    ]);
    if (log.error) throw log.error;

    // gabung per NIP + tanggal
    const peta = new Map();
    const ambil = (nip, tanggal) => {
      const k = nip + '|' + tanggal;
      if (!peta.has(k)) peta.set(k, { nip, tanggal, p: null, r: null });
      return peta.get(k);
    };
    praktis.forEach(p => { ambil(p.nip, p.tanggal).p = p; });
    presensi.forEach(r => { ambil(r.nip, r.tanggal).r = r; });
    if (peta.size === 0) return null;

    const infoPegawai = new Map(pegawai.map(x => [x.nip, x]));
    const sekarang = new Date();

    const rows = [...peta.values()].map(({ nip, tanggal, p, r }) => {
      const inf = infoPegawai.get(nip) ?? {};

      const jadwalMasuk = p ? p.jadwal_masuk : (r ? r.jadwal_masuk : null);
      const jadwalKeluar = p ? p.jadwal_keluar : (r ? r.jadwal_keluar : null);
      const kodeJadwal = kodeDariJadwal(jadwalMasuk, jadwalKeluar);

      let shiftNama;
      let shiftKode;
      if (r) {
        shiftNama = String(r.nama_shift ?? '').trim();
        shiftKode = shiftNama.toUpperCase().includes('LIBUR')
          ? 'LIBUR'
          : (kodeJadwal ?? normalisasiShiftNama(shiftNama));
      } else if (p && kosong(p.jadwal_masuk) && kosong(p.jadwal_keluar)) {
        shiftNama = 'LIBUR RUTIN';
        shiftKode = 'LIBUR';
      } else {
        shiftNama = TANPA_PRESENSI;
        shiftKode = kodeJadwal;
      }

      return {
        nip,
        nama: inf.nama ?? '-',
        tanggal,
        shiftNama,
        shiftKode,
        shiftSelesai: hitungShiftSelesai(tanggal, shiftKode, jadwalMasuk, jadwalKeluar, sekarang),
        praktis: {
          masuk: p ? p.jam_masuk : null,
          keluar: p ? p.jam_keluar : null,
          jadwalMasuk,
          jadwalKeluar,
          status: p ? (p.status ?? '-') : '-',
          potongan: p ? Number(p.potongan ?? 0) : 0,
          unor: inf.unor ?? '-',
          group_shift: inf.group_shift ?? '-',
        },
        presensi: {
          masuk: r ? r.scan_masuk : null,
          keluar: r ? r.scan_keluar : null,
          jadwalMasuk: r ? r.jadwal_masuk : null,
          jadwalKeluar: r ? r.jadwal_keluar : null,
        },
      };
    });

    rows.sort((a, b) => a.nama.localeCompare(b.nama, 'id') || a.nip.localeCompare(b.nip) ||
      a.tanggal.localeCompare(b.tanggal));

    return { periode, tanggalTarik: log.data?.[0]?.tanggal_tarik ?? null, rows };
  } catch (e) {
    console.error('muatPeriode gagal:', e);
    return null;
  }
}

// ------------------------------------------------------------
// Simpan satu bulan (menimpa bulan yang sama)
// Urutan: tulis/ganti baris -> hapus sisa baris lama -> catat log.
// Bila gagal di tengah, data lama tidak dihapus lebih dulu.
// ------------------------------------------------------------
async function bersihkanSisa(tabel, awal, akhir, kunciBaru) {
  const ada = await ambilSemua(() => supabase.from(tabel).select('nip, tanggal')
    .gte('tanggal', awal).lt('tanggal', akhir).order('nip').order('tanggal'));

  const sisa = new Map();
  for (const x of ada) {
    if (kunciBaru.has(x.nip + '|' + x.tanggal)) continue;
    if (!sisa.has(x.nip)) sisa.set(x.nip, []);
    sisa.get(x.nip).push(x.tanggal);
  }
  for (const [nip, tanggal] of sisa) {
    cek(await supabase.from(tabel).delete().eq('nip', nip).in('tanggal', tanggal));
  }
}

/**
 * data: { periode, tanggalTarik, rows } dari prosesTempelan().
 * Mengembalikan ringkasan bulan itu. Melempar galat bila gagal.
 */
export async function simpanPeriode(data, { disimpanPada } = {}) {
  if (!data || !periodeValid(data.periode)) throw new Error('Periode tidak valid');
  if (!Array.isArray(data.rows) || data.rows.length === 0) throw new Error('Tidak ada baris untuk disimpan');

  const { awal, akhir } = rentang(data.periode);
  const pegawai = new Map();
  const praktis = [];
  const presensi = [];
  const kunciPraktis = new Set();
  const kunciPresensi = new Set();

  for (const r of data.rows) {
    const p = r.praktis ?? {};
    const q = r.presensi ?? {};
    const libur = r.shiftKode === 'LIBUR';

    if (!pegawai.has(r.nip)) {
      pegawai.set(r.nip, {
        nip: r.nip,
        nama: r.nama ?? '-',
        unor: p.unor ?? null,
        group_shift: p.group_shift ?? null,
      });
    }

    praktis.push({
      nip: r.nip,
      tanggal: r.tanggal,
      jadwal_masuk: p.jadwalMasuk ?? null,
      jam_masuk: p.masuk ?? null,
      jadwal_keluar: p.jadwalKeluar ?? null,
      jam_keluar: p.keluar ?? null,
      status: p.status ?? null,
      potongan: p.potongan ?? 0,
    });
    kunciPraktis.add(r.nip + '|' + r.tanggal);

    if (r.shiftNama !== TANPA_PRESENSI) {
      presensi.push({
        nip: r.nip,
        tanggal: r.tanggal,
        nama_shift: r.shiftNama ?? null,
        jadwal_masuk: q.jadwalMasuk ?? null,
        scan_masuk: q.masuk ?? (libur ? 'Libur Rutin' : null),
        jadwal_keluar: q.jadwalKeluar ?? null,
        scan_keluar: q.keluar ?? (libur ? 'Libur Rutin' : null),
      });
      kunciPresensi.add(r.nip + '|' + r.tanggal);
    }
  }

  await tulis('pegawai', [...pegawai.values()], 'nip');
  await tulis('praktis_harian', praktis, 'nip,tanggal');
  await tulis('presensi_harian', presensi, 'nip,tanggal');
  await bersihkanSisa('praktis_harian', awal, akhir, kunciPraktis);
  await bersihkanSisa('presensi_harian', awal, akhir, kunciPresensi);

  const meta = {
    periode: data.periode,
    tanggal_tarik: data.tanggalTarik ?? null,
    jumlah_pegawai: pegawai.size,
    jumlah_baris: data.rows.length,
    diimpor_pada: disimpanPada ?? new Date().toISOString(),
  };
  cek(await supabase.from('log_impor').delete().eq('periode', data.periode));
  cek(await supabase.from('log_impor').insert(meta));

  return {
    periode: meta.periode,
    tanggalTarik: meta.tanggal_tarik,
    pegawai: meta.jumlah_pegawai,
    baris: meta.jumlah_baris,
    disimpanPada: meta.diimpor_pada,
    ukuranKB: null,
  };
}

// ------------------------------------------------------------
// Hapus data (override manual dan master pegawai tidak ikut terhapus)
// ------------------------------------------------------------
export async function hapusPeriode(periode) {
  if (!periodeValid(periode)) return;
  const { awal, akhir } = rentang(periode);
  cek(await supabase.from('praktis_harian').delete().gte('tanggal', awal).lt('tanggal', akhir));
  cek(await supabase.from('presensi_harian').delete().gte('tanggal', awal).lt('tanggal', akhir));
  cek(await supabase.from('log_impor').delete().eq('periode', periode));
}

export async function hapusSemua() {
  cek(await supabase.from('praktis_harian').delete().gte('tanggal', '1900-01-01'));
  cek(await supabase.from('presensi_harian').delete().gte('tanggal', '1900-01-01'));
  cek(await supabase.from('log_impor').delete().gte('diimpor_pada', '1900-01-01'));
}

// ------------------------------------------------------------
// Override manual: { nip: { 'YYYY-MM-DD': { masuk, keluar } } }
// ------------------------------------------------------------
export async function muatSemuaOverride() {
  const baris = await ambilSemua(() => supabase.from('override_manual')
    .select('nip, tanggal, masuk_sumber, keluar_sumber').order('nip').order('tanggal'));

  const hasil = {};
  for (const x of baris) {
    const ov = {};
    if (x.masuk_sumber) ov.masuk = x.masuk_sumber;
    if (x.keluar_sumber) ov.keluar = x.keluar_sumber;
    if (!ov.masuk && !ov.keluar) continue;
    if (!hasil[x.nip]) hasil[x.nip] = {};
    hasil[x.nip][x.tanggal] = ov;
  }
  return hasil;
}

/** Simpan override satu hari: ov = { masuk?, keluar? } (keadaan lengkap hari itu). */
export async function simpanOverride(nip, tanggal, ov) {
  const masuk = ov?.masuk ?? null;
  const keluar = ov?.keluar ?? null;
  if (!masuk && !keluar) return hapusOverride(nip, [tanggal]);
  cek(await supabase.from('override_manual').upsert({
    nip,
    tanggal,
    masuk_sumber: masuk,
    keluar_sumber: keluar,
    diubah_pada: new Date().toISOString(),
  }, { onConflict: 'nip,tanggal' }));
}

export async function hapusOverride(nip, daftarTanggal) {
  if (!daftarTanggal?.length) return;
  cek(await supabase.from('override_manual').delete().eq('nip', nip).in('tanggal', daftarTanggal));
}

// ------------------------------------------------------------
// Sisa dari versi localStorage (supaya halaman lama tidak error)
// ------------------------------------------------------------
/** Tidak ada lagi yang dimigrasi: data sekarang di Supabase. */
export async function migrasiLama() {
  return null;
}

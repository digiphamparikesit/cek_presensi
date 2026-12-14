// ============================================================
// js/core/penyimpanan.js   (versi Supabase)
// Lapisan penyimpanan data kehadiran per bulan (periode) di Supabase.
// Nama dan bentuk fungsi yang diekspor dipertahankan seperti versi localStorage,
// jadi halaman lain hampir tidak perlu berubah.
//
// Tabel yang dipakai:
//   pegawai, praktis_harian, presensi_harian  data bulanan (kunci: nip + tanggal)
//   log_impor                                  ringkasan tiap bulan (daftar periode)
//   override_manual, koreksi_jam               pilihan dan koreksi admin
// Kolom tambahan: lihat tambah_kolom.sql
// ============================================================

import { supabase } from './supabase.js';
import { normalisasiJam } from './normalize.js';

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const HALAMAN = 1000;     // batas baris per permintaan di Supabase
const BATCH = 500;        // jumlah baris per penulisan

const periodeValid = p => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p ?? ''));
const tanggalValid = t => /^\d{4}-\d{2}-\d{2}$/.test(String(t ?? ''));

/** '2026-11' -> 'November 2026' */
export function namaPeriode(periode) {
  if (!periodeValid(periode)) return String(periode ?? '-');
  const [y, m] = periode.split('-').map(Number);
  return `${NAMA_BULAN[m - 1]} ${y}`;
}

// ------------------------------------------------------------
// Pembantu
// ------------------------------------------------------------
function cek({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

/** Ambil semua baris (Supabase membatasi 1000 baris per permintaan). `bangun` mengembalikan query select yang sudah berurutan. */
async function ambilSemua(bangun) {
  const hasil = [];
  for (let dari = 0; ; dari += HALAMAN) {
    const data = cek(await bangun().range(dari, dari + HALAMAN - 1));
    hasil.push(...data);
    if (data.length < HALAMAN) break;
  }
  return hasil;
}

async function upsertBertahap(tabel, baris, onConflict) {
  for (let i = 0; i < baris.length; i += BATCH) {
    cek(await supabase.from(tabel).upsert(baris.slice(i, i + BATCH), { onConflict }));
  }
}

/** Batas tanggal satu bulan: awal (termasuk) sampai sebelum (tidak termasuk). */
function rentang(periode) {
  const [y, m] = periode.split('-').map(Number);
  const berikut = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { awal: `${periode}-01`, sebelum: berikut };
}

const dalamRentang = (q, periode) => {
  const { awal, sebelum } = rentang(periode);
  return q.gte('tanggal', awal).lt('tanggal', sebelum);
};

const angkaAman = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// ------------------------------------------------------------
// Daftar bulan dan membaca satu bulan
// ------------------------------------------------------------

/** Daftar bulan tersimpan, terbaru di atas. */
export async function daftarPeriode() {
  const data = cek(await supabase.from('log_impor').select('*').order('diimpor_pada', { ascending: false }));
  const sudah = new Set();
  const hasil = [];
  for (const m of data) {
    if (sudah.has(m.periode)) continue;       // bila ada ganda, ambil yang terbaru
    sudah.add(m.periode);
    hasil.push({
      periode: m.periode,
      disimpanPada: m.diimpor_pada,
      tanggalTarik: m.tanggal_tarik ?? null,
      pegawai: m.jumlah_pegawai,
      baris: m.jumlah_baris,
      ukuranKB: 0,                             // tidak relevan lagi di Supabase
    });
  }
  return hasil.sort((a, b) => b.periode.localeCompare(a.periode));
}

/** Data satu bulan: { periode, tanggalTarik, rows } atau null bila tidak ada/gagal dibaca. */
export async function muatPeriode(periode) {
  if (!periodeValid(periode)) return null;
  try {
    const [pegawai, praktis, presensi, log] = await Promise.all([
      ambilSemua(() => supabase.from('pegawai').select('*').order('nip')),
      ambilSemua(() => dalamRentang(supabase.from('praktis_harian').select('*'), periode).order('nip').order('tanggal')),
      ambilSemua(() => dalamRentang(supabase.from('presensi_harian').select('*'), periode).order('nip').order('tanggal')),
      supabase.from('log_impor').select('tanggal_tarik').eq('periode', periode)
        .order('diimpor_pada', { ascending: false }).limit(1),
    ]);
    if (praktis.length === 0 && presensi.length === 0) return null;

    const petaPegawai = new Map(pegawai.map(p => [p.nip, p]));
    const petaP = new Map(praktis.map(r => [`${r.nip}|${r.tanggal}`, r]));
    const petaQ = new Map(presensi.map(r => [`${r.nip}|${r.tanggal}`, r]));
    const kunci = [...new Set([...petaP.keys(), ...petaQ.keys()])].sort();

    const rows = kunci.map(k => {
      const [nip, tanggal] = k.split('|');
      const peg = petaPegawai.get(nip);
      const p = petaP.get(k) ?? {};
      const q = petaQ.get(k) ?? {};
      return {
        nip,
        nama: peg?.nama ?? '-',
        tanggal,
        shiftNama: q.nama_shift ?? null,
        shiftKode: q.shift_kode ?? null,
        shiftSelesai: q.shift_selesai === true,
        praktis: {
          masuk: p.jam_masuk ?? null, keluar: p.jam_keluar ?? null,
          jadwalMasuk: p.jadwal_masuk ?? null, jadwalKeluar: p.jadwal_keluar ?? null,
          status: p.status ?? null, potongan: angkaAman(p.potongan),
          unor: peg?.unor ?? null, group_shift: peg?.group_shift ?? null,
          ketMasuk: p.ket_masuk ?? null, ketKeluar: p.ket_keluar ?? null,
        },
        presensi: {
          masuk: q.scan_masuk ?? null, keluar: q.scan_keluar ?? null,
          jadwalMasuk: q.jadwal_masuk ?? null, jadwalKeluar: q.jadwal_keluar ?? null,
          ketMasuk: q.ket_masuk ?? null, ketKeluar: q.ket_keluar ?? null,
        },
      };
    });
    return { periode, tanggalTarik: log.data?.[0]?.tanggal_tarik ?? null, rows };
  } catch (e) {
    console.error('muatPeriode gagal:', e);
    return null;
  }
}

// ------------------------------------------------------------
// Menyimpan dan menghapus bulan
// ------------------------------------------------------------

/**
 * Simpan satu bulan. Menimpa bulan yang sama: baris baru ditulis lebih dulu (upsert),
 * baru baris lama yang tidak ada lagi di tempelan dibuang. Melempar galat bila gagal.
 */
export async function simpanPeriode(data, { disimpanPada } = {}) {
  if (!data || !periodeValid(data.periode)) throw new Error('Periode tidak valid');
  if (!Array.isArray(data.rows) || data.rows.length === 0) throw new Error('Tidak ada baris untuk disimpan');

  // 1. Susun baris (satu baris per nip + tanggal)
  const peta = new Map();
  for (const r of data.rows) {
    if (r.nip && tanggalValid(r.tanggal)) peta.set(`${r.nip}|${r.tanggal}`, r);
  }
  const baris = [...peta.values()];
  if (baris.length === 0) throw new Error('Tidak ada baris yang valid untuk disimpan');

  const pegawai = new Map();
  for (const r of baris) {
    if (!pegawai.has(r.nip)) {
      pegawai.set(r.nip, {
        nip: r.nip, nama: r.nama ?? '-',
        unor: r.praktis?.unor ?? null, group_shift: r.praktis?.group_shift ?? null,
      });
    }
  }

  const praktis = baris.map(r => {
    const p = r.praktis ?? {};
    return {
      nip: r.nip, tanggal: r.tanggal,
      jadwal_masuk: p.jadwalMasuk ?? null, jam_masuk: p.masuk ?? null,
      jadwal_keluar: p.jadwalKeluar ?? null, jam_keluar: p.keluar ?? null,
      status: p.status ?? null, potongan: angkaAman(p.potongan),
      ket_masuk: p.ketMasuk ?? null, ket_keluar: p.ketKeluar ?? null,
    };
  });
  const presensi = baris.map(r => {
    const q = r.presensi ?? {};
    return {
      nip: r.nip, tanggal: r.tanggal,
      nama_shift: r.shiftNama ?? null, shift_kode: r.shiftKode ?? null, shift_selesai: !!r.shiftSelesai,
      jadwal_masuk: q.jadwalMasuk ?? null, scan_masuk: q.masuk ?? null,
      jadwal_keluar: q.jadwalKeluar ?? null, scan_keluar: q.keluar ?? null,
      ket_masuk: q.ketMasuk ?? null, ket_keluar: q.ketKeluar ?? null,
    };
  });

  // 2. Tulis (pegawai dulu karena tabel lain merujuk ke sana)
  await upsertBertahap('pegawai', [...pegawai.values()], 'nip');
  await upsertBertahap('praktis_harian', praktis, 'nip,tanggal');
  await upsertBertahap('presensi_harian', presensi, 'nip,tanggal');

  // 3. Buang baris lama bulan itu yang tidak ada di tempelan baru
  const kunciBaru = new Set(peta.keys());
  for (const tabel of ['praktis_harian', 'presensi_harian']) {
    const ada = await ambilSemua(() =>
      dalamRentang(supabase.from(tabel).select('nip,tanggal'), data.periode).order('nip').order('tanggal'));
    const basi = new Map();
    for (const r of ada) {
      if (kunciBaru.has(`${r.nip}|${r.tanggal}`)) continue;
      if (!basi.has(r.nip)) basi.set(r.nip, []);
      basi.get(r.nip).push(r.tanggal);
    }
    for (const [nip, tanggal] of basi) {
      cek(await supabase.from(tabel).delete().eq('nip', nip).in('tanggal', tanggal));
    }
  }

  // 4. Catatan ringkasan bulan (dipakai untuk daftar periode)
  const meta = {
    periode: data.periode,
    tanggal_tarik: tanggalValid(data.tanggalTarik) ? data.tanggalTarik : null,
    jumlah_pegawai: pegawai.size,
    jumlah_baris: baris.length,
    diimpor_pada: disimpanPada ?? new Date().toISOString(),
  };
  cek(await supabase.from('log_impor').delete().eq('periode', data.periode));
  cek(await supabase.from('log_impor').insert(meta));

  return {
    periode: meta.periode, disimpanPada: meta.diimpor_pada, tanggalTarik: meta.tanggal_tarik,
    pegawai: meta.jumlah_pegawai, baris: meta.jumlah_baris, ukuranKB: 0,
  };
}

export async function hapusPeriode(periode) {
  if (!periodeValid(periode)) return;
  cek(await dalamRentang(supabase.from('praktis_harian').delete(), periode));
  cek(await dalamRentang(supabase.from('presensi_harian').delete(), periode));
  cek(await supabase.from('log_impor').delete().eq('periode', periode));
}

/** Hapus semua data bulanan. Pegawai, override manual, dan koreksi jam tidak disentuh. */
export async function hapusSemua() {
  cek(await supabase.from('praktis_harian').delete().gte('tanggal', '1900-01-01'));
  cek(await supabase.from('presensi_harian').delete().gte('tanggal', '1900-01-01'));
  cek(await supabase.from('log_impor').delete().neq('periode', ''));
}

// ------------------------------------------------------------
// Override manual: { nip: { 'YYYY-MM-DD': { masuk, keluar } } }
// ------------------------------------------------------------
export async function muatSemuaOverride() {
  try {
    const baris = await ambilSemua(() => supabase.from('override_manual').select('*').order('nip').order('tanggal'));
    const hasil = {};
    for (const r of baris) {
      const o = {};
      if (r.masuk_sumber) o.masuk = r.masuk_sumber;
      if (r.keluar_sumber) o.keluar = r.keluar_sumber;
      (hasil[r.nip] ??= {})[r.tanggal] = o;
    }
    return hasil;
  } catch (e) {
    console.error('muatSemuaOverride gagal:', e);
    return {};
  }
}

/** Samakan override satu pegawai di database dengan `peta` ({ tanggal: { masuk, keluar } }). */
export async function simpanOverridePegawai(nip, peta) {
  const salinan = JSON.parse(JSON.stringify(peta ?? {}));     // diambil sekarang, sebelum ada jeda
  const waktu = new Date().toISOString();
  const baris = Object.keys(salinan)
    .filter(tanggalValid)
    .map(t => ({
      nip, tanggal: t,
      masuk_sumber: salinan[t]?.masuk ?? null,
      keluar_sumber: salinan[t]?.keluar ?? null,
      diubah_pada: waktu,
    }))
    .filter(b => b.masuk_sumber || b.keluar_sumber);

  if (baris.length) await upsertBertahap('override_manual', baris, 'nip,tanggal');

  const ada = cek(await supabase.from('override_manual').select('tanggal').eq('nip', nip));
  const dipakai = new Set(baris.map(b => b.tanggal));
  const buang = ada.map(r => r.tanggal).filter(t => !dipakai.has(t));
  if (buang.length) cek(await supabase.from('override_manual').delete().eq('nip', nip).in('tanggal', buang));
}

// ------------------------------------------------------------
// Koreksi jam manual
// Bentuk: { nip: { 'YYYY-MM-DD': { masuk, keluar, catatan, asal:{masuk,keluar}, diubahPada } } }
// ------------------------------------------------------------
export async function muatSemuaKoreksi() {
  try {
    const baris = await ambilSemua(() => supabase.from('koreksi_jam').select('*').order('nip').order('tanggal'));
    const hasil = {};
    for (const r of baris) {
      (hasil[r.nip] ??= {})[r.tanggal] = {
        masuk: r.masuk ?? null, keluar: r.keluar ?? null, catatan: r.catatan,
        asal: { masuk: r.asal_masuk ?? null, keluar: r.asal_keluar ?? null },
        diubahPada: r.diubah_pada,
      };
    }
    return hasil;
  } catch (e) {
    console.error('muatSemuaKoreksi gagal:', e);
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
  if (!tanggalValid(tanggal)) throw new Error('Tanggal tidak valid');
  const m = rapikanJamKoreksi(masuk);
  const k = rapikanJamKoreksi(keluar);
  if (m == null && k == null) throw new Error('Isi minimal salah satu: jam masuk atau jam keluar');
  const cat = String(catatan ?? '').trim();
  if (!cat) throw new Error('Catatan alasan wajib diisi');

  const diubahPada = new Date().toISOString();
  cek(await supabase.from('koreksi_jam').upsert({
    nip, tanggal, masuk: m, keluar: k, catatan: cat,
    asal_masuk: asal?.masuk ?? null, asal_keluar: asal?.keluar ?? null, diubah_pada: diubahPada,
  }, { onConflict: 'nip,tanggal' }));

  return { masuk: m, keluar: k, catatan: cat,
    asal: { masuk: asal?.masuk ?? null, keluar: asal?.keluar ?? null }, diubahPada };
}

export async function hapusKoreksi(nip, tanggal) {
  const data = cek(await supabase.from('koreksi_jam').delete().eq('nip', nip).eq('tanggal', tanggal).select('nip'));
  return data.length > 0;
}

// ------------------------------------------------------------
// Hapus satu pegawai dari satu bulan (dipakai Dashboard)
// ------------------------------------------------------------

/** Yang akan ikut terhapus, untuk dialog konfirmasi. */
export async function dampakHapusPegawai(periode, nip) {
  const [peg, praktis, override, koreksi] = await Promise.all([
    supabase.from('pegawai').select('nama').eq('nip', nip).maybeSingle(),
    dalamRentang(supabase.from('praktis_harian').select('tanggal').eq('nip', nip), periode),
    dalamRentang(supabase.from('override_manual').select('tanggal').eq('nip', nip), periode),
    dalamRentang(supabase.from('koreksi_jam').select('tanggal').eq('nip', nip), periode),
  ]);
  return {
    nama: peg.data?.nama ?? null,
    hari: cek(praktis).length,
    override: cek(override).length,
    koreksi: cek(koreksi).length,
  };
}

/** Hapus pegawai dari satu bulan. Bila dialah pegawai terakhir, bulan itu ikut terhapus. */
export async function hapusPegawaiDariPeriode(periode, nip) {
  const dampak = await dampakHapusPegawai(periode, nip);
  if (dampak.hari === 0) throw new Error('Pegawai itu tidak ada pada bulan tersebut');

  cek(await dalamRentang(supabase.from('praktis_harian').delete().eq('nip', nip), periode));
  cek(await dalamRentang(supabase.from('presensi_harian').delete().eq('nip', nip), periode));
  cek(await dalamRentang(supabase.from('override_manual').delete().eq('nip', nip), periode));
  cek(await dalamRentang(supabase.from('koreksi_jam').delete().eq('nip', nip), periode));

  const { count } = await dalamRentang(
    supabase.from('praktis_harian').select('*', { count: 'exact', head: true }), periode);
  const periodeHabis = !count;

  if (periodeHabis) {
    cek(await dalamRentang(supabase.from('presensi_harian').delete(), periode));
    cek(await supabase.from('log_impor').delete().eq('periode', periode));
  } else {
    const log = cek(await supabase.from('log_impor').select('jumlah_pegawai').eq('periode', periode).limit(1));
    cek(await supabase.from('log_impor').update({
      jumlah_baris: count,
      jumlah_pegawai: Math.max(0, (log[0]?.jumlah_pegawai ?? 1) - 1),
    }).eq('periode', periode));
  }
  return { hari: dampak.hari, override: dampak.override, koreksi: dampak.koreksi, periodeHabis };
}

// ------------------------------------------------------------
// Tersisa agar halaman lama tidak error (tidak dipakai lagi)
// ------------------------------------------------------------
export async function ruangTerpakai() { return { terpakaiKB: 0, batasKB: 0 }; }
export async function migrasiLama() { return null; }

// ------------------------------------------------------------
// SEKALI PAKAI: pindahkan data dari localStorage browser ini ke Supabase.
// Jalankan dari alamat yang sama dengan tempat data lama disimpan (Live Server).
// ------------------------------------------------------------
function bentangkanLama(padat) {
  if (!padat || padat.v !== 1 || !Array.isArray(padat.pegawai) || !Array.isArray(padat.rows)) return null;
  const rows = padat.rows.map(a => {
    const peg = padat.pegawai[a[0]];
    return {
      nip: peg[0], nama: peg[1], tanggal: a[1],
      shiftNama: a[2], shiftKode: a[3], shiftSelesai: a[4] === 1,
      praktis: {
        masuk: a[5], keluar: a[6], jadwalMasuk: a[7], jadwalKeluar: a[8],
        status: a[9], potongan: a[10], unor: peg[2], group_shift: peg[3],
        ketMasuk: a[15] ?? null, ketKeluar: a[16] ?? null,
      },
      presensi: {
        masuk: a[11], keluar: a[12], jadwalMasuk: a[13], jadwalKeluar: a[14],
        ketMasuk: a[17] ?? null, ketKeluar: a[18] ?? null,
      },
    };
  });
  return { periode: padat.periode, tanggalTarik: padat.tanggalTarik ?? null, rows };
}

export async function pindahkanDariBrowser() {
  const laporan = { bulan: [], override: 0, koreksi: 0, dilewati: [] };

  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith('kehadiran:p:')) continue;
    try {
      const data = bentangkanLama(JSON.parse(localStorage.getItem(k)));
      if (!data) { laporan.dilewati.push(k); continue; }
      let waktu;
      try { waktu = JSON.parse(localStorage.getItem('kehadiran:m:' + data.periode))?.disimpanPada; } catch (_) { /* abaikan */ }
      await simpanPeriode(data, { disimpanPada: waktu });
      laporan.bulan.push(`${data.periode} (${data.rows.length} baris)`);
    } catch (e) {
      laporan.dilewati.push(`${k}: ${e.message}`);
    }
  }

  const pegawaiAda = new Set(
    (await ambilSemua(() => supabase.from('pegawai').select('nip').order('nip'))).map(p => p.nip));

  try {
    const o = JSON.parse(localStorage.getItem('overrides_per_nip') || '{}');
    const baris = [];
    for (const [nip, tgl] of Object.entries(o)) {
      if (!pegawaiAda.has(nip)) continue;
      for (const [t, v] of Object.entries(tgl ?? {})) {
        if (!tanggalValid(t) || !(v?.masuk || v?.keluar)) continue;
        baris.push({ nip, tanggal: t, masuk_sumber: v.masuk ?? null, keluar_sumber: v.keluar ?? null,
          diubah_pada: new Date().toISOString() });
      }
    }
    await upsertBertahap('override_manual', baris, 'nip,tanggal');
    laporan.override = baris.length;
  } catch (e) { laporan.dilewati.push('override: ' + e.message); }

  try {
    const kor = JSON.parse(localStorage.getItem('kehadiran:koreksi') || '{}');
    const baris = [];
    for (const [nip, tgl] of Object.entries(kor)) {
      if (!pegawaiAda.has(nip)) continue;
      for (const [t, v] of Object.entries(tgl ?? {})) {
        if (!tanggalValid(t) || !v?.catatan) continue;
        baris.push({ nip, tanggal: t, masuk: v.masuk ?? null, keluar: v.keluar ?? null, catatan: v.catatan,
          asal_masuk: v.asal?.masuk ?? null, asal_keluar: v.asal?.keluar ?? null,
          diubah_pada: v.diubahPada ?? new Date().toISOString() });
      }
    }
    await upsertBertahap('koreksi_jam', baris, 'nip,tanggal');
    laporan.koreksi = baris.length;
  } catch (e) { laporan.dilewati.push('koreksi: ' + e.message); }

  return laporan;
}

// ============================================================
// js/core/penyimpanan.js   (versi Supabase; tahap 3: baca/tulis paralel + cache bulan)
// Lapisan penyimpanan data kehadiran per bulan (periode) di Supabase.
// Nama dan bentuk fungsi yang diekspor dipertahankan seperti versi localStorage,
// jadi halaman lain hampir tidak perlu berubah.
//
// Tabel yang dipakai:
//   pegawai, praktis_harian, presensi_harian  data bulanan (kunci: nip + tanggal)
//   log_impor                                  ringkasan tiap bulan (daftar periode)
//   override_manual, koreksi_jam               pilihan dan koreksi admin
// Kolom tambahan: lihat tambah_kolom.sql
// Kolom nip HARUS bertipe text di semua tabel (NIP non-ASN berawalan T/B): lihat migrasi_nip_text.sql
//
// Aturan simpan:
//   - presensi_harian ditulis untuk semua baris (semua pegawai memakai PRESENSI)
//   - praktis_harian hanya ditulis untuk baris yang punya sisi PRAKTIS (adaPraktis !== false)
//   - UNOR pegawai yang sudah tersimpan tidak ditimpa kosong bila PRAKTIS tidak ikut ditempel
//
// Kecepatan (1.500 pegawai = sekitar 45.000 baris per bulan per tabel):
//   - halaman data dibaca dan batch data ditulis beberapa sekaligus (jalankanSerentak)
//   - satu bulan disimpan di cache browser (cache.js) dan hanya diunduh ulang bila berubah
//   - pembersihan baris basi dilewati bila jumlah baris di database sudah sama dengan unggahan
// ============================================================

import { supabase } from './supabase.js';
import { normalisasiJam, nipBerpola } from './normalize.js';
import { hitungShiftSelesai } from './parsePaste.js';
import { ambilCache, simpanCache, hapusCache, bersihkanCache } from './cache.js';

export { bersihkanCache };

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const HALAMAN = 1000;     // batas baris per permintaan di Supabase
const BATCH = 1000;       // jumlah baris per penulisan
const SERENTAK_BACA = 6;  // halaman yang dibaca bersamaan
const SERENTAK_TULIS = 5; // batch yang ditulis bersamaan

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

/** Ambil semua baris, halaman demi halaman (Supabase membatasi 1000 baris per permintaan). `bangun` mengembalikan query select yang sudah berurutan. */
async function ambilSemua(bangun) {
  const hasil = [];
  for (let dari = 0; ; dari += HALAMAN) {
    const data = cek(await bangun().range(dari, dari + HALAMAN - 1));
    hasil.push(...data);
    if (data.length < HALAMAN) break;
  }
  return hasil;
}

/**
 * Jalankan daftar tugas (fungsi async) dengan paling banyak `serentak` berjalan bersamaan.
 * Hasil dikembalikan menurut urutan tugas. Begitu satu tugas gagal, tidak ada tugas baru
 * dimulai; yang sudah berjalan ditunggu selesai, lalu galat pertama dilempar.
 */
async function jalankanSerentak(tugas, serentak, saatSelesai) {
  const hasil = new Array(tugas.length);
  let berikut = 0;
  let galat = null;
  const pekerja = async () => {
    while (galat === null && berikut < tugas.length) {
      const i = berikut++;
      try {
        hasil[i] = await tugas[i]();
        saatSelesai?.(i);
      } catch (e) { galat ??= e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(serentak, tugas.length) }, pekerja));
  if (galat !== null) throw galat;
  return hasil;
}

/**
 * Ambil semua baris satu tabel dengan halaman dibaca bersamaan.
 * `saring(q)` menambah filter pada query. Jumlah baris diminta bersama halaman pertama
 * (atau diberikan lewat opsi.jumlah bila sudah diketahui). Bila jumlah tidak bisa diketahui
 * atau hasil tidak cocok dengan jumlah (data berubah di tengah jalan), dibaca ulang halaman
 * demi halaman supaya hasilnya tetap lengkap.
 */
async function ambilCepat(tabel, { saring = q => q, urut = ['nip'], kolom = '*', jumlah = null } = {}) {
  const bangun = () => urut.reduce((q, k) => q.order(k), saring(supabase.from(tabel).select(kolom)));
  try {
    let awal = null;
    let total = jumlah;
    if (total == null) {
      const q = urut.reduce((x, k) => x.order(k),
        saring(supabase.from(tabel).select(kolom, { count: 'exact' })));
      const r = await q.range(0, HALAMAN - 1);
      if (r.error) throw new Error(r.error.message);
      awal = r.data;
      total = r.count;
    }
    if (!Number.isInteger(total)) throw new Error('jumlah tidak diketahui');
    if (awal && total <= HALAMAN) {
      if (awal.length === total) return awal;
      throw new Error('jumlah tidak cocok');
    }
    const mulai = awal ? 1 : 0;
    const jmlHalaman = Math.ceil(total / HALAMAN);
    const tugas = [];
    for (let h = mulai; h < jmlHalaman; h++) {
      tugas.push(async () => cek(await bangun().range(h * HALAMAN, (h + 1) * HALAMAN - 1)));
    }
    const sisa = await jalankanSerentak(tugas, SERENTAK_BACA);
    const hasil = awal ? [...awal] : [];
    for (const hal of sisa) hasil.push(...hal);
    if (hasil.length !== total) throw new Error('jumlah tidak cocok');
    return hasil;
  } catch (e) {
    return ambilSemua(bangun);                       // jalan lambat tetapi pasti
  }
}

/** Tulis baris dalam batch, beberapa batch sekaligus. */
async function upsertBertahap(tabel, baris, onConflict, opsi = {}) {
  const tugas = [];
  for (let i = 0; i < baris.length; i += BATCH) {
    const potong = baris.slice(i, i + BATCH);
    tugas.push(async () => cek(await supabase.from(tabel).upsert(potong, { onConflict, ...opsi })));
  }
  await jalankanSerentak(tugas, SERENTAK_TULIS);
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

/** Jumlah baris satu tabel pada satu bulan. */
async function hitungBaris(tabel, periode) {
  const { count, error } = await dalamRentang(
    supabase.from(tabel).select('*', { count: 'exact', head: true }), periode);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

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

/**
 * Data satu bulan: { periode, tanggalTarik, rows } atau null bila tidak ada/gagal dibaca.
 * Baris mentah bulan itu disimpan di cache browser; cache dipakai selama cap-nya
 * (waktu simpan terakhir + jumlah baris tiap tabel) masih sama dengan database.
 * opsi.abaikanCache: paksa unduh ulang. opsi.onProgress({ selesai, total }): kemajuan unduhan.
 */
export async function muatPeriode(periode, { abaikanCache = false, onProgress } = {}) {
  if (!periodeValid(periode)) return null;
  try {
    // Tiga pertanyaan ringan dulu: waktu simpan terakhir dan jumlah baris tiap tabel.
    const [pegawai, log, jmlPraktis, jmlPresensi] = await Promise.all([
      ambilCepat('pegawai'),
      supabase.from('log_impor').select('tanggal_tarik,diimpor_pada').eq('periode', periode)
        .order('diimpor_pada', { ascending: false }).limit(1),
      hitungBaris('praktis_harian', periode),
      hitungBaris('presensi_harian', periode),
    ]);
    if (jmlPraktis === 0 && jmlPresensi === 0) { hapusCache(periode); return null; }
    const cap = `${log.data?.[0]?.diimpor_pada ?? ''}|${jmlPraktis}|${jmlPresensi}`;

    let praktis; let presensi;
    const tersimpan = abaikanCache ? null : await ambilCache(periode);
    if (tersimpan && tersimpan.cap === cap) {
      ({ praktis, presensi } = tersimpan);
      onProgress?.({ selesai: 1, total: 1 });
    } else {
      // Hitung total halaman supaya kemajuan bisa ditampilkan.
      const total = Math.ceil(jmlPraktis / HALAMAN) + Math.ceil(jmlPresensi / HALAMAN);
      let selesai = 0;
      const lapor = d => { selesai += d; onProgress?.({ selesai, total }); };
      const baca = (tabel, jumlah) => jumlah === 0 ? Promise.resolve([]) : ambilCepat(tabel, {
        saring: q => dalamRentang(q, periode), urut: ['nip', 'tanggal'], jumlah,
      }).then(r => { lapor(Math.ceil(jumlah / HALAMAN)); return r; });
      [praktis, presensi] = await Promise.all([
        baca('praktis_harian', jmlPraktis),
        baca('presensi_harian', jmlPresensi),
      ]);
      // Simpan ke cache hanya bila hasilnya lengkap dan jumlahnya cocok dengan yang dihitung tadi.
      if (praktis.length === jmlPraktis && presensi.length === jmlPresensi) {
        simpanCache(periode, { cap, praktis, presensi });
      }
    }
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
      const adaPresensi = petaQ.has(k);
      // Bila PRESENSI belum diunggah untuk hari ini, shift diturunkan dari jadwal PRAKTIS
      // (sama seperti saat keduanya ditempel bersamaan). Tanpa jadwal sama dengan libur.
      const tanpaJadwal = !adaPresensi && p.jadwal_masuk == null && p.jadwal_keluar == null;
      const shiftKode = adaPresensi ? (q.shift_kode ?? null) : (tanpaJadwal ? 'LIBUR' : null);
      return {
        nip,
        nama: peg?.nama ?? '-',
        tanggal,
        jenis: /^[TB]/i.test(nip) ? 'NONASN' : 'ASN',
        adaPraktis: petaP.has(k),
        adaPresensi,
        shiftNama: adaPresensi ? (q.nama_shift ?? null) : (tanpaJadwal ? 'LIBUR RUTIN' : null),
        shiftKode,
        shiftSelesai: adaPresensi
          ? q.shift_selesai === true
          : hitungShiftSelesai(tanggal, shiftKode, p.jadwal_masuk, p.jadwal_keluar, new Date()),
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
 *
 * Bila tempelan tidak memuat PRAKTIS sama sekali, praktis_harian bulan itu tidak disentuh.
 * opsi.onProgress({ tahap, selesai, total }) dipanggil tiap satu batch selesai ditulis.
 */
export async function simpanPeriode(data, { disimpanPada, onProgress } = {}) {
  if (!data || !periodeValid(data.periode)) throw new Error('Periode tidak valid');
  if (!Array.isArray(data.rows) || data.rows.length === 0) throw new Error('Tidak ada baris untuk disimpan');

  // 1. Susun baris (satu baris per nip + tanggal)
  const peta = new Map();
  for (const r of data.rows) {
    if (r.nip && tanggalValid(r.tanggal)) peta.set(`${r.nip}|${r.tanggal}`, r);
  }
  const baris = [...peta.values()];
  if (baris.length === 0) throw new Error('Tidak ada baris yang valid untuk disimpan');

  const punyaPraktis = r => r.adaPraktis !== false;

  // Pegawai dikenali dari NIP (UNOR tidak dipakai sebagai kunci dan tidak wajib).
  //  - Ada sisi PRAKTIS: nama dari PRAKTIS dianggap yang paling lengkap, jadi ditulis/diperbarui.
  //    UNOR ikut ditulis hanya bila PRAKTIS memuatnya; bila tidak, kolom unor tidak disentuh.
  //  - Hanya PRESENSI (mis. non-ASN): pegawai didaftarkan bila belum ada (ignoreDuplicates),
  //    supaya nama/UNOR yang sudah tersimpan tidak tertimpa nama PRESENSI yang lebih pendek.
  // Tiga kelompok ditulis terpisah karena penulisan massal mengisi kolom yang tidak ada dengan NULL.
  const pegawaiDenganUnor = new Map();
  const pegawaiTanpaUnor = new Map();
  const pegawaiBaru = new Map();
  for (const r of baris) {
    if (punyaPraktis(r)) {
      const unor = r.praktis?.unor;
      const grup = r.praktis?.group_shift ?? null;
      if (unor && unor !== '-') {
        pegawaiDenganUnor.set(r.nip, { nip: r.nip, nama: r.nama ?? '-', unor, group_shift: grup });
        pegawaiTanpaUnor.delete(r.nip);
      } else if (!pegawaiDenganUnor.has(r.nip)) {
        pegawaiTanpaUnor.set(r.nip, { nip: r.nip, nama: r.nama ?? '-', group_shift: grup });
      }
      pegawaiBaru.delete(r.nip);
    } else if (!pegawaiDenganUnor.has(r.nip) && !pegawaiTanpaUnor.has(r.nip)) {
      pegawaiBaru.set(r.nip, { nip: r.nip, nama: r.nama ?? '-' });
    }
  }
  const jumlahPegawai = new Set(baris.map(r => r.nip)).size;

  const praktis = baris.filter(punyaPraktis).map(r => {
    const p = r.praktis ?? {};
    return {
      nip: r.nip, tanggal: r.tanggal,
      jadwal_masuk: p.jadwalMasuk ?? null, jam_masuk: p.masuk ?? null,
      jadwal_keluar: p.jadwalKeluar ?? null, jam_keluar: p.keluar ?? null,
      status: p.status ?? null, potongan: angkaAman(p.potongan),
      ket_masuk: p.ketMasuk ?? null, ket_keluar: p.ketKeluar ?? null,
    };
  });
  // PRESENSI hanya ditulis bila memang ikut diunggah. Bila hanya PRAKTIS yang diunggah, baris PRESENSI
  // yang sudah tersimpan dibiarkan utuh (tidak ditimpa dengan baris kosong).
  const punyaPresensiData = baris.some(r => r.adaPresensi !== false);
  const presensi = (punyaPresensiData ? baris : []).map(r => {
    const q = r.presensi ?? {};
    return {
      nip: r.nip, tanggal: r.tanggal,
      nama_shift: r.shiftNama ?? null, shift_kode: r.shiftKode ?? null, shift_selesai: !!r.shiftSelesai,
      jadwal_masuk: q.jadwalMasuk ?? null, scan_masuk: q.masuk ?? null,
      jadwal_keluar: q.jadwalKeluar ?? null, scan_keluar: q.keluar ?? null,
      ket_masuk: q.ketMasuk ?? null, ket_keluar: q.ketKeluar ?? null,
    };
  });

  // 2. Tulis. Pegawai dulu (tabel lain merujuk ke sana), lalu PRAKTIS dan PRESENSI bersamaan.
  const bagi = (tabel, isi, onConflict, opsi = {}) => {
    const tugas = [];
    for (let i = 0; i < isi.length; i += BATCH) {
      const potong = isi.slice(i, i + BATCH);
      tugas.push(async () => cek(await supabase.from(tabel).upsert(potong, { onConflict, ...opsi })));
    }
    return tugas;
  };
  const tugasPegawai = [
    ...bagi('pegawai', [...pegawaiDenganUnor.values()], 'nip'),
    ...bagi('pegawai', [...pegawaiTanpaUnor.values()], 'nip'),
    ...bagi('pegawai', [...pegawaiBaru.values()], 'nip', { ignoreDuplicates: true }),
  ];
  const tugasData = [
    ...bagi('praktis_harian', praktis, 'nip,tanggal'),
    ...bagi('presensi_harian', presensi, 'nip,tanggal'),
  ];
  const totalTulis = tugasPegawai.length + tugasData.length;
  let selesaiTulis = 0;
  const lapor = tahap => () => { selesaiTulis++; onProgress?.({ tahap, selesai: selesaiTulis, total: totalTulis }); };
  onProgress?.({ tahap: 'pegawai', selesai: 0, total: totalTulis });
  await jalankanSerentak(tugasPegawai, SERENTAK_TULIS, lapor('pegawai'));
  await jalankanSerentak(tugasData, SERENTAK_TULIS, lapor('data'));

  // 3. Buang baris lama bulan itu yang tidak ada di unggahan baru, hanya untuk sumber yang ikut diunggah.
  // Murah dulu: semua baris baru sudah ada di database, jadi bila jumlah baris bulan itu sama dengan
  // jumlah kunci baru, tidak mungkin ada baris basi dan pembersihan dilewati.
  const { awal, sebelum } = rentang(data.periode);
  const dalamBulan = k => { const t = k.slice(k.indexOf('|') + 1); return t >= awal && t < sebelum; };
  const kunciPresensi = new Set(peta.keys());
  const kunciPraktis = new Set(praktis.map(x => `${x.nip}|${x.tanggal}`));
  const dibersihkan = [];
  if (presensi.length) dibersihkan.push(['presensi_harian', kunciPresensi]);
  if (praktis.length) dibersihkan.push(['praktis_harian', kunciPraktis]);

  onProgress?.({ tahap: 'bersih', selesai: selesaiTulis, total: totalTulis });
  const jumlahDb = await Promise.all(dibersihkan.map(([tabel]) => hitungBaris(tabel, data.periode)));
  for (const [i, [tabel, kunciBaru]] of dibersihkan.entries()) {
    const jumlahBaru = [...kunciBaru].filter(dalamBulan).length;
    if (jumlahDb[i] <= jumlahBaru) continue;               // tidak ada yang basi
    const ada = await ambilCepat(tabel, {
      saring: q => dalamRentang(q, data.periode), urut: ['nip', 'tanggal'], kolom: 'nip,tanggal', jumlah: jumlahDb[i],
    });
    const basi = new Map();
    for (const r of ada) {
      if (kunciBaru.has(`${r.nip}|${r.tanggal}`)) continue;
      if (!basi.has(r.nip)) basi.set(r.nip, []);
      basi.get(r.nip).push(r.tanggal);
    }
    await jalankanSerentak([...basi].map(([nip, tanggal]) =>
      async () => cek(await supabase.from(tabel).delete().eq('nip', nip).in('tanggal', tanggal))), SERENTAK_TULIS);
  }

  // 4. Catatan ringkasan bulan (dipakai untuk daftar periode)
  // Bila hanya satu sumber yang diunggah, catatan bulan itu digabung dengan yang sudah ada:
  // PRESENSI mencakup semua pegawai sehingga menjadi acuan jumlah; PRAKTIS saja tidak boleh
  // mengecilkan angka yang sudah tercatat.
  const lama = cek(await supabase.from('log_impor').select('*').eq('periode', data.periode).limit(1))[0] ?? null;
  const keduanya = presensi.length > 0 && praktis.length > 0;
  const tarikBaru = tanggalValid(data.tanggalTarik) ? data.tanggalTarik : null;
  const meta = {
    periode: data.periode,
    tanggal_tarik: keduanya || !lama
      ? tarikBaru
      : ([lama.tanggal_tarik, tarikBaru].filter(Boolean).sort().pop() ?? null),
    jumlah_pegawai: presensi.length || !lama
      ? jumlahPegawai
      : Math.max(lama.jumlah_pegawai ?? 0, jumlahPegawai),
    jumlah_baris: presensi.length || !lama
      ? baris.length
      : Math.max(lama.jumlah_baris ?? 0, baris.length),
    diimpor_pada: disimpanPada ?? new Date().toISOString(),
  };
  cek(await supabase.from('log_impor').delete().eq('periode', data.periode));
  cek(await supabase.from('log_impor').insert(meta));
  await hapusCache(data.periode);
  onProgress?.({ tahap: 'selesai', selesai: totalTulis, total: totalTulis });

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
  await hapusCache(periode);
}

/** Hapus semua data bulanan. Pegawai, override manual, dan koreksi jam tidak disentuh. */
export async function hapusSemua() {
  cek(await supabase.from('praktis_harian').delete().gte('tanggal', '1900-01-01'));
  cek(await supabase.from('presensi_harian').delete().gte('tanggal', '1900-01-01'));
  cek(await supabase.from('log_impor').delete().neq('periode', ''));
  await bersihkanCache();
}

// ------------------------------------------------------------
// Override manual: { nip: { 'YYYY-MM-DD': { masuk, keluar } } }
// ------------------------------------------------------------
export async function muatSemuaOverride() {
  try {
    const baris = await ambilCepat('override_manual', { urut: ['nip', 'tanggal'] });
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
    const baris = await ambilCepat('koreksi_jam', { urut: ['nip', 'tanggal'] });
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
  // ASN: angka saja. Non-ASN: awalan T/B lalu angka.
  if (!nipBerpola(nip)) throw new Error('NIP tidak valid');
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
// Dasar hitungan: presensi_harian (semua pegawai ada di sana, non-ASN hanya di sana)
// ------------------------------------------------------------

/** Yang akan ikut terhapus, untuk dialog konfirmasi. */
export async function dampakHapusPegawai(periode, nip) {
  const [peg, presensi, praktis, override, koreksi] = await Promise.all([
    supabase.from('pegawai').select('nama').eq('nip', nip).maybeSingle(),
    dalamRentang(supabase.from('presensi_harian').select('tanggal').eq('nip', nip), periode),
    dalamRentang(supabase.from('praktis_harian').select('tanggal').eq('nip', nip), periode),
    dalamRentang(supabase.from('override_manual').select('tanggal').eq('nip', nip), periode),
    dalamRentang(supabase.from('koreksi_jam').select('tanggal').eq('nip', nip), periode),
  ]);
  return {
    nama: peg.data?.nama ?? null,
    hari: Math.max(cek(presensi).length, cek(praktis).length),
    override: cek(override).length,
    koreksi: cek(koreksi).length,
  };
}

/** Hapus pegawai dari satu bulan. Bila dialah pegawai terakhir, bulan itu ikut terhapus. */
export async function hapusPegawaiDariPeriode(periode, nip) {
  const dampak = await dampakHapusPegawai(periode, nip);
  if (dampak.hari === 0) throw new Error('Pegawai itu tidak ada pada bulan tersebut');
  await hapusCache(periode);

  cek(await dalamRentang(supabase.from('praktis_harian').delete().eq('nip', nip), periode));
  cek(await dalamRentang(supabase.from('presensi_harian').delete().eq('nip', nip), periode));
  cek(await dalamRentang(supabase.from('override_manual').delete().eq('nip', nip), periode));
  cek(await dalamRentang(supabase.from('koreksi_jam').delete().eq('nip', nip), periode));

  const [sisaPresensi, sisaPraktis] = await Promise.all([
    hitungBaris('presensi_harian', periode),
    hitungBaris('praktis_harian', periode),
  ]);
  const periodeHabis = sisaPresensi === 0 && sisaPraktis === 0;

  if (periodeHabis) {
    cek(await supabase.from('log_impor').delete().eq('periode', periode));
  } else {
    const log = cek(await supabase.from('log_impor').select('jumlah_pegawai').eq('periode', periode).limit(1));
    cek(await supabase.from('log_impor').update({
      jumlah_baris: Math.max(sisaPresensi, sisaPraktis),
      jumlah_pegawai: Math.max(0, (log[0]?.jumlah_pegawai ?? 1) - 1),
    }).eq('periode', periode));
  }
  await hapusCache(periode);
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

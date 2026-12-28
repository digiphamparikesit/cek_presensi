// ============================================================
// js/core/cache.js
// Cache data satu bulan di browser (IndexedDB) supaya membuka bulan yang sama tidak
// perlu mengunduh ulang puluhan ribu baris dari Supabase.
//
// Aturan:
//   - Yang disimpan hanya baris mentah praktis_harian dan presensi_harian satu bulan.
//   - Setiap entri membawa `cap` (stempel). Pemanggil membandingkan cap dengan keadaan
//     database sekarang; bila beda, entri dianggap basi dan dibuang.
//   - Paling banyak 4 bulan disimpan; yang paling lama tidak dipakai dibuang lebih dulu.
//   - Bila IndexedDB tidak tersedia (jendela pribadi, diblokir), dipakai penyimpanan memori
//     selama halaman terbuka. Semua galat ditelan: cache hanya mempercepat, tidak boleh
//     membuat aplikasi gagal.
//   - Data kehadiran bersifat pribadi: panggil bersihkanCache() saat keluar (logout).
// ============================================================

const NAMA_DB = 'kehadiran-cache';
const TOKO = 'periode';
const MAKS_BULAN = 4;

const memori = new Map();               // cadangan bila IndexedDB tidak bisa dipakai
let janjiDb = null;

function bukaDb() {
  if (janjiDb) return janjiDb;
  janjiDb = new Promise((selesai) => {
    try {
      if (typeof indexedDB === 'undefined') return selesai(null);
      const req = indexedDB.open(NAMA_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(TOKO)) req.result.createObjectStore(TOKO, { keyPath: 'periode' });
      };
      req.onsuccess = () => selesai(req.result);
      req.onerror = () => selesai(null);
      req.onblocked = () => selesai(null);
    } catch (_) { selesai(null); }
  });
  return janjiDb;
}

/** Jalankan satu operasi pada toko; mengembalikan hasilnya, atau undefined bila gagal. */
async function pakai(mode, fn) {
  const db = await bukaDb();
  if (!db) return undefined;
  return new Promise((selesai) => {
    try {
      const tx = db.transaction(TOKO, mode);
      const toko = tx.objectStore(TOKO);
      let hasil;
      const req = fn(toko);
      if (req) req.onsuccess = () => { hasil = req.result; };
      tx.oncomplete = () => selesai(hasil);
      tx.onerror = tx.onabort = () => selesai(undefined);
    } catch (_) { selesai(undefined); }
  });
}

/** Ambil entri satu bulan: { periode, cap, praktis, presensi } atau null. */
export async function ambilCache(periode) {
  try {
    const dariDb = await pakai('readonly', t => t.get(periode));
    const entri = dariDb ?? memori.get(periode) ?? null;
    if (entri) {
      entri.dipakai = Date.now();
      if (dariDb) pakai('readwrite', t => t.put(entri));       // catat pemakaian terakhir (tidak ditunggu)
      else memori.set(periode, entri);
    }
    return entri;
  } catch (_) { return null; }
}

/** Simpan entri satu bulan, lalu buang bulan terlama bila lebih dari MAKS_BULAN. */
export async function simpanCache(periode, { cap, praktis, presensi }) {
  try {
    const entri = { periode, cap, praktis, presensi, dipakai: Date.now() };
    const db = await bukaDb();
    if (db) {
      const sukses = await pakai('readwrite', t => t.put(entri));
      const semua = (await pakai('readonly', t => t.getAll())) ?? [];
      semua.sort((a, b) => (b.dipakai ?? 0) - (a.dipakai ?? 0));
      for (const lama of semua.slice(MAKS_BULAN)) await pakai('readwrite', t => t.delete(lama.periode));
      if (sukses !== undefined || semua.some(x => x.periode === periode)) { memori.delete(periode); return; }
    }
    memori.set(periode, entri);
    const urut = [...memori.values()].sort((a, b) => (b.dipakai ?? 0) - (a.dipakai ?? 0));
    for (const lama of urut.slice(MAKS_BULAN)) memori.delete(lama.periode);
  } catch (_) { /* cache hanya pelengkap */ }
}

/** Buang cache satu bulan (setelah bulan itu disimpan, dihapus, atau diubah). */
export async function hapusCache(periode) {
  memori.delete(periode);
  try { await pakai('readwrite', t => t.delete(periode)); } catch (_) { /* abaikan */ }
}

/** Buang semua cache. Panggil saat keluar (logout) atau setelah hapus semua data. */
export async function bersihkanCache() {
  memori.clear();
  try { await pakai('readwrite', t => t.clear()); } catch (_) { /* abaikan */ }
}

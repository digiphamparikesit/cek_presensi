// ============================================================
// js/core/tren.js
// Perhitungan murni (tanpa tampilan, tanpa database) untuk halaman Tren:
// peringkat pegawai dan perbandingan satu bulan dengan bulan pembanding.
// ============================================================

const jumlahKode = (p, awalan) => [1, 2, 3, 4].reduce((s, n) => s + (p[awalan + n] || 0), 0);

/** Ukuran yang bisa diperingkat. `nilai` mengembalikan angka dari ringkasan satu pegawai. */
export const UKURAN = {
  total:    { label: 'Total masalah (hari)', satuan: 'hari', nilai: p => jumlahKode(p, 'TL') + jumlahKode(p, 'PSW') + (p.TMK || 0) + (p.noRecord || 0) },
  terlambat:{ label: 'Terlambat (hari)',     satuan: 'hari', nilai: p => jumlahKode(p, 'TL') },
  pulang:   { label: 'Pulang cepat (hari)',  satuan: 'hari', nilai: p => jumlahKode(p, 'PSW') },
  tmk:      { label: 'Tanpa keterangan (hari)', satuan: 'hari', nilai: p => p.TMK || 0 },
  noRecord: { label: 'No Record (hari)',     satuan: 'hari', nilai: p => p.noRecord || 0 },
  potongan: { label: 'Total potongan (%)',   satuan: '%',    nilai: p => Math.round((p.potongan || 0) * 100) / 100 },
};

export const URUTAN = {
  terbanyak: 'Masalah terbanyak',
  memburuk: 'Paling memburuk dibanding pembanding',
  membaik: 'Paling membaik dibanding pembanding',
};

/**
 * Bulan pembanding bawaan: bulan kalender sebelumnya bila datanya ada; jika tidak,
 * bulan tersimpan terdekat sebelum `periode`; jika tidak ada, null.
 * `daftar` = daftar periode tersimpan ('2026-11', ...), urutan bebas.
 */
export function periodeSebelumnya(daftar, periode) {
  const [y, m] = periode.split('-').map(Number);
  const kal = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  if (daftar.includes(kal)) return kal;
  const lebihAwal = daftar.filter(p => p < periode).sort();
  return lebihAwal.length ? lebihAwal[lebihAwal.length - 1] : null;
}

/**
 * Bandingkan pegawai bulan A dengan bulan B (B boleh null = tanpa pembanding).
 * Status: 'memburuk' | 'membaik' | 'tetap' (ada di kedua bulan),
 *         'baru' (ada di A saja), 'tanpa' (tidak ada pembanding), 'hilang' (ada di B saja).
 * Baris 'hilang' dikembalikan juga (a = null) supaya bisa dihitung; tampilan yang memutuskan.
 */
export function bandingkanBulan(pegawaiA, pegawaiB, ukuran = 'total') {
  const nilai = (UKURAN[ukuran] ?? UKURAN.total).nilai;
  const bulat = n => Math.round(n * 100) / 100;
  const petaB = pegawaiB ? new Map(pegawaiB.map(p => [p.nip, p])) : null;
  const hasil = [];
  const terpakai = new Set();
  for (const p of pegawaiA) {
    const a = nilai(p);
    const q = petaB?.get(p.nip);
    if (q) terpakai.add(p.nip);
    let b = null, selisih = null, status;
    if (!petaB) status = 'tanpa';
    else if (!q) status = 'baru';
    else {
      b = nilai(q); selisih = bulat(a - b);
      status = selisih > 0 ? 'memburuk' : selisih < 0 ? 'membaik' : 'tetap';
    }
    hasil.push({ nip: p.nip, nama: p.nama, jenis: p.jenis, a, b, selisih, status });
  }
  if (petaB) {
    for (const q of pegawaiB) {
      if (terpakai.has(q.nip)) continue;
      hasil.push({ nip: q.nip, nama: q.nama, jenis: q.jenis, a: null, b: nilai(q), selisih: null, status: 'hilang' });
    }
  }
  return hasil;
}

/** Angka untuk kartu ringkasan, dari hasil bandingkanBulan (sudah disaring jenis/cari bila perlu). */
export function ringkasTren(baris) {
  const r = { memburuk: 0, membaik: 0, tetap: 0, baru: 0, hilang: 0, tanpa: 0, totalA: 0, totalB: 0, orangBermasalahA: 0 };
  for (const x of baris) {
    r[x.status]++;
    if (x.a != null) { r.totalA += x.a; if (x.a > 0) r.orangBermasalahA++; }
    if (x.b != null) r.totalB += x.b;
  }
  r.totalA = Math.round(r.totalA * 100) / 100;
  r.totalB = Math.round(r.totalB * 100) / 100;
  return r;
}

const urutNama = (x, y) => String(x.nama).localeCompare(String(y.nama), 'id') || String(x.nip).localeCompare(String(y.nip));

/**
 * Baris yang tampil di tabel peringkat, sudah diurutkan.
 *  terbanyak: semua yang ada di bulan A dan bernilai > 0, dari nilai terbesar
 *  memburuk : hanya status 'memburuk', selisih terbesar dulu
 *  membaik  : hanya status 'membaik', penurunan terbesar dulu
 * Nilai sama diurutkan menurut nama, supaya urutannya stabil.
 */
export function peringkat(baris, mode = 'terbanyak') {
  if (mode === 'memburuk') {
    return baris.filter(x => x.status === 'memburuk').sort((x, y) => y.selisih - x.selisih || y.a - x.a || urutNama(x, y));
  }
  if (mode === 'membaik') {
    return baris.filter(x => x.status === 'membaik').sort((x, y) => x.selisih - y.selisih || y.b - x.b || urutNama(x, y));
  }
  return baris.filter(x => x.a != null && x.a > 0).sort((x, y) => y.a - x.a || urutNama(x, y));
}

/** Teks tab-terpisah untuk ditempel ke Excel (format kolom NIP sebagai Teks di Excel). */
export function trenKeTsv(baris, { labelA, labelB } = {}) {
  const bersih = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  const judul = ['Peringkat', 'Nama', 'NIP', 'Jenis', labelA ?? 'Bulan ini', labelB ?? 'Pembanding', 'Selisih', 'Status'];
  const isi = baris.map((x, i) => [i + 1, x.nama, x.nip, x.jenis, x.a ?? '', x.b ?? '', x.selisih ?? '', x.status].map(bersih).join('\t'));
  return [judul.join('\t'), ...isi].join('\r\n');
}

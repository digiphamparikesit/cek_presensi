// ============================================================
// js/core/parsePaste.js   (Modul 6a, diperbarui: dukung PRESENSI saja / non-ASN)
// Membaca tempelan Excel (PRAKTIS & PRESENSI), memeriksanya, lalu
// menggabungkannya ke bentuk baris yang dibaca perbandinganUI.js.
//
// PRAKTIS boleh kosong. Pegawai non-ASN (NIP diawali T/B) memang hanya ada di PRESENSI.
// Baris gabungan membawa `adaPraktis` (true bila sisi PRAKTIS-nya ada) dan `jenis` ('ASN'|'NONASN').
//
// Pemakaian:
//   const hasil = prosesTempelan(teksPraktis, teksPresensi, { isiNipDariNama: false });
//   hasil.bisaSimpan  -> true bila tidak ada masalah tingkat 'error'
//   hasil.masalah     -> [{ tingkat, kode, pesan, jumlah, contoh[] }]
//   hasil.ringkasan   -> angka ringkas untuk ditampilkan
//   hasil.perPegawai  -> [{ nip, nama, jenis, baris, adaPraktis, adaPresensi }]
//   hasil.data        -> { periode, tanggalTarik, rows }
// ============================================================

import {
  kosong,
  normalisasiNip,
  normalisasiTanggal,
  normalisasiJam,
  normalisasiShiftNama,
  jenisPegawai,
} from './normalize.js';

// Urutan standar kolom = urutan kolom di PRAKTIS_gabungan.xlsx / PRESENSI_gabungan.xlsx
export const KOLOM_PRAKTIS = [
  'nip', 'nama', 'opd', 'unor', 'group shift', 'periode', 'tanggal',
  'jadwal masuk', 'jam masuk', 'jadwal keluar', 'jam keluar', 'status', 'potongan',
];
export const KOLOM_PRESENSI = [
  'nip', 'nama', 'nama bersih', 'tanggal', 'nama shift',
  'jadwal masuk', 'scan masuk', 'jadwal keluar', 'scan keluar',
];
const WAJIB_PRAKTIS = ['nip', 'nama', 'tanggal', 'jadwal masuk', 'jam masuk',
  'jadwal keluar', 'jam keluar', 'status', 'potongan'];
const WAJIB_PRESENSI = ['nama', 'tanggal', 'nama shift', 'jadwal masuk', 'scan masuk',
  'jadwal keluar', 'scan keluar'];

const ALIAS = { tgl: 'tanggal', group: 'group shift', shift: 'nama shift' };

// ------------------------------------------------------------
// Pembaca teks tab (hasil Ctrl+C dari Excel)
// ------------------------------------------------------------
export function parseTsv(teks) {
  // Data dari unggahan file sudah berupa baris-baris sel (array), tidak perlu dibaca ulang dari teks
  if (Array.isArray(teks)) {
    return teks
      .map(r => (Array.isArray(r) ? r : []).map(v => String(v ?? '')))
      .filter(r => r.some(v => v.trim() !== ''));
  }
  const s = String(teks ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let sel = '';
  let kutip = false;

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (kutip) {
      if (c === '"') {
        if (s[i + 1] === '"') { sel += '"'; i++; } else { kutip = false; }
      } else {
        sel += c;
      }
    } else if (c === '"' && sel === '') {
      kutip = true;
    } else if (c === '\t') {
      row.push(sel); sel = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(sel); rows.push(row);
      row = []; sel = '';
    } else {
      sel += c;
    }
  }
  if (sel !== '' || row.length) { row.push(sel); rows.push(row); }

  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}

export function normJudul(h) {
  const k = String(h ?? '').replace(/^\uFEFF/, '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
  return ALIAS[k] ?? k;
}

/**
 * Cari baris judul tabel (baris yang memuat minimal 3 nama kolom standar) di sekian baris pertama.
 * Mengembalikan indeks baris, atau -1 bila tidak ada.
 */
export function cariBarisJudul(baris, kolomStandar, batas = 15) {
  const dikenal = new Set(kolomStandar);
  for (let i = 0; i < Math.min(batas, baris.length); i++) {
    const cocok = baris[i].filter(c => dikenal.has(normJudul(c))).length;
    if (cocok >= 3) return i;
  }
  return -1;
}

export function namaBersih(nama) {
  return String(nama ?? '').split(',')[0].replace(/\s+/g, ' ').trim().toUpperCase();
}

// ------------------------------------------------------------
// Pencatat masalah (dikelompokkan per kode)
// ------------------------------------------------------------
function buatPelapor() {
  const peta = new Map();
  return {
    tambah(tingkat, kode, pesan, contoh) {
      const k = tingkat + ':' + kode;
      if (!peta.has(k)) peta.set(k, { tingkat, kode, pesan, jumlah: 0, contoh: [] });
      const m = peta.get(k);
      m.jumlah++;
      if (contoh !== undefined && m.contoh.length < 5 && !m.contoh.includes(contoh)) {
        m.contoh.push(contoh);
      }
    },
    daftar() {
      const urut = { error: 0, peringatan: 1 };
      return [...peta.values()].sort((a, b) => urut[a.tingkat] - urut[b.tingkat]);
    },
    adaError() {
      return [...peta.values()].some(m => m.tingkat === 'error');
    },
  };
}

// ------------------------------------------------------------
// Membaca satu tabel tempelan -> array objek { 'nama kolom': 'nilai' }
// ------------------------------------------------------------
function bacaTabel(teks, label, kolomStandar, wajib, lapor) {
  const baris = parseTsv(teks);
  if (baris.length === 0) return [];

  const idxJudul = cariBarisJudul(baris, kolomStandar);

  const pet = new Map();
  let mulai;
  if (idxJudul >= 0) {
    baris[idxJudul].forEach((c, i) => {
      const k = normJudul(c);
      if (k && !pet.has(k)) pet.set(k, i);
    });
    mulai = idxJudul + 1;
    const hilang = wajib.filter(w => !pet.has(w));
    if (hilang.length) {
      lapor.tambah('error', 'kolom-' + label,
        `${label}: kolom tidak ditemukan: ${hilang.join(', ')}`);
      return [];
    }
  } else {
    kolomStandar.forEach((k, i) => pet.set(k, i));
    mulai = 0;
    const perlu = Math.max(...wajib.map(w => kolomStandar.indexOf(w))) + 1;
    if (baris[0].length < perlu) {
      lapor.tambah('error', 'kolom-' + label,
        `${label}: baris judul tidak ditemukan dan jumlah kolom kurang dari ${perlu}. ` +
        'Salin juga baris judul saat menyalin dari Excel.');
      return [];
    }
    lapor.tambah('peringatan', 'tanpa-judul-' + label,
      `${label}: baris judul tidak ditemukan, dipakai urutan kolom standar`);
  }

  const hasil = [];
  for (let i = mulai; i < baris.length; i++) {
    const o = {};
    for (const [k, idx] of pet) o[k] = String(baris[i][idx] ?? '').trim();
    hasil.push(o);
  }
  return hasil;
}

// ------------------------------------------------------------
// Pembantu nilai
// ------------------------------------------------------------
function bersihJam(v) {
  const s = String(v ?? '').trim();
  return s === '' || s === '-' ? null : s;
}

// Keterangan teks dari aplikasi RS pada kolom jam, mis. "tanpa tap pulang" (PRAKTIS, status PSW4).
// Disimpan terpisah dari jam supaya tetap tampil, dan tidak dibaca sebagai "jam tidak terbaca".
export function ambilKeterangan(v) {
  const s = String(v ?? '').trim();
  return /^tanpa\s+tap/i.test(s) ? s : null;
}

function angkaPotongan(v, lapor, contoh) {
  const s = String(v ?? '').replace('%', '').replace(',', '.').trim();
  if (s === '' || s === '-') return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) {
    lapor.tambah('peringatan', 'potongan-tak-terbaca',
      'PRAKTIS: potongan tidak terbaca (dianggap 0)', contoh);
    return 0;
  }
  return n;
}

function cekJam(v, lapor, label, contoh) {
  if (v == null || kosong(v)) return;
  if (normalisasiJam(v) === null) {
    lapor.tambah('peringatan', 'jam-tak-terbaca-' + label,
      `${label}: jam tidak terbaca (akan dianggap kosong)`, `${contoh}: "${v}"`);
  }
}

function bacaNip(mentah, label, nama, lapor) {
  if (/e\+/i.test(mentah)) {
    lapor.tambah('error', 'nip-ilmiah-' + label,
      `${label}: NIP berubah menjadi notasi ilmiah (mis. 1.99E+17). ` +
      'Format kolom NIP sebagai Teks di Excel lalu isi ulang.', nama);
    return null;
  }
  const nip = normalisasiNip(mentah);
  // ASN: 18 digit. Non-ASN (awalan T/B): panjangnya bebas, cukup polanya valid.
  if (nip && jenisPegawai(nip) === 'ASN' && nip.length !== 18) {
    lapor.tambah('peringatan', 'nip-panjang-' + label,
      `${label}: NIP ASN tidak 18 digit`, `${nama} (${nip})`);
  }
  return nip;
}

// ------------------------------------------------------------
// PRAKTIS
// ------------------------------------------------------------
function ubahPraktis(data, lapor) {
  const hasil = [];
  const ada = new Set();
  for (const o of data) {
    const nama = o['nama'] || '(tanpa nama)';
    const nip = bacaNip(o['nip'] ?? '', 'PRAKTIS', nama, lapor);
    if (nip === null) continue;
    if (!nip) {
      lapor.tambah('error', 'nip-kosong-praktis', 'PRAKTIS: ada baris tanpa NIP', nama);
      continue;
    }
    if (jenisPegawai(nip) === 'NONASN') {
      lapor.tambah('peringatan', 'nonasn-di-praktis',
        'PRAKTIS: ada NIP non-ASN (diawali T/B). Biasanya non-ASN hanya ada di PRESENSI', nama);
    }
    const tanggal = normalisasiTanggal(o['tanggal'], o['periode']);
    if (!tanggal) {
      lapor.tambah('error', 'tanggal-praktis',
        'PRAKTIS: tanggal tidak terbaca (baris tidak bisa dipakai)', `${nama}: "${o['tanggal']}"`);
      continue;
    }
    const kunci = nip + '|' + tanggal;
    if (ada.has(kunci)) {
      lapor.tambah('error', 'ganda-praktis',
        'PRAKTIS: baris ganda untuk NIP dan tanggal yang sama (kemungkinan tertempel dua kali)',
        `${nama} ${tanggal}`);
      continue;
    }
    ada.add(kunci);

    const contoh = `${nama} ${tanggal}`;
    const ketMasuk = ambilKeterangan(o['jam masuk']);
    const ketKeluar = ambilKeterangan(o['jam keluar']);
    const rec = {
      nip, nama, tanggal,
      unor: o['unor'] || '-',
      group: o['group shift'] || '-',
      jadwalMasuk: bersihJam(o['jadwal masuk']),
      masuk: ketMasuk ? null : bersihJam(o['jam masuk']),
      jadwalKeluar: bersihJam(o['jadwal keluar']),
      keluar: ketKeluar ? null : bersihJam(o['jam keluar']),
      ketMasuk, ketKeluar,
      status: o['status'] || '-',
      potongan: angkaPotongan(o['potongan'], lapor, contoh),
    };
    for (const f of ['jadwalMasuk', 'masuk', 'jadwalKeluar', 'keluar']) {
      cekJam(rec[f], lapor, 'PRAKTIS', contoh);
    }
    hasil.push(rec);
  }
  return hasil;
}

// ------------------------------------------------------------
// PRESENSI
// ------------------------------------------------------------
function ubahPresensi(data, praktis, opsi, lapor) {
  const namaKeNip = new Map();   // nama bersih -> Set(nip) dari PRAKTIS
  for (const p of praktis) {
    const k = namaBersih(p.nama);
    if (!namaKeNip.has(k)) namaKeNip.set(k, new Set());
    namaKeNip.get(k).add(p.nip);
  }

  const hasil = [];
  const ada = new Set();
  const tanpaNip = new Map();    // nama -> jumlah baris
  let diisiOtomatis = 0;

  for (const o of data) {
    const nama = o['nama'] || o['nama bersih'] || '(tanpa nama)';
    const nb = namaBersih(o['nama bersih'] || o['nama']);

    let nip = '';
    const mentah = o['nip'] ?? '';
    if (mentah !== '') {
      const n = bacaNip(mentah, 'PRESENSI', nama, lapor);
      if (n === null) continue;
      nip = n;
    }
    if (!nip) {
      const calon = namaKeNip.get(nb);
      if (opsi.isiNipDariNama && calon && calon.size === 1) {
        nip = [...calon][0];
        diisiOtomatis++;
      } else {
        tanpaNip.set(nama, (tanpaNip.get(nama) ?? 0) + 1);
        continue;
      }
    }

    const tanggal = normalisasiTanggal(o['tanggal']);
    if (!tanggal) {
      lapor.tambah('error', 'tanggal-presensi',
        'PRESENSI: tanggal tidak terbaca (baris tidak bisa dipakai)', `${nama}: "${o['tanggal']}"`);
      continue;
    }
    const kunci = nip + '|' + tanggal;
    if (ada.has(kunci)) {
      lapor.tambah('error', 'ganda-presensi',
        'PRESENSI: baris ganda untuk NIP dan tanggal yang sama (kemungkinan tertempel dua kali)',
        `${nama} ${tanggal}`);
      continue;
    }
    ada.add(kunci);

    const shiftNama = String(o['nama shift'] ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
    let shiftKode;
    if (shiftNama.includes('LIBUR')) {
      shiftKode = 'LIBUR';
    } else {
      shiftKode = normalisasiShiftNama(shiftNama);
      if (shiftKode == null) {
        lapor.tambah('peringatan', 'shift-tak-dikenal',
          'PRESENSI: nama shift tidak ada di SHIFT_MAP (config.js)', shiftNama || '(kosong)');
      }
    }

    const contoh = `${nama} ${tanggal}`;
    let rec;
    if (shiftKode === 'LIBUR') {
      // Hari libur: jadwal dikosongkan. Bila scan MASUK berupa jam sungguhan, staf ternyata masuk
      // (mis. tukar shift): scan dipertahankan dan ditandai K8 di perhitungan. Bila tidak, scan
      // keluar yang tersisa adalah sisa shift malam kemarin dan dibersihkan.
      const masukNyata = normalisasiJam(bersihJam(o['scan masuk'])) != null;
      rec = {
        nip, nama, namaBersih: nb, tanggal, shiftNama, shiftKode,
        jadwalMasuk: null, jadwalKeluar: null,
        masuk: masukNyata ? bersihJam(o['scan masuk']) : 'Libur Rutin',
        keluar: masukNyata ? bersihJam(o['scan keluar']) : 'Libur Rutin',
      };
      if (masukNyata) {
        for (const f of ['masuk', 'keluar']) cekJam(rec[f], lapor, 'PRESENSI', `${nama} ${tanggal}`);
      }
    } else {
      const ketMasuk = ambilKeterangan(o['scan masuk']);
      const ketKeluar = ambilKeterangan(o['scan keluar']);
      rec = {
        nip, nama, namaBersih: nb, tanggal, shiftNama, shiftKode,
        jadwalMasuk: bersihJam(o['jadwal masuk']),
        jadwalKeluar: bersihJam(o['jadwal keluar']),
        masuk: ketMasuk ? null : bersihJam(o['scan masuk']),
        keluar: ketKeluar ? null : bersihJam(o['scan keluar']),
        ketMasuk, ketKeluar,
      };
      for (const f of ['jadwalMasuk', 'masuk', 'jadwalKeluar', 'keluar']) {
        cekJam(rec[f], lapor, 'PRESENSI', contoh);
      }
    }
    hasil.push(rec);
  }

  for (const [nama, n] of tanpaNip) {
    lapor.tambah('error', 'nip-kosong-presensi',
      opsi.isiNipDariNama
        ? 'PRESENSI: NIP masih kosong dan nama tidak cocok persis dengan satu pegawai di PRAKTIS'
        : 'PRESENSI: NIP kosong. Setiap baris wajib punya NIP, karena pegawai dikenali dari NIP',
      `${nama} (${n} baris)`);
  }
  return { rows: hasil, diisiOtomatis };
}

// ------------------------------------------------------------
// shiftSelesai: LIBUR = false; selain itu true bila jadwal keluar sudah lewat
// ------------------------------------------------------------
function keTanggalJam(tanggal, jam) {
  const [y, m, d] = tanggal.split('-').map(Number);
  const [hh, mm, ss] = normalisasiJam(jam).split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, ss);
}

export function hitungShiftSelesai(tanggal, shiftKode, jadwalMasuk, jadwalKeluar, sekarang) {
  if (shiftKode === 'LIBUR') return false;
  if (normalisasiJam(jadwalMasuk) == null || normalisasiJam(jadwalKeluar) == null) {
    const [y, m, d] = tanggal.split('-').map(Number);
    return new Date(y, m - 1, d + 1) <= sekarang;       // hari itu sudah lewat
  }
  const mulai = keTanggalJam(tanggal, jadwalMasuk);
  const akhir = keTanggalJam(tanggal, jadwalKeluar);
  if (akhir <= mulai) akhir.setDate(akhir.getDate() + 1);   // shift malam melewati tengah malam
  return sekarang >= akhir;
}

// ------------------------------------------------------------
// Proses utama
// ------------------------------------------------------------
export function prosesTempelan(teksPraktis, teksPresensi, opsi = {}) {
  const o = { isiNipDariNama: false, sekarang: new Date(), ...opsi };
  const lapor = buatPelapor();

  const tabelP = bacaTabel(teksPraktis, 'PRAKTIS', KOLOM_PRAKTIS, WAJIB_PRAKTIS, lapor);
  const tabelR = bacaTabel(teksPresensi, 'PRESENSI', KOLOM_PRESENSI, WAJIB_PRESENSI, lapor);

  const tanpaIsi = x => (Array.isArray(x) ? x.length === 0 : String(x ?? '').trim() === '');
  const praktisKosong = tanpaIsi(teksPraktis);
  const presensiKosong = tanpaIsi(teksPresensi);

  // Salah satu sumber boleh kosong, karena PRAKTIS dan PRESENSI boleh diunggah terpisah.
  // Yang kosong tidak diubah di database (lihat simpanPeriode).
  if (presensiKosong && praktisKosong) {
    lapor.tambah('error', 'kosong-data', 'Belum ada data: isi PRESENSI, PRAKTIS, atau keduanya');
  } else if (praktisKosong) {
    lapor.tambah('peringatan', 'praktis-kosong',
      'PRAKTIS kosong: pegawai dihitung dari PRESENSI saja. Data PRAKTIS bulan ini yang sudah tersimpan tidak diubah');
  } else if (presensiKosong) {
    lapor.tambah('peringatan', 'presensi-kosong',
      'PRESENSI kosong: hanya data PRAKTIS yang disimpan. Data PRESENSI bulan ini yang sudah tersimpan tidak diubah');
  }

  const praktis = ubahPraktis(tabelP, lapor);
  const { rows: presensi, diisiOtomatis } = ubahPresensi(tabelR, praktis, o, lapor);
  const adaDataPraktis = praktis.length > 0;
  const adaDataPresensi = presensi.length > 0;

  // ---------- gabung per NIP + tanggal ----------
  const peta = new Map();
  const ambil = (nip, tanggal) => {
    const k = nip + '|' + tanggal;
    if (!peta.has(k)) peta.set(k, { nip, tanggal, p: null, r: null });
    return peta.get(k);
  };
  praktis.forEach(p => { ambil(p.nip, p.tanggal).p = p; });
  presensi.forEach(r => { ambil(r.nip, r.tanggal).r = r; });

  const info = new Map();        // nip -> { nama, unor, group }
  for (const p of praktis) {
    if (!info.has(p.nip)) info.set(p.nip, { nama: p.nama, unor: p.unor, group: p.group });
  }
  for (const r of presensi) {
    if (!info.has(r.nip)) info.set(r.nip, { nama: r.namaBersih || r.nama, unor: '-', group: '-' });
  }

  const rows = [];
  let tanggalTarik = null;
  let hanyaPraktisBaris = 0;
  let hanyaPresensiBaris = 0;

  for (const { nip, tanggal, p, r } of peta.values()) {
    const inf = info.get(nip);
    const asn = jenisPegawai(nip) === 'ASN';

    let shiftNama;
    let shiftKode;
    if (r) {
      shiftNama = r.shiftNama;
      shiftKode = r.shiftKode;
    } else if (p && p.jadwalMasuk == null && p.jadwalKeluar == null) {
      shiftNama = 'LIBUR RUTIN';       // tanpa jadwal sama dengan libur (aturan isLibur di pilih.js)
      shiftKode = 'LIBUR';
    } else {
      shiftNama = '(tidak ada di PRESENSI)';
      shiftKode = null;
    }
    // Baris "hanya di PRESENSI" hanya dihitung sebagai masalah untuk ASN, dan hanya bila PRAKTIS ditempel.
    if (!p && asn && adaDataPraktis) hanyaPresensiBaris++;
    if (!r) hanyaPraktisBaris++;

    const jadwalMasuk = p ? p.jadwalMasuk : (r ? r.jadwalMasuk : null);
    const jadwalKeluar = p ? p.jadwalKeluar : (r ? r.jadwalKeluar : null);

    rows.push({
      nip,
      nama: inf.nama,
      tanggal,
      jenis: asn ? 'ASN' : 'NONASN',
      adaPraktis: !!p,
      adaPresensi: !!r,
      shiftNama,
      shiftKode,
      shiftSelesai: hitungShiftSelesai(tanggal, shiftKode, jadwalMasuk, jadwalKeluar, o.sekarang),
      praktis: {
        masuk: p ? p.masuk : null,
        keluar: p ? p.keluar : null,
        jadwalMasuk,
        jadwalKeluar,
        status: p ? p.status : '-',
        potongan: p ? p.potongan : 0,
        unor: inf.unor,
        group_shift: inf.group,
        ketMasuk: p ? (p.ketMasuk ?? null) : null,
        ketKeluar: p ? (p.ketKeluar ?? null) : null,
      },
      presensi: {
        masuk: r ? r.masuk : null,
        keluar: r ? r.keluar : null,
        jadwalMasuk: r ? r.jadwalMasuk : null,
        jadwalKeluar: r ? r.jadwalKeluar : null,
        ketMasuk: r ? (r.ketMasuk ?? null) : null,
        ketKeluar: r ? (r.ketKeluar ?? null) : null,
      },
    });

    const adaScan = [p?.masuk, p?.keluar, r?.masuk, r?.keluar]
      .some(v => normalisasiJam(v) != null);
    if (adaScan && (tanggalTarik == null || tanggal > tanggalTarik)) tanggalTarik = tanggal;
  }

  rows.sort((a, b) => a.nama.localeCompare(b.nama, 'id') || a.nip.localeCompare(b.nip) ||
    a.tanggal.localeCompare(b.tanggal));

  // ---------- pemeriksaan lintas sumber ----------
  const nipP = new Set(praktis.map(x => x.nip));
  const nipR = new Set(presensi.map(x => x.nip));
  for (const nip of nipP) {
    if (adaDataPresensi && !nipR.has(nip)) {
      lapor.tambah('peringatan', 'hanya-praktis',
        'Pegawai ada di PRAKTIS tetapi tidak ada di PRESENSI', info.get(nip).nama);
    }
  }
  // Pegawai di PRESENSI tanpa PRAKTIS: wajar untuk non-ASN, jadi hanya ASN yang dilaporkan
  // (dan hanya bila PRAKTIS memang ditempel).
  if (adaDataPraktis) {
    for (const nip of nipR) {
      if (!nipP.has(nip) && jenisPegawai(nip) === 'ASN') {
        lapor.tambah('peringatan', 'hanya-presensi',
          'Pegawai ASN ada di PRESENSI tetapi tidak ada di PRAKTIS', info.get(nip).nama);
      }
    }
  }
  const kembar = new Map();
  for (const [nip, v] of info) {
    const k = namaBersih(v.nama);
    if (!kembar.has(k)) kembar.set(k, []);
    kembar.get(k).push(nip);
  }
  for (const [k, daftar] of kembar) {
    if (daftar.length > 1) {
      lapor.tambah('peringatan', 'nama-kembar',
        'Beberapa NIP memakai nama yang sama (pastikan pasangan benar)', k);
    }
  }

  const hitungPeriode = new Map();
  for (const r of rows) {
    const per = r.tanggal.slice(0, 7);
    hitungPeriode.set(per, (hitungPeriode.get(per) ?? 0) + 1);
  }
  const periode = [...hitungPeriode.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  if (hitungPeriode.size > 1) {
    lapor.tambah('error', 'periode-campuran',
      'Data memuat lebih dari satu bulan. Tempel satu bulan saja setiap kali: ' +
      [...hitungPeriode.entries()].map(([k, n]) => `${k} (${n} baris)`).join(', '));
  }

  const perMap = new Map();
  for (const r of rows) {
    if (!perMap.has(r.nip)) {
      perMap.set(r.nip, {
        nip: r.nip, nama: r.nama, jenis: r.jenis, baris: 0, adaPraktis: 0, adaPresensi: 0,
      });
    }
  }
  for (const { nip, p, r } of peta.values()) {
    const x = perMap.get(nip);
    x.baris++;
    if (p) x.adaPraktis++;
    if (r) x.adaPresensi++;
  }
  const perPegawai = [...perMap.values()]
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));

  if (periode) {
    const [y, m] = periode.split('-').map(Number);
    const harapan = new Date(y, m, 0).getDate();
    for (const x of perPegawai) {
      if (x.baris !== harapan) {
        lapor.tambah('peringatan', 'jumlah-hari',
          `Jumlah baris tidak sama dengan jumlah hari periode ${periode} (${harapan})`,
          `${x.nama} (${x.baris})`);
      }
    }
  }
  if (hanyaPraktisBaris && perPegawai.length && adaDataPresensi) {
    lapor.tambah('peringatan', 'baris-hanya-praktis',
      `${hanyaPraktisBaris} baris hanya ada di PRAKTIS (sisi PRESENSI kosong)`);
  }
  if (hanyaPresensiBaris && perPegawai.length) {
    lapor.tambah('peringatan', 'baris-hanya-presensi',
      `${hanyaPresensiBaris} baris pegawai ASN hanya ada di PRESENSI (sisi PRAKTIS kosong)`);
  }
  if (rows.length === 0 && !lapor.adaError()) {
    lapor.tambah('error', 'tidak-ada-baris', 'Tidak ada baris yang bisa digabung');
  }

  return {
    bisaSimpan: !lapor.adaError() && rows.length > 0,
    masalah: lapor.daftar(),
    ringkasan: {
      baris: rows.length,
      pegawai: perPegawai.length,
      pegawaiAsn: perPegawai.filter(x => x.jenis === 'ASN').length,
      pegawaiNonAsn: perPegawai.filter(x => x.jenis === 'NONASN').length,
      praktisKosong: !adaDataPraktis,
      presensiKosong: !adaDataPresensi,
      periode,
      tanggalTarik,
      barisPraktis: praktis.length,
      barisPresensi: presensi.length,
      nipDiisiOtomatis: diisiOtomatis,
    },
    perPegawai,
    data: { periode, tanggalTarik, rows },
  };
}

// ============================================================
// js/core/bacaFile.js
// Membaca file unggahan (Excel .xlsx/.xls/.xlsb/.ods atau teks .csv/.tsv/.txt) menjadi
// baris-baris sel (array of array of string) yang langsung bisa diberikan ke prosesTempelan().
//
// Hasil sama dengan menyalin lalu menempel dari Excel:
//   - sel angka memakai tampilan Excel (NIP yang tersimpan sebagai angka akan terbaca 1.99E+17,
//     lalu ditolak parsePaste dengan pesan yang jelas)
//   - sel tanggal/jam Excel diubah ke YYYY-MM-DD dan HH:MM:SS, tidak bergantung pengaturan regional
//   - baris judul dicari otomatis; baris di atasnya (judul laporan, kop) dibuang
//
// Pustaka SheetJS dimuat dari CDN hanya saat ada file Excel yang dibaca. File CSV tidak memerlukannya.
// ============================================================

import { cariBarisJudul, normJudul } from './parsePaste.js';

const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';

export const EKSTENSI_EXCEL = ['xlsx', 'xlsm', 'xls', 'xlsb', 'ods'];
export const EKSTENSI_TEKS = ['csv', 'tsv', 'txt'];
export const EKSTENSI_DITERIMA = [...EKSTENSI_EXCEL, ...EKSTENSI_TEKS];
export const BATAS_MB = 60;

const p2 = n => String(n).padStart(2, '0');

export function ekstensi(nama) {
  const m = String(nama ?? '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

// ------------------------------------------------------------
// Memuat SheetJS (sekali saja)
// ------------------------------------------------------------
let janjiXLSX = null;

export function muatXLSX() {
  if (globalThis.XLSX) return Promise.resolve(globalThis.XLSX);
  if (!janjiXLSX) {
    janjiXLSX = new Promise((ok, gagal) => {
      const s = document.createElement('script');
      s.src = XLSX_URL;
      s.onload = () => (globalThis.XLSX
        ? ok(globalThis.XLSX)
        : gagal(new Error('Pustaka Excel tidak ditemukan setelah dimuat')));
      s.onerror = () => {
        janjiXLSX = null;
        gagal(new Error('Gagal memuat pustaka Excel dari internet. Periksa koneksi, atau simpan file sebagai CSV lalu unggah ulang.'));
      };
      document.head.appendChild(s);
    });
  }
  return janjiXLSX;
}

// ------------------------------------------------------------
// Teks (CSV / TSV)
// ------------------------------------------------------------
function dekodeTeks(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch (_) {
    return new TextDecoder('windows-1252').decode(buffer);      // CSV lama dari Excel Windows
  }
}

/** Pemisah kolom yang paling mungkin: tab, titik koma, atau koma (dihitung di luar tanda kutip). */
export function deteksiPemisah(teks) {
  const calon = ['\t', ';', ','];
  const hitung = Object.fromEntries(calon.map(c => [c, 0]));
  let kutip = false;
  let barisDibaca = 0;
  for (let i = 0; i < teks.length && barisDibaca < 6; i++) {
    const c = teks[i];
    if (c === '"') kutip = !kutip;
    else if (!kutip && c === '\n') barisDibaca++;
    else if (!kutip && c in hitung) hitung[c]++;
  }
  return calon.reduce((a, b) => (hitung[b] > hitung[a] ? b : a), '\t');
}

export function parseDelim(teks, pemisah) {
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
    } else if (c === pemisah) {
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
  return rows;
}

// ------------------------------------------------------------
// Excel
// ------------------------------------------------------------

/** Serial tanggal/jam Excel -> 'HH:MM:SS', 'YYYY-MM-DD', atau 'YYYY-MM-DD HH:MM:SS'. */
function teksTanggalJam(v, date1904, SSF) {
  let hari = Math.floor(v);
  let detik = Math.round((v - hari) * 86400);
  if (detik >= 86400) { hari += 1; detik -= 86400; }
  const jam = `${p2(Math.floor(detik / 3600))}:${p2(Math.floor((detik % 3600) / 60))}:${p2(detik % 60)}`;
  if (hari < 1) return jam;                                   // sel berisi jam saja
  const d = SSF.parse_date_code(hari, { date1904 });
  if (!d) return String(v);
  const tgl = `${d.y}-${p2(d.m)}-${p2(d.d)}`;
  return detik === 0 ? tgl : `${tgl} ${jam}`;
}

function teksSel(sel, XLSX, date1904) {
  if (sel == null || sel.v == null) return '';
  switch (sel.t) {
    case 'n':
      if (typeof sel.z === 'string' && XLSX.SSF.is_date(sel.z) && Number.isFinite(sel.v)) {
        return teksTanggalJam(sel.v, date1904, XLSX.SSF);
      }
      return String(sel.w ?? sel.v);
    case 'd':
      return sel.v instanceof Date && !isNaN(sel.v)
        ? `${sel.v.getFullYear()}-${p2(sel.v.getMonth() + 1)}-${p2(sel.v.getDate())}`
        : '';
    case 'b': return sel.v ? 'TRUE' : 'FALSE';
    case 'e': return '';
    default: return String(sel.v);
  }
}

/** Baris ke-`dari` sampai maksimal `banyak` baris dari satu sheet, sebagai array string. */
function barisSheet(ws, XLSX, date1904, dari = 0, banyak = Infinity) {
  if (!ws || !ws['!ref']) return [];
  const rg = XLSX.utils.decode_range(ws['!ref']);
  const awal = rg.s.r + dari;
  const akhir = Math.min(rg.e.r, awal + banyak - 1);
  const hasil = [];
  for (let r = awal; r <= akhir; r++) {
    const baris = [];
    for (let c = rg.s.c; c <= rg.e.c; c++) {
      baris.push(teksSel(ws[XLSX.utils.encode_cell({ r, c })], XLSX, date1904));
    }
    hasil.push(baris);
  }
  return hasil;
}

// ------------------------------------------------------------
// Perapian kolom tanggal dan jam
// ------------------------------------------------------------
function jenisKolom(judul) {
  const j = normJudul(judul);
  if (j === 'tanggal') return 'tanggal';
  if (/^(jam|scan|jadwal) (masuk|keluar)$/.test(j)) return 'jam';
  return null;
}

/** Kolom tanggal hanya memuat tanggal, kolom jam hanya memuat jam (bila sel berisi keduanya). */
function rapikanKolom(rows, idxJudul) {
  const jenis = rows[idxJudul].map(jenisKolom);
  for (let i = idxJudul + 1; i < rows.length; i++) {
    const r = rows[i];
    for (let c = 0; c < r.length; c++) {
      const j = jenis[c];
      if (!j || !r[c]) continue;
      const v = String(r[c]).trim();
      if (j === 'tanggal') {
        const m = v.match(/^(\d{4}-\d{2}-\d{2})[ T]/);
        if (m) r[c] = m[1];
      } else {
        const m = v.match(/^\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2}(?::\d{2})?)/);
        if (m) r[c] = m[1];
        else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) r[c] = '00:00:00';   // tengah malam tersimpan sebagai tanggal polos
      }
    }
  }
}

function bersihkan(rows) {
  return rows
    .map(r => r.map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim()))
    .filter(r => r.some(v => v !== ''));
}

// ------------------------------------------------------------
// Pintu masuk
// ------------------------------------------------------------

/**
 * Baca satu file.
 * @param file  objek File dari <input type="file"> atau drag and drop
 * @param opsi  { kolom: [nama kolom standar tabel ini], XLSX?: pustaka (untuk pengujian) }
 * @returns {
 *   nama, ukuran, format: 'excel'|'teks', sheet, jumlahSheet, pemisah,
 *   judulDitemukan: boolean,
 *   baris: string[][]   judul tabel di baris pertama (bila ditemukan), lalu isi,
 *   jumlahData: number  banyak baris isi (tanpa judul)
 * }
 * Melempar Error berpesan bahasa Indonesia bila file tidak bisa dibaca.
 */
export async function bacaFile(file, { kolom = [], XLSX: pustaka } = {}) {
  const nama = file?.name ?? '(tanpa nama)';
  const ext = ekstensi(nama);
  if (!EKSTENSI_DITERIMA.includes(ext)) {
    throw new Error(`${nama}: format .${ext || '?'} tidak didukung. Gunakan .xlsx, .xls, .csv, atau .tsv`);
  }
  if (file.size > BATAS_MB * 1024 * 1024) {
    throw new Error(`${nama}: ukuran file lebih dari ${BATAS_MB} MB`);
  }
  if (file.size === 0) throw new Error(`${nama}: file kosong`);

  const buffer = await file.arrayBuffer();
  const info = { nama, ukuran: file.size, sheet: null, jumlahSheet: 0, pemisah: null };
  let rows;
  let idxJudul;

  if (EKSTENSI_TEKS.includes(ext)) {
    const teks = dekodeTeks(buffer);
    const pemisah = ext === 'tsv' ? '\t' : deteksiPemisah(teks);
    rows = bersihkan(parseDelim(teks, pemisah));
    idxJudul = cariBarisJudul(rows, kolom);
    info.format = 'teks';
    info.pemisah = pemisah === '\t' ? 'tab' : pemisah === ';' ? 'titik koma' : 'koma';
  } else {
    // .xlsx/.xlsm/.xlsb/.ods adalah arsip ZIP (diawali "PK"). Bila bukan, filenya rusak atau
    // sebenarnya CSV/teks yang hanya diganti ekstensinya.
    const kepala = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
    if (ext !== 'xls' && !(kepala[0] === 0x50 && kepala[1] === 0x4b)) {
      throw new Error(`${nama}: bukan file Excel yang valid. File mungkin rusak, atau sebenarnya CSV yang ` +
        'hanya diganti ekstensinya (coba ganti menjadi .csv).');
    }
    const XLSX = pustaka ?? (await muatXLSX());
    let wb;
    try {
      wb = XLSX.read(new Uint8Array(buffer), {
        type: 'array', cellNF: true, cellText: true, cellDates: false, raw: true,
      });
    } catch (e) {
      throw new Error(`${nama}: file Excel tidak bisa dibuka (${e.message || 'rusak atau dilindungi sandi'})`);
    }
    const date1904 = !!wb.Workbook?.WBProps?.date1904;
    const daftarSheet = wb.SheetNames ?? [];
    info.jumlahSheet = daftarSheet.length;
    if (!daftarSheet.length) throw new Error(`${nama}: tidak ada sheet di dalam file`);

    // Pilih sheet pertama yang punya baris judul; bila tidak ada, sheet pertama yang berisi data
    let pilih = null;
    for (const s of daftarSheet) {
      const cuplikan = bersihkan(barisSheet(wb.Sheets[s], XLSX, date1904, 0, 40));
      if (cariBarisJudul(cuplikan, kolom, 40) >= 0) { pilih = s; break; }
      if (!pilih && cuplikan.length) pilih = s;
    }
    if (!pilih) throw new Error(`${nama}: semua sheet kosong`);
    info.sheet = pilih;
    info.format = 'excel';
    rows = bersihkan(barisSheet(wb.Sheets[pilih], XLSX, date1904));
    idxJudul = cariBarisJudul(rows, kolom, 40);
  }

  if (!rows.length) throw new Error(`${nama}: tidak ada data di dalam file`);

  if (idxJudul >= 0) {
    rows = rows.slice(idxJudul);          // buang kop/judul laporan di atas baris judul
    rapikanKolom(rows, 0);
  }
  return {
    ...info,
    judulDitemukan: idxJudul >= 0,
    baris: rows,
    jumlahData: idxJudul >= 0 ? rows.length - 1 : rows.length,
  };
}

/** Kunci susunan kolom satu hasil bacaFile, untuk memeriksa beberapa file satu sumber sama susunannya. */
export function kunciJudul(hasil) {
  return hasil.judulDitemukan ? hasil.baris[0].map(normJudul).join('|') : null;
}

/**
 * Gabungkan beberapa hasil bacaFile dari satu sumber (mis. PRESENSI dipecah per unit).
 * Judul file pertama dipakai; judul file berikutnya dibuang. File yang susunan kolomnya
 * berbeda dari file pertama tidak digabung dan dilaporkan di `ditolak`.
 * @returns { baris, dipakai: hasil[], ditolak: [{ nama, alasan }] }
 */
export function gabungkan(daftarHasil) {
  if (!daftarHasil.length) return { baris: [], dipakai: [], ditolak: [] };
  const acuan = kunciJudul(daftarHasil[0]);
  const dipakai = [daftarHasil[0]];
  const ditolak = [];
  let baris = daftarHasil[0].baris.slice();

  for (const h of daftarHasil.slice(1)) {
    if (kunciJudul(h) !== acuan) {
      ditolak.push({
        nama: h.nama,
        alasan: 'susunan kolom berbeda dari file pertama, jadi tidak digabung',
      });
      continue;
    }
    dipakai.push(h);
    baris = baris.concat(h.judulDitemukan ? h.baris.slice(1) : h.baris);
  }
  return { baris, dipakai, ditolak };
}

/**
 * Baca SEMUA sheet satu file Excel (untuk file master staff yang terdiri dari beberapa sheet).
 * @returns { nama, sheets: [{ nama, baris: string[][] }] }
 */
export async function bacaSemuaSheet(file, { XLSX: pustaka } = {}) {
  const nama = file?.name ?? '(tanpa nama)';
  const ext = ekstensi(nama);
  if (!EKSTENSI_EXCEL.includes(ext)) {
    throw new Error(`${nama}: gunakan file Excel (.xlsx atau .xls) yang memuat sheet "ASN" dan sheet daftar lengkap`);
  }
  if (file.size > BATAS_MB * 1024 * 1024) throw new Error(`${nama}: ukuran file lebih dari ${BATAS_MB} MB`);
  if (file.size === 0) throw new Error(`${nama}: file kosong`);

  const buffer = await file.arrayBuffer();
  const kepala = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (ext !== 'xls' && !(kepala[0] === 0x50 && kepala[1] === 0x4b)) {
    throw new Error(`${nama}: bukan file Excel yang valid. File mungkin rusak atau hanya diganti ekstensinya.`);
  }
  const XLSX = pustaka ?? (await muatXLSX());
  let wb;
  try {
    wb = XLSX.read(new Uint8Array(buffer), { type: 'array', cellNF: true, cellText: true, cellDates: false, raw: true });
  } catch (e) {
    throw new Error(`${nama}: file Excel tidak bisa dibuka (${e.message || 'rusak atau dilindungi sandi'})`);
  }
  const date1904 = !!wb.Workbook?.WBProps?.date1904;
  const sheets = (wb.SheetNames ?? []).map(s => ({
    nama: s,
    baris: bersihkan(barisSheet(wb.Sheets[s], XLSX, date1904)),
  }));
  if (!sheets.length) throw new Error(`${nama}: tidak ada sheet di dalam file`);
  return { nama, sheets };
}

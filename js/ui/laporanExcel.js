// ============================================================
// js/ui/laporanExcel.js
// Laporan Excel:
//   - Dashboard : ringkasan kehadiran per pegawai untuk satu bulan, mengikuti filter yang tampil.
//   - Kelengkapan: daftar pegawai yang datanya tidak lengkap, satu lembar per kategori.
// Pustaka ExcelJS dimuat dari CDN hanya saat tombol diklik.
// ============================================================

const EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// Warna angka bukan nol, sama dengan di dashboard
const WARNA = {
  hijau: '047857', kuning: 'A16207', oranye: 'C2410C',
  merah: 'B91C1C', abu: '475569', ungu: '6D28D9',
};
const ABU_NOL = '94A3B8';
const GARIS = { style: 'thin', color: { argb: 'FFE2E8F0' } };
const BATAS = { top: GARIS, left: GARIS, bottom: GARIS, right: GARIS };
const FILL_HEADER = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };

// ------------------------------------------------------------
// Memuat ExcelJS (sekali saja)
// ------------------------------------------------------------
let janjiExcelJS = null;

export function muatExcelJS() {
  if (globalThis.ExcelJS) return Promise.resolve(globalThis.ExcelJS);
  if (!janjiExcelJS) {
    janjiExcelJS = new Promise((ok, gagal) => {
      const s = document.createElement('script');
      s.src = EXCELJS_URL;
      s.onload = () => (globalThis.ExcelJS
        ? ok(globalThis.ExcelJS)
        : gagal(new Error('ExcelJS tidak ditemukan setelah dimuat')));
      s.onerror = () => {
        janjiExcelJS = null;
        gagal(new Error('Gagal memuat ExcelJS dari CDN'));
      };
      document.head.appendChild(s);
    });
  }
  return janjiExcelJS;
}

// ------------------------------------------------------------
// Nama berkas
// ------------------------------------------------------------
const bagianNama = teks => String(teks ?? '')
  .normalize('NFKD')
  .replace(/[^\w]+/g, '_')
  .replace(/^_+|_+$/g, '');

function bulanTahun(periode) {
  const [tahun, bulanAngka] = String(periode).split('-');
  return { tahun, bulan: NAMA_BULAN[Number(bulanAngka) - 1] ?? bulanAngka };
}

export function namaFile(periode, unor, jenis = '') {
  const { tahun, bulan } = bulanTahun(periode);
  const bagian = [bagianNama(unor || 'Semua UNOR')];
  if (jenis) bagian.push(bagianNama(jenis));
  return `Laporan_Kehadiran_${bulan}_${tahun}_${bagian.join('_')}.xlsx`;
}

export function namaFileKelengkapan(periode) {
  const { tahun, bulan } = bulanTahun(periode);
  return `Kelengkapan_Data_${bulan}_${tahun}.xlsx`;
}

// ------------------------------------------------------------
// Pembantu lembar kerja
// ------------------------------------------------------------
function tulisJudul(ws, teks, lebarKolom) {
  ws.mergeCells(1, 1, 1, Math.max(2, lebarKolom));
  const judul = ws.getCell(1, 1);
  judul.value = teks;
  judul.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  ws.getRow(1).height = 24;
}

/** Menulis baris keterangan [label, nilai] mulai baris 3. Mengembalikan baris terakhir yang terpakai. */
function tulisKeterangan(ws, info) {
  info.forEach(([label, nilai], i) => {
    const baris = 3 + i;
    ws.mergeCells(baris, 1, baris, 2);
    ws.mergeCells(baris, 3, baris, 4);
    const a = ws.getCell(baris, 1);
    a.value = label;
    a.font = { bold: true, color: { argb: 'FF475569' } };
    const b = ws.getCell(baris, 3);
    b.value = nilai;
    b.alignment = { horizontal: 'left' };
  });
  return 2 + info.length;
}

// ------------------------------------------------------------
// Laporan Dashboard
// kolom : definisi kolom dari dashboardUI.js ({ k, label, tipe, gaya }); kolom teks harus di depan
// daftar: pegawai yang sedang tampil (sudah terfilter dan terurut)
// keterangan: baris tambahan [label, nilai] di bagian atas (mis. jenis pegawai, ringkasan)
// ------------------------------------------------------------
export function buatWorkbook(ExcelJS, {
  periode, unor = '', pencarian = '', tanggalTarik = null, kolom, daftar, dicetak = new Date(), keterangan = [],
}) {
  const { tahun, bulan: namaBulan } = bulanTahun(periode);
  const n = kolom.length;
  // Kolom di depan yang bukan angka (No, Nama, NIP, UNOR, Jenis) digabung pada baris jumlah.
  const iAngka = kolom.findIndex(c => c.tipe === 'angka' || c.tipe === 'persen');
  const nTeks = iAngka === -1 ? n : Math.max(1, iAngka);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Analisa Kehadiran';
  wb.created = dicetak;
  const ws = wb.addWorksheet('Kehadiran');

  tulisJudul(ws, 'LAPORAN KEHADIRAN PEGAWAI', n);

  const info = [
    ['Bulan', namaBulan],
    ['Tahun', tahun],
    ['UNOR', unor || 'Semua UNOR'],
    ...keterangan,
    ['Data sampai', tanggalTarik ?? '-'],
  ];
  if (pencarian) info.push(['Pencarian', pencarian]);
  info.push(['Jumlah pegawai', daftar.length]);
  info.push(['Dicetak', dicetak.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })]);
  tulisKeterangan(ws, info);

  // ---- Judul kolom
  const barisHeader = 3 + info.length + 1;
  const hr = ws.getRow(barisHeader);
  hr.height = 32;
  kolom.forEach((c, i) => {
    const sel = hr.getCell(i + 1);
    sel.value = c.label;
    sel.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sel.fill = FILL_HEADER;
    sel.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    sel.border = BATAS;
  });

  // ---- Isi
  daftar.forEach((p, idx) => {
    const baris = ws.getRow(barisHeader + 1 + idx);
    kolom.forEach((c, i) => {
      const sel = baris.getCell(i + 1);
      sel.border = BATAS;
      if (c.tipe === 'no') {
        sel.value = idx + 1;
        sel.alignment = { horizontal: 'center' };
      } else if (c.tipe === 'teks') {
        sel.value = String(p[c.k] ?? '');
        sel.numFmt = '@';                       // NIP tetap teks, tidak jadi 1,99E+17
      } else {
        const v = Number(p[c.k] ?? 0);
        sel.value = v;
        sel.alignment = { horizontal: 'center' };
        if (c.tipe === 'persen') sel.numFmt = '0.00"%"';
        sel.font = v > 0
          ? { bold: true, color: { argb: 'FF' + (WARNA[c.gaya] ?? '1E293B') } }
          : { color: { argb: 'FF' + ABU_NOL } };
      }
    });
  });

  // ---- Baris jumlah
  const barisTotal = barisHeader + daftar.length + 1;
  if (nTeks > 1) ws.mergeCells(barisTotal, 1, barisTotal, nTeks);
  const jumlah = k => daftar.reduce((s, p) => s + Number(p[k] ?? 0), 0);
  kolom.forEach((c, i) => {
    const sel = ws.getCell(barisTotal, i + 1);
    sel.font = { bold: true, color: { argb: 'FF0F172A' } };
    sel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    sel.border = { ...BATAS, top: { style: 'medium', color: { argb: 'FF94A3B8' } } };
    if (i === 0) {
      sel.value = `Jumlah ${daftar.length} pegawai`;
    } else if (c.tipe === 'angka') {
      sel.value = jumlah(c.k);
      sel.alignment = { horizontal: 'center' };
    } else if (c.tipe === 'persen') {
      sel.value = daftar.length ? Math.round((jumlah(c.k) / daftar.length) * 100) / 100 : 0;
      sel.numFmt = '"rata-rata "0.00"%"';
      sel.alignment = { horizontal: 'center' };
    }
  });

  // ---- Lebar kolom
  kolom.forEach((c, i) => {
    let lebar;
    if (c.tipe === 'no') lebar = 6;
    else if (c.k === 'nama') lebar = 30;
    else if (c.k === 'nip') lebar = 22;
    else if (c.k === 'jenis') lebar = 16;
    else if (c.tipe === 'teks') lebar = 28;
    else if (c.tipe === 'persen') lebar = 16;
    else lebar = Math.max(9, c.label.length + 3);
    ws.getColumn(i + 1).width = lebar;
  });

  // ---- Tampilan dan cetak
  ws.views = [{ state: 'frozen', xSplit: Math.min(2, nTeks), ySplit: barisHeader }];
  ws.autoFilter = {
    from: { row: barisHeader, column: 1 },
    to: { row: barisHeader + daftar.length, column: n },
  };
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: `${barisHeader}:${barisHeader}`,
  };

  return wb;
}

// ------------------------------------------------------------
// Laporan Kelengkapan data: lembar "Ringkasan" + satu lembar per kategori yang ada isinya
// blok: [{ lembar, judul, ket, isi: [{ nip, nama, status? }] }]
// ------------------------------------------------------------
export function buatWorkbookKelengkapan(ExcelJS, { periode, tanggalTarik = null, blok, catatan = [], dicetak = new Date() }) {
  const { tahun, bulan } = bulanTahun(periode);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Analisa Kehadiran';
  wb.created = dicetak;

  // ---- Ringkasan
  const ws = wb.addWorksheet('Ringkasan');
  tulisJudul(ws, 'KELENGKAPAN DATA KEHADIRAN', 4);
  const total = blok.reduce((s, b) => s + b.isi.length, 0);
  const info = [
    ['Bulan', bulan], ['Tahun', tahun], ['Data sampai', tanggalTarik ?? '-'],
    ['Perlu diperiksa', total],
    ['Dicetak', dicetak.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })],
  ];
  const akhir = tulisKeterangan(ws, info);
  let r = akhir + 2;
  ['Kategori', 'Jumlah', 'Penjelasan'].forEach((t, i) => {
    const sel = ws.getRow(r).getCell(i + 1);
    sel.value = t; sel.font = { bold: true, color: { argb: 'FFFFFFFF' } }; sel.fill = FILL_HEADER; sel.border = BATAS;
    sel.alignment = { horizontal: i === 1 ? 'center' : 'left', vertical: 'middle' };
  });
  for (const b of blok) {
    r++;
    const baris = ws.getRow(r);
    baris.getCell(1).value = b.judul;
    baris.getCell(2).value = b.isi.length;
    baris.getCell(3).value = b.ket;
    baris.getCell(1).alignment = { wrapText: true, vertical: 'top' };
    baris.getCell(3).alignment = { wrapText: true, vertical: 'top' };
    baris.getCell(2).alignment = { horizontal: 'center', vertical: 'top' };
    baris.getCell(2).font = b.isi.length ? { bold: true, color: { argb: 'FFB91C1C' } } : { color: { argb: 'FF' + ABU_NOL } };
    for (let c = 1; c <= 3; c++) baris.getCell(c).border = BATAS;
  }
  if (catatan.length) {
    r += 2;
    ws.getCell(r, 1).value = 'Catatan';
    ws.getCell(r, 1).font = { bold: true, color: { argb: 'FF475569' } };
    for (const c of catatan) { r++; ws.mergeCells(r, 1, r, 3); ws.getCell(r, 1).value = c; ws.getCell(r, 1).alignment = { wrapText: true, vertical: 'top' }; ws.getRow(r).height = 30; }
  }
  ws.getColumn(1).width = 52; ws.getColumn(2).width = 10; ws.getColumn(3).width = 80;

  // ---- Satu lembar per kategori
  for (const b of blok) {
    if (!b.isi.length) continue;
    const sh = wb.addWorksheet(String(b.lembar).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    const adaStatus = b.isi.some(x => x.status);
    const kolom = adaStatus ? ['No', 'NIP', 'Nama', 'Status master'] : ['No', 'NIP', 'Nama'];
    tulisJudul(sh, b.judul.toUpperCase(), kolom.length);
    sh.mergeCells(2, 1, 2, kolom.length);
    sh.getCell(2, 1).value = b.ket;
    sh.getCell(2, 1).font = { italic: true, color: { argb: 'FF475569' } };
    const hr = sh.getRow(4);
    kolom.forEach((t, i) => {
      const sel = hr.getCell(i + 1);
      sel.value = t; sel.font = { bold: true, color: { argb: 'FFFFFFFF' } }; sel.fill = FILL_HEADER;
      sel.alignment = { horizontal: 'center', vertical: 'middle' }; sel.border = BATAS;
    });
    b.isi.forEach((x, i) => {
      const baris = sh.getRow(5 + i);
      const nilai = adaStatus ? [i + 1, x.nip, x.nama, x.status ?? ''] : [i + 1, x.nip, x.nama];
      nilai.forEach((v, j) => {
        const sel = baris.getCell(j + 1);
        sel.value = v; sel.border = BATAS;
        if (j === 1) sel.numFmt = '@';              // NIP tetap teks
        if (j === 0) sel.alignment = { horizontal: 'center' };
      });
    });
    sh.getColumn(1).width = 6; sh.getColumn(2).width = 24; sh.getColumn(3).width = 38; if (adaStatus) sh.getColumn(4).width = 16;
    sh.views = [{ state: 'frozen', ySplit: 4 }];
    sh.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + b.isi.length, column: kolom.length } };
  }
  return wb;
}

// ------------------------------------------------------------
// Unduh
// ------------------------------------------------------------
function simpanBerkas(buffer, nama) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nama;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function unduhLaporan(opsi) {
  const ExcelJS = await muatExcelJS();
  const wb = buatWorkbook(ExcelJS, opsi);
  const buffer = await wb.xlsx.writeBuffer();
  simpanBerkas(buffer, namaFile(opsi.periode, opsi.unor, opsi.jenisNama));
}

export async function unduhKelengkapan(opsi) {
  const ExcelJS = await muatExcelJS();
  const wb = buatWorkbookKelengkapan(ExcelJS, opsi);
  const buffer = await wb.xlsx.writeBuffer();
  simpanBerkas(buffer, namaFileKelengkapan(opsi.periode));
}

/**
 * Menghubungkan tombol ke unduhan.
 * ambilOpsi  : fungsi yang mengembalikan opsi terbaru saat tombol diklik
 * tampilPesan: fungsi (teks) untuk menampilkan pesan; teks kosong = sembunyikan
 * unduh      : fungsi unduh (bawaan: unduhLaporan)
 * kosong     : fungsi (opsi) -> teks bila tidak ada yang bisa diunduh, atau '' bila ada
 */
export function pasangTombolLaporan(tombol, ambilOpsi, tampilPesan, {
  unduh = unduhLaporan,
  kosong = opsi => (opsi.daftar?.length ? '' : 'Tidak ada pegawai yang cocok dengan filter, laporan tidak dibuat.'),
} = {}) {
  if (!tombol) return;
  tombol.addEventListener('click', async () => {
    tampilPesan('');
    const opsi = ambilOpsi();
    const alasan = kosong(opsi);
    if (alasan) { tampilPesan(alasan); return; }
    const teksAsal = tombol.textContent;
    tombol.disabled = true;
    tombol.textContent = 'Menyiapkan...';
    try {
      await unduh(opsi);
    } catch (e) {
      console.error(e);
      tampilPesan('Laporan Excel gagal dibuat. Pustaka Excel dimuat dari internet, ' +
        'jadi periksa koneksi lalu coba lagi.');
    } finally {
      tombol.disabled = false;
      tombol.textContent = teksAsal;
    }
  });
}

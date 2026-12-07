// ============================================================
// js/ui/laporanExcel.js
// Laporan Excel dari dashboard: ringkasan kehadiran per pegawai untuk satu
// bulan, mengikuti filter UNOR dan pencarian yang sedang tampil.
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

// ------------------------------------------------------------
// Memuat ExcelJS (sekali saja)
// ------------------------------------------------------------
let janjiExcelJS = null;

function muatExcelJS() {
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
export function namaFile(periode, unor) {
  const [tahun, bulanAngka] = String(periode).split('-');
  const bulan = NAMA_BULAN[Number(bulanAngka) - 1] ?? bulanAngka;
  const bagianUnor = (unor || 'Semua UNOR')
    .normalize('NFKD')
    .replace(/[^\w]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `Laporan_Kehadiran_${bulan}_${tahun}_${bagianUnor}.xlsx`;
}

// ------------------------------------------------------------
// Menyusun workbook
// kolom : definisi KOLOM dari dashboardUI.js ({ k, label, tipe, gaya })
// daftar: pegawai yang sedang tampil (sudah terfilter dan terurut)
// ------------------------------------------------------------
export function buatWorkbook(ExcelJS, {
  periode, unor = '', pencarian = '', tanggalTarik = null, kolom, daftar, dicetak = new Date(),
}) {
  const [tahun, bulanAngka] = String(periode).split('-');
  const namaBulan = NAMA_BULAN[Number(bulanAngka) - 1] ?? bulanAngka;
  const n = kolom.length;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Analisa Kehadiran';
  wb.created = dicetak;
  const ws = wb.addWorksheet('Kehadiran');

  // ---- Judul
  ws.mergeCells(1, 1, 1, n);
  const judul = ws.getCell(1, 1);
  judul.value = 'LAPORAN KEHADIRAN PEGAWAI';
  judul.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  ws.getRow(1).height = 24;

  // ---- Keterangan (bulan, tahun, UNOR, dst.)
  const info = [
    ['Bulan', namaBulan],
    ['Tahun', tahun],
    ['UNOR', unor || 'Semua UNOR'],
    ['Data sampai', tanggalTarik ?? '-'],
  ];
  if (pencarian) info.push(['Pencarian', pencarian]);
  info.push(['Jumlah pegawai', daftar.length]);
  info.push(['Dicetak', dicetak.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })]);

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

  // ---- Judul kolom
  const barisHeader = 3 + info.length + 1;
  const hr = ws.getRow(barisHeader);
  hr.height = 32;
  kolom.forEach((c, i) => {
    const sel = hr.getCell(i + 1);
    sel.value = c.label;
    sel.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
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
  ws.mergeCells(barisTotal, 1, barisTotal, 4);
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
    else if (c.tipe === 'teks') lebar = 28;
    else if (c.tipe === 'persen') lebar = 16;
    else lebar = Math.max(9, c.label.length + 3);
    ws.getColumn(i + 1).width = lebar;
  });

  // ---- Tampilan dan cetak
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: barisHeader }];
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
  simpanBerkas(buffer, namaFile(opsi.periode, opsi.unor));
}

/**
 * Menghubungkan tombol ke unduhan laporan.
 * ambilOpsi  : fungsi yang mengembalikan opsi terbaru saat tombol diklik
 * tampilPesan: fungsi (teks) untuk menampilkan pesan; teks kosong = sembunyikan
 */
export function pasangTombolLaporan(tombol, ambilOpsi, tampilPesan) {
    if (!tombol) return;
  tombol.addEventListener('click', async () => {
    tampilPesan('');
    const opsi = ambilOpsi();
    if (!opsi.daftar.length) {
      tampilPesan('Tidak ada pegawai yang cocok dengan filter, laporan tidak dibuat.');
      return;
    }
    const teksAsal = tombol.textContent;
    tombol.disabled = true;
    tombol.textContent = 'Menyiapkan...';
    try {
      await unduhLaporan(opsi);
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

// ============================================================
// js/ui/perbandinganUI.js
// Halaman perbandingan dengan navigasi multi-pegawai.
// Modul 10a: data dibaca per bulan lewat js/core/penyimpanan.js
// dan ada pemilih periode.
// Data, override manual, dan koreksi jam tersimpan di Supabase.
//
// Pembaruan: bila data bulan tidak terbaca, halaman tidak lagi diam-diam
// memakai data DEMO. Alasannya ditampilkan di kotak catatan di atas tabel.
// Berkas data contoh (demo-contoh.js) juga tidak lagi wajib ada.
// ============================================================

import { kosong, normalisasiJam } from '../core/normalize.js';
import { adalahNoRecord } from '../core/norecord.js';
import { bukaDialogKoreksi } from './dialogKoreksi.js';
import {
  daftarPeriode,
  muatPeriode,
  migrasiLama,
  namaPeriode,
  muatSemuaKoreksi,
  simpanKoreksi,
  hapusKoreksi,
  muatSemuaOverride,
  simpanOverridePegawai,
} from '../core/penyimpanan.js';
import { prosesBaris, ringkasBaris } from '../core/hitung.js';
import { bangunPetaShift } from '../core/jadwal.js';
import { wajibAdmin } from '../core/supabase.js';

// Data contoh bersifat opsional: bila berkasnya tidak ada (misalnya tidak ikut ter-upload
// ke GitHub), halaman tetap berjalan dan memberi tahu hal itu.
let DEMO_PEGAWAI = {
  nip: '-', nama: '(data contoh tidak tersedia)', opd: '-', unor: '-', groupShift: '-', periode: '-',
};
let DEMO_ROWS = [];
let demoTersedia = true;
try {
  const demo = await import('../data/demo-contoh.js');
  DEMO_PEGAWAI = demo.DEMO_PEGAWAI;
  DEMO_ROWS = demo.DEMO_ROWS;
} catch (e) {
  demoTersedia = false;
  console.warn('Berkas js/data/demo-contoh.js tidak bisa dimuat; data contoh dimatikan.', e);
}

// ============================================================
// STATE
// ============================================================
const state = {
  // Sumber data aktif
  source: {
    rows: [],          // baris MENTAH pegawai aktif
    meta: null,        // { nip, nama, opd, unor, groupShift, periode }
    mode: 'dummy',     // 'dummy' | 'live'
  },

  // Data satu bulan yang sedang dibuka (null = mode DEMO)
  dataPeriode: null,   // { periode, tanggalTarik, rows }
  petaShift: {},       // jam jadwal tiap nama shift pada bulan itu (untuk menebak tukar shift)
  periodeAktif: null,  // 'YYYY-MM' atau null
  daftarPeriode: [],   // [{ periode, ... }] terbaru di atas

  // Baris HASIL proses (status, konflik, dst.) untuk pegawai aktif
  rows: [],

  // Daftar semua pegawai: [{nip, nama, jumlahBaris}]
  allPegawai: [],

  // Filter tabel
  filter: 'all',
  search: '',
  searchPegawai: '',

  // Mode admin (bisa override)
  adminMode: false,

  // Override manual pegawai AKTIF
  overrides: {},       // { tanggal: { masuk:'PRAKTIS'|'PRESENSI', keluar:'...' } }

  // Semua override (per NIP) — untuk persist saat pindah pegawai
  allOverrides: {},    // { nip: { tanggal: {...} } }

  // Koreksi jam manual semua pegawai: { nip: { tanggal: { masuk, keluar, catatan, asal } } }
  koreksi: {},

  // Catatan untuk pengguna tentang keadaan data: [{ tingkat: 'galat'|'info', teks }]
  catatan: [],
};

// ============================================================
// CATATAN DATA (kotak di atas tabel)
// ============================================================
function tambahCatatan(tingkat, teks) {
  state.catatan.push({ tingkat, teks });
}

function pesanGalat(e) {
  return String(e?.message ?? e ?? 'tidak diketahui');
}

function renderCatatan() {
  let kotak = document.getElementById('catatanData');
  if (!kotak) {
    // perbandingan.html versi lama tidak punya kotak ini: buat sendiri sebelum ringkasan
    kotak = document.createElement('div');
    kotak.id = 'catatanData';
    kotak.setAttribute('role', 'status');
    const acuan = document.getElementById('summary');
    if (acuan?.parentNode) acuan.parentNode.insertBefore(kotak, acuan);
    else document.body.prepend(kotak);
  }
  kotak.hidden = state.catatan.length === 0;
  kotak.innerHTML = state.catatan.map(c => {
    const galat = c.tingkat === 'galat';
    const gaya = galat
      ? 'background:#fee2e2;border:1px solid #ef4444;color:#7f1d1d'
      : 'background:#fef3c7;border:1px solid #f59e0b;color:#78350f';
    return `<div style="${gaya};border-radius:8px;padding:10px 14px;margin:8px 16px;font-size:13px;line-height:1.5">${escapeHtml(c.teks)}</div>`;
  }).join('');
}

// ============================================================
// MUAT SUMBER DATA
// ============================================================
// Menyusun daftar pegawai dan data pegawai aktif dari data satu bulan (di memori).
function susunDariData(data, nipMinta) {
  if (!data || !Array.isArray(data.rows) || data.rows.length === 0) return null;

  // Daftar pegawai unik
  const mapPegawai = new Map();
  for (const r of data.rows) {
    if (!r.nip) continue;
    if (!mapPegawai.has(r.nip)) {
      mapPegawai.set(r.nip, {
        nip: r.nip,
        nama: r.nama ?? '-',
        jumlahBaris: 0,
        unor: r.praktis?.unor ?? '-',
        groupShift: r.praktis?.group_shift ?? '-',
      });
    }
    mapPegawai.get(r.nip).jumlahBaris += 1;
  }

  const allPegawai = [...mapPegawai.values()].sort((a, b) =>
    a.nama.localeCompare(b.nama, 'id')
  );
  if (allPegawai.length === 0) return null;

  // Tentukan NIP awal
  const nipAktif = allPegawai.some(p => p.nip === nipMinta)
    ? nipMinta
    : allPegawai[0].nip;

  const metaAktif = allPegawai.find(p => p.nip === nipAktif);
  const rowsAktif = data.rows.filter(r => r.nip === nipAktif);

  return {
    source: {
      rows: rowsAktif,
      meta: {
        nip: nipAktif,
        nama: metaAktif.nama,
        opd: 'RSUD Aji Muhammad Parikesit Tenggarong',
        unor: metaAktif.unor,
        groupShift: metaAktif.groupShift,
        periode: data.periode,
        tanggalTarik: data.tanggalTarik,
      },
      mode: 'live',
    },
    allPegawai,
  };
}

function muatDummy() {
  return {
    source: {
      rows: DEMO_ROWS,
      meta: { ...DEMO_PEGAWAI },
      mode: 'dummy',
    },
    allPegawai: [{
      nip: DEMO_PEGAWAI.nip,
      nama: DEMO_PEGAWAI.nama,
      jumlahBaris: DEMO_ROWS.length,
      unor: DEMO_PEGAWAI.unor,
      groupShift: DEMO_PEGAWAI.groupShift,
    }],
  };
}

function muatSumberData(nipMinta) {
  return susunDariData(state.dataPeriode, nipMinta) ?? muatDummy();
}

// ============================================================
// TERAPKAN SUMBER BARU (pindah pegawai / pindah periode)
// ============================================================
function terapkanSumber(fresh) {
  state.source     = fresh.source;
  state.allPegawai = fresh.allPegawai;

  // Muat override pegawai baru (dari memori; semuanya dimuat dari Supabase saat halaman dibuka)
  state.overrides = state.allOverrides[state.source.meta.nip] ?? {};

  // Reset filter lokal
  state.filter = 'all';
  state.search = '';
  document.getElementById('searchInput').value = '';
  document.querySelectorAll('.filter-bar .chip').forEach(c =>
    c.classList.toggle('active', c.dataset.filter === 'all')
  );

  // Render ulang
  renderSelector();
  renderPeriode();
  renderHeader();
  prosesSemua();
  renderSummary();
  renderTabel();
  renderAudit();
  renderCatatan();

  // Update URL (agar bisa di-bookmark)
  const url = new URL(location.href);
  url.searchParams.set('nip', state.source.meta.nip);
  if (state.source.mode === 'live' && state.periodeAktif) {
    url.searchParams.set('periode', state.periodeAktif);
  } else {
    url.searchParams.delete('periode');
  }
  history.replaceState({}, '', url);
}

// ============================================================
// PINDAH PEGAWAI
// ============================================================
function pindahPegawai(nipBaru) {
  if (!nipBaru || nipBaru === state.source.meta?.nip) return;

  // Simpan override pegawai lama (berjalan di latar belakang; data pegawai lama sudah disalin)
  persistOverrides();

  terapkanSumber(muatSumberData(nipBaru));
}

// ============================================================
// PINDAH PERIODE
// ============================================================
async function gantiPeriode(periode) {
  if (!periode || periode === state.periodeAktif) return;

  const data = await muatPeriode(periode);
  if (!data) {
    alert('Data bulan ' + namaPeriode(periode) + ' tidak bisa dibaca. ' +
      'Buka halaman Input data untuk memeriksanya.');
    renderPeriode();
    return;
  }

  // Simpan override pegawai aktif sebelum pindah
  await persistOverrides();

  const nipSekarang = state.source.meta?.nip;
  state.dataPeriode = data;
  state.periodeAktif = periode;
  state.catatan = [];                            // catatan lama (bulan sebelumnya) tidak berlaku lagi
  perbaruiPetaShift();
  terapkanSumber(muatSumberData(nipSekarang));   // pegawai yang sama bila ada di bulan itu
}

// ============================================================
// PERSIST OVERRIDE (Supabase)
// ============================================================
async function persistOverrides() {
  const nip = state.source.meta?.nip;
  if (!nip || state.source.mode !== 'live') return;     // data DEMO tidak disimpan
  state.allOverrides[nip] = state.overrides;
  try {
    await simpanOverridePegawai(nip, state.overrides);
  } catch (e) {
    console.error(e);
    alert('Gagal menyimpan override: ' + (e.message || e));
  }
}

// Tanggal-tanggal override milik bulan yang sedang dibuka (untuk Reset)
function tanggalOverrideBulanIni() {
  const per = state.source.meta?.periode ?? '';
  return Object.keys(state.overrides).filter(t => per && t.startsWith(per));
}

// ============================================================
// PROSES SEMUA BARIS (pegawai aktif)
// ============================================================
// Peta shift dipelajari dari SELURUH pegawai bulan yang dibuka (bukan hanya pegawai aktif)
function perbaruiPetaShift() {
  state.petaShift = bangunPetaShift(state.dataPeriode?.rows ?? DEMO_ROWS);
}

function prosesSemua() {
  const sekarang = new Date();
  const koreksi = state.koreksi[state.source.meta?.nip] ?? {};
  state.rows = state.source.rows.map(row =>
    prosesBaris(row, state.overrides, sekarang, { petaShift: state.petaShift, koreksi }));
}

// ============================================================
// RENDER SELECTOR PEGAWAI
// ============================================================
function renderSelector() {
  refreshSelectOptions();
  updatePegawaiInfo();
  updateNavButtons();
  renderModeBadge();
}

function refreshSelectOptions() {
  const sel = document.getElementById('selectPegawai');
  const q   = state.searchPegawai.trim().toLowerCase();

  const filtered = state.allPegawai.filter(p =>
    !q ||
    p.nama.toLowerCase().includes(q) ||
    p.nip.toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    sel.innerHTML = '<option value="">(tidak ada hasil)</option>';
    return;
  }

  const nipAktif = state.source.meta?.nip;
  sel.innerHTML = filtered.map(p => {
    const selected = p.nip === nipAktif ? 'selected' : '';
    const label = `${p.nama} · ${p.nip} (${p.jumlahBaris} baris)`;
    return `<option value="${escapeHtml(p.nip)}" ${selected}>${escapeHtml(label)}</option>`;
  }).join('');
}

function updatePegawaiInfo() {
  const total = state.allPegawai.length;
  const idx = state.allPegawai.findIndex(p => p.nip === state.source.meta?.nip);
  const urutan = idx >= 0 ? idx + 1 : 1;
  document.getElementById('pegawaiInfo').textContent =
    `Pegawai ${urutan} dari ${total} · ${state.source.rows.length} baris`;
}

function updateNavButtons() {
  const idx = state.allPegawai.findIndex(p => p.nip === state.source.meta?.nip);
  document.getElementById('btnPrev').disabled = idx <= 0;
  document.getElementById('btnNext').disabled = idx < 0 || idx >= state.allPegawai.length - 1;
}

function renderModeBadge() {
  const el = document.getElementById('modeBadge');
  if (state.source.mode === 'live') {
    el.className = 'mode-badge live';
    el.textContent = '● LIVE';
    el.title = 'Data dari database (hasil unggahan atau tempelan Excel)';
  } else {
    el.className = 'mode-badge dummy';
    el.textContent = '◆ DEMO';
    el.title = 'Bukan data sungguhan: data contoh (fiktif) atau belum ada data';
  }
}

// ============================================================
// RENDER PEMILIH PERIODE (hanya tampil bila ada data tersimpan)
// ============================================================
function renderPeriode() {
  const sel   = document.getElementById('selectPeriode');
  const label = document.getElementById('labelPeriode');
  if (!sel || !label) return;     // perbandingan.html versi lama: halaman tetap jalan tanpa pemilih periode
  const tampil = state.source.mode === 'live' && state.daftarPeriode.length > 0;
  sel.hidden = !tampil;
  label.hidden = !tampil;
  if (!tampil) return;

  sel.innerHTML = state.daftarPeriode.map(p => {
    const selected = p.periode === state.periodeAktif ? 'selected' : '';
    return `<option value="${escapeHtml(p.periode)}" ${selected}>${escapeHtml(namaPeriode(p.periode))}</option>`;
  }).join('');
}

// ============================================================
// RENDER HEADER
// ============================================================
function renderHeader() {
  const m = state.source.meta ?? {};
  document.getElementById('headerInfo').innerHTML = `
    <h1>Perbandingan Kehadiran — ${escapeHtml(m.nama ?? '-')}</h1>
    <div class="sub">Periode: ${escapeHtml(m.periode ?? '-')} · NIP: ${escapeHtml(m.nip ?? '-')}</div>
    <div class="meta">
      <span><strong>OPD:</strong> ${escapeHtml(m.opd ?? '-')}</span>
      <span><strong>UNOR:</strong> ${escapeHtml(m.unor ?? '-')}</span>
      <span><strong>Group:</strong> ${escapeHtml(m.groupShift ?? '-')}</span>
    </div>
  `;
}

// ============================================================
// RENDER INFO AUDIT
// ============================================================
function renderAudit() {
  const m = state.source.meta;
  document.getElementById('auditInfo').textContent =
    state.source.mode === 'dummy'
      ? (demoTersedia
          ? 'Data DEMO: data contoh fiktif, bukan data sungguhan. Unggah data di halaman Upload file atau Input data.'
          : 'Belum ada data yang bisa ditampilkan. Unggah data di halaman Upload file atau Input data.')
      : `Data LIVE · ${m.nama} (${m.nip}) · periode ${m.periode} · ` +
        `data sampai ${m.tanggalTarik ?? '-'}. Sumber: database (Upload file atau Input data).`;
}

// ============================================================
// RENDER SUMMARY
// ============================================================
function renderSummary() {
  const h = ringkasBaris(state.rows);

  const cards = [
    { label: 'Hari Hadir',     value: h.hadir, cls: 'card-green' },
    { label: 'HN',             value: h.HN, cls: 'card-green' },
    { label: 'TL1',            value: h.TL1, cls: 'card-yellow' },
    { label: 'TL2',            value: h.TL2, cls: 'card-orange' },
    { label: 'TL3',            value: h.TL3, cls: 'card-orange' },
    { label: 'TL4',            value: h.TL4, cls: 'card-red' },
    { label: 'PSW1',           value: h.PSW1, cls: 'card-yellow' },
    { label: 'PSW2',           value: h.PSW2, cls: 'card-orange' },
    { label: 'PSW3',           value: h.PSW3, cls: 'card-orange' },
    { label: 'PSW4',           value: h.PSW4, cls: 'card-red' },
    { label: 'TMK',            value: h.TMK, cls: 'card-red' },
    { label: 'LIBUR',          value: h.LIBUR, cls: 'card-gray' },
    { label: 'No Record',      value: h.noRecord, cls: 'card-purple' },
    { label: 'Total Potongan', value: h.potongan.toFixed(2) + '%', cls: 'card-red' },
    { label: 'Baris Konflik',  value: h.konflik, cls: 'card-orange' },
    { label: 'Jadwal Berbeda', value: h.jadwalBerbeda, cls: 'card-orange' },
    { label: 'Scan Menyimpang', value: h.scanMenyimpang, cls: 'card-orange' },
    { label: 'Dikoreksi',      value: h.dikoreksi, cls: 'card-teal' },
  ];

  document.getElementById('summary').innerHTML = cards.map(c => `
    <div class="card ${c.cls}">
      <div class="label">${c.label}</div>
      <div class="value">${c.value}</div>
    </div>
  `).join('');
}

// ============================================================
// RENDER TABEL
// ============================================================
function updateResetButton() {
  const btn = document.getElementById('resetOverride');
  if (!btn) return;
  const jumlah = tanggalOverrideBulanIni().length;
  btn.disabled = !state.adminMode || jumlah === 0;
  btn.textContent = jumlah > 0 ? `↺ Reset Override (${jumlah})` : '↺ Reset Override';
}

function renderTabel() {
  updateResetButton();
  const tbody = document.getElementById('tabelBody');
  const filtered = applyFilter(state.rows);

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="12" style="padding:40px;text-align:center;color:#94a3b8">
      Tidak ada baris yang cocok dengan filter.
    </td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(r => renderBaris(r)).join('');
  attachCellListeners();
}

function applyFilter(rows) {
  return rows.filter(r => {
    if (state.search) {
      const tgl = r.tanggal;
      const match = tgl.includes(state.search) ||
                    tgl.slice(8, 10) === state.search ||
                    (r.shiftNama ?? '').toLowerCase().includes(state.search.toLowerCase());
      if (!match) return false;
    }
    if (state.filter === 'konflik')   return r.konflik.length > 0;
    if (state.filter === 'non-hadir') return !r.hasilMasuk.waktu;
    if (state.filter === 'koreksi')   return !!r.koreksi;
    return true;
  });
}

function renderBaris(r) {
  const isLibur   = r.shiftKode === 'LIBUR';
  const isTMK     = r.statusFinal.kode === 'TMK';
  const isKonflik = r.konflik.length > 0;

  const rowCls = [
    isLibur   && 'row-libur',
    isKonflik && 'row-konflik',
    isTMK     && 'row-tmk',
  ].filter(Boolean).join(' ');

  const tglTampil = r.tanggal.slice(8, 10) + '/' + r.tanggal.slice(5, 7);

  return `
    <tr class="${rowCls}">
      <td><strong>${tglTampil}</strong></td>
      <td>${renderShiftBadge(r.shiftNama)}</td>
      ${renderCell('PRAKTIS',  'masuk',  r.jamMasukP,  r)}
      ${renderCell('PRAKTIS',  'keluar', r.jamKeluarP, r)}
      ${renderCell('PRESENSI', 'masuk',  r.jamMasukR,  r)}
      ${renderCell('PRESENSI', 'keluar', r.jamKeluarR, r)}
      ${renderCellDipilih(r, 'masuk')}
      ${renderCellDipilih(r, 'keluar')}
      <td>${renderStatusBadge(r.statusFinal.kode)}</td>
      <td>${r.statusFinal.potongan > 0 ? r.statusFinal.potongan.toFixed(2) + '%' : '—'}</td>
      <td>${renderKonflikBadge(r.konflik)}${renderTagKoreksi(r.koreksi)}</td>
      <td class="kol-aksi"><button type="button" class="btn-edit" data-edit="${r.tanggal}" title="Koreksi jam hari ini">Edit</button></td>
    </tr>
  `;
}

// Sel DIPILIH: jam terpilih; bila dikoreksi diberi tanda dan catatan di tooltip
function renderCellDipilih(r, jenis) {
  const hasil = jenis === 'masuk' ? r.hasilMasuk : r.hasilKeluar;
  const isi = hasil.waktu ?? (hasil.diabaikan ? '(diabaikan)' : '—');
  if (hasil.koreksi) {
    const tanda = r.koreksi?.keadaan === 'tercermin' ? '✓' : (r.koreksi?.keadaan === 'berubah' ? '⚠' : '✎');
    return `<td class="sel-koreksi" title="${escapeHtml('Dikoreksi: ' + (r.koreksi?.catatan ?? ''))}"><span class="tanda-koreksi">${tanda}</span>${isi}</td>`;
  }
  const kelas = hasil.sumber ? 'sel-picked' : 'sel-empty';
  return `<td class="${kelas} ${hasil.override ? 'sel-override' : ''}">${isi}</td>`;
}

const TAG_KOREKSI = {
  aktif:     ['tk-aktif', 'Dikoreksi'],
  tercermin: ['tk-tercermin', 'Sudah tercermin'],
  berubah:   ['tk-berubah', 'Data berubah'],
};

function renderTagKoreksi(k) {
  if (!k) return '';
  const [kelas, teks] = TAG_KOREKSI[k.keadaan] ?? TAG_KOREKSI.aktif;
  const waktu = k.diubahPada ? ' · ' + new Date(k.diubahPada).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const rincian = k.keadaan === 'tercermin'
    ? 'Data terbaru sudah sama dengan koreksi ini; koreksi boleh dihapus.'
    : (k.keadaan === 'berubah' ? 'Data berubah sejak dikoreksi dan belum sama; periksa ulang.' : '');
  const judul = `${k.catatan || ''}${waktu}${rincian ? '\n' + rincian : ''}`;
  return `<span class="tag-koreksi ${kelas}" title="${escapeHtml(judul)}">${teks}</span>`;
}

function renderShiftBadge(nama) {
  const warna = {
    'SHIF PAGI':  '#dbeafe',
    'SHIF SORE':  '#fef3c7',
    'SHIF MALAM': '#ede9fe',
    'LIBUR RUTIN':'#e2e8f0',
  }[nama] ?? '#f1f5f9';
  return `<span style="display:inline-block;padding:2px 8px;border-radius:12px;font-size:11px;background:${warna}">${escapeHtml(nama)}</span>`;
}

function renderCell(sumber, jenis, nilai, row) {
  const hasilKey = jenis === 'masuk' ? 'hasilMasuk' : 'hasilKeluar';
  const hasil = row[hasilKey];

  if (kosong(nilai)) {
    // Teks asli "No Record" dari PRESENSI ditampilkan (bukan "—"), dihitung bila memenuhi aturan
    const nr = row.noRecord;
    if (sumber === 'PRESENSI' && nr && nr[jenis]) {
      const dihitung = jenis === 'masuk' ? nr.hitungMasuk : nr.hitungKeluar;
      const dikoreksi = !!row.koreksi?.[jenis];
      const judul = dihitung
        ? 'No Record: tidak ada scan atau kendala server (dihitung)'
        : (dikoreksi ? 'No Record: sudah dikoreksi, tidak dihitung' : 'No Record: shift belum mulai/selesai, tidak dihitung');
      return `<td class="${dihitung ? 'sel-norecord' : 'sel-norecord-diabaikan'}" title="${judul}">No Record</td>`;
    }
    // Keterangan teks dari aplikasi RS, mis. "tanpa tap pulang" (PRAKTIS, status PSW4)
    const blok = sumber === 'PRAKTIS' ? row.praktis : row.presensi;
    const ket = blok?.[jenis === 'masuk' ? 'ketMasuk' : 'ketKeluar'];
    if (ket) {
      return `<td class="sel-ket" title="Keterangan dari ${sumber}: ${escapeHtml(ket)}">${escapeHtml(ket)}</td>`;
    }
    return `<td class="sel-empty">${nilai === 'Libur Rutin' ? 'LIBUR' : '—'}</td>`;
  }

  const pickedHere = hasil.sumber === sumber;
  let cls = pickedHere ? 'sel-picked' : 'sel-unpicked';
  if (hasil.override && pickedHere) cls = 'sel-override';

  const klik = state.adminMode ? 'sel-clickable' : '';
  const attr = state.adminMode
    ? `data-tgl="${row.tanggal}" data-jenis="${jenis}" data-sumber="${sumber}"`
    : '';

  return `<td class="${cls} ${klik}" ${attr} title="${state.adminMode ? 'Klik untuk pilih sumber ini (admin)' : ''}">
    ${nilai}
  </td>`;
}

function renderStatusBadge(kode) {
  return `<span class="badge badge-${kode}">${kode}</span>`;
}

function renderKonflikBadge(konflik) {
  if (!konflik || konflik.length === 0) return '';
  const pesan = konflik.map(k => `[${k.kode}] ${k.pesan}`).join('\n');
  const kode  = konflik.map(k => k.kode).join(', ');
  return `<span class="konflik-tag" title="${escapeHtml(pesan)}">⚠️ ${kode}</span>`;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================
// EDIT: koreksi jam satu hari (hanya Mode Admin)
// ============================================================
const teksSumber = (jamNorm, ket, mentah) =>
  jamNorm ?? ket ?? (adalahNoRecord(mentah) ? 'No Record' : '—');

function rapikanIsian(teks) {
  const s = String(teks ?? '').trim();
  if (s === '') return null;
  if (!/^\d{1,2}[:.]\d{2}([:.]\d{2})?$/.test(s) || normalisasiJam(s) === null) {
    throw new Error(`Jam tidak valid: "${s}". Contoh: 07:30 atau 07:30:15`);
  }
  return normalisasiJam(s);
}

// Hasil bila koreksi tertentu dipakai (tanpa menyimpan), untuk pratinjau di dialog
function hitungPratinjau(tanggal, masukTeks, keluarTeks) {
  const nip = state.source.meta.nip;
  const mentah = state.source.rows.find(r => r.tanggal === tanggal);
  const sementara = {
    ...(state.koreksi[nip] ?? {}),
    [tanggal]: { masuk: rapikanIsian(masukTeks), keluar: rapikanIsian(keluarTeks), catatan: '-', asal: {} },
  };
  const h = prosesBaris(mentah, state.overrides, new Date(), { petaShift: state.petaShift, koreksi: sementara });
  return {
    setelah: { kode: h.statusFinal.kode, potongan: h.statusFinal.potongan },
    praktis: { status: mentah.praktis?.status ?? '-', potongan: Number(mentah.praktis?.potongan ?? 0) },
    konflik: h.konflik.map(k => k.kode),
  };
}

function bukaEdit(tanggal) {
  if (!state.adminMode) return;
  const hasil = state.rows.find(r => r.tanggal === tanggal);
  if (!hasil) return;
  const nip = state.source.meta.nip;
  const p = hasil.praktis ?? {};
  const q = hasil.presensi ?? {};
  const tglTampil = tanggal.slice(8, 10) + '/' + tanggal.slice(5, 7) + '/' + tanggal.slice(0, 4);
  const kr = hasil.koreksi;

  bukaDialogKoreksi({
    judul: `Koreksi jam — ${state.source.meta.nama}, ${tglTampil}`,
    rujukan: [
      ['Shift', hasil.shiftNama],
      ['Jadwal PRAKTIS', `${p.jadwalMasuk ?? '—'} – ${p.jadwalKeluar ?? '—'}`],
      ['Jadwal PRESENSI', `${q.jadwalMasuk ?? '—'} – ${q.jadwalKeluar ?? '—'}`],
      ['PRAKTIS masuk / keluar',
        `${teksSumber(hasil.jamMasukP, p.ketMasuk, p.masuk)} / ${teksSumber(hasil.jamKeluarP, p.ketKeluar, p.keluar)}`],
      ['PRESENSI masuk / keluar',
        `${teksSumber(hasil.jamMasukR, q.ketMasuk, q.masuk)} / ${teksSumber(hasil.jamKeluarR, q.ketKeluar, q.keluar)}`],
      ['Hasil otomatis (tanpa koreksi)', `${hasil.waktuAsli.masuk ?? '—'} / ${hasil.waktuAsli.keluar ?? '—'}`],
      ['Status PRAKTIS', `${p.status ?? '-'} · ${Number(p.potongan ?? 0).toFixed(2)}%`],
    ],
    awal: { masuk: kr?.masuk ?? '', keluar: kr?.keluar ?? '', catatan: kr?.catatan ?? '' },
    ada: !!kr,
    keadaan: kr?.keadaan ?? null,
    pratinjau: (m, k) => hitungPratinjau(tanggal, m, k),
    onSimpan: async ({ masuk, keluar, catatan }) => {
      await simpanKoreksi(nip, tanggal, { masuk, keluar, catatan, asal: hasil.waktuAsli });
      state.koreksi = await muatSemuaKoreksi();
      prosesSemua();
      renderSummary();
      renderTabel();
    },
    onHapus: async () => {
      await hapusKoreksi(nip, tanggal);
      state.koreksi = await muatSemuaKoreksi();
      prosesSemua();
      renderSummary();
      renderTabel();
    },
    konfirmasiHapus: () => confirm(`Hapus koreksi jam ${tglTampil} untuk ${state.source.meta.nama}?\nHasil kembali dihitung dari data asli.`),
  });
}

// ============================================================
// EVENT: override sel (admin)
// ============================================================
function attachCellListeners() {
  if (!state.adminMode) return;
  document.querySelectorAll('td.sel-clickable').forEach(td => {
    td.addEventListener('click', () => {
      const tgl    = td.dataset.tgl;
      const jenis  = td.dataset.jenis;
      const sumber = td.dataset.sumber;

      if (!confirm(`Pilih ${sumber} untuk ${jenis} pada tanggal ${tgl}?`)) return;

      state.overrides[tgl] = state.overrides[tgl] ?? {};
      state.overrides[tgl][jenis] = sumber;

      persistOverrides();
      prosesSemua();
      renderTabel();
      renderSummary();
    });
  });
}

// ============================================================
// EVENT: filter & admin toggle
// ============================================================
function setupFilter() {
  document.querySelectorAll('.filter-bar .chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.filter-bar .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.filter = chip.dataset.filter;
      renderTabel();
    });
  });

  document.getElementById('searchInput').addEventListener('input', e => {
    state.search = e.target.value.trim();
    renderTabel();
  });

  document.getElementById('adminToggle').addEventListener('click', e => {
    state.adminMode = !state.adminMode;
    document.querySelector('table.perbandingan')?.classList.toggle('mode-admin', state.adminMode);
    e.target.classList.toggle('on', state.adminMode);
    e.target.textContent = state.adminMode ? '🔓 Mode Admin: ON' : '🔒 Mode Admin: OFF';
    renderTabel();
  });

  // Tombol Edit di setiap baris (delegasi: baris dibuat ulang setiap render)
  document.getElementById('tabelBody').addEventListener('click', e => {
    const tombol = e.target.closest('[data-edit]');
    if (tombol) bukaEdit(tombol.dataset.edit);
  });

  // Reset hanya override bulan yang sedang dibuka (bulan lain tidak disentuh)
  document.getElementById('resetOverride')?.addEventListener('click', () => {
    const tanggal = tanggalOverrideBulanIni();
    if (tanggal.length === 0) return;
    const nama = state.source.meta?.nama ?? 'pegawai ini';
    const bulan = namaPeriode(state.source.meta?.periode);
    if (!confirm(`Hapus ${tanggal.length} override manual ${bulan} untuk ${nama}?\nPilihan akan kembali otomatis.`)) return;

    tanggal.forEach(t => { delete state.overrides[t]; });
    persistOverrides();
    prosesSemua();
    renderSummary();
    renderTabel();
  });
}

// ============================================================
// EVENT: selector pegawai
// ============================================================
function setupSelector() {
  // Cari pegawai (filter options)
  document.getElementById('searchPegawai').addEventListener('input', e => {
    state.searchPegawai = e.target.value;
    refreshSelectOptions();
  });

  // Pilih pegawai dari dropdown
  document.getElementById('selectPegawai').addEventListener('change', e => {
    pindahPegawai(e.target.value);
  });

  // Prev
  document.getElementById('btnPrev').addEventListener('click', () => {
    const idx = state.allPegawai.findIndex(p => p.nip === state.source.meta?.nip);
    if (idx > 0) pindahPegawai(state.allPegawai[idx - 1].nip);
  });

  // Next
  document.getElementById('btnNext').addEventListener('click', () => {
    const idx = state.allPegawai.findIndex(p => p.nip === state.source.meta?.nip);
    if (idx >= 0 && idx < state.allPegawai.length - 1)
      pindahPegawai(state.allPegawai[idx + 1].nip);
  });

  // Pilih periode
  document.getElementById('selectPeriode')?.addEventListener('change', e => {
    gantiPeriode(e.target.value);
  });

  // Keyboard shortcut ← → (kecuali sedang mengetik di input atau dialog Edit sedang terbuka)
  document.addEventListener('keydown', e => {
    if (document.querySelector('.modal-latar')) return;
    if (e.target.matches?.('input, select, textarea')) return;
    if (e.key === 'ArrowLeft')  document.getElementById('btnPrev').click();
    if (e.key === 'ArrowRight') document.getElementById('btnNext').click();
  });
}

// ============================================================
// INISIALISASI
// ============================================================
async function init() {
  if (!(await wajibAdmin())) return;
  await migrasiLama();     // tidak melakukan apa-apa lagi; dibiarkan agar impor tetap valid

  const params = new URLSearchParams(location.search);
  const nipUrl = params.get('nip');
  const periodeUrl = params.get('periode');

  // 1. Daftar bulan tersimpan
  let daftarGagal = false;
  try {
    state.daftarPeriode = await daftarPeriode();
  } catch (e) {
    console.error('daftarPeriode gagal:', e);
    daftarGagal = true;
    state.daftarPeriode = [];
    tambahCatatan('galat',
      'Daftar bulan tidak bisa dibaca dari database (' + pesanGalat(e) + '). ' +
      'Yang tampil bukan data sungguhan. Periksa koneksi dan login, lalu muat ulang halaman.');
  }

  const pilih = state.daftarPeriode.find(p => p.periode === periodeUrl) ?? state.daftarPeriode[0] ?? null;
  state.periodeAktif = pilih?.periode ?? null;

  if (!pilih && !daftarGagal) {
    tambahCatatan('info',
      'Belum ada data bulan yang tersimpan di database. Unggah data PRAKTIS dan PRESENSI di halaman Upload file.');
  }
  if (periodeUrl && pilih && pilih.periode !== periodeUrl) {
    tambahCatatan('info',
      'Bulan ' + periodeUrl + ' dari alamat halaman tidak ditemukan; yang dibuka bulan ' + namaPeriode(pilih.periode) + '.');
  }

  // 2. Data bulan terpilih
  if (pilih) {
    state.dataPeriode = await muatPeriode(pilih.periode);
    if (!state.dataPeriode) {
      tambahCatatan('galat',
        'Bulan ' + namaPeriode(pilih.periode) + ' tercatat di database, tetapi isinya tidak bisa dibaca. ' +
        'Yang tampil bukan data sungguhan. Buka Console (F12) dan tab Network untuk melihat permintaan yang gagal, ' +
        'atau unggah ulang bulan itu di halaman Upload file.');
    } else if (!susunDariData(state.dataPeriode, null)) {
      tambahCatatan('galat',
        'Data bulan ' + namaPeriode(pilih.periode) + ' terbaca, tetapi tidak ada baris dengan NIP yang valid. ' +
        'Periksa berkas yang diunggah.');
    }
  }

  if (!state.dataPeriode && !demoTersedia) {
    tambahCatatan('info',
      'Berkas js/data/demo-contoh.js tidak ditemukan, jadi tidak ada data contoh yang bisa ditampilkan. ' +
      'Ini tidak memengaruhi data sungguhan.');
  }

  perbaruiPetaShift();
  const fresh = muatSumberData(nipUrl);
  state.source       = fresh.source;
  state.allPegawai   = fresh.allPegawai;
  state.allOverrides = await muatSemuaOverride();
  state.koreksi      = await muatSemuaKoreksi();
  state.overrides    = state.allOverrides[state.source.meta.nip] ?? {};

  // Render
  renderSelector();
  renderPeriode();
  renderHeader();
  prosesSemua();
  renderSummary();
  renderTabel();
  renderAudit();
  renderCatatan();
  setupFilter();
  setupSelector();
}

init().catch(e => {
  console.error(e);
  document.body.hidden = false;                 // agar pesan galat tetap terlihat
  const el = document.getElementById('auditInfo');
  if (el) el.textContent = 'Halaman gagal dimuat: ' + pesanGalat(e) + ' — buka Console (F12) untuk rinciannya.';
});

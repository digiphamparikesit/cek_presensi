// ============================================================
// js/ui/perbandinganUI.js
// Halaman perbandingan dengan navigasi multi-pegawai.
// Modul 10a: data dibaca per bulan lewat js/core/penyimpanan.js
// dan ada pemilih periode.
// ============================================================

import { SRI_UTAMI, SRI_UTAMI_ROWS } from '../data/dummy-sri-utami.js';
import { kosong } from '../core/normalize.js';
import {
  daftarPeriode,
  muatPeriode,
  migrasiLama,
  namaPeriode,
} from '../core/penyimpanan.js';
import { prosesBaris, ringkasBaris } from '../core/hitung.js';
import { wajibLogin } from '../core/supabase.js';

// ============================================================
// KONSTANTA
// ============================================================
const OVERRIDE_KEY = 'overrides_per_nip';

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
};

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
      rows: SRI_UTAMI_ROWS,
      meta: { ...SRI_UTAMI },
      mode: 'dummy',
    },
    allPegawai: [{
      nip: SRI_UTAMI.nip,
      nama: SRI_UTAMI.nama,
      jumlahBaris: SRI_UTAMI_ROWS.length,
      unor: SRI_UTAMI.unor,
      groupShift: SRI_UTAMI.groupShift,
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

  // Muat override pegawai baru (dari memori atau localStorage)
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

  // Simpan override pegawai lama
  if (state.source.meta?.nip) {
    state.allOverrides[state.source.meta.nip] = state.overrides;
  }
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
  if (state.source.meta?.nip) {
    state.allOverrides[state.source.meta.nip] = state.overrides;
  }
  persistOverrides();

  const nipSekarang = state.source.meta?.nip;
  state.dataPeriode = data;
  state.periodeAktif = periode;
  terapkanSumber(muatSumberData(nipSekarang));   // pegawai yang sama bila ada di bulan itu
}

// ============================================================
// PERSIST OVERRIDE
// ============================================================
function loadOverrides() {
  try {
    return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}');
  } catch {
    return {};
  }
}

function persistOverrides() {
  // Pastikan override pegawai aktif ikut tersimpan
  if (state.source.meta?.nip) {
    state.allOverrides[state.source.meta.nip] = state.overrides;
  }
  try {
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(state.allOverrides));
  } catch (_) { /* kuota penuh — abaikan */ }
}

// Tanggal-tanggal override milik bulan yang sedang dibuka (untuk Reset)
function tanggalOverrideBulanIni() {
  const per = state.source.meta?.periode ?? '';
  return Object.keys(state.overrides).filter(t => per && t.startsWith(per));
}

// ============================================================
// PROSES SEMUA BARIS (pegawai aktif)
// ============================================================
function prosesSemua() {
  const sekarang = new Date();
  state.rows = state.source.rows.map(row => prosesBaris(row, state.overrides, sekarang));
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
    p.nip.includes(q)
  );

  if (filtered.length === 0) {
    sel.innerHTML = '<option value="">(tidak ada hasil)</option>';
    return;
  }

  const nipAktif = state.source.meta?.nip;
  sel.innerHTML = filtered.map(p => {
    const selected = p.nip === nipAktif ? 'selected' : '';
    const label = `${p.nama} · ${p.nip} (${p.jumlahBaris} baris)`;
    return `<option value="${p.nip}" ${selected}>${escapeHtml(label)}</option>`;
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
    el.title = 'Data dari tempelan Excel (tersimpan di browser)';
  } else {
    el.className = 'mode-badge dummy';
    el.textContent = '◆ DEMO';
    el.title = 'Data dummy SRI UTAMI';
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
      ? 'Data DEMO: SRI UTAMI (November 2026) — dari file PRAKTIS + PRESENSI asli.'
      : `Data LIVE · ${m.nama} (${m.nip}) · periode ${m.periode} · ` +
        `data sampai ${m.tanggalTarik ?? '-'}. Sumber: tempelan Excel (halaman Input data).`;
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
    tbody.innerHTML = `<tr><td colspan="11" style="padding:40px;text-align:center;color:#94a3b8">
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
                    r.shiftNama.toLowerCase().includes(state.search.toLowerCase());
      if (!match) return false;
    }
    if (state.filter === 'konflik')   return r.konflik.length > 0;
    if (state.filter === 'non-hadir') return !r.hasilMasuk.waktu;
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
      <td class="${r.hasilMasuk.sumber ? 'sel-picked' : 'sel-empty'} ${r.hasilMasuk.override ? 'sel-override' : ''}">
        ${r.hasilMasuk.waktu ?? '—'}
      </td>
      <td class="${r.hasilKeluar.sumber ? 'sel-picked' : 'sel-empty'} ${r.hasilKeluar.override ? 'sel-override' : ''}">
        ${r.hasilKeluar.waktu ?? (r.hasilKeluar.diabaikan ? '(diabaikan)' : '—')}
      </td>
      <td>${renderStatusBadge(r.statusFinal.kode)}</td>
      <td>${r.statusFinal.potongan > 0 ? r.statusFinal.potongan.toFixed(2) + '%' : '—'}</td>
      <td>${renderKonflikBadge(r.konflik)}</td>
    </tr>
  `;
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
      const judul = dihitung
        ? 'No Record: tidak ada scan atau kendala server (dihitung)'
        : 'No Record: shift belum mulai/selesai, tidak dihitung';
      return `<td class="${dihitung ? 'sel-norecord' : 'sel-norecord-diabaikan'}" title="${judul}">No Record</td>`;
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
    e.target.classList.toggle('on', state.adminMode);
    e.target.textContent = state.adminMode ? '🔓 Mode Admin: ON' : '🔒 Mode Admin: OFF';
    renderTabel();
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

  // Keyboard shortcut ← → (kecuali sedang mengetik di input)
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === 'ArrowLeft')  document.getElementById('btnPrev').click();
    if (e.key === 'ArrowRight') document.getElementById('btnNext').click();
  });
}

// ============================================================
// INISIALISASI
// ============================================================
async function init() {
 if (!(await wajibLogin())) return;
  await migrasiLama();     // pindahkan data format lama bila ada

  const params = new URLSearchParams(location.search);
  const nipUrl = params.get('nip');
  const periodeUrl = params.get('periode');

  state.daftarPeriode = await daftarPeriode();
  const pilih = state.daftarPeriode.find(p => p.periode === periodeUrl) ?? state.daftarPeriode[0] ?? null;
  state.periodeAktif = pilih?.periode ?? null;
  state.dataPeriode = pilih ? await muatPeriode(pilih.periode) : null;

  const fresh = muatSumberData(nipUrl);
  state.source       = fresh.source;
  state.allPegawai   = fresh.allPegawai;
  state.allOverrides = loadOverrides();
  state.overrides    = state.allOverrides[state.source.meta.nip] ?? {};

  // Render
  renderSelector();
  renderPeriode();
  renderHeader();
  prosesSemua();
  renderSummary();
  renderTabel();
  renderAudit();
  setupFilter();
  setupSelector();
}

init().catch(e => {
  console.error(e);
  const el = document.getElementById('auditInfo');
  if (el) el.textContent = 'Halaman gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
});

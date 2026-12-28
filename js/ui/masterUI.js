// ============================================================
// js/ui/masterUI.js
// Halaman Master staff: daftar (cari, filter status, ubah status, hapus, tambah) dan
// impor dari Excel dengan pratinjau sebelum disimpan.
// Aturan status ada di js/core/masterStaff.js (parseMaster).
// ============================================================

import { bacaSemuaSheet } from '../core/bacaFile.js';
import {
  parseMaster, muatMaster, simpanMaster, tambahMaster,
  ubahStatusMaster, hapusMaster, hapusSemuaMaster, STATUS_MASTER,
} from '../core/masterStaff.js';
import { wajibAdmin } from '../core/supabase.js';

const $ = id => document.getElementById(id);
const UKURAN_HALAMAN = 100;

let master = [];               // seluruh master dari database
let tersaring = [];            // hasil cari dan filter
let halaman = 1;

let sheetsImpor = null;        // isi file yang sedang dipratinjau
let namaFileImpor = '';
let hasilImpor = null;         // hasil parseMaster terakhir

// ------------------------------------------------------------
// Pembantu
// ------------------------------------------------------------
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const angka = n => Number(n).toLocaleString('id-ID');

function pesan(id, teks, jenis = 'galat') {
  const el = $(id);
  el.textContent = teks;
  el.className = 'pesan-master ' + jenis;
  el.hidden = !teks;
}

// ------------------------------------------------------------
// Daftar
// ------------------------------------------------------------
function renderRingkas() {
  const asn = master.filter(x => x.status === 'ASN').length;
  const kartu = [['Total staff', master.length], ['ASN', asn], ['BLUD', master.length - asn]];
  $('ringkas').innerHTML = kartu
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${angka(v)}</dd></div>`).join('');
  $('btnHapusSemua').disabled = master.length === 0;
}

function saring() {
  const q = $('txtCari').value.trim().toLowerCase();
  const st = $('selStatus').value;
  tersaring = master.filter(x =>
    (!st || x.status === st) &&
    (!q || x.nama.toLowerCase().includes(q) || x.nip.toLowerCase().includes(q)));
  halaman = 1;
  renderTabel();
}

function renderTabel() {
  const total = tersaring.length;
  const jmlHalaman = Math.max(1, Math.ceil(total / UKURAN_HALAMAN));
  halaman = Math.min(Math.max(1, halaman), jmlHalaman);
  const awal = (halaman - 1) * UKURAN_HALAMAN;
  const irisan = tersaring.slice(awal, awal + UKURAN_HALAMAN);

  $('tbody').innerHTML = irisan.map((x, i) => `<tr data-nip="${esc(x.nip)}">
    <td class="num">${awal + i + 1}</td>
    <td class="nama">${esc(x.nama)}</td>
    <td class="nip">${esc(x.nip)}</td>
    <td><select class="st-${esc(x.status)}" data-status aria-label="Status ${esc(x.nama)}">
      ${STATUS_MASTER.map(s => `<option value="${s}" ${s === x.status ? 'selected' : ''}>${s}</option>`).join('')}
    </select></td>
    <td><button type="button" class="btn btn-kecil btn-danger" data-hapus>Hapus</button></td>
  </tr>`).join('');

  const kosong = $('kosong');
  kosong.hidden = total > 0;
  kosong.textContent = master.length
    ? 'Tidak ada staff yang cocok dengan pencarian.'
    : 'Master masih kosong. Impor dari Excel di bawah, atau tambah satu per satu.';

  $('halamanNav').innerHTML = total
    ? `<button type="button" class="btn btn-kecil" data-hal="-1" ${halaman <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
       <span>Halaman ${angka(halaman)} dari ${angka(jmlHalaman)} · ${angka(total)} staff</span>
       <button type="button" class="btn btn-kecil" data-hal="1" ${halaman >= jmlHalaman ? 'disabled' : ''}>Berikutnya ›</button>`
    : '';
}

async function muat() {
  master = await muatMaster();
  renderRingkas();
  saring();
}

async function ubahStatus(tr, status) {
  const nip = tr.dataset.nip;
  const baris = master.find(x => x.nip === nip);
  const sebelum = baris.status;
  pesan('pesanDaftar', '');
  try {
    await ubahStatusMaster(nip, status);
  } catch (e) {
    console.error(e);
    tr.querySelector('select').value = sebelum;
    pesan('pesanDaftar', 'Gagal mengubah status: ' + (e.message || 'terjadi kesalahan.'));
    return;
  }
  baris.status = status;
  tr.querySelector('select').className = 'st-' + status;
  renderRingkas();
  if ($('selStatus').value) saring();             // baris pindah keluar dari filter yang sedang aktif
}

async function hapusSatu(tr) {
  const nip = tr.dataset.nip;
  const baris = master.find(x => x.nip === nip);
  if (!confirm(`Hapus ${baris.nama} (${nip}) dari master?\nData kehadiran pegawai ini tidak ikut terhapus.`)) return;
  pesan('pesanDaftar', '');
  try {
    await hapusMaster(nip);
  } catch (e) {
    console.error(e);
    pesan('pesanDaftar', 'Gagal menghapus: ' + (e.message || 'terjadi kesalahan.'));
    return;
  }
  master = master.filter(x => x.nip !== nip);
  renderRingkas();
  saring();
}

async function hapusPenuh() {
  if (!master.length) return;
  if (!confirm(`Hapus SEMUA master (${angka(master.length)} staff)?\nData kehadiran tidak ikut terhapus. Master bisa diimpor ulang dari Excel.`)) return;
  pesan('pesanDaftar', '');
  try {
    await hapusSemuaMaster();
  } catch (e) {
    console.error(e);
    pesan('pesanDaftar', 'Gagal menghapus: ' + (e.message || 'terjadi kesalahan.'));
    return;
  }
  await muat();
}

async function tambah(e) {
  e.preventDefault();
  const f = e.target;
  pesan('pesanDaftar', '');
  try {
    await tambahMaster({ nip: f.nip.value, nama: f.nama.value, status: f.status.value });
  } catch (err) {
    console.error(err);
    pesan('pesanDaftar', err.message || 'Gagal menambah staff.');
    return;
  }
  f.reset();
  await muat();
  pesan('pesanDaftar', 'Staff disimpan.', 'ok');
}

// ------------------------------------------------------------
// Impor dari Excel
// ------------------------------------------------------------
function renderMasalah(m) {
  const jenis = m.tingkat === 'error' ? 'Perbaiki' : 'Periksa';
  let rincian = '';
  if (m.rincian.length) {
    const baris = m.rincian.map(r => `<tr><td>${esc(r.nip)}</td><td>${esc(r.nama)}</td><td>${esc(r.catatan ?? '')}</td></tr>`).join('');
    const sisa = m.jumlah > m.rincian.length ? ` (ditampilkan ${angka(m.rincian.length)} pertama)` : '';
    rincian = `<details class="rincian-masalah"><summary>Lihat daftar${sisa}</summary>
      <div class="tabel-wrap"><table class="tabel-pegawai">
        <thead><tr><th>NIP di file</th><th>Nama</th><th>Keterangan</th></tr></thead><tbody>${baris}</tbody>
      </table></div></details>`;
  }
  const jml = m.jumlah > 1 ? `<span class="jml">${angka(m.jumlah)} baris</span>` : '';
  return `<li class="masalah masalah-${m.tingkat}"><span class="jenis">${jenis}</span>${esc(m.pesan)}${jml}${rincian}</li>`;
}

function renderHasilImpor(h) {
  const r = h.ringkasan;
  const peringatan = h.masalah.filter(m => m.tingkat === 'peringatan').length;
  let banner;
  if (h.bisaSimpan) {
    banner = `<div class="banner banner-ok">Siap disimpan: ${angka(r.total)} staff` +
      (peringatan ? `, dengan ${angka(peringatan)} jenis peringatan untuk diperiksa.` : '.') + '</div>';
  } else {
    banner = '<div class="banner banner-gagal">File belum bisa diimpor. Perbaiki masalah di bawah, lalu pilih file lagi.</div>';
  }
  let kartu = '';
  if (r.total != null) {
    const isi = [
      ['Total staff', r.total], ['ASN', r.asn], ['BLUD', r.blud],
      ['Baris sheet ASN', r.daftarAsn], ['Baris sheet gabungan', r.daftarGabungan],
      ['Gabungan cocok dengan ASN', r.cocok], ['Dilewati', r.dilewati],
    ];
    kartu = '<dl class="angka">' + isi.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${angka(v)}</dd></div>`).join('') + '</dl>';
  }
  const daftar = h.masalah.length ? `<ul class="daftar-masalah">${h.masalah.map(renderMasalah).join('')}</ul>` : '';
  $('hasil').innerHTML = banner + kartu + daftar;
}

function periksaImpor() {
  hasilImpor = null;
  $('btnSimpan').disabled = true;
  pesan('pesanSimpan', '');
  if (!sheetsImpor) { $('hasil').innerHTML = ''; return; }
  hasilImpor = parseMaster(sheetsImpor, { angkaSebagaiAsn: $('chkAngka').checked });
  renderHasilImpor(hasilImpor);
  $('btnSimpan').disabled = !hasilImpor.bisaSimpan;
}

async function pilihFile(file) {
  sheetsImpor = null;
  hasilImpor = null;
  $('btnSimpan').disabled = true;
  $('hasil').innerHTML = '';
  pesan('pesanSimpan', '');
  const daftar = $('daftarMaster');
  daftar.innerHTML = `<li class="berkas membaca"><div class="berkas-isi"><span class="nama">${esc(file.name)}</span><span class="meta">Membaca file...</span></div></li>`;
  await new Promise(r => setTimeout(r, 0));
  try {
    const hasil = await bacaSemuaSheet(file);
    sheetsImpor = hasil.sheets;
    namaFileImpor = file.name;
    const ket = hasil.sheets.map(s => `"${s.nama}" (${angka(Math.max(0, s.baris.length - 1))} baris)`).join(', ');
    daftar.innerHTML = `<li class="berkas"><div class="berkas-isi"><span class="nama">${esc(file.name)}</span><span class="meta">Sheet: ${esc(ket)}</span></div></li>`;
    periksaImpor();
  } catch (e) {
    console.error(e);
    daftar.innerHTML = `<li class="berkas gagal"><div class="berkas-isi"><span class="nama">${esc(file.name)}</span><span class="meta">${esc(e.message || 'File tidak bisa dibaca')}</span></div></li>`;
  }
}

async function simpan() {
  const h = hasilImpor;
  if (!h || !h.bisaSimpan) return;
  const sudahAda = new Set(master.map(x => x.nip));
  const diperbarui = h.baris.filter(b => sudahAda.has(b.nip)).length;
  const catatan = [`Menyimpan ${angka(h.baris.length)} staff (${angka(h.ringkasan.asn)} ASN, ${angka(h.ringkasan.blud)} BLUD).`];
  if (diperbarui) catatan.push(`${angka(diperbarui)} NIP sudah ada di master: nama dan statusnya akan diperbarui (termasuk status yang pernah Anda ubah manual).`);
  if (!confirm(catatan.join('\n') + '\n\nLanjutkan?')) return;

  const tombol = $('btnSimpan');
  const teksAsal = tombol.textContent;
  tombol.disabled = true;
  pesan('pesanSimpan', '');
  try {
    await simpanMaster(h.baris, {
      onProgress: (n, total) => { tombol.textContent = `Menyimpan ${angka(n)} dari ${angka(total)}...`; },
    });
  } catch (e) {
    console.error(e);
    tombol.disabled = false;
    tombol.textContent = teksAsal;
    pesan('pesanSimpan', 'Gagal menyimpan ke database: ' + (e.message || 'terjadi kesalahan.') +
      ' Bila pesannya menyebut tabel tidak ditemukan, jalankan master_staff.sql di Supabase lebih dulu.');
    return;
  }
  tombol.textContent = teksAsal;
  pesan('pesanSimpan', `Tersimpan: ${angka(h.baris.length)} staff dari ${namaFileImpor}.`, 'ok');
  try { await muat(); } catch (e) { console.error(e); }
}

// ------------------------------------------------------------
// Inisialisasi
// ------------------------------------------------------------
function pasangKotak() {
  const zona = $('dropMaster');
  $('berkasMaster').addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) pilihFile(f);
  });
  ['dragenter', 'dragover'].forEach(n => zona.addEventListener(n, e => { e.preventDefault(); zona.classList.add('melayang'); }));
  ['dragleave', 'drop'].forEach(n => zona.addEventListener(n, e => { e.preventDefault(); zona.classList.remove('melayang'); }));
  zona.addEventListener('drop', e => {
    const f = e.dataTransfer?.files?.[0];
    if (f) pilihFile(f);
  });
}
['dragover', 'drop'].forEach(n => window.addEventListener(n, e => e.preventDefault()));

async function init() {
  if (!(await wajibAdmin())) return;

  pasangKotak();
  $('txtCari').addEventListener('input', saring);
  $('selStatus').addEventListener('change', saring);
  $('btnHapusSemua').addEventListener('click', hapusPenuh);
  $('formTambah').addEventListener('submit', tambah);
  $('chkAngka').addEventListener('change', periksaImpor);
  $('btnSimpan').addEventListener('click', simpan);
  $('halamanNav').addEventListener('click', e => {
    const t = e.target.closest('[data-hal]');
    if (!t) return;
    halaman += Number(t.dataset.hal);
    renderTabel();
  });
  $('tbody').addEventListener('change', e => {
    const sel = e.target.closest('[data-status]');
    if (sel) ubahStatus(sel.closest('tr'), sel.value);
  });
  $('tbody').addEventListener('click', e => {
    const t = e.target.closest('[data-hapus]');
    if (t) hapusSatu(t.closest('tr'));
  });

  await muat();
}

init().catch(e => {
  console.error(e);
  document.body.hidden = false;                 // agar pesan galat tetap terlihat
  const asli = String(e?.message || e || '');
  let petunjuk = 'Periksa koneksi internet, lalu muat ulang halaman.';
  if (/schema cache|does not exist|relation .*master_staff|could not find the table/i.test(asli)) {
    petunjuk = 'Tabel master_staff belum ada. Jalankan master_staff.sql di SQL Editor Supabase, lalu muat ulang halaman.';
  } else if (/permission denied|row-level security|rls/i.test(asli)) {
    petunjuk = 'Akun ini belum punya izin ke tabel master_staff. Jalankan ulang master_staff.sql (sudah memuat izin akses).';
  } else if (/is_admin/i.test(asli)) {
    petunjuk = 'Fungsi is_admin() tidak ditemukan di database. Kebijakan di master_staff.sql perlu disesuaikan dengan cara login admin Anda.';
  }
  pesan('pesanDaftar', `Master tidak bisa dibaca dari database. ${petunjuk} (Pesan dari database: ${asli || 'tidak ada'})`);
});

// ============================================================
// js/ui/temuanUI.js   (Modul 11a; ditambah filter Jenis pegawai dan penjaga login)
// Daftar hari yang bermasalah per bulan: filter tahun/bulan/jenis pegawai/UNOR/jenis temuan,
// cari nama/NIP, salin ke Excel, klik baris untuk membuka perbandingan.
// Jenis pegawai (ASN / BLUD) dari Master staff; bila NIP belum terdaftar, dari awalan NIP.
// ============================================================

import {
  daftarPeriode,
  muatPeriode,
  muatSemuaOverride,
  muatSemuaKoreksi,
  migrasiLama,
  namaPeriode,
} from '../core/penyimpanan.js';
import {
  kumpulkanTemuan,
  hitungPerKode,
  temuanKeTsv,
  LABEL_TEMUAN,
  URUTAN_KODE,
} from '../core/temuan.js';
import { wajibAdmin } from '../core/supabase.js';
import { jenisDari, muatPetaJenis, LABEL_JENIS } from '../core/jenisPegawai.js';

const $ = id => document.getElementById(id);

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const state = {
  daftar: [],        // bulan tersimpan, terbaru di atas
  periode: null,
  semua: [],         // seluruh temuan bulan itu
  unor: '',
  jenis: '',         // jenis pegawai: '' = semua, 'ASN', atau 'BLUD'
  q: '',
  kode: '',          // jenis temuan: '' = semua
  masterTersedia: true,
};
let tokenMuat = 0;
let janjiMaster = null;           // master staff dibaca sekali per pemuatan halaman
const ambilMaster = () => (janjiMaster ??= muatPetaJenis());

// ------------------------------------------------------------
// Pembantu
// ------------------------------------------------------------
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
const angka = n => Number(n).toLocaleString('id-ID');
const tahunDari = p => p.slice(0, 4);
const bulanDari = p => Number(p.slice(5, 7));
const tglPendek = t => t.slice(8, 10) + '/' + t.slice(5, 7);

// ------------------------------------------------------------
// Pilihan filter
// ------------------------------------------------------------
function isiTahunBulan() {
  const tahun = [...new Set(state.daftar.map(p => tahunDari(p.periode)))].sort().reverse();
  $('selTahun').innerHTML = tahun.map(t =>
    `<option value="${esc(t)}" ${t === tahunDari(state.periode) ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const bulan = state.daftar
    .filter(p => tahunDari(p.periode) === tahunDari(state.periode))
    .sort((a, b) => a.periode.localeCompare(b.periode));
  $('selBulan').innerHTML = bulan.map(p =>
    `<option value="${esc(p.periode)}" ${p.periode === state.periode ? 'selected' : ''}>` +
    `${esc(NAMA_BULAN[bulanDari(p.periode) - 1])}</option>`).join('');
}

function isiUnor() {
  const unor = [...new Set(state.semua.map(t => t.unor))].sort((a, b) => a.localeCompare(b, 'id'));
  if (state.unor && !unor.includes(state.unor)) state.unor = '';
  $('selUnor').innerHTML = '<option value="">Semua UNOR</option>' + unor.map(u =>
    `<option value="${esc(u)}" ${u === state.unor ? 'selected' : ''}>${esc(u)}</option>`).join('');
}

function isiJenis() {
  $('selJenis').innerHTML = '<option value="">Semua</option>' + ['ASN', 'BLUD'].map(j =>
    `<option value="${j}" ${j === state.jenis ? 'selected' : ''}>${esc(LABEL_JENIS[j])}</option>`).join('');
}

// ------------------------------------------------------------
// Penyaringan: jenis pegawai + UNOR + cari dulu (dasar hitungan jenis temuan), lalu jenis temuan
// ------------------------------------------------------------
function dasar() {
  const q = state.q.trim().toLowerCase();
  return state.semua.filter(t =>
    (!state.jenis || t.jenisPeg === state.jenis) &&
    (!state.unor || t.unor === state.unor) &&
    (!q || t.nama.toLowerCase().includes(q) || t.nip.toLowerCase().includes(q)));
}
function terlihat() {
  const d = dasar();
  return state.kode ? d.filter(t => t.kode === state.kode) : d;
}

// ------------------------------------------------------------
// Tampilan
// ------------------------------------------------------------
function renderJenis() {
  const d = dasar();
  const per = hitungPerKode(d);
  const semuaChip = `<button type="button" class="jenis" data-kode="" aria-pressed="${state.kode === '' ? 'true' : 'false'}">
    Semua <span class="n">${angka(d.length)}</span></button>`;
  $('jenisBar').innerHTML = semuaChip + URUTAN_KODE.map(k => `
    <button type="button" class="jenis ${per[k] === 0 ? 'nol' : ''}" data-kode="${k}"
            aria-pressed="${state.kode === k ? 'true' : 'false'}" title="${esc(LABEL_TEMUAN[k])}">
      ${k} ${esc(LABEL_TEMUAN[k].split(' (')[0])} <span class="n">${angka(per[k])}</span>
    </button>`).join('');
}

function renderIsi() {
  renderJenis();
  const daftar = terlihat();
  const periode = encodeURIComponent(state.periode);

  if (daftar.length === 0) {
    $('tbody').innerHTML = `<tr><td colspan="10" class="tak-ada">${
      state.semua.length === 0 ? 'Tidak ada temuan pada bulan ini.' : 'Tidak ada temuan yang cocok dengan filter.'}</td></tr>`;
  } else {
    $('tbody').innerHTML = daftar.map(t => {
      const href = `perbandingan.html?periode=${periode}&nip=${encodeURIComponent(t.nip)}`;
      const lencana = t.jenisPeg === 'BLUD' ? ' <span class="lencana" title="BLUD (non-ASN)">BLUD</span>' : '';
      return `<tr data-href="${esc(href)}">
        <td>${esc(tglPendek(t.tanggal))}</td>
        <td class="kiri"><a href="${esc(href)}">${esc(t.nama)}</a>${lencana}</td>
        <td class="kiri nip">${esc(t.nip)}</td>
        <td class="kiri">${esc(t.unor)}</td>
        <td>${esc(t.shift)}</td>
        <td><span class="kode kode-${esc(t.kode)}" title="${esc(t.jenis)}">${esc(t.kode)}</span></td>
        <td class="pesan-sel">${esc(t.pesan)}</td>
        <td class="jam">${esc(t.praktisMasuk)} – ${esc(t.praktisKeluar)}</td>
        <td class="jam">${esc(t.presensiMasuk)} – ${esc(t.presensiKeluar)}</td>
        <td class="jam">${esc(t.dipilihMasuk)} – ${esc(t.dipilihKeluar)}</td>
      </tr>`;
    }).join('');
  }

  const hari = new Set(daftar.map(t => t.nip + '|' + t.tanggal)).size;
  const pegawai = new Set(daftar.map(t => t.nip)).size;
  $('info').textContent =
    `${angka(daftar.length)} temuan pada ${angka(hari)} hari, ${angka(pegawai)} pegawai · ${namaPeriode(state.periode)}` +
    (state.masterTersedia ? '' : ' · Master staff kosong atau tidak terbaca: jenis pegawai memakai awalan NIP');
  $('btnSalin').disabled = daftar.length === 0;
}

function perbaruiUrl() {
  const url = new URL(location.href);
  const set = (k, v) => { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); };
  set('periode', state.periode);
  set('pegawai', state.jenis);
  set('unor', state.unor);
  set('q', state.q.trim());
  set('jenis', state.kode);
  history.replaceState({}, '', url);
}

// ------------------------------------------------------------
// Muat satu bulan
// ------------------------------------------------------------
async function pilihPeriode(periode) {
  const token = ++tokenMuat;
  const [data, overrides, koreksi, master] = await Promise.all([
    muatPeriode(periode), muatSemuaOverride(), muatSemuaKoreksi(), ambilMaster(),
  ]);
  if (token !== tokenMuat) return;

  if (!data) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(periode)} tidak bisa dibaca. Buka halaman Input data untuk memeriksanya.`;
    el.hidden = false;
    isiTahunBulan();
    return;
  }
  $('pesan').hidden = true;

  state.periode = periode;
  state.masterTersedia = master.tersedia;
  state.semua = kumpulkanTemuan(data, overrides, new Date(), koreksi)
    .map(t => ({ ...t, jenisPeg: jenisDari(t.nip, master.peta) }));
  isiTahunBulan();
  isiUnor();
  isiJenis();
  renderIsi();
  perbaruiUrl();
}

// ------------------------------------------------------------
// Salin ke Excel
// ------------------------------------------------------------
async function salin() {
  const daftar = terlihat();
  const teks = temuanKeTsv(daftar);
  let berhasil = false;
  try {
    await navigator.clipboard.writeText(teks);
    berhasil = true;
  } catch (_) {
    // cadangan untuk browser yang menolak Clipboard API
    const area = document.createElement('textarea');
    area.value = teks;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { berhasil = document.execCommand('copy'); } catch (_) { berhasil = false; }
    area.remove();
  }
  const el = $('info');
  el.textContent = berhasil
    ? `Tersalin: ${angka(daftar.length)} baris beserta judul kolom. Tempel di Excel dengan Ctrl+V.`
    : 'Gagal menyalin. Izinkan akses papan klip untuk halaman ini, lalu coba lagi.';
}

// ------------------------------------------------------------
// Peristiwa
// ------------------------------------------------------------
function pasangPeristiwa() {
  $('selTahun').addEventListener('change', e => {
    const bulan = state.daftar.filter(p => tahunDari(p.periode) === e.target.value);
    if (bulan.length) pilihPeriode(bulan[0].periode);
  });
  $('selBulan').addEventListener('change', e => pilihPeriode(e.target.value));
  $('selJenis').addEventListener('change', e => { state.jenis = e.target.value; renderIsi(); perbaruiUrl(); });
  $('selUnor').addEventListener('change', e => { state.unor = e.target.value; renderIsi(); perbaruiUrl(); });
  $('txtCari').addEventListener('input', e => { state.q = e.target.value; renderIsi(); perbaruiUrl(); });
  $('btnReset').addEventListener('click', () => {
    state.unor = ''; state.jenis = ''; state.q = ''; state.kode = '';
    $('txtCari').value = ''; $('selUnor').value = ''; $('selJenis').value = '';
    renderIsi(); perbaruiUrl();
  });
  $('jenisBar').addEventListener('click', e => {
    const tombol = e.target.closest('[data-kode]');
    if (!tombol) return;
    state.kode = tombol.dataset.kode === state.kode ? '' : tombol.dataset.kode;
    renderIsi(); perbaruiUrl();
  });
  $('btnSalin').addEventListener('click', salin);
  $('tbody').addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.href = tr.dataset.href;
  });
}

// ------------------------------------------------------------
// Inisialisasi
// ------------------------------------------------------------
function tampilKosong() {
  $('kosong').hidden = false;
  $('tabelWrap').hidden = true;
  $('catatanSalin').hidden = true;
  $('info').textContent = '';
  for (const id of ['selTahun', 'selBulan', 'selJenis', 'selUnor', 'txtCari', 'btnReset', 'btnSalin']) $(id).disabled = true;
}

async function init() {
  // Penjaga login: harus paling awal. Bila bukan admin, pindah ke login.html.
  if (!(await wajibAdmin())) return;

  // Pengaman: temuan.html harus versi terbaru (memuat filter Jenis pegawai).
  if (!$('selJenis')) {
    const el = $('pesan');
    el.textContent = 'Berkas temuan.html belum versi terbaru (elemen selJenis tidak ditemukan). ' +
      'Timpa pages/temuan.html dengan versi baru, lalu muat ulang dengan Ctrl+F5.';
    el.hidden = false;
    return;
  }

  await migrasiLama();
  state.daftar = await daftarPeriode();
  if (state.daftar.length === 0) { tampilKosong(); return; }

  const params = new URLSearchParams(location.search);
  state.unor = params.get('unor') ?? '';
  state.jenis = ['ASN', 'BLUD'].includes(params.get('pegawai')) ? params.get('pegawai') : '';
  state.q = params.get('q') ?? '';
  state.kode = URUTAN_KODE.includes(params.get('jenis')) ? params.get('jenis') : '';
  $('txtCari').value = state.q;

  const awal = state.daftar.find(p => p.periode === params.get('periode')) ?? state.daftar[0];
  state.periode = awal.periode;
  isiTahunBulan();
  isiJenis();
  pasangPeristiwa();
  await pilihPeriode(awal.periode);
}

init().catch(e => {
  console.error(e);
  const el = $('pesan');
  el.textContent = 'Halaman Temuan gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
  el.hidden = false;
});

// ============================================================
// js/ui/kelengkapanUI.js
// Halaman Kelengkapan data: daftar lengkap pegawai yang datanya tidak lengkap pada satu bulan.
// Pemeriksaan memakai js/core/analisis.js (periksaKelengkapan), sama dengan panel di Dashboard.
// ============================================================

import {
  daftarPeriode, muatPeriode, muatSemuaOverride, muatSemuaKoreksi, namaPeriode,
} from '../core/penyimpanan.js';
import { wajibAdmin, keluar } from '../core/supabase.js';
import { muatPetaJenis } from '../core/jenisPegawai.js';
import { hitungPegawai } from '../core/ringkasPegawai.js';
import { periksaKelengkapan, kelengkapanKeTsv } from '../core/analisis.js';
import { pasangTombolLaporan, unduhKelengkapan } from './laporanExcel.js';

const $ = id => document.getElementById(id);
const angka = n => Number(n).toLocaleString('id-ID');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const BLOK = [
  { k: 'tanpaMaster', lembar: 'Tanpa master', judul: 'Ada di data bulan ini, tetapi tidak ada di Master staff',
    ket: 'Pegawai baru, atau NIP salah ketik. Tambahkan di menu Master staff agar jenisnya (ASN/BLUD) tercatat.' },
  { k: 'tanpaData', lembar: 'Tanpa data bulan ini', judul: 'Ada di Master staff, tetapi tidak ada di data bulan ini',
    ket: 'Mungkin belum masuk file yang diunggah, sedang cuti panjang, atau sudah tidak aktif.' },
  { k: 'bludAdaPraktis', lembar: 'BLUD ada PRAKTIS', judul: 'Berstatus BLUD di master, tetapi punya data PRAKTIS',
    ket: 'PRAKTIS hanya dipakai ASN, jadi status mereka di master kemungkinan perlu diubah ke ASN.' },
  { k: 'asnTanpaPresensi', lembar: 'ASN tanpa PRESENSI', judul: 'ASN tanpa data PRESENSI',
    ket: 'Ada di PRAKTIS tetapi tidak ada di PRESENSI. Periksa file PRESENSI atau NIP-nya.' },
  { k: 'asnTanpaPraktis', lembar: 'ASN tanpa PRAKTIS', judul: 'ASN tanpa data PRAKTIS',
    ket: 'Ada di PRESENSI tetapi tidak ada di PRAKTIS. Periksa file PRAKTIS atau NIP-nya.' },
];
const JUDUL_KARTU = {
  tanpaMaster: 'Tidak ada di master', tanpaData: 'Tidak ada data bulan ini', bludAdaPraktis: 'BLUD punya PRAKTIS',
  asnTanpaPresensi: 'ASN tanpa PRESENSI', asnTanpaPraktis: 'ASN tanpa PRAKTIS',
};

const state = { daftar: [], periode: '', q: '', hasil: null, tanggalTarik: null };
let tokenMuat = 0;
let janjiMaster = null;
const ambilMaster = () => (janjiMaster ??= muatPetaJenis());
const cacheBulan = new Map();

// ------------------------------------------------------------
// Muat
// ------------------------------------------------------------
async function ambilBulan(periode) {
  if (cacheBulan.has(periode)) return cacheBulan.get(periode);
  const [data, overrides, koreksi, master] = await Promise.all([
    muatPeriode(periode), muatSemuaOverride(), muatSemuaKoreksi(), ambilMaster(),
  ]);
  if (!data) return null;
  const pegawai = hitungPegawai(data, overrides, koreksi, master.peta);
  const hasil = { hasil: periksaKelengkapan(pegawai, master.master), tanggalTarik: data.tanggalTarik ?? null };
  cacheBulan.set(periode, hasil);
  return hasil;
}

async function muat() {
  const token = ++tokenMuat;
  $('pesan').hidden = true;
  const r = await ambilBulan(state.periode);
  if (token !== tokenMuat) return;
  if (!r) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(state.periode)} tidak bisa dibaca. Buka halaman Input data untuk memeriksanya.`;
    el.hidden = false; return;
  }
  state.hasil = r.hasil; state.tanggalTarik = r.tanggalTarik;
  render();
}

// ------------------------------------------------------------
// Turunan
// ------------------------------------------------------------
function tersaring(kunci) {
  const q = state.q.trim().toLowerCase();
  const isi = state.hasil[kunci];
  return q ? isi.filter(x => String(x.nama).toLowerCase().includes(q) || String(x.nip).toLowerCase().includes(q)) : isi;
}

// ------------------------------------------------------------
// Tampilan
// ------------------------------------------------------------
function isiPilihan() {
  $('selPeriode').innerHTML = state.daftar.map(p =>
    `<option value="${esc(p.periode)}"${p.periode === state.periode ? ' selected' : ''}>${esc(namaPeriode(p.periode))}</option>`).join('');
}

function renderKartu() {
  const h = state.hasil;
  const kartu = (b) => {
    const n = h[b.k].length;
    return `<a class="kartu ${n ? 'nada-kuning' : 'nada-hijau'}" href="#blok-${b.k}" data-ke="${b.k}" aria-label="${esc(JUDUL_KARTU[b.k])}: ${n}">
      <span class="kartu-judul">${esc(JUDUL_KARTU[b.k])}</span>
      <span class="kartu-nilai">${angka(n)}</span>
      <span class="kartu-ket">${n ? 'perlu diperiksa' : 'tidak ada masalah'}</span>
    </a>`;
  };
  $('kartuRingkas').innerHTML = BLOK.map(kartu).join('');
}

function renderCatatan() {
  const h = state.hasil;
  const c = [];
  if (!h.masterTersedia) c.push('Master staff kosong atau belum terbaca, jadi pemeriksaan terhadap master dilewati. Isi dulu di menu Master staff.');
  if (!h.adaPraktisBulan) c.push('Bulan ini tidak memuat data PRAKTIS, jadi pemeriksaan "ASN tanpa PRAKTIS" dilewati.');
  if (!h.adaPresensiBulan) c.push('Bulan ini tidak memuat data PRESENSI, jadi pemeriksaan "ASN tanpa PRESENSI" dilewati.');
  const el = $('catatan');
  el.innerHTML = c.map(x => `<li>${esc(x)}</li>`).join('');
  el.hidden = c.length === 0;
}

function render() {
  isiPilihan();
  renderKartu();
  renderCatatan();
  const h = state.hasil;
  const terbuka = new Set([...document.querySelectorAll('details.blok-lengkap[open]')].map(d => d.dataset.k));
  const pertama = terbuka.size === 0;
  $('isiLengkap').innerHTML = BLOK.map(b => {
    const semua = h[b.k], isi = tersaring(b.k);
    const adaStatus = semua.some(x => x.status);
    const buka = pertama ? semua.length > 0 && semua.length <= 200 : terbuka.has(b.k);
    const n = state.q.trim() ? `${angka(isi.length)} dari ${angka(semua.length)}` : angka(semua.length);
    const badan = !semua.length
      ? '<p class="blok-kosong">Tidak ada masalah pada pemeriksaan ini.</p>'
      : !isi.length
        ? '<p class="blok-ket">Tidak ada yang cocok dengan pencarian.</p>'
        : `<div class="blok-aksi"><button type="button" class="btn" data-salin="${b.k}">Salin ${angka(isi.length)} baris ke Excel</button></div>
          <div class="blok-tabel"><table>
            <thead><tr><th class="no">No</th><th>NIP</th><th>Nama</th>${adaStatus ? '<th>Status master</th>' : ''}</tr></thead>
            <tbody>${isi.map((x, i) => `<tr><td class="no">${i + 1}</td><td class="nip">${esc(x.nip)}</td><td>${esc(x.nama)}</td>${
              adaStatus ? `<td>${esc(x.status ?? '')}</td>` : ''}</tr>`).join('')}</tbody>
          </table></div>`;
    return `<details class="blok-lengkap" id="blok-${b.k}" data-k="${b.k}"${buka ? ' open' : ''}>
      <summary>${esc(b.judul)} <span class="n ${semua.length ? '' : 'nol'}">${n}</span></summary>
      <div class="blok-isi"><p class="blok-ket">${esc(b.ket)}</p>${badan}</div>
    </details>`;
  }).join('');

  const total = BLOK.reduce((s, b) => s + h[b.k].length, 0);
  const meta = state.daftar.find(p => p.periode === state.periode);
  $('info').textContent =
    `${namaPeriode(state.periode)} · ${angka(h.jumlahPegawai)} pegawai pada data bulan ini · ` +
    (total ? `${angka(total)} perlu diperiksa` : 'semua lengkap') +
    ` · data sampai ${state.tanggalTarik ?? meta?.tanggalTarik ?? '-'}`;
  perbaruiUrl();
}

function perbaruiUrl() {
  const p = new URLSearchParams();
  p.set('periode', state.periode);
  if (state.q.trim()) p.set('q', state.q.trim());
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

async function salinTeks(teks) {
  try { await navigator.clipboard.writeText(teks); return true; } catch (_) { /* coba cara lama */ }
  const area = document.createElement('textarea');
  area.value = teks; area.setAttribute('readonly', '');
  area.style.position = 'fixed'; area.style.opacity = '0';
  document.body.appendChild(area); area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
  area.remove();
  return ok;
}

async function salin(kunci) {
  const isi = tersaring(kunci);
  if (!isi.length) return;
  const ok = await salinTeks(kelengkapanKeTsv(isi));
  const el = ok ? $('berhasil') : $('pesan');
  el.textContent = ok
    ? `Tersalin: ${angka(isi.length)} baris. Tempel di Excel dengan Ctrl+V (format kolom NIP sebagai Teks lebih dulu).`
    : 'Gagal menyalin. Izinkan akses papan klip untuk halaman ini, lalu coba lagi.';
  el.hidden = false;
  if (ok) setTimeout(() => { el.hidden = true; }, 6000);
}

/** Opsi unduhan: seluruh isi bulan itu (tidak ikut pencarian), supaya laporan selalu lengkap. */
function opsiLaporan() {
  const h = state.hasil;
  const catatan = [];
  if (!h.masterTersedia) catatan.push('Master staff kosong atau belum terbaca, jadi pemeriksaan terhadap master dilewati.');
  if (!h.adaPraktisBulan) catatan.push('Bulan ini tidak memuat data PRAKTIS, jadi pemeriksaan "ASN tanpa PRAKTIS" dilewati.');
  if (!h.adaPresensiBulan) catatan.push('Bulan ini tidak memuat data PRESENSI, jadi pemeriksaan "ASN tanpa PRESENSI" dilewati.');
  return {
    periode: state.periode, tanggalTarik: state.tanggalTarik, catatan,
    blok: BLOK.map(b => ({ lembar: b.lembar, judul: b.judul, ket: b.ket, isi: h[b.k] })),
  };
}

// ------------------------------------------------------------
// Peristiwa
// ------------------------------------------------------------
function pasangPeristiwa() {
  $('selPeriode').addEventListener('change', e => { state.periode = e.target.value; muat(); });
  let tunda;
  $('txtCari').addEventListener('input', e => {
    clearTimeout(tunda);
    tunda = setTimeout(() => { state.q = e.target.value; render(); }, 150);
  });
  $('btnReset').addEventListener('click', () => { state.q = ''; $('txtCari').value = ''; render(); });
  $('isiLengkap').addEventListener('click', e => {
    const t = e.target.closest('[data-salin]'); if (t) salin(t.dataset.salin);
  });
  // Kartu membuka dan menggulir ke bagian yang dimaksud
  $('kartuRingkas').addEventListener('click', e => {
    const a = e.target.closest('[data-ke]'); if (!a) return;
    e.preventDefault();
    const d = $('blok-' + a.dataset.ke);
    if (d) { d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  });
  pasangTombolLaporan($('btnLaporan'), opsiLaporan, teks => {
    const el = $('pesan'); el.textContent = teks; el.hidden = !teks;
  }, { unduh: unduhKelengkapan, kosong: () => (state.hasil ? '' : 'Data belum siap.') });
}

// ------------------------------------------------------------
// Awal
// ------------------------------------------------------------
async function init() {
  if (!(await wajibAdmin())) return;
  $('btnKeluar')?.addEventListener('click', keluar);

  const hilang = ['selPeriode', 'txtCari', 'kartuRingkas', 'isiLengkap', 'catatan'].filter(id => !$(id));
  if (hilang.length) {
    const el = $('pesan');
    el.textContent = `Berkas kelengkapan.html belum versi terbaru (elemen ${hilang.join(', ')} tidak ditemukan). Timpa pages/kelengkapan.html, lalu muat ulang dengan Ctrl+F5.`;
    el.hidden = false; return;
  }
  state.daftar = await daftarPeriode();
  if (state.daftar.length === 0) {
    $('kosong').hidden = false;
    for (const id of ['selPeriode', 'txtCari', 'btnReset', 'btnLaporan']) $(id).disabled = true;
    return;
  }
  const par = new URLSearchParams(location.search);
  const semua = state.daftar.map(p => p.periode);
  state.periode = semua.includes(par.get('periode')) ? par.get('periode') : semua[0];
  state.q = par.get('q') ?? '';
  $('txtCari').value = state.q;
  isiPilihan();
  pasangPeristiwa();
  await muat();
}

init().catch(e => {
  console.error(e);
  const el = $('pesan');
  el.textContent = 'Halaman Kelengkapan gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
  el.hidden = false;
});

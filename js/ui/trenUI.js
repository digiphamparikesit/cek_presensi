// ============================================================
// js/ui/trenUI.js
// Peringkat pegawai bermasalah dan perbandingan dengan bulan pembanding.
// Angka dihitung dengan js/core/ringkasPegawai.js (aturan sama dengan Dashboard).
// Jenis pegawai: Master staff bila terdaftar, selain itu awalan NIP.
// ============================================================

import {
  daftarPeriode, muatPeriode, muatSemuaOverride, muatSemuaKoreksi, namaPeriode,
} from '../core/penyimpanan.js';
import { wajibAdmin, keluar } from '../core/supabase.js';
import { muatPetaJenis } from '../core/jenisPegawai.js';
import { hitungPegawai } from '../core/ringkasPegawai.js';
import {
  UKURAN, URUTAN, periodeSebelumnya, bandingkanBulan, ringkasTren, peringkat, trenKeTsv,
} from '../core/tren.js';

const $ = id => document.getElementById(id);
const angka = n => Number(n).toLocaleString('id-ID');
const BATAS = [25, 50, 100, 0];                     // 0 = semua
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const state = {
  daftar: [],            // periode tersimpan, terbaru di atas
  periode: '', banding: '',
  ukuran: 'total', urut: 'terbanyak', jenis: '', tampil: 50, q: '',
  pegawaiA: [], pegawaiB: null,
  metaA: null, metaB: null,
  masterTersedia: true,
};
let tokenMuat = 0;
let janjiMaster = null;
const ambilMaster = () => (janjiMaster ??= muatPetaJenis());
const cacheBulan = new Map();                      // periode -> { pegawai, tanggalTarik } (per kunjungan halaman)

// ------------------------------------------------------------
// Muat dan hitung satu bulan
// ------------------------------------------------------------
async function ambilBulan(periode) {
  if (cacheBulan.has(periode)) return cacheBulan.get(periode);
  const [data, overrides, koreksi, master] = await Promise.all([
    muatPeriode(periode), muatSemuaOverride(), muatSemuaKoreksi(), ambilMaster(),
  ]);
  if (!data) return null;
  state.masterTersedia = master.tersedia;
  const hasil = { pegawai: hitungPegawai(data, overrides, koreksi, master.peta), tanggalTarik: data.tanggalTarik ?? null };
  cacheBulan.set(periode, hasil);
  return hasil;
}

async function muatDua() {
  const token = ++tokenMuat;
  $('pesan').hidden = true;
  const [a, b] = await Promise.all([
    ambilBulan(state.periode),
    state.banding ? ambilBulan(state.banding) : Promise.resolve(null),
  ]);
  if (token !== tokenMuat) return;                  // ada pilihan yang lebih baru
  if (!a) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(state.periode)} tidak bisa dibaca. Buka halaman Input data untuk memeriksanya.`;
    el.hidden = false; return;
  }
  state.pegawaiA = a.pegawai; state.metaA = a;
  // Pembanding yang gagal dibaca tidak menggagalkan halaman: tampil tanpa pembanding.
  state.pegawaiB = b ? b.pegawai : null; state.metaB = b;
  if (state.banding && !b) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(state.banding)} tidak bisa dibaca, jadi tren ditampilkan tanpa pembanding.`;
    el.hidden = false;
  }
  render();
}

// ------------------------------------------------------------
// Turunan
// ------------------------------------------------------------
function akhirBulan(periode) {
  const [y, m] = periode.split('-').map(Number);
  return `${periode}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
}

/** Baris hasil perbandingan setelah disaring jenis dan pencarian (belum diurutkan). */
function barisTersaring() {
  const q = state.q.trim().toLowerCase();
  return bandingkanBulan(state.pegawaiA, state.pegawaiB, state.ukuran).filter(x =>
    (!state.jenis || x.jenis === state.jenis) &&
    (!q || String(x.nama).toLowerCase().includes(q) || String(x.nip).toLowerCase().includes(q)));
}

const fmt = (n, ukuran) => (n == null ? '–'
  : UKURAN[ukuran].satuan === '%' ? `${Number(n).toFixed(2)}%` : angka(n));
const fmtSelisih = (n, ukuran) => {
  if (n == null) return '–';
  const s = UKURAN[ukuran].satuan === '%' ? `${Math.abs(n).toFixed(2)}%` : angka(Math.abs(n));
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : '0';
};
const NAMA_STATUS = { memburuk: 'Memburuk', membaik: 'Membaik', tetap: 'Tetap', baru: 'Baru', tanpa: '', hilang: '' };
const KET_STATUS = { baru: 'Tidak ada di data bulan pembanding' };

// ------------------------------------------------------------
// Tampilan
// ------------------------------------------------------------
function isiPilihan() {
  const opsi = (el, pasangan, terpilih) => {
    el.innerHTML = pasangan.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(terpilih) ? ' selected' : ''}>${esc(t)}</option>`).join('');
  };
  opsi($('selPeriode'), state.daftar.map(p => [p.periode, namaPeriode(p.periode)]), state.periode);
  opsi($('selBanding'), [['', 'Tanpa pembanding'],
    ...state.daftar.filter(p => p.periode !== state.periode).map(p => [p.periode, namaPeriode(p.periode)])], state.banding);
  opsi($('selUkuran'), Object.entries(UKURAN).map(([k, u]) => [k, u.label]), state.ukuran);
  opsi($('selUrut'), Object.entries(URUTAN), state.urut);
  opsi($('selJenis'), [['', 'Semua'], ['ASN', 'ASN'], ['BLUD', 'BLUD (non-ASN)']], state.jenis);
  opsi($('selTampil'), BATAS.map(n => [n, n ? `${n} teratas` : 'Semua']), state.tampil);
}

function renderJudul() {
  const ada = state.pegawaiB != null;
  const u = UKURAN[state.ukuran].label;
  $('barisJudul').innerHTML = [
    ['Peringkat', 'peringkat'], ['Nama', 'kiri'], ['NIP', 'kiri'],
    [namaPeriode(state.periode), 'angka'],
    [ada ? namaPeriode(state.banding) : 'Pembanding', 'angka'],
    ['Selisih', 'angka'], ['Status', 'kiri'],
  ].map(([t, c], i) => `<th scope="col" class="${c}"${i === 3 ? ` title="${esc(u)}"` : ''}>${esc(t)}</th>`).join('');
}

function renderKartu(baris) {
  const r = ringkasTren(baris);
  const u = state.ukuran;
  const ada = state.pegawaiB != null;
  const kartu = (judul, nilai, ket, nada = '') => `
    <div class="kartu ${nada}" role="group" aria-label="${esc(judul)}">
      <span class="kartu-judul">${esc(judul)}</span>
      <span class="kartu-nilai">${nilai}</span>
      <span class="kartu-ket">${ket}</span>
    </div>`;
  const total = ada ? r.totalA - r.totalB : null;
  const nadaTotal = total == null ? '' : total > 0 ? 'nada-merah' : total < 0 ? 'nada-hijau' : '';
  $('kartuRingkas').innerHTML = [
    kartu(`Total ${namaPeriode(state.periode)}`, fmt(r.totalA, u),
      ada ? `${esc(namaPeriode(state.banding))}: ${fmt(r.totalB, u)} (${fmtSelisih(total, u)})` : 'tanpa pembanding', nadaTotal),
    kartu('Pegawai bermasalah', angka(r.orangBermasalahA), `dari ${angka(baris.filter(x => x.a != null).length)} pegawai pada bulan ini`),
    ...(ada ? [
      kartu('Memburuk', angka(r.memburuk), 'orang, nilainya naik', r.memburuk ? 'nada-merah' : ''),
      kartu('Membaik', angka(r.membaik), 'orang, nilainya turun', r.membaik ? 'nada-hijau' : ''),
      kartu('Tetap', angka(r.tetap), 'orang, nilainya sama', 'nada-abu'),
      kartu('Baru', angka(r.baru), 'tidak ada di bulan pembanding', r.baru ? 'nada-ungu' : ''),
      kartu('Tidak ada bulan ini', angka(r.hilang), 'ada di pembanding saja', r.hilang ? 'nada-oranye' : ''),
    ] : []),
  ].join('');
}

function renderCatatan() {
  const sebagian = [];
  for (const [p, meta] of [[state.periode, state.metaA], [state.banding, state.metaB]]) {
    if (!p || !meta?.tanggalTarik) continue;
    if (meta.tanggalTarik < akhirBulan(p)) sebagian.push(`${namaPeriode(p)} (data sampai ${meta.tanggalTarik})`);
  }
  const el = $('catatan');
  if (sebagian.length) {
    el.textContent = `Data belum sebulan penuh: ${sebagian.join(' dan ')}. Bulan yang datanya lebih pendek tampak lebih baik daripada sebenarnya, jadi bandingkan dengan hati-hati.`;
    el.hidden = false;
  } else el.hidden = true;
}

function daftarTampil() {
  const diurut = peringkat(barisTersaring(), state.urut);
  return { semua: diurut, tampil: state.tampil ? diurut.slice(0, state.tampil) : diurut };
}

function render() {
  isiPilihan();
  renderJudul();
  renderCatatan();
  const baris = barisTersaring();
  renderKartu(baris);
  const { semua, tampil } = daftarTampil();
  const periode = encodeURIComponent(state.periode);
  const u = state.ukuran;
  const kolom = 7;

  if (tampil.length === 0) {
    const alasan = state.urut !== 'terbanyak' && !state.pegawaiB
      ? 'Pilih bulan pembanding untuk melihat siapa yang memburuk atau membaik.'
      : 'Tidak ada pegawai yang cocok dengan pilihan ini.';
    $('tbody').innerHTML = `<tr><td colspan="${kolom}" class="tak-ada">${esc(alasan)}</td></tr>`;
  } else {
    $('tbody').innerHTML = tampil.map((x, i) => {
      const href = `perbandingan.html?periode=${periode}&nip=${encodeURIComponent(x.nip)}`;
      const lencana = x.jenis === 'BLUD' ? ' <span class="lencana" title="BLUD (non-ASN)">BLUD</span>' : '';
      const kelas = x.selisih > 0 ? 'sel-naik' : x.selisih < 0 ? 'sel-turun' : 'sel-nol';
      const status = NAMA_STATUS[x.status]
        ? `<span class="status ${x.status}" title="${esc(KET_STATUS[x.status] ?? '')}">${NAMA_STATUS[x.status]}</span>` : '';
      return `<tr data-href="${esc(href)}">
        <td class="peringkat">${i + 1}</td>
        <td class="nama"><a href="${esc(href)}">${esc(x.nama)}</a>${lencana}</td>
        <td class="nip">${esc(x.nip)}</td>
        <td class="angka">${fmt(x.a, u)}</td>
        <td class="angka">${fmt(x.b, u)}</td>
        <td class="angka ${kelas}">${fmtSelisih(x.selisih, u)}</td>
        <td>${status}</td>
      </tr>`;
    }).join('');
  }

  const meta = state.daftar.find(p => p.periode === state.periode);
  $('info').textContent =
    `${UKURAN[u].label} · ${URUTAN[state.urut]} · menampilkan ${angka(tampil.length)} dari ${angka(semua.length)} pegawai · ` +
    `${namaPeriode(state.periode)}${state.pegawaiB ? ` dibandingkan ${namaPeriode(state.banding)}` : ''} · ` +
    `data sampai ${state.metaA?.tanggalTarik ?? meta?.tanggalTarik ?? '-'}` +
    (state.masterTersedia ? '' : ' · Master staff kosong atau tidak terbaca: jenis pegawai memakai awalan NIP');
  perbaruiUrl();
}

function perbaruiUrl() {
  const p = new URLSearchParams();
  p.set('periode', state.periode);
  if (state.banding) p.set('banding', state.banding);
  if (state.ukuran !== 'total') p.set('ukuran', state.ukuran);
  if (state.urut !== 'terbanyak') p.set('urut', state.urut);
  if (state.jenis) p.set('jenis', state.jenis);
  if (state.tampil !== 50) p.set('tampil', String(state.tampil));
  if (state.q) p.set('q', state.q);
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

async function salin() {
  const { semua } = daftarTampil();
  if (!semua.length) return;
  const teks = trenKeTsv(semua, { labelA: namaPeriode(state.periode), labelB: state.banding ? namaPeriode(state.banding) : 'Pembanding' });
  const el = $('berhasil');
  try {
    await navigator.clipboard.writeText(teks);
    el.textContent = `${angka(semua.length)} baris disalin. Tempel di Excel; format kolom NIP sebagai Teks lebih dulu.`;
  } catch {
    el.textContent = 'Browser menolak menyalin otomatis. Izinkan akses papan klip untuk halaman ini, lalu coba lagi.';
  }
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 5000);
}

// ------------------------------------------------------------
// Peristiwa
// ------------------------------------------------------------
function pasangPeristiwa() {
  $('selPeriode').addEventListener('change', e => {
    state.periode = e.target.value;
    // Pembanding mengikuti bulan baru, kecuali pilihan sebelumnya masih masuk akal dan bukan bulan yang sama.
    state.banding = periodeSebelumnya(state.daftar.map(p => p.periode), state.periode) ?? '';
    isiPilihan(); muatDua();
  });
  $('selBanding').addEventListener('change', e => { state.banding = e.target.value; muatDua(); });
  for (const [id, kunci] of [['selUkuran', 'ukuran'], ['selUrut', 'urut'], ['selJenis', 'jenis']]) {
    $(id).addEventListener('change', e => { state[kunci] = e.target.value; render(); });
  }
  $('selTampil').addEventListener('change', e => { state.tampil = Number(e.target.value); render(); });
  let tunda;
  $('txtCari').addEventListener('input', e => {
    clearTimeout(tunda);
    tunda = setTimeout(() => { state.q = e.target.value; render(); }, 150);
  });
  $('btnReset').addEventListener('click', () => {
    Object.assign(state, { ukuran: 'total', urut: 'terbanyak', jenis: '', tampil: 50, q: '' });
    $('txtCari').value = '';
    render();
  });
  $('btnSalin').addEventListener('click', salin);
  $('tbody').addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.href = tr.dataset.href;
  });
}

// ------------------------------------------------------------
// Awal
// ------------------------------------------------------------
async function init() {
  if (!(await wajibAdmin())) return;
  $('btnKeluar')?.addEventListener('click', keluar);

  const hilang = ['selPeriode', 'selBanding', 'selUkuran', 'selUrut', 'selJenis', 'selTampil', 'kartuRingkas', 'tbody']
    .filter(id => !$(id));
  if (hilang.length) {
    const el = $('pesan');
    el.textContent = `Berkas tren.html belum versi terbaru (elemen ${hilang.join(', ')} tidak ditemukan). Timpa pages/tren.html, lalu muat ulang dengan Ctrl+F5.`;
    el.hidden = false; return;
  }

  state.daftar = await daftarPeriode();
  if (state.daftar.length === 0) {
    $('kosong').hidden = false; $('tabelWrap').hidden = true; $('catatanSalin').hidden = true;
    return;
  }
  const semua = state.daftar.map(p => p.periode);
  const par = new URLSearchParams(location.search);
  state.periode = semua.includes(par.get('periode')) ? par.get('periode') : semua[0];
  state.banding = par.has('banding')
    ? (semua.includes(par.get('banding')) && par.get('banding') !== state.periode ? par.get('banding') : '')
    : (periodeSebelumnya(semua, state.periode) ?? '');
  if (UKURAN[par.get('ukuran')]) state.ukuran = par.get('ukuran');
  if (URUTAN[par.get('urut')]) state.urut = par.get('urut');
  if (['ASN', 'BLUD'].includes(par.get('jenis'))) state.jenis = par.get('jenis');
  if (BATAS.includes(Number(par.get('tampil'))) && par.has('tampil')) state.tampil = Number(par.get('tampil'));
  state.q = par.get('q') ?? '';
  $('txtCari').value = state.q;

  isiPilihan();
  pasangPeristiwa();
  await muatDua();
}

init().catch(e => {
  console.error(e);
  const el = $('pesan');
  el.textContent = 'Halaman Tren gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
  el.hidden = false;
});

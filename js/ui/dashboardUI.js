// ============================================================
// js/ui/dashboardUI.js   (Modul 10c)
// Dashboard: ringkasan semua pegawai per bulan.
// Filter: tahun, bulan, UNOR, cari nama/NIP. Angka dihitung dengan
// js/core/hitung.js (sama persis dengan halaman Perbandingan).
// ============================================================

import {
  daftarPeriode,
  muatPeriode,
  muatSemuaOverride,
  muatSemuaKoreksi,
  dampakHapusPegawai,
  hapusPegawaiDariPeriode,
  migrasiLama,
  namaPeriode,
} from '../core/penyimpanan.js';
import { prosesBaris, ringkasBaris } from '../core/hitung.js';
import { bangunPetaShift } from '../core/jadwal.js';
import { wajibAdmin, keluar } from '../core/supabase.js';

const $ = id => document.getElementById(id);

// ------------------------------------------------------------
// Kolom tabel (satu definisi untuk judul, isi, urutan, dan total)
// gaya = warna angka bila tidak nol
// ------------------------------------------------------------
const KOLOM = [
  { k: 'no',       label: 'No',             tipe: 'no',    urut: false, cls: 'no' },
  { k: 'nama',     label: 'Nama',           tipe: 'teks',  cls: 'nama' },
  { k: 'nip',      label: 'NIP',            tipe: 'teks',  cls: 'nip' },
  { k: 'unor',     label: 'UNOR',           tipe: 'teks',  cls: 'unor' },
  { k: 'hadir',    label: 'Hari Hadir',     tipe: 'angka', gaya: 'hijau' },
  { k: 'HN',       label: 'HN',             tipe: 'angka', gaya: 'hijau' },
  { k: 'TL1',      label: 'TL1',            tipe: 'angka', gaya: 'kuning' },
  { k: 'TL2',      label: 'TL2',            tipe: 'angka', gaya: 'oranye' },
  { k: 'TL3',      label: 'TL3',            tipe: 'angka', gaya: 'oranye' },
  { k: 'TL4',      label: 'TL4',            tipe: 'angka', gaya: 'merah' },
  { k: 'PSW1',     label: 'PSW1',           tipe: 'angka', gaya: 'kuning' },
  { k: 'PSW2',     label: 'PSW2',           tipe: 'angka', gaya: 'oranye' },
  { k: 'PSW3',     label: 'PSW3',           tipe: 'angka', gaya: 'oranye' },
  { k: 'PSW4',     label: 'PSW4',           tipe: 'angka', gaya: 'merah' },
  { k: 'TMK',      label: 'TMK',            tipe: 'angka', gaya: 'merah' },
  { k: 'LIBUR',    label: 'LIBUR',          tipe: 'angka', gaya: 'abu' },
  { k: 'noRecord', label: 'No Record',      tipe: 'angka', gaya: 'ungu' },
  { k: 'potongan', label: 'Total Potongan', tipe: 'persen', gaya: 'merah' },
  { k: 'konflik',  label: 'Baris Konflik',  tipe: 'angka', gaya: 'oranye' },
  { k: 'jadwalBerbeda',  label: 'Jadwal Berbeda',  tipe: 'angka', gaya: 'oranye' },
  { k: 'scanMenyimpang', label: 'Scan Menyimpang', tipe: 'angka', gaya: 'oranye' },
  { k: 'dikoreksi',      label: 'Dikoreksi',       tipe: 'angka', gaya: 'teal' },
  { k: 'aksi',           label: 'Aksi',            tipe: 'aksi',  urut: false, cls: 'kol-hapus' },
];

const state = {
  daftar: [],          // bulan tersimpan, terbaru di atas
  periode: null,       // 'YYYY-MM' yang sedang ditampilkan
  tanggalTarik: null,
  pegawai: [],         // ringkasan per pegawai pada bulan itu
  unor: '',
  q: '',
  perluDicek: false,   // hanya pegawai dengan jadwal berbeda / scan menyimpang
  modeHapus: false,    // menampilkan tombol Hapus di setiap baris
  urut: { k: 'nama', arah: 1 },
};
let tokenMuat = 0;     // mencegah hasil muat lama menimpa yang baru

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
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// ------------------------------------------------------------
// Hitung ringkasan per pegawai untuk satu bulan
// ------------------------------------------------------------
function hitungPegawai(data, overrides, koreksi = {}) {
  const sekarang = new Date();
  const petaShift = bangunPetaShift(data.rows);
  const peta = new Map();
  for (const row of data.rows) {
    if (!peta.has(row.nip)) {
      peta.set(row.nip, { nip: row.nip, nama: row.nama ?? '-', unor: row.praktis?.unor || '-', rows: [] });
    }
    peta.get(row.nip).rows.push(row);
  }
  return [...peta.values()].map(p => {
    const ov = overrides[p.nip] ?? {};
    const hasil = p.rows.map(r => prosesBaris(r, ov, sekarang, { petaShift, koreksi: koreksi[p.nip] ?? {} }));
    return { nip: p.nip, nama: p.nama, unor: p.unor, ...ringkasBaris(hasil) };
  });
}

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
  const unor = [...new Set(state.pegawai.map(p => p.unor))].sort((a, b) => a.localeCompare(b, 'id'));
  if (state.unor && !unor.includes(state.unor)) state.unor = '';
  $('selUnor').innerHTML = '<option value="">Semua UNOR</option>' + unor.map(u =>
    `<option value="${esc(u)}" ${u === state.unor ? 'selected' : ''}>${esc(u)}</option>`).join('');
}

// ------------------------------------------------------------
// Daftar yang tampil (filter + cari + urut)
// ------------------------------------------------------------
function terlihat() {
  const q = state.q.trim().toLowerCase();
  const daftar = state.pegawai.filter(p =>
    (!state.unor || p.unor === state.unor) &&
    (!state.perluDicek || p.jadwalBerbeda + p.scanMenyimpang > 0) &&
    (!q || p.nama.toLowerCase().includes(q) || p.nip.includes(q)));

  const { k, arah } = state.urut;
  const kol = KOLOM.find(c => c.k === k);
  daftar.sort((a, b) => {
    const d = kol.tipe === 'teks'
      ? String(a[k]).localeCompare(String(b[k]), 'id')
      : a[k] - b[k];
    return d * arah || a.nama.localeCompare(b.nama, 'id');
  });
  return daftar;
}

// ------------------------------------------------------------
// Tampilan
// ------------------------------------------------------------
function renderJudul() {
  $('barisJudul').innerHTML = KOLOM.map(c => {
    if (c.urut === false) return `<th scope="col" class="${c.cls}">${esc(c.label)}</th>`;
    const aktif = state.urut.k === c.k;
    const aria = aktif ? (state.urut.arah === 1 ? 'ascending' : 'descending') : 'none';
    const kelas = [c.cls ?? 'angka', aktif ? 'urut-aktif' : ''].filter(Boolean).join(' ');
    return `<th scope="col" class="${kelas}" aria-sort="${aria}">
      <button type="button" class="urut" data-urut="${c.k}">${esc(c.label)}<span class="panah" aria-hidden="true"></span></button>
    </th>`;
  }).join('');
}

function selAngka(c, p) {
  const v = p[c.k];
  const nol = !(v > 0);
  const teks = c.tipe === 'persen' ? (nol ? '0' : v.toFixed(2) + '%') : angka(v);
  return `<td class="angka ${nol ? 'nol' : 'nz g-' + c.gaya}">${teks}</td>`;
}

function renderIsi() {
  const daftar = terlihat();
  const periode = encodeURIComponent(state.periode);

  if (daftar.length === 0) {
    $('tbody').innerHTML = `<tr><td colspan="${KOLOM.length}" class="tak-ada">
      Tidak ada pegawai yang cocok dengan filter.</td></tr>`;
    $('tfoot').innerHTML = '';
  } else {
    $('tbody').innerHTML = daftar.map((p, i) => {
      const href = `perbandingan.html?periode=${periode}&nip=${encodeURIComponent(p.nip)}`;
      return `<tr data-href="${esc(href)}">
        <td class="no">${i + 1}</td>
        <td class="nama"><a href="${esc(href)}">${esc(p.nama)}</a></td>
        <td class="nip">${esc(p.nip)}</td>
        <td class="unor">${esc(p.unor)}</td>
        ${KOLOM.filter(c => c.tipe === 'angka' || c.tipe === 'persen').map(c => selAngka(c, p)).join('')}
        <td class="kol-hapus"><button type="button" class="btn-hapus" data-hapus="${esc(p.nip)}"
            aria-label="Hapus ${esc(p.nama)} dari ${esc(namaPeriode(state.periode))}">Hapus</button></td>
      </tr>`;
    }).join('');

    // Baris jumlah untuk pegawai yang sedang tampil (mengikuti urutan kolom tabel)
    const jumlah = k => daftar.reduce((s, p) => s + p[k], 0);
    const sel = c => c.tipe === 'persen'
      ? `<td class="angka rata" title="Rata-rata potongan per pegawai">rata-rata ${(jumlah(c.k) / daftar.length).toFixed(2)}%</td>`
      : `<td class="angka">${angka(jumlah(c.k))}</td>`;
    $('tfoot').innerHTML = `<tr>
      <td colspan="4" class="jumlah-label">Jumlah ${angka(daftar.length)} pegawai</td>
      ${KOLOM.filter(c => c.tipe === 'angka' || c.tipe === 'persen').map(sel).join('')}
      <td class="kol-hapus"></td>
    </tr>`;
  }

  const meta = state.daftar.find(p => p.periode === state.periode);
  $('info').textContent =
    `Menampilkan ${angka(daftar.length)} dari ${angka(state.pegawai.length)} pegawai · ` +
    `${namaPeriode(state.periode)} · data sampai ${state.tanggalTarik ?? meta?.tanggalTarik ?? '-'}`;
}

function perbaruiUrl() {
  const url = new URL(location.href);
  const set = (k, v) => { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); };
  set('periode', state.periode);
  set('unor', state.unor);
  set('cek', state.perluDicek ? '1' : '');
  set('q', state.q.trim());
  history.replaceState({}, '', url);
}

// ------------------------------------------------------------
// Muat satu bulan
// ------------------------------------------------------------
async function pilihPeriode(periode) {
  const token = ++tokenMuat;
  const [data, overrides, koreksi] = await Promise.all([muatPeriode(periode), muatSemuaOverride(), muatSemuaKoreksi()]);
  if (token !== tokenMuat) return;               // sudah ada pilihan yang lebih baru

  if (!data) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(periode)} tidak bisa dibaca. Buka halaman Input data untuk memeriksanya.`;
    el.hidden = false;
    isiTahunBulan();                              // kembalikan pilihan ke bulan yang tampil
    return;
  }
  $('pesan').hidden = true;
  $('berhasil').hidden = true;

  state.periode = periode;
  state.tanggalTarik = data.tanggalTarik ?? null;
  state.pegawai = hitungPegawai(data, overrides, koreksi);
  isiTahunBulan();
  isiUnor();
  renderIsi();
  perbaruiUrl();
}

// ------------------------------------------------------------
// Hapus pegawai dari bulan yang sedang dibuka
// (data bulan itu + override + koreksi pegawai itu pada bulan itu)
// ------------------------------------------------------------
async function hapusPegawai(nip) {
  if (!state.modeHapus) return;
  const periode = state.periode;
  const d = await dampakHapusPegawai(periode, nip);
  if (d.hari === 0) return;
  const bulan = namaPeriode(periode);

  const ya = confirm([
    `Hapus ${d.nama} dari ${bulan}?`,
    '',
    `• ${angka(d.hari)} hari data PRAKTIS dan PRESENSI`,
    `• ${angka(d.override)} override manual`,
    `• ${angka(d.koreksi)} koreksi jam`,
    '',
    'Data pegawai lain dan bulan lain tidak berubah.',
    'File Excel Anda tidak terpengaruh; menempel ulang bulan ini mengembalikan pegawai tersebut.',
  ].join('\n'));
  if (!ya) return;

  let hasil;
  try {
    hasil = await hapusPegawaiDariPeriode(periode, nip);
  } catch (e) {
    const el = $('pesan');
    el.textContent = 'Gagal menghapus: ' + (e.message || 'terjadi kesalahan.');
    el.hidden = false;
    return;
  }

  state.daftar = await daftarPeriode();
  const catatan = `${d.nama} dihapus dari ${bulan}: ${angka(hasil.hari)} hari data, ` +
    `${angka(hasil.override)} override, ${angka(hasil.koreksi)} koreksi jam.` +
    (hasil.periodeHabis ? ` ${bulan} kini kosong dan ikut dihapus.` : '');

  if (state.daftar.length === 0) { tampilKosong(); return; }
  const tujuan = state.daftar.some(p => p.periode === periode) ? periode : state.daftar[0].periode;
  state.periode = tujuan;
  await pilihPeriode(tujuan);
  const el = $('berhasil');
  el.textContent = catatan;
  el.hidden = false;
}

// ------------------------------------------------------------
// Peristiwa
// ------------------------------------------------------------
function pasangPeristiwa() {
  $('selTahun').addEventListener('change', e => {
    const bulanDiTahun = state.daftar.filter(p => tahunDari(p.periode) === e.target.value);
    if (bulanDiTahun.length) pilihPeriode(bulanDiTahun[0].periode);     // bulan terbaru di tahun itu
  });
  $('selBulan').addEventListener('change', e => pilihPeriode(e.target.value));
  $('selUnor').addEventListener('change', e => {
    state.unor = e.target.value;
    renderIsi();
    perbaruiUrl();
  });
  $('txtCari').addEventListener('input', e => {
    state.q = e.target.value;
    renderIsi();
    perbaruiUrl();
  });
  $('chkCek').addEventListener('change', e => {
    state.perluDicek = e.target.checked;
    renderIsi();
    perbaruiUrl();
  });
  $('btnModeHapus').addEventListener('click', e => {
    state.modeHapus = !state.modeHapus;
    document.querySelector('table.dash').classList.toggle('mode-hapus', state.modeHapus);
    e.currentTarget.classList.toggle('on', state.modeHapus);
    e.currentTarget.setAttribute('aria-pressed', String(state.modeHapus));
    e.currentTarget.textContent = state.modeHapus ? 'Mode Hapus: ON' : 'Mode Hapus: OFF';
  });
  $('btnReset').addEventListener('click', () => {
    state.unor = '';
    state.q = '';
    state.perluDicek = false;
    $('chkCek').checked = false;
    state.urut = { k: 'nama', arah: 1 };
    $('txtCari').value = '';
    $('selUnor').value = '';
    renderJudul();
    renderIsi();
    perbaruiUrl();
  });

  // Urutkan: klik judul kolom. Teks naik dulu, angka turun dulu (terbesar di atas).
  $('barisJudul').addEventListener('click', e => {
    const tombol = e.target.closest('[data-urut]');
    if (!tombol) return;
    const k = tombol.dataset.urut;
    if (state.urut.k === k) {
      state.urut.arah *= -1;
    } else {
      const kol = KOLOM.find(c => c.k === k);
      state.urut = { k, arah: kol.tipe === 'teks' ? 1 : -1 };
    }
    renderJudul();
    renderIsi();
  });

  // Klik di mana saja pada baris membuka perbandingan (tautan nama tetap bisa dipakai keyboard)
  $('tbody').addEventListener('click', e => {
    const hapus = e.target.closest('[data-hapus]');
    if (hapus) { hapusPegawai(hapus.dataset.hapus); return; }
    if (e.target.closest('a, button')) return;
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
  $('info').textContent = '';
  for (const id of ['selTahun', 'selBulan', 'selUnor', 'txtCari', 'chkCek', 'btnReset', 'btnModeHapus']) $(id).disabled = true;
}

async function init() {
  // Penjaga login: harus paling awal. Bila bukan admin, pindah ke login.html.
  if (!(await wajibAdmin())) return;
  $('btnKeluar')?.addEventListener('click', keluar);

  renderJudul();
  await migrasiLama();
  state.daftar = await daftarPeriode();
  if (state.daftar.length === 0) { tampilKosong(); return; }

  const params = new URLSearchParams(location.search);
  state.unor = params.get('unor') ?? '';
  state.q = params.get('q') ?? '';
  state.perluDicek = params.get('cek') === '1';
  $('txtCari').value = state.q;
  $('chkCek').checked = state.perluDicek;

  const awal = state.daftar.find(p => p.periode === params.get('periode')) ?? state.daftar[0];
  state.periode = awal.periode;
  isiTahunBulan();
  pasangPeristiwa();
  await pilihPeriode(awal.periode);
}

init().catch(e => {
  console.error(e);
  const el = $('pesan');
  el.textContent = 'Dashboard gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
  el.hidden = false;
});

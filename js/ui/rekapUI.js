// ============================================================
// js/ui/rekapUI.js
// Rekap masalah kehadiran per UNOR atau per jenis pegawai, dengan pembanding bulan lain.
// Angka dihitung dengan js/core/ringkasPegawai.js (aturan sama dengan Dashboard dan Tren).
// ============================================================

import {
  daftarPeriode, muatPeriode, muatSemuaOverride, muatSemuaKoreksi, namaPeriode,
} from '../core/penyimpanan.js';
import { wajibAdmin, keluar } from '../core/supabase.js';
import { muatPetaJenis } from '../core/jenisPegawai.js';
import { hitungPegawai } from '../core/ringkasPegawai.js';
import { periodeSebelumnya } from '../core/tren.js';
import {
  DASAR, rekapKelompok, totalRekap, gabungPembanding, urutkanRekap, rekapKeTsv,
} from '../core/rekap.js';

const $ = id => document.getElementById(id);
const angka = n => Number(n).toLocaleString('id-ID');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const desimal = n => Number(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const state = {
  daftar: [], periode: '', banding: '', dasar: 'unor', jenis: '',
  urut: { k: 'total', arah: -1 },
  pegawaiA: [], pegawaiB: null, metaA: null, metaB: null, masterTersedia: true,
};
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
  state.masterTersedia = master.tersedia;
  const hasil = { pegawai: hitungPegawai(data, overrides, koreksi, master.peta), tanggalTarik: data.tanggalTarik ?? null };
  cacheBulan.set(periode, hasil);
  return hasil;
}

async function muatDua() {
  const token = ++tokenMuat;
  $('pesan').hidden = true;
  const [a, b] = await Promise.all([
    ambilBulan(state.periode), state.banding ? ambilBulan(state.banding) : Promise.resolve(null),
  ]);
  if (token !== tokenMuat) return;
  if (!a) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(state.periode)} tidak bisa dibaca. Buka halaman Input data untuk memeriksanya.`;
    el.hidden = false; return;
  }
  state.pegawaiA = a.pegawai; state.metaA = a; state.pegawaiB = b ? b.pegawai : null; state.metaB = b;
  if (state.banding && !b) {
    const el = $('pesan');
    el.textContent = `Data ${namaPeriode(state.banding)} tidak bisa dibaca, jadi rekap ditampilkan tanpa pembanding.`;
    el.hidden = false;
  }
  render();
}

// ------------------------------------------------------------
// Turunan
// ------------------------------------------------------------
const akhirBulan = periode => {
  const [y, m] = periode.split('-').map(Number);
  return `${periode}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};
const saring = daftar => (state.jenis ? daftar.filter(p => p.jenis === state.jenis) : daftar);

function hitung() {
  const a = rekapKelompok(saring(state.pegawaiA), state.dasar);
  const adaB = state.pegawaiB != null;
  const b = adaB ? rekapKelompok(saring(state.pegawaiB), state.dasar) : null;
  const gabung = gabungPembanding(a, b);
  const baris = urutkanRekap(gabung, state.urut.k, state.urut.arah);
  const total = totalRekap(a);
  const totalB = adaB ? totalRekap(b) : null;
  return { baris, total, totalB, adaB };
}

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
  opsi($('selDasar'), Object.entries(DASAR).map(([k, d]) => [k, d.label]), state.dasar);
  opsi($('selJenis'), [['', 'Semua'], ['ASN', 'ASN'], ['BLUD', 'BLUD (non-ASN)']], state.jenis);
}

function kolomTabel(adaB) {
  const k = [
    { k: 'label', t: DASAR[state.dasar].label, c: 'kiri' },
    { k: 'pegawai', t: 'Pegawai', c: 'angka' },
    { k: 'bermasalah', t: 'Bermasalah', c: 'angka', ket: 'Pegawai yang punya minimal satu hari terlambat, pulang cepat, TMK, atau No Record' },
    { k: 'persen', t: '% bermasalah', c: 'angka' },
    { k: 'terlambat', t: 'Terlambat', c: 'angka', ket: 'Jumlah hari (TL1 sampai TL4)' },
    { k: 'pulang', t: 'Pulang cepat', c: 'angka', ket: 'Jumlah hari (PSW1 sampai PSW4)' },
    { k: 'tmk', t: 'TMK', c: 'angka', ket: 'Tanpa keterangan, jumlah hari' },
    { k: 'noRecord', t: 'No Record', c: 'angka', ket: 'Jumlah hari' },
    { k: 'total', t: 'Total masalah', c: 'angka', ket: 'Terlambat + pulang cepat + TMK + No Record, dalam hari' },
    { k: 'rata', t: 'Rata-rata / pegawai', c: 'angka', ket: 'Total masalah dibagi jumlah pegawai' },
    { k: 'potongan', t: 'Rata-rata potongan', c: 'angka', ket: 'Rata-rata total potongan per pegawai' },
  ];
  if (adaB) k.push({ k: 'rataB', t: `Rata-rata ${namaPeriode(state.banding)}`, c: 'angka' }, { k: 'selisihRata', t: 'Selisih rata-rata', c: 'angka' });
  return k;
}

function renderJudul(kol) {
  $('barisJudul').innerHTML = kol.map(c => {
    const aktif = state.urut.k === c.k;
    const panah = aktif ? (state.urut.arah === 1 ? '▲' : '▼') : '';
    return `<th scope="col" class="urut-kolom ${c.c}" tabindex="0" data-k="${c.k}"
      aria-sort="${aktif ? (state.urut.arah === 1 ? 'ascending' : 'descending') : 'none'}"
      ${c.ket ? `title="${esc(c.ket)}"` : ''}>${esc(c.t)} <span class="panah">${panah}</span></th>`;
  }).join('');
}

const sel = (v, tambah = '') => `<td class="angka ${v === 0 ? 'nol' : ''} ${tambah}">${angka(v)}</td>`;

function renderKartu({ baris, total, totalB, adaB }) {
  const kartu = (judul, nilai, ket, nada = '') => `
    <div class="kartu ${nada}" role="group" aria-label="${esc(judul)}">
      <span class="kartu-judul">${esc(judul)}</span>
      <span class="kartu-nilai">${nilai}</span>
      <span class="kartu-ket">${ket}</span>
    </div>`;
  const terbanyak = [...baris].sort((x, y) => y.total - x.total || x.label.localeCompare(y.label, 'id'))[0];
  const selisih = adaB ? Math.round((total.total - totalB.total) * 100) / 100 : null;
  const nadaSel = selisih == null ? '' : selisih > 0 ? 'nada-merah' : selisih < 0 ? 'nada-hijau' : '';
  $('kartuRingkas').innerHTML = [
    kartu(DASAR[state.dasar].label, angka(total.kelompok), `${angka(total.pegawai)} pegawai`),
    kartu('Bermasalah', angka(total.bermasalah), `${desimal(total.persen)}% dari pegawai`, total.bermasalah ? 'nada-merah' : ''),
    kartu('Total masalah (hari)', angka(total.total),
      adaB ? `${esc(namaPeriode(state.banding))}: ${angka(totalB.total)} (${selisih > 0 ? '+' : selisih < 0 ? '−' : ''}${angka(Math.abs(selisih))})` : `rata-rata ${desimal(total.rata)} per pegawai`, nadaSel),
    kartu('Paling banyak masalah', terbanyak && terbanyak.total > 0 ? esc(terbanyak.label) : '–',
      terbanyak && terbanyak.total > 0 ? `${angka(terbanyak.total)} hari dari ${angka(terbanyak.pegawai)} pegawai` : 'belum ada masalah', terbanyak && terbanyak.total > 0 ? 'nada-oranye' : ''),
  ].join('');
  // nama kelompok bisa panjang: kecilkan nilai kartu keempat
  $('kartuRingkas').lastElementChild.querySelector('.kartu-nilai').style.fontSize = '15px';
}

function render() {
  isiPilihan();
  const h = hitung();
  const kol = kolomTabel(h.adaB);
  if (!kol.some(c => c.k === state.urut.k)) state.urut = { k: 'total', arah: -1 };
  renderJudul(kol);
  renderKartu(h);
  renderCatatan();

  const periode = encodeURIComponent(state.periode);
  if (h.baris.length === 0) {
    $('tbody').innerHTML = `<tr><td colspan="${kol.length}" class="tak-ada">Tidak ada pegawai yang cocok dengan pilihan ini.</td></tr>`;
    $('tfoot').innerHTML = '';
  } else {
    $('tbody').innerHTML = urutkanRekap(h.baris, state.urut.k, state.urut.arah).map(g => {
      const p = new URLSearchParams({ periode: state.periode });
      p.set(state.dasar === 'unor' ? 'unor' : 'jenis', g.kunci);
      if (state.dasar === 'unor' && state.jenis) p.set('jenis', state.jenis);
      const href = `dashboard.html?${p}`;
      const kelasP = g.persen >= 75 ? 'persen-tinggi' : g.persen >= 40 ? 'persen-sedang' : '';
      let tambahan = '';
      if (h.adaB) {
        const s = g.selisihRata;
        tambahan = `<td class="angka">${g.rataB == null ? '–' : desimal(g.rataB)}</td>
          <td class="angka ${s == null ? '' : s > 0 ? 'sel-naik' : s < 0 ? 'sel-turun' : 'sel-nol'}">${s == null ? 'baru' : s > 0 ? '+' + desimal(s) : s < 0 ? '−' + desimal(-s) : '0,00'}</td>`;
      }
      return `<tr data-href="${esc(href)}">
        <td class="kelompok"><a href="${esc(href)}">${esc(g.label)}</a></td>
        ${sel(g.pegawai)}${sel(g.bermasalah)}<td class="angka ${kelasP}">${desimal(g.persen)}%</td>
        ${sel(g.terlambat)}${sel(g.pulang)}${sel(g.tmk)}${sel(g.noRecord)}${sel(g.total)}
        <td class="angka">${desimal(g.rata)}</td><td class="angka">${desimal(g.potongan)}%</td>${tambahan}
      </tr>`;
    }).join('');
    const t = h.total;
    $('tfoot').innerHTML = `<tr>
      <td class="jumlah-label">Jumlah ${angka(t.kelompok)} kelompok</td>
      ${sel(t.pegawai)}${sel(t.bermasalah)}<td class="angka">${desimal(t.persen)}%</td>
      ${sel(t.terlambat)}${sel(t.pulang)}${sel(t.tmk)}${sel(t.noRecord)}${sel(t.total)}
      <td class="angka">${desimal(t.rata)}</td><td class="angka">${desimal(t.potongan)}%</td>
      ${h.adaB ? `<td class="angka">${desimal(h.totalB.rata)}</td><td class="angka"></td>` : ''}
    </tr>`;
  }

  const meta = state.daftar.find(p => p.periode === state.periode);
  $('info').textContent =
    `${namaPeriode(state.periode)}${h.adaB ? ` dibandingkan ${namaPeriode(state.banding)}` : ''} · dikelompokkan menurut ${DASAR[state.dasar].label} · ` +
    `${angka(h.total.kelompok)} kelompok, ${angka(h.total.pegawai)} pegawai · data sampai ${state.metaA?.tanggalTarik ?? meta?.tanggalTarik ?? '-'}` +
    (state.masterTersedia ? '' : ' · Master staff kosong atau tidak terbaca: jenis pegawai memakai awalan NIP');
  perbaruiUrl();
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

function perbaruiUrl() {
  const p = new URLSearchParams();
  p.set('periode', state.periode);
  if (state.banding) p.set('banding', state.banding);
  if (state.dasar !== 'unor') p.set('dasar', state.dasar);
  if (state.jenis) p.set('jenis', state.jenis);
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

async function salin() {
  const h = hitung();
  if (!h.baris.length) return;
  const teks = rekapKeTsv(urutkanRekap(h.baris, state.urut.k, state.urut.arah), h.total, {
    adaPembanding: h.adaB, labelA: namaPeriode(state.periode), labelB: state.banding ? namaPeriode(state.banding) : '', dasar: state.dasar,
  });
  const el = $('berhasil');
  try {
    await navigator.clipboard.writeText(teks);
    el.textContent = `${angka(h.baris.length)} kelompok disalin. Tempel di Excel.`;
  } catch {
    el.textContent = 'Browser menolak menyalin otomatis. Izinkan akses papan klip untuk halaman ini, lalu coba lagi.';
  }
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 5000);
}

// ------------------------------------------------------------
// Peristiwa
// ------------------------------------------------------------
function ubahUrut(k) {
  state.urut = state.urut.k === k ? { k, arah: -state.urut.arah } : { k, arah: k === 'label' ? 1 : -1 };
  render();
}

function pasangPeristiwa() {
  $('selPeriode').addEventListener('change', e => {
    state.periode = e.target.value;
    state.banding = periodeSebelumnya(state.daftar.map(p => p.periode), state.periode) ?? '';
    isiPilihan(); muatDua();
  });
  $('selBanding').addEventListener('change', e => { state.banding = e.target.value; muatDua(); });
  $('selDasar').addEventListener('change', e => { state.dasar = e.target.value; state.urut = { k: 'total', arah: -1 }; render(); });
  $('selJenis').addEventListener('change', e => { state.jenis = e.target.value; render(); });
  $('btnReset').addEventListener('click', () => { Object.assign(state, { dasar: 'unor', jenis: '', urut: { k: 'total', arah: -1 } }); render(); });
  $('btnSalin').addEventListener('click', salin);
  $('barisJudul').addEventListener('click', e => { const th = e.target.closest('th[data-k]'); if (th) ubahUrut(th.dataset.k); });
  $('barisJudul').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target.closest('th[data-k]'); if (th) { e.preventDefault(); ubahUrut(th.dataset.k); }
  });
  $('tbody').addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-href]'); if (tr) location.href = tr.dataset.href;
  });
}

// ------------------------------------------------------------
// Awal
// ------------------------------------------------------------
async function init() {
  if (!(await wajibAdmin())) return;
  $('btnKeluar')?.addEventListener('click', keluar);

  const hilang = ['selPeriode', 'selBanding', 'selDasar', 'selJenis', 'kartuRingkas', 'tbody', 'tfoot', 'barisJudul'].filter(id => !$(id));
  if (hilang.length) {
    const el = $('pesan');
    el.textContent = `Berkas rekap.html belum versi terbaru (elemen ${hilang.join(', ')} tidak ditemukan). Timpa pages/rekap.html, lalu muat ulang dengan Ctrl+F5.`;
    el.hidden = false; return;
  }
  state.daftar = await daftarPeriode();
  if (state.daftar.length === 0) {
    $('kosong').hidden = false; $('tabelWrap').hidden = true; $('catatanBawah').hidden = true; return;
  }
  const semua = state.daftar.map(p => p.periode);
  const par = new URLSearchParams(location.search);
  state.periode = semua.includes(par.get('periode')) ? par.get('periode') : semua[0];
  state.banding = par.has('banding')
    ? (semua.includes(par.get('banding')) && par.get('banding') !== state.periode ? par.get('banding') : '')
    : (periodeSebelumnya(semua, state.periode) ?? '');
  if (DASAR[par.get('dasar')]) state.dasar = par.get('dasar');
  if (['ASN', 'BLUD'].includes(par.get('jenis'))) state.jenis = par.get('jenis');
  isiPilihan();
  pasangPeristiwa();
  await muatDua();
}

init().catch(e => {
  console.error(e);
  const el = $('pesan');
  el.textContent = 'Halaman Rekap gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
  el.hidden = false;
});

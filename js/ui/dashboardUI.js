// ============================================================
// js/ui/dashboardUI.js   (Modul 10c; ditambah filter Jenis, kartu ringkasan, kelengkapan data)
// Dashboard: ringkasan semua pegawai per bulan.
// Filter: tahun, bulan, jenis (ASN / BLUD), UNOR, cari nama/NIP. Angka dihitung dengan
// js/core/hitung.js (sama persis dengan halaman Perbandingan).
// Jenis pegawai diambil dari Master staff; bila NIP belum terdaftar di sana, dari awalan NIP.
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
import { jenisDari, muatPetaJenis, LABEL_JENIS } from '../core/jenisPegawai.js';
import { hitungKartu, periksaKelengkapan, kelengkapanKeTsv } from '../core/analisis.js';
import { pasangTombolLaporan } from './laporanExcel.js';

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

// ------------------------------------------------------------
// Laporan Excel: kolom yang sama dengan tabel (tanpa Aksi) ditambah Jenis setelah UNOR
// ------------------------------------------------------------
const KOLOM_LAPORAN = KOLOM.filter(c => c.tipe !== 'aksi').flatMap(c =>
  (c.k === 'unor' ? [c, { k: 'jenis', label: 'Jenis', tipe: 'teks' }] : [c]));

const state = {
  daftar: [],          // bulan tersimpan, terbaru di atas
  periode: null,       // 'YYYY-MM' yang sedang ditampilkan
  tanggalTarik: null,
  pegawai: [],         // ringkasan per pegawai pada bulan itu
  unor: '',
  jenis: '',           // '' = semua, 'ASN', atau 'BLUD'
  q: '',
  perluDicek: false,   // hanya pegawai dengan jadwal berbeda / scan menyimpang
  modeHapus: false,    // menampilkan tombol Hapus di setiap baris
  urut: { k: 'nama', arah: 1 },
  masterTersedia: true,
  kelengkapan: null,   // hasil periksaKelengkapan untuk bulan yang tampil
};
let tokenMuat = 0;     // mencegah hasil muat lama menimpa yang baru
let janjiMaster = null; // master staff dibaca sekali per pemuatan halaman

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

const ambilMaster = () => (janjiMaster ??= muatPetaJenis());

// ------------------------------------------------------------
// Hitung ringkasan per pegawai untuk satu bulan
// ------------------------------------------------------------
function hitungPegawai(data, overrides, koreksi = {}, petaJenis = new Map()) {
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
    return {
      nip: p.nip, nama: p.nama, unor: p.unor,
      jenis: jenisDari(p.nip, petaJenis),
      adaPraktis: p.rows.some(r => r.adaPraktis !== false),
      // Pegawai yang hanya ada di PRAKTIS tetap punya baris PRESENSI kosong di database, bertanda
      // nama shift "(tidak ada di PRESENSI)". Baris seperti itu tidak dihitung sebagai data PRESENSI.
      adaPresensi: p.rows.some(r => r.adaPresensi !== false && !String(r.shiftNama ?? '').startsWith('(')),
      ...ringkasBaris(hasil),
    };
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

function isiJenis() {
  $('selJenis').innerHTML = '<option value="">Semua</option>' + ['ASN', 'BLUD'].map(j =>
    `<option value="${j}" ${j === state.jenis ? 'selected' : ''}>${esc(LABEL_JENIS[j])}</option>`).join('');
}

// ------------------------------------------------------------
// Daftar yang tampil (filter + cari + urut)
// ------------------------------------------------------------
function terlihat() {
  const q = state.q.trim().toLowerCase();
  const daftar = state.pegawai.filter(p =>
    (!state.jenis || p.jenis === state.jenis) &&
    (!state.unor || p.unor === state.unor) &&
    (!state.perluDicek || p.jadwalBerbeda + p.scanMenyimpang > 0) &&
    (!q || p.nama.toLowerCase().includes(q) || p.nip.toLowerCase().includes(q)));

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

/** Kartu ringkasan: mengikuti filter yang sedang aktif. */
function opsiLaporan() {
  const daftar = terlihat();
  const k = hitungKartu(daftar);
  const persen = k.total ? Math.round((100 * k.bermasalah) / k.total) : 0;
  const kali = x => `${angka(x.orang)} orang · ${angka(x.kali)} kali`;
  const keterangan = [
    ['Jenis pegawai', state.jenis ? LABEL_JENIS[state.jenis] : 'Semua'],
    ...(state.perluDicek ? [['Filter', 'Hanya yang perlu dicek']] : []),
    ['ASN / BLUD', `${angka(k.asn)} / ${angka(k.blud)}`],
    ['Bermasalah', `${angka(k.bermasalah)} (${persen}%)`],
    ['Terlambat', kali(k.terlambat)],
    ['Pulang cepat', kali(k.pulangCepat)],
    ['Tanpa keterangan (TMK)', kali(k.tmk)],
    ['No Record', kali(k.noRecord)],
    ['Perlu dicek', angka(k.perluDicek)],
  ];
  return {
    periode: state.periode, unor: state.unor, pencarian: state.q.trim(),
    tanggalTarik: state.tanggalTarik ?? state.daftar.find(p => p.periode === state.periode)?.tanggalTarik ?? null,
    kolom: KOLOM_LAPORAN, keterangan,
    jenisNama: state.jenis ? { ASN: 'ASN', BLUD: 'BLUD' }[state.jenis] : '',
    daftar: daftar.map(p => ({ ...p, jenis: LABEL_JENIS[p.jenis] ?? p.jenis })),
  };
}

function renderKartu(daftar) {
  const k = hitungKartu(daftar);
  const persen = k.total ? Math.round((100 * k.bermasalah) / k.total) : 0;
  const kartu = (judul, nilai, ket, nada = '') => `
    <div class="kartu ${nada}" role="group" aria-label="${esc(judul)}">
      <span class="kartu-judul">${esc(judul)}</span>
      <span class="kartu-nilai">${angka(nilai)}</span>
      <span class="kartu-ket">${ket}</span>
    </div>`;
  const kali = x => `${angka(x.kali)} kali`;
  $('kartuRingkas').innerHTML = [
    kartu('Pegawai', k.total, `ASN ${angka(k.asn)} · BLUD ${angka(k.blud)}`),
    kartu('Bermasalah', k.bermasalah, `${persen}% dari pegawai yang tampil`, k.bermasalah ? 'nada-merah' : ''),
    kartu('Terlambat', k.terlambat.orang, `orang · ${kali(k.terlambat)}`, k.terlambat.orang ? 'nada-kuning' : ''),
    kartu('Pulang cepat', k.pulangCepat.orang, `orang · ${kali(k.pulangCepat)}`, k.pulangCepat.orang ? 'nada-kuning' : ''),
    kartu('Tanpa keterangan (TMK)', k.tmk.orang, `orang · ${kali(k.tmk)}`, k.tmk.orang ? 'nada-merah' : ''),
    kartu('No Record', k.noRecord.orang, `orang · ${kali(k.noRecord)}`, k.noRecord.orang ? 'nada-ungu' : ''),
    kartu('Perlu dicek', k.perluDicek, 'jadwal berbeda atau scan menyimpang', k.perluDicek ? 'nada-oranye' : ''),
  ].join('');
}

function renderIsi() {
  const daftar = terlihat();
  const periode = encodeURIComponent(state.periode);
  renderKartu(daftar);

  if (daftar.length === 0) {
    $('tbody').innerHTML = `<tr><td colspan="${KOLOM.length}" class="tak-ada">
      Tidak ada pegawai yang cocok dengan filter.</td></tr>`;
    $('tfoot').innerHTML = '';
  } else {
    $('tbody').innerHTML = daftar.map((p, i) => {
      const href = `perbandingan.html?periode=${periode}&nip=${encodeURIComponent(p.nip)}`;
      const lencana = p.jenis === 'BLUD' ? ' <span class="lencana" title="BLUD (non-ASN)">BLUD</span>' : '';
      return `<tr data-href="${esc(href)}">
        <td class="no">${i + 1}</td>
        <td class="nama"><a href="${esc(href)}">${esc(p.nama)}</a>${lencana}</td>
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
    `${namaPeriode(state.periode)} · data sampai ${state.tanggalTarik ?? meta?.tanggalTarik ?? '-'}` +
    (state.masterTersedia ? '' : ' · Master staff kosong atau tidak terbaca: jenis pegawai memakai awalan NIP');
}

// ------------------------------------------------------------
// Kelengkapan data (seluruh pegawai bulan itu, tidak ikut filter)
// ------------------------------------------------------------
const BLOK_LENGKAP = [
  { k: 'tanpaMaster', judul: 'Ada di data bulan ini, tetapi tidak ada di Master staff',
    ket: 'Pegawai baru, atau NIP salah ketik. Tambahkan di menu Master staff agar jenisnya (ASN/BLUD) tercatat.' },
  { k: 'tanpaData', judul: 'Ada di Master staff, tetapi tidak ada di data bulan ini',
    ket: 'Mungkin belum masuk file yang diunggah, sedang cuti panjang, atau sudah tidak aktif.' },
  { k: 'bludAdaPraktis', judul: 'Berstatus BLUD di master, tetapi punya data PRAKTIS',
    ket: 'PRAKTIS hanya dipakai ASN, jadi status mereka di master kemungkinan perlu diubah ke ASN.' },
  { k: 'asnTanpaPresensi', judul: 'ASN tanpa data PRESENSI',
    ket: 'Ada di PRAKTIS tetapi tidak ada di PRESENSI. Periksa file PRESENSI atau NIP-nya.' },
  { k: 'asnTanpaPraktis', judul: 'ASN tanpa data PRAKTIS',
    ket: 'Ada di PRESENSI tetapi tidak ada di PRAKTIS. Periksa file PRAKTIS atau NIP-nya.' },
];
const BATAS_TAMPIL = 50;

function renderKelengkapan() {
  const k = state.kelengkapan;
  const panel = $('panelLengkap');
  if (!k) { panel.hidden = true; return; }
  panel.hidden = false;

  $('lengkapRingkas').innerHTML = k.perluDiperiksa
    ? `<span class="lencana-hitung peringatan">${angka(k.perluDiperiksa)} perlu diperiksa</span>`
    : '<span class="lencana-hitung baik">Lengkap</span>';

  const catatan = [];
  if (!k.masterTersedia) {
    catatan.push('Master staff kosong atau belum terbaca, jadi pemeriksaan terhadap master dilewati. Isi dulu di menu Master staff.');
  }
  if (!k.adaPraktisBulan) catatan.push('Bulan ini tidak memuat data PRAKTIS, jadi pemeriksaan "ASN tanpa PRAKTIS" dilewati.');
  if (!k.adaPresensiBulan) catatan.push('Bulan ini tidak memuat data PRESENSI, jadi pemeriksaan "ASN tanpa PRESENSI" dilewati.');

  const blok = [];
  const aman = [];
  for (const b of BLOK_LENGKAP) {
    const isi = k[b.k];
    if (!isi.length) { aman.push(b.judul); continue; }
    const adaStatus = isi.some(x => x.status);
    blok.push(`<section class="lengkap-blok">
      <h3>${esc(b.judul)} <span class="n">${angka(isi.length)}</span></h3>
      <p>${esc(b.ket)}</p>
      <div class="lengkap-tabel"><table>
        <thead><tr><th>NIP</th><th>Nama</th>${adaStatus ? '<th>Status master</th>' : ''}</tr></thead>
        <tbody>${isi.slice(0, BATAS_TAMPIL).map(x => `<tr><td class="nip">${esc(x.nip)}</td><td>${esc(x.nama)}</td>${
          adaStatus ? `<td>${esc(x.status ?? '')}</td>` : ''}</tr>`).join('')}</tbody>
      </table></div>
      ${isi.length > BATAS_TAMPIL ? `<p class="lengkap-sisa">dan ${angka(isi.length - BATAS_TAMPIL)} lainnya. Salin untuk melihat semuanya.</p>` : ''}
      <button type="button" class="btn" data-salin-lengkap="${b.k}">Salin ${angka(isi.length)} baris ke Excel</button>
    </section>`);
  }

  const tautan = `<p class="lengkap-tautan"><a href="kelengkapan.html?periode=${encodeURIComponent(state.periode)}">Buka halaman Kelengkapan data</a> (daftar lengkap, pencarian, dan unduh Excel)</p>`;
  $('lengkapIsi').innerHTML = tautan +
    (catatan.length ? `<ul class="lengkap-catatan">${catatan.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '') +
    blok.join('') +
    (aman.length ? `<ul class="lengkap-aman">${aman.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : '');
}

async function salinLengkap(kunci) {
  const isi = state.kelengkapan?.[kunci] ?? [];
  if (!isi.length) return;
  const teks = kelengkapanKeTsv(isi);
  let berhasil = false;
  try {
    await navigator.clipboard.writeText(teks);
    berhasil = true;
  } catch (_) {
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
  const el = berhasil ? $('berhasil') : $('pesan');
  el.textContent = berhasil
    ? `Tersalin: ${angka(isi.length)} baris. Tempel di Excel dengan Ctrl+V (format kolom NIP sebagai Teks lebih dulu).`
    : 'Gagal menyalin. Izinkan akses papan klip untuk halaman ini, lalu coba lagi.';
  el.hidden = false;
}

function perbaruiUrl() {
  const url = new URL(location.href);
  const set = (k, v) => { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); };
  set('periode', state.periode);
  set('jenis', state.jenis);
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
  const [data, overrides, koreksi, master] = await Promise.all([
    muatPeriode(periode), muatSemuaOverride(), muatSemuaKoreksi(), ambilMaster(),
  ]);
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
  state.masterTersedia = master.tersedia;
  state.pegawai = hitungPegawai(data, overrides, koreksi, master.peta);
  state.kelengkapan = periksaKelengkapan(state.pegawai, master.master);
  isiTahunBulan();
  isiUnor();
  isiJenis();
  renderIsi();
  renderKelengkapan();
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
  $('selJenis').addEventListener('change', e => {
    state.jenis = e.target.value;
    renderIsi();
    perbaruiUrl();
  });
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
  pasangTombolLaporan($('btnLaporan'), opsiLaporan, teks => {
    const el = $('pesan');
    el.textContent = teks;
    el.hidden = !teks;
  });
  $('btnReset').addEventListener('click', () => {
    state.unor = '';
    state.jenis = '';
    state.q = '';
    state.perluDicek = false;
    $('chkCek').checked = false;
    state.urut = { k: 'nama', arah: 1 };
    $('txtCari').value = '';
    $('selUnor').value = '';
    $('selJenis').value = '';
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

  $('lengkapIsi').addEventListener('click', e => {
    const tombol = e.target.closest('[data-salin-lengkap]');
    if (tombol) salinLengkap(tombol.dataset.salinLengkap);
  });
}

// ------------------------------------------------------------
// Inisialisasi
// ------------------------------------------------------------
function tampilKosong() {
  $('kosong').hidden = false;
  $('tabelWrap').hidden = true;
  $('kartuRingkas').hidden = true;
  $('panelLengkap').hidden = true;
  $('info').textContent = '';
  for (const id of ['selTahun', 'selBulan', 'selJenis', 'selUnor', 'txtCari', 'chkCek', 'btnReset', 'btnModeHapus', 'btnLaporan']) { if ($(id)) $(id).disabled = true; }
}

async function init() {
  // Penjaga login: harus paling awal. Bila bukan admin, pindah ke login.html.
  if (!(await wajibAdmin())) return;
  $('btnKeluar')?.addEventListener('click', keluar);

  // Pengaman: dashboard.html harus versi terbaru (memuat filter Jenis, kartu, dan panel kelengkapan).
  const hilang = ['selJenis', 'kartuRingkas', 'panelLengkap', 'lengkapRingkas', 'lengkapIsi'].filter(id => !$(id));
  if (hilang.length) {
    const el = $('pesan');
    el.textContent = `Berkas dashboard.html belum versi terbaru (elemen ${hilang.join(', ')} tidak ditemukan). ` +
      'Timpa pages/dashboard.html dengan versi baru, lalu muat ulang dengan Ctrl+F5.';
    el.hidden = false;
    return;
  }

  renderJudul();
  await migrasiLama();
  state.daftar = await daftarPeriode();
  if (state.daftar.length === 0) { tampilKosong(); return; }

  const params = new URLSearchParams(location.search);
  state.unor = params.get('unor') ?? '';
  state.jenis = ['ASN', 'BLUD'].includes(params.get('jenis')) ? params.get('jenis') : '';
  state.q = params.get('q') ?? '';
  state.perluDicek = params.get('cek') === '1';
  $('txtCari').value = state.q;
  $('chkCek').checked = state.perluDicek;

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
  el.textContent = 'Dashboard gagal dimuat. Buka Console (F12) untuk melihat penyebabnya.';
  el.hidden = false;
});

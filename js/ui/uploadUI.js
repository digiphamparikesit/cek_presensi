// ============================================================
// js/ui/uploadUI.js
// Halaman Upload file: pilih file Excel/CSV PRAKTIS dan PRESENSI -> periksa -> simpan per bulan.
// Pemeriksaan dan penyimpanan memakai mesin yang sama dengan halaman Input (prosesTempelan,
// simpanPeriode); bedanya data dibaca dari file, bukan dari tempelan.
// Pegawai dikenali dari NIP (tidak ada pencocokan lewat nama).
// ============================================================

import { prosesTempelan, KOLOM_PRAKTIS, KOLOM_PRESENSI } from '../core/parsePaste.js';
import { bacaFile, gabungkan, EKSTENSI_DITERIMA, ekstensi } from '../core/bacaFile.js';
import { daftarPeriode, simpanPeriode, namaPeriode } from '../core/penyimpanan.js';
import { wajibAdmin } from '../core/supabase.js';

const $ = id => document.getElementById(id);

const SUMBER = {
  praktis:  { nama: 'PRAKTIS',  kolom: KOLOM_PRAKTIS,  daftar: [], ids: { input: 'berkasPraktis',  drop: 'dropPraktis',  list: 'daftarPraktis',  cacah: 'cntPraktis' } },
  presensi: { nama: 'PRESENSI', kolom: KOLOM_PRESENSI, daftar: [], ids: { input: 'berkasPresensi', drop: 'dropPresensi', list: 'daftarPresensi', cacah: 'cntPresensi' } },
};

let urut = 0;
let hasilTerakhir = null;          // hasil prosesTempelan terakhir; null bila file berubah sesudahnya
let adaHasilTampil = false;

// ------------------------------------------------------------
// Pembantu
// ------------------------------------------------------------
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const angka = n => Number(n).toLocaleString('id-ID');

function ukuranTeks(byte) {
  if (byte < 1024 * 1024) return `${Math.max(1, Math.round(byte / 1024))} KB`;
  return `${(byte / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

function waktuPendek(iso) {
  const t = new Date(iso);
  return isNaN(t) ? '-' : t.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function tampilPesan(teks) {
  const el = $('pesanSimpan');
  el.textContent = teks;
  el.hidden = !teks;
}

// ------------------------------------------------------------
// Data yang sudah tersimpan
// ------------------------------------------------------------
async function renderTersimpan() {
  const el = $('tersimpan');
  const daftar = await daftarPeriode();
  if (!daftar.length) {
    el.className = 'tersimpan kosong';
    el.innerHTML = '<strong>Belum ada data tersimpan.</strong> Halaman perbandingan masih memakai data DEMO.';
    return;
  }
  const baris = daftar.map(m => `<tr>
    <td>${esc(namaPeriode(m.periode))}</td>
    <td class="num">${angka(m.pegawai)}</td>
    <td class="num">${angka(m.baris)}</td>
    <td>${esc(m.tanggalTarik ?? '-')}</td>
    <td>${esc(waktuPendek(m.disimpanPada))}</td>
  </tr>`).join('');
  el.className = 'tersimpan';
  el.innerHTML = `<strong>Data tersimpan: ${angka(daftar.length)} bulan.</strong>
    <div class="tabel-wrap tabel-periode">
      <table class="tabel-pegawai">
        <thead><tr><th>Bulan</th><th class="num">Pegawai</th><th class="num">Baris</th>
          <th>Data sampai</th><th>Disimpan</th></tr></thead>
        <tbody>${baris}</tbody>
      </table>
    </div>`;
}

// ------------------------------------------------------------
// Daftar file per sumber
// ------------------------------------------------------------

/** Gabungan file sumber yang berhasil dibaca; menandai file yang susunan kolomnya berbeda. */
function susun(kunci) {
  const s = SUMBER[kunci];
  const baik = s.daftar.filter(x => x.hasil && !x.galat);
  const g = gabungkan(baik.map(x => x.hasil));
  const ditolak = new Map(g.ditolak.map(d => [d.nama, d.alasan]));
  s.daftar.forEach(x => { x.abaikan = x.hasil ? (ditolak.get(x.nama) ?? null) : null; });
  return g;
}

function metaBerkas(x) {
  if (x.membaca) return 'Membaca file...';
  if (x.galat) return x.galat;
  if (x.abaikan) return x.abaikan;
  const h = x.hasil;
  const bagian = [];
  if (h.format === 'excel') {
    bagian.push(h.jumlahSheet > 1 ? `Excel, sheet "${h.sheet}" (dari ${h.jumlahSheet} sheet)` : `Excel, sheet "${h.sheet}"`);
  } else {
    bagian.push(`CSV, pemisah ${h.pemisah}`);
  }
  bagian.push(`${angka(h.jumlahData)} baris data`);
  bagian.push(ukuranTeks(x.ukuran));
  if (!h.judulDitemukan) bagian.push('judul kolom tidak ditemukan, dipakai urutan kolom standar');
  return bagian.join(' · ');
}

function renderSumber(kunci) {
  const s = SUMBER[kunci];
  const g = susun(kunci);
  const sedangBaca = s.daftar.some(x => x.membaca);

  $(s.ids.list).innerHTML = s.daftar.map(x => {
    const kelas = x.membaca ? 'membaca' : x.galat ? 'gagal' : x.abaikan ? 'abaikan' : '';
    return `<li class="berkas ${kelas}">
      <div class="berkas-isi"><span class="nama">${esc(x.nama)}</span><span class="meta">${esc(metaBerkas(x))}</span></div>
      <button type="button" class="btn btn-kecil" data-buang="${kunci}:${x.id}" ${x.membaca ? 'disabled' : ''}>Hapus</button>
    </li>`;
  }).join('');

  const jumlahData = g.dipakai.reduce((n, h) => n + h.jumlahData, 0);
  $(s.ids.cacah).textContent = sedangBaca
    ? 'Membaca file...'
    : g.dipakai.length
      ? `${angka(jumlahData)} baris data dari ${angka(g.dipakai.length)} file`
      : 'Belum ada file';

  perbaruiTombol();
}

function perbaruiTombol() {
  const baca = Object.values(SUMBER).some(s => s.daftar.some(x => x.membaca));
  // Cukup salah satu sumber; PRAKTIS dan PRESENSI boleh diunggah terpisah
  const adaData = Object.keys(SUMBER).some(k => susun(k).dipakai.length > 0);
  const adaFile = Object.values(SUMBER).some(s => s.daftar.length > 0);
  $('btnProses').disabled = baca || !adaData;
  $('btnKosongkan').disabled = baca || !adaFile;
}

function fileBerubah() {
  hasilTerakhir = null;
  $('btnSimpan').disabled = true;
  tampilPesan('');
  if (adaHasilTampil) {
    adaHasilTampil = false;
    $('hasil').innerHTML =
      '<div class="banner banner-lama">File berubah. Klik Proses dan periksa lagi sebelum menyimpan.</div>';
  }
}

async function tambahFile(kunci, daftarFile) {
  const s = SUMBER[kunci];
  fileBerubah();
  for (const file of Array.from(daftarFile)) {
    const item = {
      id: ++urut, nama: file.name, ukuran: file.size,
      hasil: null, galat: null, abaikan: null, membaca: true,
    };
    if (s.daftar.some(x => x.nama === file.name && x.ukuran === file.size)) {
      item.galat = 'File yang sama sudah ada di daftar, tidak dibaca lagi';
      item.membaca = false;
      s.daftar.push(item);
      renderSumber(kunci);
      continue;
    }
    s.daftar.push(item);
    renderSumber(kunci);
    await new Promise(r => setTimeout(r, 0));        // beri kesempatan browser menggambar "Membaca file..."
    try {
      item.hasil = await bacaFile(file, { kolom: s.kolom });
    } catch (e) {
      console.error(e);
      item.galat = e.message || 'File tidak bisa dibaca';
    }
    item.membaca = false;
    renderSumber(kunci);
  }
}

function buangFile(kunci, id) {
  const s = SUMBER[kunci];
  s.daftar = s.daftar.filter(x => x.id !== id);
  fileBerubah();
  renderSumber(kunci);
}

function kosongkanSemua() {
  Object.keys(SUMBER).forEach(k => { SUMBER[k].daftar = []; });
  fileBerubah();
  $('hasil').innerHTML = '';
  adaHasilTampil = false;
  Object.keys(SUMBER).forEach(renderSumber);
}

// ------------------------------------------------------------
// Tampilan hasil pemeriksaan
// ------------------------------------------------------------
function renderMasalah(m) {
  const jenis = m.tingkat === 'error' ? 'Perbaiki' : 'Periksa';
  let contoh = '';
  if (m.contoh.length) {
    const lain = m.jumlah > m.contoh.length ? ` dan ${angka(m.jumlah - m.contoh.length)} lainnya` : '';
    contoh = `<div class="contoh">Contoh: ${m.contoh.map(esc).join('; ')}${lain}</div>`;
  }
  const jml = m.jumlah > 1 ? `<span class="jml">${angka(m.jumlah)} kali</span>` : '';
  return `<li class="masalah masalah-${m.tingkat}">
    <span class="jenis">${jenis}</span>${esc(m.pesan)}${jml}${contoh}
  </li>`;
}

function renderRincianPegawai(h) {
  if (!h.perPegawai.length) return '';
  const praktisAda = !h.ringkasan.praktisKosong;
  const presensiAda = !h.ringkasan.presensiKosong;
  // Yang perlu dicek: baris tidak lengkap pada sumber yang diunggah. Non-ASN memang tidak punya
  // PRAKTIS, jadi tidak ditandai. Sumber yang tidak diunggah tidak dibandingkan.
  const perluCek = x => (presensiAda && x.adaPresensi !== x.baris) ||
    (praktisAda && x.jenis === 'ASN' && x.adaPraktis !== x.baris);
  const terurut = [...h.perPegawai].sort((a, b) => Number(perluCek(b)) - Number(perluCek(a)));
  const jumlahCek = terurut.filter(perluCek).length;

  const baris = terurut.map(x => `<tr class="${perluCek(x) ? 'cek' : ''}">
      <td>${esc(x.nama)}</td><td>${esc(x.nip)}</td>
      <td><span class="lencana ${x.jenis === 'ASN' ? 'lencana-asn' : 'lencana-nonasn'}">${x.jenis === 'ASN' ? 'ASN' : 'Non-ASN'}</span></td>
      <td class="num">${angka(x.baris)}</td>
      <td class="num">${angka(x.adaPraktis)}</td>
      <td class="num">${angka(x.adaPresensi)}</td>
    </tr>`).join('');
  return `<details class="rincian">
    <summary>Rincian per pegawai (${angka(h.perPegawai.length)}${jumlahCek ? `, ${angka(jumlahCek)} perlu dicek` : ''})</summary>
    <div class="tabel-wrap">
      <table class="tabel-pegawai">
        <thead><tr><th>Nama</th><th>NIP</th><th>Jenis</th><th class="num">Baris</th>
          <th class="num">Ada di PRAKTIS</th><th class="num">Ada di PRESENSI</th></tr></thead>
        <tbody>${baris}</tbody>
      </table>
    </div>
  </details>`;
}

function renderHasil(h) {
  const err = h.masalah.filter(m => m.tingkat === 'error');
  const peringatan = h.masalah.filter(m => m.tingkat === 'peringatan');
  const r = h.ringkasan;

  let banner;
  if (h.bisaSimpan) {
    banner = `<div class="banner banner-ok">Siap disimpan sebagai ${esc(namaPeriode(r.periode))}` +
      (peringatan.length ? `, dengan ${angka(peringatan.length)} peringatan untuk diperiksa.` : '.') + '</div>';
  } else {
    banner = `<div class="banner banner-gagal">Belum bisa disimpan: ` +
      `${angka(err.length)} masalah harus diperbaiki di file, lalu unggah ulang.</div>`;
  }

  const kartu = [
    ['Pegawai', angka(r.pegawai)],
    ['ASN', angka(r.pegawaiAsn)],
    ['Non-ASN', angka(r.pegawaiNonAsn)],
    ['Baris gabungan', angka(r.baris)],
    ['Periode', r.periode ? namaPeriode(r.periode) : '-'],
    ['Data sampai', r.tanggalTarik ?? '-'],
    ['Baris PRAKTIS terbaca', angka(r.barisPraktis)],
    ['Baris PRESENSI terbaca', angka(r.barisPresensi)],
  ];
  const angkaHtml = '<dl class="angka">' +
    kartu.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') + '</dl>';

  const daftar = h.masalah.length
    ? `<ul class="daftar-masalah">${h.masalah.map(renderMasalah).join('')}</ul>`
    : '';

  $('hasil').innerHTML = banner + angkaHtml + daftar + renderRincianPegawai(h);
}

// ------------------------------------------------------------
// Aksi
// ------------------------------------------------------------
async function proses() {
  tampilPesan('');
  const tombol = $('btnProses');
  const teksAsal = tombol.textContent;
  tombol.disabled = true;
  tombol.textContent = 'Memeriksa...';
  await new Promise(r => setTimeout(r, 0));          // biarkan tombol berubah sebelum perhitungan berat

  let h;
  try {
    h = prosesTempelan(susun('praktis').baris, susun('presensi').baris, { isiNipDariNama: false });
  } catch (e) {
    console.error(e);
    hasilTerakhir = null;
    adaHasilTampil = true;
    $('btnSimpan').disabled = true;
    $('hasil').innerHTML =
      '<div class="banner banner-gagal">File tidak bisa diproses. ' +
      'Pastikan file berasal dari ekspor PRAKTIS dan PRESENSI yang benar, lalu coba lagi.</div>';
    tombol.textContent = teksAsal;
    perbaruiTombol();
    return;
  }
  hasilTerakhir = h;
  adaHasilTampil = true;
  $('btnSimpan').disabled = !h.bisaSimpan;
  renderHasil(h);
  tombol.textContent = teksAsal;
  perbaruiTombol();
}

async function simpan() {
  const h = hasilTerakhir;
  if (!h || !h.bisaSimpan) return;
  const periode = h.data.periode;

  const jenisPeringatan = h.masalah.filter(m => m.tingkat === 'peringatan').length;
  let ada = false;
  try {
    ada = (await daftarPeriode()).some(m => m.periode === periode);
  } catch (e) {
    console.error(e);
    tampilPesan('Gagal membaca data tersimpan: ' + (e.message || 'terjadi kesalahan.'));
    return;
  }
  const catatan = [];
  if (ada) {
    const r = h.ringkasan;
    const ditimpa = r.praktisKosong ? 'PRESENSI' : r.presensiKosong ? 'PRAKTIS' : 'PRAKTIS dan PRESENSI';
    const utuh = r.praktisKosong ? ' Data PRAKTIS tidak diubah.' : r.presensiKosong ? ' Data PRESENSI tidak diubah.' : '';
    catatan.push(`Data ${ditimpa} ${namaPeriode(periode)} yang sudah tersimpan akan ditimpa.${utuh}`);
  }
  if (jenisPeringatan) catatan.push(`Ada ${angka(jenisPeringatan)} jenis peringatan yang belum Anda periksa.`);
  if (catatan.length && !confirm(catatan.join('\n') + '\n\nTetap simpan?')) return;

  const tombol = $('btnSimpan');
  const teksAsal = tombol.textContent;
  tombol.disabled = true;
  tombol.textContent = 'Menyimpan...';
  const batang = document.createElement('progress');       // batang kemajuan di bawah tombol
  batang.max = 1; batang.value = 0;
  batang.setAttribute('aria-label', 'Kemajuan penyimpanan');
  batang.style.cssText = 'display:block;width:100%;max-width:320px;margin-top:8px';
  tombol.insertAdjacentElement('afterend', batang);
  const kemajuan = ({ tahap, selesai, total }) => {
    batang.max = total || 1; batang.value = selesai;
    tombol.textContent = tahap === 'bersih' || tahap === 'selesai'
      ? 'Merapikan data lama...'
      : `Menyimpan ${selesai} dari ${total} (${Math.round(100 * selesai / (total || 1))}%)...`;
  };
  try {
    await simpanPeriode(h.data, { onProgress: kemajuan });
  } catch (e) {
    console.error(e);
    batang.remove();
    tombol.disabled = false;
    tombol.textContent = teksAsal;
    tampilPesan('Gagal menyimpan ke database: ' + (e.message || 'terjadi kesalahan.') +
      ' Periksa koneksi internet, lalu coba lagi.');
    return;
  }
  location.href = 'perbandingan.html?periode=' + encodeURIComponent(periode);
}

// ------------------------------------------------------------
// Seret dan lepas
// ------------------------------------------------------------
function pasangKotak(kunci) {
  const { input, drop } = SUMBER[kunci].ids;
  const zona = $(drop);

  $(input).addEventListener('change', e => {
    const dipilih = Array.from(e.target.files);
    e.target.value = '';                               // supaya file yang sama bisa dipilih lagi
    if (dipilih.length) tambahFile(kunci, dipilih);
  });

  ['dragenter', 'dragover'].forEach(n => zona.addEventListener(n, e => {
    e.preventDefault();
    zona.classList.add('melayang');
  }));
  ['dragleave', 'drop'].forEach(n => zona.addEventListener(n, e => {
    e.preventDefault();
    zona.classList.remove('melayang');
  }));
  zona.addEventListener('drop', e => {
    const dijatuhkan = Array.from(e.dataTransfer?.files ?? []);
    if (!dijatuhkan.length) return;
    const sah = dijatuhkan.filter(f => EKSTENSI_DITERIMA.includes(ekstensi(f.name)));
    if (sah.length < dijatuhkan.length) {
      // File berformat lain tetap dimasukkan supaya pesan galatnya tampil di daftar
      tambahFile(kunci, dijatuhkan);
    } else {
      tambahFile(kunci, sah);
    }
  });
}

// Mencegah browser membuka file bila terlepas di luar kotak
['dragover', 'drop'].forEach(n => window.addEventListener(n, e => e.preventDefault()));

// ------------------------------------------------------------
// Inisialisasi
// ------------------------------------------------------------
async function init() {
  if (!(await wajibAdmin())) return;

  $('kolomPraktis').innerHTML = KOLOM_PRAKTIS.map(k => `<code>${esc(k)}</code>`).join(' ');
  $('kolomPresensi').innerHTML = KOLOM_PRESENSI.map(k => `<code>${esc(k)}</code>`).join(' ');

  Object.keys(SUMBER).forEach(pasangKotak);
  $('btnProses').addEventListener('click', proses);
  $('btnSimpan').addEventListener('click', simpan);
  $('btnKosongkan').addEventListener('click', kosongkanSemua);
  ['daftarPraktis', 'daftarPresensi'].forEach(id => $(id).addEventListener('click', e => {
    const tombol = e.target.closest('[data-buang]');
    if (!tombol) return;
    const [kunci, id2] = tombol.dataset.buang.split(':');
    buangFile(kunci, Number(id2));
  }));

  Object.keys(SUMBER).forEach(renderSumber);
  await renderTersimpan();
}

init().catch(e => {
  console.error(e);
  document.body.hidden = false;                 // agar pesan galat tetap terlihat
  $('tersimpan').className = 'tersimpan rusak';
  $('tersimpan').textContent = 'Data tersimpan tidak bisa dibaca dari database. Periksa koneksi internet dan Console (F12).';
});

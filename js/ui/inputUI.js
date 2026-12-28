// ============================================================
// js/ui/inputUI.js   (Modul 6b, diperbarui di Modul 10a; diperbarui lagi: boleh satu sumber saja)
// Halaman input data: tempel Excel -> periksa -> simpan per bulan.
// PRAKTIS dan PRESENSI boleh ditempel terpisah (salah satu saja); sumber yang tidak ditempel
// tidak diubah di database.
// Penyimpanan lewat js/core/penyimpanan.js ke Supabase (bulan baru ditambah,
// bulan yang sama ditimpa).
// ============================================================

import { prosesTempelan } from '../core/parsePaste.js';
import {
  daftarPeriode,
  simpanPeriode,
  hapusPeriode,
  hapusSemua,
  migrasiLama,
  namaPeriode,
} from '../core/penyimpanan.js';
import { wajibAdmin } from '../core/supabase.js';

const $ = id => document.getElementById(id);

// Hasil pemeriksaan terakhir. Null bila tempelan belum diperiksa
// atau sudah berubah sesudah diperiksa.
let hasilTerakhir = null;
let adaHasilTampil = false;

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

function angka(n) {
  return Number(n).toLocaleString('id-ID');
}

function hitungBaris(teks) {
  return teks.split(/\r?\n/).filter(l => l.trim() !== '').length;
}

function waktuPendek(iso) {
  const t = new Date(iso);
  if (isNaN(t)) return '-';
  return t.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function tampilPesan(teks) {
  const el = $('pesanSimpan');
  el.textContent = teks;
  el.hidden = !teks;
}

// ------------------------------------------------------------
// Data yang sudah tersimpan (per bulan)
// ------------------------------------------------------------
async function renderTersimpan() {
  const el = $('tersimpan');
  const daftar = await daftarPeriode();
  $('btnHapus').disabled = daftar.length === 0;

  if (!daftar.length) {
    el.className = 'tersimpan kosong';
    el.innerHTML = '<strong>Belum ada data tersimpan.</strong> ' +
      'Halaman perbandingan masih memakai data DEMO.';
    return;
  }

  const baris = daftar.map(m => `<tr>
    <td>${esc(namaPeriode(m.periode))}</td>
    <td class="num">${angka(m.pegawai)}</td>
    <td class="num">${angka(m.baris)}</td>
    <td>${esc(m.tanggalTarik ?? '-')}</td>
    <td>${esc(waktuPendek(m.disimpanPada))}</td>
    <td><button type="button" class="btn btn-kecil btn-danger" data-hapus="${esc(m.periode)}">Hapus</button></td>
  </tr>`).join('');

  el.className = 'tersimpan';
  el.innerHTML = `<strong>Data tersimpan: ${angka(daftar.length)} bulan.</strong>
    <div class="tabel-wrap tabel-periode">
      <table class="tabel-pegawai">
        <thead><tr><th>Bulan</th><th class="num">Pegawai</th><th class="num">Baris</th>
          <th>Data sampai</th><th>Disimpan</th><th></th></tr></thead>
        <tbody>${baris}</tbody>
      </table>
    </div>`;
}

// ------------------------------------------------------------
// Pencacah baris + tanda kedaluwarsa
// ------------------------------------------------------------
function perbaruiCacah() {
  const p = hitungBaris($('txtPraktis').value);
  const r = hitungBaris($('txtPresensi').value);
  $('cntPraktis').textContent = p ? `${angka(p)} baris tertempel (termasuk judul)` : 'Belum ada data';
  $('cntPresensi').textContent = r ? `${angka(r)} baris tertempel (termasuk judul)` : 'Belum ada data';
}

function tempelanBerubah() {
  perbaruiCacah();
  hasilTerakhir = null;
  $('btnSimpan').disabled = true;
  $('pesanSimpan').hidden = true;
  if (adaHasilTampil) {
    adaHasilTampil = false;
    $('hasil').innerHTML =
      '<div class="banner banner-lama">Tempelan berubah. Klik Proses dan periksa lagi sebelum menyimpan.</div>';
  }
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
  // Baris ditandai bila tidak lengkap pada sumber yang ditempel. Non-ASN memang tidak punya
  // PRAKTIS, dan sumber yang tidak ditempel tidak dibandingkan.
  const perluCek = x => (presensiAda && x.adaPresensi !== x.baris) ||
    (praktisAda && x.jenis === 'ASN' && x.adaPraktis !== x.baris);
  const terurut = [...h.perPegawai].sort((a, b) => Number(perluCek(b)) - Number(perluCek(a)));
  const jumlahCek = terurut.filter(perluCek).length;

  const baris = terurut.map(x => `<tr class="${perluCek(x) ? 'cek' : ''}">
      <td>${esc(x.nama)}</td><td>${esc(x.nip)}</td>
      <td>${x.jenis === 'ASN' ? 'ASN' : 'Non-ASN'}</td>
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
      `${angka(err.length)} masalah harus diperbaiki di Excel, lalu tempel ulang.</div>`;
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
  if (r.nipDiisiOtomatis) kartu.push(['NIP terisi otomatis', angka(r.nipDiisiOtomatis)]);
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
function proses() {
  $('pesanSimpan').hidden = true;
  let h;
  try {
    h = prosesTempelan($('txtPraktis').value, $('txtPresensi').value, {
      isiNipDariNama: $('chkNip').checked,
    });
  } catch (e) {
    console.error(e);
    hasilTerakhir = null;
    adaHasilTampil = true;
    $('btnSimpan').disabled = true;
    $('hasil').innerHTML =
      '<div class="banner banner-gagal">Tempelan tidak bisa diproses. ' +
      'Pastikan isi kedua kotak berasal dari file gabungan, lalu coba lagi.</div>';
    return;
  }
  hasilTerakhir = h;
  adaHasilTampil = true;
  $('btnSimpan').disabled = !h.bisaSimpan;
  renderHasil(h);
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

async function hapusSatu(periode) {
  if (!confirm(`Hapus data ${namaPeriode(periode)} dari database?\n` +
    'Override manual dan koreksi jam tidak ikut terhapus.')) return;
  try {
    await hapusPeriode(periode);
  } catch (e) {
    console.error(e);
    tampilPesan('Gagal menghapus: ' + (e.message || 'terjadi kesalahan.'));
    return;
  }
  await renderTersimpan();
}

async function hapusPenuh() {
  const daftar = await daftarPeriode();
  if (!daftar.length) return;
  if (!confirm(`Hapus semua data (${daftar.length} bulan) dari database?\n` +
    'Halaman perbandingan akan kembali memakai data DEMO. Override manual dan koreksi jam tidak ikut terhapus.')) return;
  try {
    await hapusSemua();
  } catch (e) {
    console.error(e);
    tampilPesan('Gagal menghapus: ' + (e.message || 'terjadi kesalahan.'));
    return;
  }
  await renderTersimpan();
}

// ------------------------------------------------------------
// Inisialisasi
// ------------------------------------------------------------
async function init() {
  if (!(await wajibAdmin())) return;

  $('txtPraktis').addEventListener('input', tempelanBerubah);
  $('txtPresensi').addEventListener('input', tempelanBerubah);
  $('chkNip').addEventListener('change', tempelanBerubah);
  $('btnKosongPraktis').addEventListener('click', () => {
    $('txtPraktis').value = '';
    tempelanBerubah();
  });
  $('btnKosongPresensi').addEventListener('click', () => {
    $('txtPresensi').value = '';
    tempelanBerubah();
  });
  $('btnProses').addEventListener('click', proses);
  $('btnSimpan').addEventListener('click', simpan);
  $('btnHapus').addEventListener('click', hapusPenuh);
  $('tersimpan').addEventListener('click', e => {
    const tombol = e.target.closest('[data-hapus]');
    if (tombol) hapusSatu(tombol.dataset.hapus);
  });

  perbaruiCacah();
  await migrasiLama();
  await renderTersimpan();
}

init().catch(e => {
  console.error(e);
  document.body.hidden = false;                 // agar pesan galat tetap terlihat
  $('tersimpan').className = 'tersimpan rusak';
  $('tersimpan').textContent = 'Data tersimpan tidak bisa dibaca dari database. Periksa koneksi internet dan Console (F12).';
});

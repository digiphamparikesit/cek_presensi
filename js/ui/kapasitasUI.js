// ============================================================
// js/ui/kapasitasUI.js
// Indikator kapasitas database Supabase di menu atas (semua halaman).
// Memanggil fungsi SQL ukuran_database() (lihat supabase_kapasitas.sql).
// Cukup dipasang dengan satu baris <script type="module"> di tiap halaman;
// modul ini menambahkan sendiri elemen dan gayanya ke .menu-utama.
// ============================================================

import { supabase, sesi, keluar } from '../core/supabase.js';
import { wajibAdmin } from '../core/supabase.js';

const BATAS_MB = 500;                 // paket Free Supabase. Ubah bila paket berubah.
const MB = 1024 * 1024;

const fmt = (n, d = 1) => Number(n).toLocaleString('id-ID', {
  minimumFractionDigits: d,
  maximumFractionDigits: d,
});

const warna = persen => (persen >= 90 ? '#f87171' : persen >= 70 ? '#fbbf24' : '#34d399');

const CSS = `
.kapasitas {
  display: flex; align-items: center; gap: 8px;
  margin-left: auto; padding: 6px 0;
  font-size: 12px; color: #cbd5e1; white-space: nowrap;
}
.kapasitas-bar {
  display: inline-block; width: 120px; height: 8px;
  border-radius: 999px; background: #334155; overflow: hidden;
}
.kapasitas-isi { display: block; height: 100%; border-radius: 999px; }
.tombol-keluar {
  align-self: center; margin-left: 12px; padding: 5px 12px;
  border: 1px solid #475569; border-radius: 6px; background: transparent;
  font: inherit; font-size: 12px; font-weight: 600; color: #cbd5e1; cursor: pointer;
}
.tombol-keluar:hover:not(:disabled) { background: #7f1d1d; border-color: #b91c1c; color: #fff; }
.tombol-keluar:disabled { opacity: 0.5; cursor: wait; }
@media (max-width: 768px) {
  .kapasitas { margin-left: 0; width: 100%; padding: 4px 0 8px; flex-wrap: wrap; white-space: normal; }
  .tombol-keluar { margin: 0 0 8px; }
}
`;

function pasangGaya() {
  if (document.getElementById('gayaKapasitas')) return;
  const el = document.createElement('style');
  el.id = 'gayaKapasitas';
  el.textContent = CSS;
  document.head.appendChild(el);
}

function buatElemen() {
  const nav = document.querySelector('.menu-utama');
  if (!nav || nav.querySelector('.kapasitas')) return null;
  const el = document.createElement('div');
  el.className = 'kapasitas';
  el.textContent = 'Database: memuat...';
  nav.appendChild(el);
  return el;
}

function tampil(el, d) {
  const totalMB = Number(d.total_byte) / MB;
  const dataMB = Number(d.data_byte) / MB;
  const persen = Math.min(100, (totalMB / BATAS_MB) * 100);
  const sisa = Math.max(0, 100 - persen);

  el.innerHTML = `
    <span>Database ${fmt(totalMB)} / ${BATAS_MB} MB</span>
    <span class="kapasitas-bar" role="progressbar" aria-label="Kapasitas database terpakai"
          aria-valuemin="0" aria-valuemax="100" aria-valuenow="${persen.toFixed(1)}">
      <span class="kapasitas-isi" style="width:${persen.toFixed(2)}%;background:${warna(persen)}"></span>
    </span>
    <span>${fmt(persen)}% terpakai · sisa ${fmt(sisa)}%</span>`;
  el.title =
    `Total database: ${fmt(totalMB, 2)} MB dari batas ${BATAS_MB} MB.\n` +
    `Data aplikasi (tabel + indeks): ${fmt(dataMB, 2)} MB.\n` +
    'Angka bisa sedikit berbeda dengan dasbor Supabase, dan tidak langsung turun setelah data dihapus.';
}

function pasangTombolKeluar(sesiAktif) {
  const nav = document.querySelector('.menu-utama');
  if (!nav || nav.querySelector('.tombol-keluar')) return;
  const tombol = document.createElement('button');
  tombol.type = 'button';
  tombol.className = 'tombol-keluar';
  tombol.textContent = 'Keluar';
  tombol.title = `Masuk sebagai ${sesiAktif.user?.email ?? 'admin'}`;
  tombol.addEventListener('click', async () => {
    tombol.disabled = true;
    await keluar();                      // hapus sesi lalu pindah ke login.html
  });
  nav.appendChild(tombol);
}

async function init() {
  if (!(await wajibAdmin())) return;
  const sesiAktif = await sesi();
  if (!sesiAktif) return;               // belum login: tidak menampilkan apa pun
  pasangGaya();
  const el = buatElemen();
  if (!el) return;
  pasangTombolKeluar(sesiAktif);

  try {
    const { data, error } = await supabase.rpc('ukuran_database');
    if (error) throw error;
    tampil(el, data);
  } catch (e) {
    console.warn('Kapasitas database tidak terbaca:', e);
    el.textContent = 'Database: tidak terbaca';
    el.title = 'Jalankan supabase_kapasitas.sql di SQL Editor Supabase, lalu muat ulang halaman.';
  }
}

init();

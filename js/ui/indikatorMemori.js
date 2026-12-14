// ============================================================
// js/ui/indikatorMemori.js
// Indikator "Memori Supabase": ukuran database terpakai dan sisa batas paket,
// di pojok kanan bilah menu (.menu-utama).
//
// BERDIRI SENDIRI: tidak mengubah atau bergantung pada kode Supabase lain di aplikasi.
// Membaca token dari sesi login yang sudah disimpan supabase-js di browser, lalu
// memanggil fungsi database public.ukuran_database() (lihat supabase_ukuran_database.sql).
//
// PASANG:
//  1. Jalankan supabase_ukuran_database.sql di SQL Editor Supabase (sekali).
//  2. Isi KONFIG_BAWAAN.kunci di bawah dengan kunci PUBLISHABLE (sb_publishable_...).
//     Jangan pernah memakai kunci sb_secret_ di sini.
//  3. Tambahkan satu baris ini di setiap halaman yang punya bilah menu:
//       <script type="module" src="../js/ui/indikatorMemori.js"></script>
// ============================================================

const KONFIG_BAWAAN = {
  url: '',               // kosongkan: otomatis https://<kode-proyek>.supabase.co dari sesi login
  kunciSesi: '',         // hanya bila kode login Anda memakai nama penyimpanan sendiri (storageKey); wajib isi url juga
  kunci: '',             // ISI: kunci publishable (sb_publishable_...)
  batasMb: 500,          // batas database paket gratis; ubah bila paket Anda berbeda
  segarkanMenit: 5,      // hasil disimpan sementara selama ini agar tidak memanggil server tiap pindah halaman
};

const KUNCI_CACHE = 'indikatorMemori:v1';
const BYTE_PER_MB = 1024 * 1024;

const konfig = () => ({ ...KONFIG_BAWAAN, ...(globalThis.INDIKATOR_MEMORI_KONFIG ?? {}) });
const mb = byte => byte / BYTE_PER_MB;
const angka = n => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 1 });

// ------------------------------------------------------------
// Sesi login yang disimpan supabase-js: kunci "sb-<kode-proyek>-auth-token"
// ------------------------------------------------------------
function cariSesi(k) {
  try {
    if (k.kunciSesi) {                                  // nama penyimpanan khusus
      const s = JSON.parse(localStorage.getItem(k.kunciSesi));
      const token = s?.access_token ?? s?.currentSession?.access_token;
      return token ? { ref: null, token } : null;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const m = /^sb-(.+)-auth-token$/.exec(k ?? '');
      if (!m) continue;
      const s = JSON.parse(localStorage.getItem(k));
      const token = s?.access_token ?? s?.currentSession?.access_token;
      if (token) return { ref: m[1], token };
    }
  } catch (_) { /* sesi tidak terbaca: dianggap belum login */ }
  return null;
}

// ------------------------------------------------------------
// Panggil fungsi database
// ------------------------------------------------------------
async function ambilDariServer(k, sesi) {
  const dasar = (k.url || `https://${sesi.ref}.supabase.co`).replace(/\/+$/, '');
  let res;
  try {
    res = await fetch(`${dasar}/rest/v1/rpc/ukuran_database`, {
      method: 'POST',
      headers: { apikey: k.kunci, Authorization: `Bearer ${sesi.token}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch (_) {
    return { galat: 'jaringan' };
  }
  if (res.status === 401 || res.status === 403) return { galat: 'sesi' };
  if (res.status === 404) return { galat: 'fungsi' };
  if (!res.ok) return { galat: 'server', kode: res.status };
  let data;
  try { data = await res.json(); } catch (_) { return { galat: 'server', kode: res.status }; }
  if (!data) return { galat: 'bukan-admin' };
  return { dbByte: Number(data.database_byte), appByte: Number(data.data_aplikasi_byte) };
}

function bacaCache(k) {
  try {
    const c = JSON.parse(sessionStorage.getItem(KUNCI_CACHE));
    if (c && Date.now() - c.t < k.segarkanMenit * 60000) return c;
  } catch (_) { /* abaikan */ }
  return null;
}
function simpanCache(hasil) {
  try { sessionStorage.setItem(KUNCI_CACHE, JSON.stringify({ t: Date.now(), ...hasil })); } catch (_) { /* abaikan */ }
}

// ------------------------------------------------------------
// Tampilan
// ------------------------------------------------------------
const PESAN_GALAT = {
  'kunci-kosong': ['isi kunci di indikatorMemori.js', 'Buka js/ui/indikatorMemori.js dan isi KONFIG_BAWAAN.kunci dengan kunci publishable (sb_publishable_...).'],
  'url-kosong':   ['isi alamat proyek di indikatorMemori.js', 'Dengan kunciSesi khusus, isi juga KONFIG_BAWAAN.url (https://<kode-proyek>.supabase.co).'],
  'belum-login':  ['belum login', 'Login dulu agar ukuran database bisa dibaca.'],
  'sesi':         ['sesi berakhir, login ulang', 'Sesi login tidak berlaku lagi. Login ulang lalu klik untuk menyegarkan.'],
  'fungsi':       ['fungsi belum dipasang', 'Jalankan supabase_ukuran_database.sql di SQL Editor Supabase, lalu klik untuk menyegarkan.'],
  'bukan-admin':  ['bukan akun admin', 'Akun ini tidak terdaftar sebagai admin, jadi angkanya tidak ditampilkan.'],
  'jaringan':     ['tidak terhubung', 'Tidak bisa menghubungi Supabase. Periksa koneksi internet lalu klik untuk mencoba lagi.'],
  'server':       ['gagal dimuat', 'Supabase mengembalikan galat. Klik untuk mencoba lagi.'],
};

function suntikGaya() {
  if (document.getElementById('gayaIndikatorMemori')) return;
  const gaya = document.createElement('style');
  gaya.id = 'gayaIndikatorMemori';
  gaya.textContent = `
.indikator-memori { margin-left: auto; align-self: center; display: inline-flex; align-items: center; gap: 8px;
  padding: 4px 12px; border: 1px solid #334155; border-radius: 999px; background: transparent;
  color: #cbd5e1; font: inherit; font-size: 12px; cursor: pointer; }
.indikator-memori:hover { background: #1e293b; color: #fff; }
.indikator-memori .im-label { font-weight: 600; }
.indikator-memori .im-bar { width: 72px; height: 6px; border-radius: 999px; background: #334155; overflow: hidden; }
.indikator-memori .im-isi { display: block; height: 100%; width: 0; background: #34d399; }
.indikator-memori .im-teks { font-variant-numeric: tabular-nums; }
.indikator-memori[data-keadaan="peringatan"] .im-isi { background: #fbbf24; }
.indikator-memori[data-keadaan="bahaya"] .im-isi { background: #f87171; }
.indikator-memori[data-keadaan="bahaya"] .im-teks { color: #fecaca; }
.indikator-memori[data-keadaan="galat"] .im-bar { display: none; }
.indikator-memori[data-keadaan="galat"] { color: #fca5a5; }
@media (max-width: 768px) {
  .indikator-memori { margin-left: 0; margin-bottom: 6px; width: 100%; justify-content: flex-start; }
}`;
  document.head.appendChild(gaya);
}

function buatTombol() {
  const t = document.createElement('button');
  t.type = 'button';
  t.id = 'indikatorMemori';
  t.className = 'indikator-memori';
  t.innerHTML = '<span class="im-label">Memori Supabase</span>' +
    '<span class="im-bar" aria-hidden="true"><span class="im-isi"></span></span>' +
    '<span class="im-teks"></span>';
  return t;
}

function setTampilan(t, { keadaan, teks, judul, persen = 0 }) {
  t.dataset.keadaan = keadaan;
  t.querySelector('.im-teks').textContent = teks;
  t.querySelector('.im-isi').style.width = `${Math.max(0, Math.min(100, persen))}%`;
  t.title = judul;
  t.setAttribute('aria-label', `Memori Supabase: ${teks}. Klik untuk menyegarkan.`);
}

function tampilGalat(t, jenis, kode) {
  const [teks, judul] = PESAN_GALAT[jenis];
  setTampilan(t, { keadaan: 'galat', teks: kode ? `${teks} (${kode})` : teks, judul });
}

function tampilUkuran(t, k, { dbByte, appByte }) {
  const dipakai = mb(dbByte);
  const persen = (dipakai / k.batasMb) * 100;
  const keadaan = persen >= 90 ? 'bahaya' : (persen >= 80 ? 'peringatan' : 'normal');
  const sisa = Math.max(0, k.batasMb - dipakai);
  const teks = persen >= 100
    ? `${angka(dipakai)} / ${angka(k.batasMb)} MB · melebihi batas`
    : `${angka(dipakai)} / ${angka(k.batasMb)} MB · sisa ${angka(sisa)} MB`;
  const judul =
    `Database: ${angka(dipakai)} MB dari batas ${angka(k.batasMb)} MB (perkiraan, ${angka(persen)}%). ` +
    `Data aplikasi Anda sendiri: ${angka(mb(appByte))} MB; selebihnya bawaan Supabase ` +
    '(proyek baru sudah sekitar 40-60 MB). Klik untuk menyegarkan. ' +
    'Acuan resmi: laporan Database di dasbor Supabase.';
  setTampilan(t, { keadaan, teks, judul, persen });
}

// ------------------------------------------------------------
// Pasang indikator (aman dipanggil berulang)
// ------------------------------------------------------------
let sedangMuat = false;

export async function pasangIndikatorMemori({ paksa = false } = {}) {
  const nav = document.querySelector('.menu-utama');
  if (!nav) return null;                              // halaman tanpa bilah menu (mis. halaman login)
  suntikGaya();

  let t = nav.querySelector('#indikatorMemori');
  if (!t) {
    t = buatTombol();
    nav.appendChild(t);
    t.addEventListener('click', () => pasangIndikatorMemori({ paksa: true }));
  }
  if (sedangMuat) return t;

  const k = konfig();
  if (!k.kunci) { tampilGalat(t, 'kunci-kosong'); return t; }
  const sesi = cariSesi(k);
  if (!sesi) { tampilGalat(t, 'belum-login'); return t; }
  if (!sesi.ref && !k.url) { tampilGalat(t, 'url-kosong'); return t; }

  if (!paksa) {
    const c = bacaCache(k);
    if (c) { tampilUkuran(t, k, c); return t; }
  }

  sedangMuat = true;
  setTampilan(t, { keadaan: 'memuat', teks: 'memuat…', judul: 'Membaca ukuran database…' });
  try {
    const hasil = await ambilDariServer(k, sesi);
    if (hasil.galat) { tampilGalat(t, hasil.galat, hasil.kode); return t; }
    simpanCache(hasil);
    tampilUkuran(t, k, hasil);
  } finally {
    sedangMuat = false;
  }
  return t;
}

if (typeof document !== 'undefined') {
  pasangIndikatorMemori();
  // login atau logout di tab lain: perbarui
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', e => {
      if (e.key && /^sb-.+-auth-token$/.test(e.key)) pasangIndikatorMemori({ paksa: true });
    });
  }
}

// ============================================================
// js/core/masterStaff.js
// Master data staff: nama, NIP, status (ASN atau BLUD). Kunci pegawai adalah NIP.
//
// Aturan status saat mengimpor dari Excel:
//   - Semua NIP di sheet "ASN"           -> ASN
//   - NIP di sheet "gabungan"            -> ASN bila NIP-nya sama dengan yang ada di sheet "ASN",
//                                           selain itu BLUD (non-ASN)
// Nama untuk ASN diambil dari sheet "ASN" (tanpa gelar), selain itu dari sheet "gabungan".
//
// Tabel database: master_staff (lihat master_staff.sql). Terpisah dari tabel pegawai supaya
// unggahan PRAKTIS/PRESENSI tidak menimpa nama dan status di master.
// ============================================================

import { supabase } from './supabase.js';
import { normalisasiNip, nipBerpola } from './normalize.js';

export const STATUS_MASTER = ['ASN', 'BLUD'];

const HALAMAN = 1000;     // batas baris per permintaan di Supabase
const BATCH = 500;        // jumlah baris per penulisan
const MAKS_RINCIAN = 500; // rincian per masalah yang disimpan untuk ditampilkan

const norm = h => String(h ?? '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
const rapikanNama = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------
// Membaca satu sheet daftar: butuh kolom "NIP" dan "nama"
// ------------------------------------------------------------
function bacaDaftar(sheet) {
  const baris = sheet.baris ?? [];
  for (let i = 0; i < Math.min(15, baris.length); i++) {
    const judul = baris[i].map(norm);
    const kNip = judul.indexOf('nip');
    const kNama = judul.findIndex(x => x === 'nama' || x === 'nama pegawai');
    if (kNip >= 0 && kNama >= 0) {
      return baris.slice(i + 1)
        .map(r => ({ mentah: String(r[kNip] ?? '').trim(), nama: rapikanNama(r[kNama]) }))
        .filter(x => x.mentah || x.nama);
    }
  }
  return null;
}

/** NIP baku dari isian mentah. Mengembalikan { nip, dibersihkan } atau { nip: '', alasan }. */
function nipDari(mentah) {
  if (/e\+/i.test(mentah)) {
    return { nip: '', alasan: 'NIP berubah menjadi notasi ilmiah (format kolom NIP sebagai Teks)' };
  }
  const nip = normalisasiNip(mentah);
  if (!nip) return { nip: '', alasan: 'bukan NIP (tidak ada angka)' };
  // Spasi, titik, dan tanda hubung memang dibuang tanpa catatan; karakter lain dicatat
  const polos = mentah.replace(/[\s.\-]/g, '').toUpperCase();
  return { nip, dibersihkan: polos !== nip ? polos : null };
}

function buatPelapor() {
  const peta = new Map();
  return {
    tambah(tingkat, kode, pesan, item) {
      const k = tingkat + ':' + kode;
      if (!peta.has(k)) peta.set(k, { tingkat, kode, pesan, jumlah: 0, rincian: [] });
      const m = peta.get(k);
      m.jumlah++;
      if (item && m.rincian.length < MAKS_RINCIAN) m.rincian.push(item);
    },
    daftar() {
      const urut = { error: 0, peringatan: 1 };
      return [...peta.values()].sort((a, b) => urut[a.tingkat] - urut[b.tingkat]);
    },
    adaError() {
      return [...peta.values()].some(m => m.tingkat === 'error');
    },
  };
}

// ------------------------------------------------------------
// Aturan status
// ------------------------------------------------------------

/**
 * @param sheets  [{ nama, baris: string[][] }] semua sheet file Excel
 * @param opsi    { angkaSebagaiAsn: NIP berupa angka yang tidak ada di sheet ASN dianggap ASN
 *                  (bawaan false: ikut aturan, dianggap BLUD) }
 * @returns { bisaSimpan, masalah, ringkasan, baris: [{ nip, nama, status, sumber }] }
 */
export function parseMaster(sheets, opsi = {}) {
  const angkaSebagaiAsn = !!opsi.angkaSebagaiAsn;
  const lapor = buatPelapor();
  const hasilKosong = (ringkasan = {}) => ({
    bisaSimpan: false, masalah: lapor.daftar(), ringkasan, baris: [],
  });

  const sheetAsn = sheets.find(s => norm(s.nama) === 'asn');
  if (!sheetAsn) {
    lapor.tambah('error', 'tanpa-sheet-asn',
      'File tidak punya sheet bernama "ASN". Sheet ini diperlukan untuk menentukan status ASN. ' +
      `Sheet yang ada: ${sheets.map(s => `"${s.nama}"`).join(', ') || '(tidak ada)'}`);
    return hasilKosong();
  }
  const daftarAsn = bacaDaftar(sheetAsn);
  if (!daftarAsn) {
    lapor.tambah('error', 'sheet-asn-tanpa-judul', 'Sheet "ASN": kolom judul "NIP" dan "nama" tidak ditemukan');
    return hasilKosong();
  }

  const peta = new Map();        // nip -> { nip, nama, status, sumber }
  const rs = {
    daftarAsn: 0, daftarGabungan: 0, cocok: 0, gandaDigabung: 0, dilewati: 0, sheetGabungan: [],
  };

  // 1. Sheet ASN: semuanya ASN
  for (const x of daftarAsn) {
    const n = nipDari(x.mentah);
    if (!n.nip) {
      rs.dilewati++;
      lapor.tambah('peringatan', 'nip-tidak-valid',
        'Baris dilewati karena NIP tidak bisa dipakai', { nip: x.mentah, nama: x.nama, catatan: `sheet ASN: ${n.alasan}` });
      continue;
    }
    if (n.dibersihkan) {
      lapor.tambah('peringatan', 'nip-dibersihkan',
        'NIP memuat karakter lain dan dibaca sebagai angka/awalan T/B saja', { nip: x.mentah, nama: x.nama, catatan: `dibaca ${n.nip} (sheet ASN)` });
    }
    if (peta.has(n.nip)) {
      rs.gandaDigabung++;
      lapor.tambah('peringatan', 'nip-ganda', 'NIP muncul lebih dari sekali, hanya baris pertama dipakai',
        { nip: n.nip, nama: x.nama, catatan: `sheet ASN, nama lain: ${peta.get(n.nip).nama}` });
      continue;
    }
    rs.daftarAsn++;
    peta.set(n.nip, { nip: n.nip, nama: x.nama || '-', status: 'ASN', sumber: 'ASN' });
  }
  const nipAsn = new Set(peta.keys());

  // 2. Sheet lainnya ("gabungan"): ASN bila NIP-nya ada di sheet ASN, selain itu BLUD
  const lain = sheets.filter(s => s !== sheetAsn);
  if (!lain.length) {
    lapor.tambah('peringatan', 'tanpa-sheet-gabungan',
      'File hanya punya sheet "ASN". Hanya pegawai ASN yang akan diimpor; BLUD tidak ada di file ini');
  }
  for (const sh of lain) {
    const daftar = bacaDaftar(sh);
    if (!daftar) {
      lapor.tambah('peringatan', 'sheet-dilewati',
        `Sheet "${sh.nama}" dilewati: kolom judul "NIP" dan "nama" tidak ditemukan`);
      continue;
    }
    rs.sheetGabungan.push(sh.nama);
    for (const x of daftar) {
      const n = nipDari(x.mentah);
      if (!n.nip) {
        rs.dilewati++;
        lapor.tambah('peringatan', 'nip-tidak-valid',
          'Baris dilewati karena NIP tidak bisa dipakai', { nip: x.mentah, nama: x.nama, catatan: `sheet ${sh.nama}: ${n.alasan}` });
        continue;
      }
      if (n.dibersihkan) {
        lapor.tambah('peringatan', 'nip-dibersihkan',
          'NIP memuat karakter lain dan dibaca sebagai angka/awalan T/B saja',
          { nip: x.mentah, nama: x.nama, catatan: `dibaca ${n.nip} (sheet ${sh.nama})` });
      }
      rs.daftarGabungan++;
      if (nipAsn.has(n.nip)) { rs.cocok++; continue; }          // NIP sama dengan sheet ASN: sudah ASN
      if (peta.has(n.nip)) {
        rs.gandaDigabung++;
        lapor.tambah('peringatan', 'nip-ganda', 'NIP muncul lebih dari sekali, hanya baris pertama dipakai',
          { nip: n.nip, nama: x.nama, catatan: `sheet ${sh.nama}, nama lain: ${peta.get(n.nip).nama}` });
        continue;
      }
      const berangka = /^\d+$/.test(n.nip);
      const status = berangka && angkaSebagaiAsn ? 'ASN' : 'BLUD';
      if (berangka) {
        lapor.tambah('peringatan', 'angka-bukan-asn',
          angkaSebagaiAsn
            ? 'NIP berupa angka (gaya ASN) tidak ada di sheet ASN, dianggap ASN sesuai pilihan Anda'
            : 'NIP berupa angka (gaya ASN) tetapi tidak ada di sheet ASN, jadi ditandai BLUD sesuai aturan. Periksa apakah memang bukan ASN',
          { nip: n.nip, nama: x.nama, catatan: `status: ${status}` });
      }
      peta.set(n.nip, { nip: n.nip, nama: x.nama || '-', status, sumber: sh.nama });
    }
  }

  // 3. Panjang NIP yang tidak lazim (ASN 18 digit; non-ASN diawali T/B + belasan angka)
  for (const r of peta.values()) {
    const angka = r.nip.replace(/\D/g, '');
    const janggal = /^\d+$/.test(r.nip) ? angka.length !== 18 : angka.length < 15;
    if (janggal) {
      lapor.tambah('peringatan', 'panjang-nip', 'Panjang NIP tidak lazim (ASN 18 digit; non-ASN T/B diikuti belasan angka)',
        { nip: r.nip, nama: r.nama, catatan: `${angka.length} angka, status ${r.status}` });
    }
  }

  const baris = [...peta.values()].sort((a, b) => a.nama.localeCompare(b.nama, 'id') || a.nip.localeCompare(b.nip));
  const asn = baris.filter(b => b.status === 'ASN').length;
  if (!baris.length) lapor.tambah('error', 'kosong', 'Tidak ada baris yang bisa diimpor');

  return {
    bisaSimpan: !lapor.adaError() && baris.length > 0,
    masalah: lapor.daftar(),
    ringkasan: { total: baris.length, asn, blud: baris.length - asn, ...rs },
    baris,
  };
}

// ------------------------------------------------------------
// Database (tabel master_staff)
// ------------------------------------------------------------
function cek({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

/** Seluruh master, terurut menurut nama. */
export async function muatMaster() {
  const hasil = [];
  for (let dari = 0; ; dari += HALAMAN) {
    const data = cek(await supabase.from('master_staff').select('nip,nama,status,sumber,diperbarui_pada')
      .order('nama').order('nip').range(dari, dari + HALAMAN - 1));
    hasil.push(...data);
    if (data.length < HALAMAN) break;
  }
  return hasil;
}

/** Tambah atau perbarui banyak staff sekaligus (kunci: NIP). Melempar galat bila gagal. */
export async function simpanMaster(baris, { onProgress } = {}) {
  const waktu = new Date().toISOString();
  const data = baris.map(b => ({
    nip: b.nip, nama: b.nama, status: b.status, sumber: b.sumber ?? null, diperbarui_pada: waktu,
  }));
  for (let i = 0; i < data.length; i += BATCH) {
    cek(await supabase.from('master_staff').upsert(data.slice(i, i + BATCH), { onConflict: 'nip' }));
    if (onProgress) onProgress(Math.min(i + BATCH, data.length), data.length);
  }
  return data.length;
}

export async function tambahMaster({ nip, nama, status }) {
  const n = normalisasiNip(nip);
  if (!n || !nipBerpola(n)) throw new Error('NIP tidak valid. ASN berupa angka; non-ASN diawali T atau B lalu angka');
  const nm = rapikanNama(nama);
  if (!nm) throw new Error('Nama wajib diisi');
  if (!STATUS_MASTER.includes(status)) throw new Error('Status harus ASN atau BLUD');
  const baris = { nip: n, nama: nm, status, sumber: 'manual', diperbarui_pada: new Date().toISOString() };
  cek(await supabase.from('master_staff').upsert(baris, { onConflict: 'nip' }));
  return baris;
}

export async function ubahStatusMaster(nip, status) {
  if (!STATUS_MASTER.includes(status)) throw new Error('Status harus ASN atau BLUD');
  cek(await supabase.from('master_staff')
    .update({ status, sumber: 'manual', diperbarui_pada: new Date().toISOString() }).eq('nip', nip));
}

export async function hapusMaster(nip) {
  cek(await supabase.from('master_staff').delete().eq('nip', nip));
}

export async function hapusSemuaMaster() {
  cek(await supabase.from('master_staff').delete().neq('nip', ''));
}

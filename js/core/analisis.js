// ============================================================
// js/core/analisis.js
// Perhitungan murni (tanpa tampilan, tanpa database) untuk Dashboard:
//   hitungKartu          angka ringkasan di atas tabel
//   periksaKelengkapan   pegawai yang ada di satu sisi saja (master / data bulan / sumber)
//   kelengkapanKeTsv     salin daftar ke Excel
// ============================================================

import { jenisDari } from './jenisPegawai.js';

const jumlahKode = (p, awalan) => [1, 2, 3, 4].reduce((s, n) => s + (p[awalan + n] || 0), 0);
const urutNama = (a, b) => String(a.nama).localeCompare(String(b.nama), 'id') || String(a.nip).localeCompare(String(b.nip));

/**
 * Kartu ringkasan untuk daftar pegawai yang sedang tampil.
 * Tiap jenis masalah dihitung dua cara: berapa orang, dan berapa kali (hari) terjadi.
 * "Bermasalah" = punya minimal satu hari terlambat, pulang cepat, TMK, atau tanpa catatan.
 * `jenis` pada tiap pegawai harus sudah terisi ('ASN' atau 'BLUD').
 */
export function hitungKartu(daftar) {
  const k = {
    total: daftar.length, asn: 0, blud: 0, bermasalah: 0, perluDicek: 0,
    terlambat: { orang: 0, kali: 0 }, pulangCepat: { orang: 0, kali: 0 },
    tmk: { orang: 0, kali: 0 }, noRecord: { orang: 0, kali: 0 },
  };
  const tambah = (sasaran, n) => { if (n > 0) { sasaran.orang++; sasaran.kali += n; } };
  for (const p of daftar) {
    if (p.jenis === 'BLUD') k.blud++; else k.asn++;
    const tl = jumlahKode(p, 'TL');
    const psw = jumlahKode(p, 'PSW');
    const tmk = p.TMK || 0;
    const nr = p.noRecord || 0;
    tambah(k.terlambat, tl);
    tambah(k.pulangCepat, psw);
    tambah(k.tmk, tmk);
    tambah(k.noRecord, nr);
    if (tl + psw + tmk + nr > 0) k.bermasalah++;
    if ((p.jadwalBerbeda || 0) + (p.scanMenyimpang || 0) > 0) k.perluDicek++;
  }
  return k;
}

/**
 * Bandingkan pegawai pada data bulan itu dengan Master staff dan antar sumber.
 *
 * @param pegawaiBulan [{ nip, nama, adaPraktis, adaPresensi }] seluruh pegawai pada data bulan itu
 * @param master       [{ nip, nama, status }] isi master_staff (boleh kosong)
 */
export function periksaKelengkapan(pegawaiBulan, master) {
  const peta = new Map((master ?? []).map(m => [m.nip, m.status]));
  const masterTersedia = (master ?? []).length > 0;
  const adaPraktisBulan = pegawaiBulan.some(p => p.adaPraktis);
  const adaPresensiBulan = pegawaiBulan.some(p => p.adaPresensi);
  const dalamData = new Set(pegawaiBulan.map(p => p.nip));

  const tanpaMaster = masterTersedia
    ? pegawaiBulan.filter(p => !peta.has(p.nip)).map(p => ({ nip: p.nip, nama: p.nama })).sort(urutNama)
    : [];
  const tanpaData = masterTersedia
    ? master.filter(m => !dalamData.has(m.nip)).map(m => ({ nip: m.nip, nama: m.nama, status: m.status })).sort(urutNama)
    : [];

  // PRAKTIS hanya dipakai ASN. Pegawai yang di master berstatus BLUD tetapi punya data PRAKTIS
  // hampir pasti salah status di master.
  const bludAdaPraktis = pegawaiBulan
    .filter(p => p.adaPraktis && peta.get(p.nip) === 'BLUD')
    .map(p => ({ nip: p.nip, nama: p.nama })).sort(urutNama);

  // Perbandingan antar sumber hanya bermakna bila sumber itu memang ada pada bulan tersebut.
  const asn = pegawaiBulan.filter(p => jenisDari(p.nip, peta) === 'ASN');
  const asnTanpaPresensi = adaPresensiBulan
    ? asn.filter(p => !p.adaPresensi).map(p => ({ nip: p.nip, nama: p.nama })).sort(urutNama) : [];
  const asnTanpaPraktis = adaPraktisBulan
    ? asn.filter(p => !p.adaPraktis).map(p => ({ nip: p.nip, nama: p.nama })).sort(urutNama) : [];

  const perluDiperiksa = tanpaMaster.length + tanpaData.length + bludAdaPraktis.length
    + asnTanpaPresensi.length + asnTanpaPraktis.length;
  return {
    masterTersedia, adaPraktisBulan, adaPresensiBulan, jumlahPegawai: pegawaiBulan.length,
    tanpaMaster, tanpaData, bludAdaPraktis, asnTanpaPresensi, asnTanpaPraktis, perluDiperiksa,
  };
}

/** Teks tab-terpisah untuk ditempel ke Excel. Format kolom NIP sebagai Teks di Excel. */
export function kelengkapanKeTsv(daftar) {
  const bersih = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  const adaStatus = daftar.some(x => x.status);
  const judul = adaStatus ? ['NIP', 'Nama', 'Status master'] : ['NIP', 'Nama'];
  const baris = daftar.map(x => {
    const kolom = adaStatus ? [x.nip, x.nama, x.status ?? ''] : [x.nip, x.nama];
    return kolom.map(bersih).join('\t');
  });
  return [judul.join('\t'), ...baris].join('\r\n');
}

// ============================================================
// js/core/jenisPegawai.js
// Jenis pegawai (ASN atau BLUD / non-ASN) untuk tampilan dan filter.
//
// Urutan penentuan:
//   1. Status di Master staff (tabel master_staff), bila NIP-nya terdaftar di sana.
//   2. Bila tidak terdaftar atau master tidak terbaca: awalan NIP.
//      Awalan huruf T atau B = BLUD (non-ASN); angka saja = ASN.
// Jenis hanya dipakai untuk tampilan, filter, dan pemeriksaan. Perhitungan status
// kehadiran (HN, TL, PSW, dan seterusnya) tidak bergantung padanya.
// ============================================================

import { jenisPegawai as jenisDariAwalan } from './normalize.js';
import { muatMaster } from './masterStaff.js';

export const JENIS = ['ASN', 'BLUD'];
export const LABEL_JENIS = { ASN: 'ASN', BLUD: 'BLUD (non-ASN)' };

/** 'ASN' atau 'BLUD'. `peta` adalah Map nip -> status dari master (boleh kosong atau tidak diberikan). */
export function jenisDari(nip, peta) {
  const status = peta?.get(nip);
  if (status === 'ASN' || status === 'BLUD') return status;
  return jenisDariAwalan(nip) === 'NONASN' ? 'BLUD' : 'ASN';
}

/** Jenis menurut awalan NIP saja (untuk membandingkan dengan master). */
export const jenisDariNip = nip => (jenisDariAwalan(nip) === 'NONASN' ? 'BLUD' : 'ASN');

/**
 * Baca master staff. Tidak pernah melempar galat: bila tabel belum ada atau tidak terbaca,
 * hasilnya `tersedia: false` dan halaman memakai awalan NIP.
 * @returns {{ peta: Map<string,string>, master: object[], tersedia: boolean }}
 */
export async function muatPetaJenis() {
  try {
    const master = await muatMaster();
    return { peta: new Map(master.map(m => [m.nip, m.status])), master, tersedia: master.length > 0 };
  } catch (e) {
    console.warn('Master staff tidak terbaca; jenis pegawai memakai awalan NIP.', e);
    return { peta: new Map(), master: [], tersedia: false };
  }
}

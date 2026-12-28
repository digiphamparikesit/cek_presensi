// ============================================================
// js/core/normalize.js
// ============================================================

import { NILAI_KOSONG, SHIFT_MAP } from '../config.js';

export function kosong(v) {
  if (v == null) return true;
  return NILAI_KOSONG.has(String(v).trim());
}

/**
 * NIP ASN      : hanya angka, mis. 197508922024...
 * NIP non-ASN  : satu huruf T atau B di depan lalu angka, mis. T1985082014... / B1985202023...
 * Awalan huruf DIPERTAHANKAN (huruf besar). Karakter lain (spasi, titik, tanda hubung) dibuang.
 * Hasil kosong ('') bila tidak ada angka sama sekali.
 */
export function normalisasiNip(val) {
  const s = String(val ?? '').trim().toUpperCase();
  const awalan = /^[TB]/.test(s) ? s[0] : '';
  const angka = (awalan ? s.slice(1) : s).replace(/\D/g, '');
  return angka ? awalan + angka : '';
}

/** 'NONASN' bila NIP diawali T/B, selain itu 'ASN'. */
export function jenisPegawai(nip) {
  return /^[TB]/i.test(String(nip ?? '').trim()) ? 'NONASN' : 'ASN';
}

export const adalahNonAsn = nip => jenisPegawai(nip) === 'NONASN';

/** true bila NIP berbentuk benar: ASN = angka saja, non-ASN = T/B + angka. */
export function nipBerpola(nip) {
  return /^[TB]?\d+$/i.test(String(nip ?? ''));
}

export function normalisasiTanggal(val, periode) {
  if (kosong(val)) return null;
  if (val instanceof Date && !isNaN(val)) return toIsoDate(val);
  
  const s = String(val).trim();
  const tahun = (String(periode ?? '').match(/\d{4}/) ?? [])[0] ?? String(new Date().getFullYear());

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;

  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;

  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (m) return `${tahun}-${pad2(m[2])}-${pad2(m[1])}`;

  const bulan = {
    januari:'01', jan:'01', februari:'02', feb:'02', maret:'03', mar:'03',
    april:'04', apr:'04', mei:'05', may:'05', juni:'06', jun:'06',
    juli:'07', jul:'07', agustus:'08', agu:'08', aug:'08',
    september:'09', sep:'09', oktober:'10', okt:'10', oct:'10',
    november:'11', nov:'11', desember:'12', des:'12', dec:'12',
  };
  m = s.toLowerCase().match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (m && bulan[m[2]]) return `${m[3]}-${bulan[m[2]]}-${pad2(m[1])}`;

  return null;
}

export function normalisasiJam(val) {
  if (kosong(val)) return null;
  if (val instanceof Date && !isNaN(val)) {
    return `${pad2(val.getHours())}:${pad2(val.getMinutes())}:${pad2(val.getSeconds())}`;
  }

  let s = String(val).trim();
  // Tanggal + jam ("2026-11-01 07:25:00"): ambil bagian jamnya
  const dt = s.match(/^\d{4}-\d{1,2}-\d{1,2}[ T](\d{1,2}[:.]\d{2}(?:[:.]\d{2})?)/);
  if (dt) s = dt[1];
  const m = s.match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/);
  if (m) {
    const jam = +m[1], men = +m[2], det = +(m[3] ?? 0);
    if (jam > 23 || men > 59 || det > 59) return null;
    return `${pad2(jam)}:${pad2(men)}:${pad2(det)}`;
  }

  const num = Number(s);
  if (!isNaN(num) && num >= 0 && num < 1) {
    const total = Math.round(num * 86400);
    const h = Math.floor(total / 3600);
    const i = Math.floor((total % 3600) / 60);
    const d = total % 60;
    return `${pad2(h)}:${pad2(i)}:${pad2(d)}`;
  }
  return null;
}

export function normalisasiPersen(val) {
  if (kosong(val)) return 0;
  const n = Number(String(val).replace('%', '').replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
}

export function jamKeMenit(val) {
  if (kosong(val)) return null;
  const norm = normalisasiJam(val);
  if (!norm) return null;
  const [h, m, s = 0] = norm.split(':').map(Number);
  return h * 60 + m + s / 60;
}

export function normalisasiShiftNama(nama) {
  if (kosong(nama)) return null;
  const key = String(nama).toUpperCase().trim();
  return SHIFT_MAP[key] ?? null;
}

function pad2(n) { return String(n).padStart(2, '0'); }
function toIsoDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

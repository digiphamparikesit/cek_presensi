// ============================================================
// js/ui/dialogKoreksi.js   (Modul 12)
// Kotak dialog "Koreksi jam" untuk satu pegawai pada satu hari.
// Tidak tahu apa-apa soal penyimpanan: semua dilakukan lewat fungsi
// yang diberikan pemanggil (pratinjau, onSimpan, onHapus).
// ============================================================

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const persen = n => `${Number(n ?? 0).toFixed(2)}%`;

const KETERANGAN_KEADAAN = {
  tercermin: 'Data terbaru sudah memuat jam yang sama dengan koreksi ini. Koreksi tidak diperlukan lagi dan boleh dihapus.',
  berubah: 'Data berubah sejak koreksi ini dibuat dan belum sama dengan koreksi. Periksa ulang, lalu simpan kembali atau hapus.',
};

/**
 * @param o {
 *   judul, rujukan: [[label, nilai], ...],
 *   awal: { masuk, keluar, catatan }, ada: boolean, keadaan: 'aktif'|'tercermin'|'berubah'|null,
 *   pratinjau(masuk, keluar) -> { galat? , setelah:{kode,potongan}, praktis:{status,potongan}, konflik:[kode] },
 *   onSimpan({masuk, keluar, catatan}) -> Promise (melempar Error bila gagal),
 *   onHapus() -> Promise,
 *   konfirmasiHapus() -> boolean (opsional)
 * }
 * @returns { tutup }
 */
export function bukaDialogKoreksi(o) {
  const sebelumnya = document.activeElement;
  const latar = document.createElement('div');
  latar.className = 'modal-latar';
  latar.dataset.modal = 'koreksi';

  const baris = (o.rujukan ?? []).map(([k, v]) =>
    `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  const info = o.ada && KETERANGAN_KEADAAN[o.keadaan]
    ? `<p class="md-info md-info-${esc(o.keadaan)}">${esc(KETERANGAN_KEADAAN[o.keadaan])}</p>` : '';

  latar.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mdJudul">
      <h2 id="mdJudul">${esc(o.judul)}</h2>
      ${info}
      <table class="md-rujukan"><tbody>${baris}</tbody></table>

      <div class="md-isian">
        <div>
          <label for="mdMasuk">Jam masuk koreksi</label>
          <input id="mdMasuk" type="text" autocomplete="off" spellcheck="false" placeholder="mis. 07:30">
        </div>
        <div>
          <label for="mdKeluar">Jam keluar koreksi</label>
          <input id="mdKeluar" type="text" autocomplete="off" spellcheck="false" placeholder="mis. 14:35">
        </div>
      </div>
      <p class="md-petunjuk">Format JJ:MM atau JJ:MM:DD. Kosongkan bagian yang tidak dikoreksi.</p>

      <label for="mdCatatan">Catatan alasan (wajib)</label>
      <textarea id="mdCatatan" rows="2" placeholder="mis. Jam pulang diperbaiki di aplikasi PRAKTIS tanggal 3 Desember"></textarea>

      <div class="md-pratinjau" id="mdPratinjau" aria-live="polite"></div>
      <p class="md-galat" id="mdGalat" role="alert" hidden></p>

      <div class="md-aksi">
        <button type="button" class="btn btn-primary" id="mdSimpan">Simpan koreksi</button>
        ${o.ada ? '<button type="button" class="btn btn-danger" id="mdHapus">Hapus koreksi</button>' : ''}
        <button type="button" class="btn" id="mdBatal">Batal</button>
      </div>
    </div>`;
  document.body.appendChild(latar);

  const $ = id => latar.querySelector('#' + id);
  const masuk = $('mdMasuk'), keluar = $('mdKeluar'), catatan = $('mdCatatan');
  masuk.value = o.awal?.masuk ?? '';
  keluar.value = o.awal?.keluar ?? '';
  catatan.value = o.awal?.catatan ?? '';

  let tertutup = false;
  function tutup() {
    if (tertutup) return;
    tertutup = true;
    document.removeEventListener('keydown', saatTombol, true);
    latar.remove();
    if (sebelumnya && sebelumnya.focus) sebelumnya.focus();
  }

  function tampilGalat(teks) {
    const el = $('mdGalat');
    el.textContent = teks ?? '';
    el.hidden = !teks;
  }

  function segarkanPratinjau() {
    const el = $('mdPratinjau');
    if (!masuk.value.trim() && !keluar.value.trim()) {
      el.innerHTML = '<span class="md-redup">Isi jam masuk atau keluar untuk melihat hasilnya.</span>';
      return;
    }
    let p;
    try {
      p = o.pratinjau(masuk.value, keluar.value);
    } catch (e) {
      el.innerHTML = `<span class="md-galat-kecil">${esc(e.message)}</span>`;
      return;
    }
    const sama = p.setelah.kode === p.praktis.status &&
      Math.abs((p.setelah.potongan ?? 0) - (p.praktis.potongan ?? 0)) < 0.001;
    el.innerHTML = `
      <div class="md-hasil">
        <div><span class="md-label">Setelah koreksi</span><strong>${esc(p.setelah.kode)}</strong> · ${esc(persen(p.setelah.potongan))}</div>
        <div><span class="md-label">PRAKTIS</span><strong>${esc(p.praktis.status || '-')}</strong> · ${esc(persen(p.praktis.potongan))}</div>
        <div><span class="md-banding ${sama ? 'sama' : 'beda'}">${sama ? 'Sama dengan PRAKTIS' : 'Berbeda dari PRAKTIS'}</span></div>
      </div>
      ${p.konflik?.length ? `<div class="md-konflik">Konflik yang masih ada: ${esc(p.konflik.join(', '))}</div>` : ''}`;
  }

  async function simpan() {
    tampilGalat('');
    $('mdSimpan').disabled = true;
    try {
      await o.onSimpan({ masuk: masuk.value, keluar: keluar.value, catatan: catatan.value });
      tutup();
    } catch (e) {
      tampilGalat(e.message || 'Koreksi gagal disimpan.');
      $('mdSimpan').disabled = false;
    }
  }

  async function hapus() {
    if (o.konfirmasiHapus && !o.konfirmasiHapus()) return;
    try {
      await o.onHapus();
      tutup();
    } catch (e) {
      tampilGalat(e.message || 'Koreksi gagal dihapus.');
    }
  }

  function saatTombol(e) {
    if (e.key === 'Escape') { e.preventDefault(); tutup(); return; }
    if (e.key !== 'Tab') return;
    const fokus = [...latar.querySelectorAll('input, textarea, button:not([disabled])')];
    if (!fokus.length) return;
    const awal = fokus[0], akhir = fokus[fokus.length - 1];
    if (e.shiftKey && document.activeElement === awal) { e.preventDefault(); akhir.focus(); }
    else if (!e.shiftKey && document.activeElement === akhir) { e.preventDefault(); awal.focus(); }
  }

  masuk.addEventListener('input', segarkanPratinjau);
  keluar.addEventListener('input', segarkanPratinjau);
  $('mdSimpan').addEventListener('click', simpan);
  $('mdBatal').addEventListener('click', tutup);
  if (o.ada) $('mdHapus').addEventListener('click', hapus);
  latar.addEventListener('mousedown', e => { if (e.target === latar) tutup(); });
  document.addEventListener('keydown', saatTombol, true);

  segarkanPratinjau();
  (masuk.value ? catatan : masuk).focus();
  return { tutup };
}

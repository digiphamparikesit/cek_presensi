import { masuk, keluar, sesi, adalahAdmin, supabase } from '../core/supabase.js';

const $ = id => document.getElementById(id);

function tampilPesan(teks) {
  $('pesan').textContent = teks;
  $('pesan').hidden = !teks;
}

async function init() {
  // sudah login dan admin: langsung ke dashboard
  if ((await sesi()) && (await adalahAdmin())) {
    location.href = 'dashboard.html';
    return;
  }

  $('formLogin').addEventListener('submit', async e => {
    e.preventDefault();
    tampilPesan('');
    $('btnMasuk').disabled = true;

    const { error } = await masuk($('email').value.trim(), $('password').value);
    if (error) {
      tampilPesan('Email atau kata sandi salah.');
      $('btnMasuk').disabled = false;
      return;
    }
    if (!(await adalahAdmin())) {
      await supabase.auth.signOut();
      tampilPesan('Akun ini tidak terdaftar sebagai admin.');
      $('btnMasuk').disabled = false;
      return;
    }
    location.href = 'dashboard.html';
  });
}

init().catch(e => {
  console.error(e);
  tampilPesan('Gagal terhubung ke Supabase. Periksa URL dan key di js/core/supabase.js.');
});

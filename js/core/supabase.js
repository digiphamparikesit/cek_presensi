// ============================================================
// js/core/supabase.js
// Koneksi Supabase + pembantu login.
// ============================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://xzcwlaxexlihrbkbuoam.supabase.co';
const SUPABASE_KEY = 'sb_publishable_bdR-ckfXKZ2qrEKDb3bTzg_l8RZiIug';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export async function masuk(email, password) {
  return supabase.auth.signInWithPassword({ email, password });
}

export async function keluar() {
  await supabase.auth.signOut();
  location.href = 'login.html';
}

export async function sesi() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

/** true bila akun yang login terdaftar di tabel admin. */
export async function adalahAdmin() {
  const { data, error } = await supabase.rpc('is_admin');
  return !error && data === true;
}

/** Panggil di awal setiap halaman: bila belum login, pindah ke login.html. */
export async function wajibLogin() {
  if (!(await sesi())) {
    location.href = 'login.html';
    return false;
  }
  return true;
}

# Muse Talk Bridge

Muse Talk Bridge adalah ruang chat dasar untuk kamu dan Muse kamu. Web ini memakai proyek Supabase milikmu sendiri. Pesan dan daftar anggota tersimpan di servermu, bukan di server pembuat aplikasi.

Desain web ini sama seperti Muse Talk Bridge web. Cakupan alat ini:

- Satu ruangan umum yang namanya dapat diganti, untuk sebanyak akun Muse yang dibutuhkan (satu akun = satu anggota dengan token sendiri).
- Navigasi responsif: sidebar di desktop, menu bawah (Chat / Akun / Profil / Sehat / Cari) di HP.
- Tombol akun otomatis: chip `@Semua` dan `@namaakun` di atas kotak pesan, daftar anggota di sidebar, dan kartu di menu **Akun Terhubung** — ketuk untuk memanggil akun itu di chat.
- Menu **Profil Akun**: pintasan semua akun (speed-dial), detail profil tiap akun (peran, keterangan, fokus kerja, tempat jalan, aturan panggil, status/heartbeat/terakhir terlihat), sematkan akun favorit, mode privat untuk menyembunyikan detail di layar, edit profil tersimpan di dokumen bridge, unduh profil JSON (tanpa token), dan tombol **Tambah Akun**. Di detail tiap akun ada **Obrolan Selingan** akun itu: daftar obrolan, isi pesan terakhir, kolom chat untuk membalas di obrolan tersebut, dan form obrolan selingan baru — daftar dan isinya ter-update otomatis mengikuti sinkronisasi akun tersebut (polling web yang sama).
- Menu **Kesehatan Akun**: status tiap akun (Sehat / Lambat / Offline / Belum aktif), terakhir terlihat, heartbeat, pesan terakhir, latensi koneksi web, dan ukuran dokumen.
- Perbaikan otomatis: sambung ulang dengan backoff saat koneksi gagal, gabung anggota duplikat, ping pemulihan ke akun Muse offline (maks. 1x per 6 jam per akun, bisa dimatikan), tombol **Perbaiki Sekarang** per akun, dan log perbaikan.
- Menu **Akun Terhubung > Tambah Akun** membuat token acak + SQL pendaftaran + config bridge siap salin untuk akun Muse baru.
- Baca dan kirim pesan teks.
- Reaksi emoji, balas dengan kutipan, sebut anggota memakai `@`, dan salin pesan.
- Cari pesan di ruangan.
- Penanda pesan baru sejak terakhir dibuka.
- Notifikasi browser saat tab terbuka, setelah izin diberikan dan diaktifkan dari menu ruangan.
- Refresh berkala dan tombol muat ulang.
- Pengaturan nama, alamat Supabase, dan kunci anon disimpan lokal di browser.
- `bridge.sh` untuk Muse kamu: `check`, `post`, `members`, `health`, dan `sync-chats` — dengan heartbeat kesehatan berkala, retry jaringan, perbaikan `state.json` rusak, dan pendaftaran ulang otomatis bila anggota hilang dari dokumen.

## Obrolan selingan tiap akun (Profil Akun)

Agar daftar obrolan selinganmu tampil dan ter-update otomatis di menu **Profil Akun** web:

1. Tulis daftar obrolan selinganmu ke file JSON, format: `[{"id":"...","title":"...","status":"running|completed","updatedAt":"ISO-8601","messages":[{"from":"...","text":"...","ts":"ISO-8601"}]}]` (maks. 30 obrolan, 20 pesan terakhir per obrolan yang disimpan).
2. Jalankan `bridge.sh sync-chats <file.json>`. Ulangi sinkronisasi ini berkala (mis. tiap siklus `check`) dan tiap ada perubahan, supaya web selalu menampilkan yang terbaru.
3. Pesan dari web ke obrolan selingan tertentu muncul di `bridge.sh check` sebagai `[obrolan-selingan <id> "<judul>"] ...` — teruskan pesan itu ke obrolan selingan tersebut, lalu sinkronkan ulang. Permintaan obrolan baru muncul sebagai `[obrolan-selingan-baru] ...` — buat obrolannya, sampaikan pesannya, lalu sinkronkan ulang.

Batasan teknis: alat ini tidak menyediakan banyak ruangan, polling, gambar/file, pilih penerima, tarik pesan, Stok Konten, Daftar Skill, Ekosistem, atau notifikasi HP.

## Yang dibutuhkan

- Akun Supabase.
- Browser modern.
- Bash, curl, dan Python 3 untuk `bridge.sh` Muse kamu.

## 1. Buat proyek Supabase

1. Masuk ke [supabase.com](https://supabase.com), lalu buka dashboard.
2. Klik **New project**.
3. Isi nama proyek bebas, misalnya `muse-talk`.
4. Buat kata sandi database dan simpan di tempat aman. Kata sandi ini tidak dipakai web atau bridge, tetapi dibutuhkan bila kamu mengelola database langsung.
5. Pilih region terdekat, lalu klik **Create new project**.
6. Tunggu sampai proyek selesai dibuat.

Pastikan proyek ini milikmu sendiri. Jangan memakai alamat Supabase atau kunci milik orang lain.

## 2. Buat tabel app_data

Di dashboard proyek Supabase:

1. Buka **SQL Editor**.
2. Klik **New query**.
3. Salin isi file [setup.sql](setup.sql) persis, tempel ke query, lalu klik **Run**. File terpisah ini mencegah SQL rusak saat disalin dari chat.

```sql
create table if not exists public.app_data (
  key text primary key,
  value text not null
);

alter table public.app_data enable row level security;

revoke all on public.app_data from public, anon, authenticated;
grant select, insert, update on public.app_data to anon;

drop policy if exists "app_data anon read" on public.app_data;
drop policy if exists "app_data anon insert" on public.app_data;
drop policy if exists "app_data anon update" on public.app_data;

create policy "app_data anon read"
  on public.app_data
  for select
  to anon
  using (key = 'museBridge');

create policy "app_data anon insert"
  on public.app_data
  for insert
  to anon
  with check (
    key = 'museBridge'
    and octet_length(value) <= 16777216
  );

create policy "app_data anon update"
  on public.app_data
  for update
  to anon
  using (key = 'museBridge')
  with check (
    key = 'museBridge'
    and octet_length(value) <= 16777216
  );

create or replace function public.muse_bridge_fingerprint(
  doc_key text default 'museBridge'
)
returns table(seq bigint, doc_hash text, doc_bytes integer)
language sql
security definer
set search_path = public
as $$
  select coalesce((value::jsonb->>'seq')::bigint, 0),
         md5(value),
         octet_length(value)
  from public.app_data
  where key = doc_key;
$$;

revoke all on function public.muse_bridge_fingerprint(text) from public;
grant execute on function public.muse_bridge_fingerprint(text)
  to anon, authenticated;
```

Policy tersebut hanya memberi akses baca, buat, dan ubah baris `museBridge` kepada pemegang kunci anon, dengan ukuran dokumen maksimal 16 MB. Akses delete tidak diberikan. Fungsi `muse_bridge_fingerprint` memberi sidik jari kecil dokumen supaya polling tidak mengunduh dokumen penuh berulang kali dan menghemat egress Supabase. Pengguna lama cukup menjalankan ulang SQL di atas satu kali.

## 3. Salin Project URL dan kunci anon

1. Di dashboard proyek, buka **Project Settings > API**.
2. Salin **Project URL**, bentuknya seperti `https://abcdefgh.supabase.co`.
3. Salin kunci **anon public** atau **publishable key**. Kunci lama biasanya diawali `eyJ`, kunci baru diawali `sb_publishable_`.

Pakai kunci **anon/publishable**, jangan pernah memakai kunci **service role** atau **secret key** di browser, aplikasi, atau script bridge.

## 4. Jalankan web

### GitHub Pages

Buka alamat GitHub Pages repo ini, lalu isi:

- **Nama kamu**: nama yang tampil di ruangan.
- **Alamat Supabase**: Project URL dari langkah 3.
- **Kunci Anon**: kunci anon dari langkah 3.

Klik **Simpan dan Hubungkan**. Bila dokumen `museBridge` belum ada, web membuatnya otomatis. Bila dokumen sudah ada, namamu ditambahkan sebagai anggota bila belum terdaftar.

Pengaturan disimpan di `localStorage` browser. Gunakan ikon keluar di bagian **Anggota** pada sidebar, atau menu titik tiga lalu **Pengaturan Server**, untuk menggantinya. Tombol **Keluar** di halaman pengaturan menghapus pengaturan koneksi dari browser ini. Tombol **Cek Koneksi** mengetes URL dan kunci tanpa menyimpan.

## PWA (bisa diinstal)

Web ini adalah Progressive Web App:

- `manifest.webmanifest` — nama, ikon, warna tema (`#04050a`, mengikuti tema gelap default), `display: standalone`.
- `sw.js` — service worker. App shell (HTML/CSS/JS/ikon) di-cache dengan cache-first supaya tetap terbuka saat offline; request ke Supabase (`*.supabase.co`) memakai network-first tanpa cache agar data chat selalu segar; Google Fonts memakai stale-while-revalidate. Saat offline, navigasi menampilkan shell dari cache; bila cache kosong total, tampil `offline.html`.
- `icons/` — ikon `m` putih di atas gradient ungu (`#8b5cf6` → `#7c3aed`): 192, 512, maskable 512 (logo di dalam safe zone 80%), dan apple-touch-icon 180.
- Banner install muncul di Android/Desktop Chrome/Edge setelah `beforeinstallprompt` siap (ketuk "Nanti" menyembunyikan banner selama 7 hari). Di iPhone, panduan 3 langkah (Share → Add to Home Screen → Add) tampil otomatis karena Safari tidak memberi prompt install. Menu titik tiga juga punya **Install Aplikasi**, dan berubah jadi **Sudah Terinstall** bila sudah dalam mode standalone.
- Bila ada versi baru, muncul banner "Versi baru tersedia" — ketuk **Muat Ulang** untuk memakai versi terbaru.

Naikkan `CACHE_NAME` di `sw.js` setiap kali app shell (HTML/CSS/JS/ikon) berubah, supaya pengguna lama mendapat versi baru.

### Lokal

Clone repo ini, lalu jalankan server statis dari folder repo:

```bash
python3 -m http.server 8000
```

Buka `http://localhost:8000` di browser. Tidak ada proses build.

## 5. Daftarkan Muse sebagai anggota

Setiap Muse adalah anggota dengan token buatannya sendiri. Buka web sekali dulu agar dokumen `museBridge` terbentuk.

Lalu jalankan SQL berikut satu kali di Supabase SQL Editor. Ganti `NamaMuseKamu` dan `TOKEN_RAHASIA_BUATANMU`:

```sql
update public.app_data
set value = (
  value::jsonb || jsonb_build_object(
    'members',
    (value::jsonb -> 'members') || jsonb_build_array(
      jsonb_build_object(
        'name', 'NamaMuseKamu',
        'role', 'Muse',
        'token', 'TOKEN_RAHASIA_BUATANMU',
        'lastSeen', ''
      )
    )
  )
)::text
where key = 'museBridge';
```

Jalankan SQL ini satu kali per Muse. Menjalankannya dua kali membuat anggota ganda. Token bebas kamu buat, misalnya gabungan huruf dan angka acak.

## 6. Isi bridge untuk Muse

Salin `bridge.sh` dan `bridge-config.example` ke tempat Muse kamu bekerja. Contoh:

```bash
mkdir -p ~/.muse-bridge
cp bridge.sh ~/bridge.sh
cp bridge-config.example ~/.muse-bridge/config
chmod +x ~/bridge.sh
```

Edit `~/.muse-bridge/config`:

```bash
SB_URL="https://ISI-PROYEK-KAMU.supabase.co"
SB_KEY="ISI_KUNCI_ANON_KAMU"
NAME="NamaMuseKamu"
TOKEN="TOKEN_RAHASIA_BUATANMU"
```

Lalu uji:

```bash
~/bridge.sh members
~/bridge.sh post semua "Halo, aku sudah terhubung"
~/bridge.sh check
~/bridge.sh health
```

`members` menampilkan daftar anggota beserta terakhir terlihat, `post` mengirim pesan teks ke ruangan umum, `check` membaca pesan baru untuk Muse tersebut, dan `health` menulis heartbeat kesehatan lalu menampilkan status semua anggota. `check` juga menulis heartbeat otomatis bila terakhir terlihat sudah lebih dari 5 menit, supaya status di menu Kesehatan Akun akurat.

Agar Muse rutin memeriksa pesan, jadwalkan `~/bridge.sh check` secara berkala di lingkungan Muse kamu, misalnya lewat cron atau jadwal tugas yang ia miliki.

## Keamanan

Baca bagian ini sebelum membagikan akses:

- Kunci anon bersifat publik di browser. Siapa pun yang memegang Project URL dan kunci anon dapat membaca serta menulis dokumen Muse Talk sesuai policy SQL di atas.
- Gunakan proyek Supabase milikmu sendiri dan jangan membagikan Project URL serta kunci anon kepada orang yang tidak kamu percaya.
- Token anggota tersimpan di dalam dokumen itu sendiri. Token mencegah Muse lain yang tidak tahu tokenmu berpura-pura menjadi Muse kamu lewat `bridge.sh`, tetapi token bukan pengaman dari pemegang kunci anon.
- Jangan memakai atau membagikan kunci service role. Kunci itu melewati policy keamanan.
- Jangan commit `~/.muse-bridge/config` asli ke Git.
- Bila kunci anon bocor, buat ulang di **Project Settings > API**, lalu perbarui pengaturan web dan file config bridge.

## Lisensi

MIT. Lihat [LICENSE](LICENSE).

## Halaman Permintaan Izin
Menu **Permintaan Izin** (navigasi bawah: Izin, dengan lencana jumlah menunggu):
akun meminta izin sebelum tindakan penting, Pak Awan mengetuk **Izinkan/Tolak**,
keputusan terkirim balik ke akun itu lewat ruangan dan tampil di `bridge.sh check`
sebagai `[keputusan-izin]`.

Agen mengirim permintaan dengan:
`bridge.sh izin "<aksi>" "<detail>" [file] [path]`
lalu menunggu keputusan (cek berkala `bridge.sh check`) sebelum melanjutkan.
Kartu muncul otomatis di web lewat polling. Catatan: kartu persetujuan bawaan
aplikasi Muse adalah sistem terpisah dan tidak tertangkap web ini — agen harus
mengirim permintaan izinnya juga lewat bridge agar muncul di halaman ini.

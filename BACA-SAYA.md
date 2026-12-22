# MindCare versi server

Butuh Node.js 18 atau lebih baru (https://nodejs.org). Tidak ada pustaka lain yang perlu dipasang.

## Mencoba di laptop

1. Buka folder ini di VS Code, lalu buka Terminal.
2. Jalankan `node server.js --coba`
3. Buka http://127.0.0.1:3000

Mode coba hanya bisa dibuka dari laptop itu. Pendaftaran konsultan terbuka untuk siapa saja dan verifikasi dua langkah tidak wajib. Datanya terpisah di folder `data-coba`. Jangan memasukkan cerita asli.

Untuk mencoba sebagai mahasiswa dan konsultan sekaligus, pakai satu jendela biasa dan satu jendela penyamaran (incognito). Tab di jendela yang sama memakai login yang sama.

Uji keamanan: `node uji-keamanan.js`

## Memakai sungguhan

Minta bantuan tim TI kampus untuk langkah ini.

1. Siapkan server dengan domain dan HTTPS, misalnya Caddy atau Nginx di depan MindCare.
2. Buat kunci enkripsi, lalu simpan di pengelola rahasia, terpisah dari cadangan data:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. Jalankan dengan pengaturan ini:

   ```
   MINDCARE_KUNCI=<kunci>  HTTPS=1  TRUST_PROXY=1  PORT=3000  node server.js
   ```

4. Saat pertama kali jalan, terminal menampilkan dua kode undangan. Berikan kepada Faiz dan Diza lewat jalur pribadi. Mereka mengisinya di Daftar > Konsultan, lalu memasang verifikasi dua langkah.
5. Pastikan proxy meneruskan header `Host` asli dan menambahkan `X-Forwarded-For`. Port 3000 jangan dibuka langsung ke internet.

Contoh Caddyfile:

```
mindcare.kampus.ac.id {
    reverse_proxy 127.0.0.1:3000
}
```

| Pengaturan | Arti | Awal |
|---|---|---|
| `HAPUS_HARI` | Tiket selesai dihapus setelah sekian hari | 180 |
| `WAJIB_2FA` | Konsultan wajib verifikasi dua langkah | 1 |
| `DATA_DIR` | Folder data | `data` |
| `IP_HEADER` | Header berisi IP asli pengunjung, khusus hosting seperti Render | kosong |

## Kalau konsultan lupa kata sandi atau kehilangan HP

Hentikan server, lalu jalankan `node server.js reset-konsultan email@konsultan`. Pastikan dulu orangnya benar.

## Yang wajib dijaga

- **Kunci enkripsi.** Hilang berarti data tidak bisa dibuka lagi. Bocor bersama berkas data berarti data terbaca.
- **Hosting harus punya penyimpanan tetap.** Hosting gratis yang menghapus berkas saat server tidur akan menghilangkan data.
- Cadangan harian dibuat di folder data dan disimpan 7 hari. Salin juga ke tempat lain yang aman.
- Perbarui Node.js secara rutin.

## Batasnya

- Cocok untuk skala jurusan, satu server. Untuk ribuan tiket aktif, pindahkan ke database seperti PostgreSQL.
- Pengelola server yang memegang kunci secara teknis bisa membuka data.
- Belum ada notifikasi email atau WhatsApp.
- `uji-keamanan.js` hanya memeriksa celah yang sudah dikenal. Itu bukan pengganti uji keamanan oleh pihak lain.

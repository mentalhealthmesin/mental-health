# MindCare

Mechanical Engineering Integrated Digital Care

| Bagian | Dipasang di | Untuk |
|---|---|---|
| `docs/` | GitHub Pages | Demo. Data hanya di browser masing-masing |
| `server.js` dan `public/` | Hosting yang menjalankan Node.js | Layanan sungguhan |

GitHub Pages tidak bisa menjalankan `server.js`. Jangan memakai demo untuk konsultasi asli.

## 1. Unggah ke GitHub

1. Buat repository baru, lalu unggah **isi** folder ini, termasuk `.github` dan `.gitignore`.
2. Jangan pernah mengunggah folder `data`, `data-coba`, atau `kunci.txt`.
3. Nyalakan verifikasi dua langkah di akun GitHub-mu. Orang yang menguasai akun itu bisa mengubah web.

## 2. Demo di GitHub Pages

Settings > Pages > Deploy from a branch > pilih `main` dan folder `/docs` > Save.

## 3. Layanan sungguhan di Render

1. Buat akun Render, lalu hubungkan dengan GitHub.
2. New > Blueprint, lalu pilih repository ini. `render.yaml` dibaca otomatis.
3. Paket gratis tidak bisa dipakai, karena berkasnya hilang setiap server dimulai ulang.
4. Setelah jalan, buka **Logs**. Ada dua kode undangan untuk konsultan pertama.
5. Buka **Environment**, salin `MINDCARE_KUNCI`, dan simpan di tempat aman. Tanpa kunci ini data tidak bisa dibuka.
6. Setiap perubahan di `main` langsung terpasang. Batasi siapa yang boleh mengubahnya.

Server kampus juga bisa dipakai. Lihat `BACA-SAYA.md`.

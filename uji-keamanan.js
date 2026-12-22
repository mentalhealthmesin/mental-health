/* Mencoba membobol MindCare di server sementara. Jalankan: node uji-keamanan.js */
"use strict";
const { spawn } = require("node:child_process"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "mindcare-uji-")), PORT = 3987, ASAL = `http://127.0.0.1:${PORT}`; let gagal = 0, n = 0;
const cek = (nama, ok) => { n++; if (!ok) gagal++; console.log((ok ? "  aman   " : "  GAGAL  ") + nama); };
const env = { ...process.env, DATA_DIR: DIR, PORT, HOST: "127.0.0.1", HTTPS: "0", WAJIB_2FA: "1", TRUST_PROXY: "0" }; delete env.MINDCARE_KUNCI;
const nyalakan = () => new Promise((ok, no) => { const p = spawn(process.execPath, [path.join(__dirname, "server.js")], { env }); process.on("exit", () => p.kill()); let o = ""; p.stdout.on("data", (x) => { o += x; if (/berjalan di/.test(o)) ok([p, o]); }); p.stderr.on("data", (x) => (o += x)); p.on("exit", () => no(new Error(o))); });
function minta(jalur, { badan, kue, kepala = {}, metode } = {}) {
  return new Promise((ok, no) => { const r = http.request(ASAL + jalur, { method: metode || (badan ? "POST" : "GET"), headers: { ...(badan ? { "Content-Type": "application/json", Origin: ASAL } : {}), ...(kue ? { Cookie: kue } : {}), ...kepala } }, (x) => { let b = ""; x.on("data", (y) => (b += y)); x.on("end", () => { let j; try { j = JSON.parse(b); } catch {} ok({ kode: x.statusCode, j, b, h: x.headers }); }); }); r.on("error", no); if (badan) r.write(typeof badan === "string" ? badan : JSON.stringify(badan)); r.end(); });
}
class Orang { async kirim(aksi, data = {}) { const r = await minta("/api", { badan: { aksi, data }, kue: this.kue }); const k = r.h["set-cookie"]?.[0]; if (k) { this.kue = k.split(";")[0]; this.kepalaKue = k; } if (r.j?.state) this.state = r.j.state; return { kode: r.kode, galat: r.j?.galat, ...(r.j?.hasil || {}) }; } async lihat() { return (this.state = (await minta("/api/state", { kue: this.kue })).j.state); } }
(async () => {
  let [srv, keluaran] = await nyalakan(); const undangan = keluaran.match(/[A-Z2-9]{4}(-[A-Z2-9]{4}){3}/g), { totp } = require("./server.js"); const RAHASIA = "CERITA-SANGAT-RAHASIA-7731";
  const kons = (nama, e, u) => ({ nama, gender: "Laki-laki", peran: "Konselor", keterangan: "uji", email: e, sandi: "sandi-uji-panjang", ulang: "sandi-uji-panjang", undangan: u });
  const faiz = new Orang(), diza = new Orang(), palsu = new Orang(), mhs = new Orang(), maling = new Orang(), sandi = "sandi-uji-panjang";
  console.log("\nPendaftaran konsultan");
  await palsu.kirim("daftar-konselor", kons("Palsu", "palsu@x.example", "")); cek("pendaftar tanpa undangan tidak langsung aktif", !(await palsu.lihat()).saya.admin && !!(await palsu.kirim("masuk", { email: "palsu@x.example", sandi })).galat);
  cek("kode undangan asal-asalan ditolak", !!(await maling.kirim("daftar-konselor", kons("Maling", "m@x.example", "AAAA-AAAA-AAAA-AAAA"))).galat);
  await faiz.kirim("daftar-konselor", kons("Faiz", "faiz@x.example", undangan[0])); await diza.kirim("daftar-konselor", kons("Diza", "diza@x.example", undangan[1]));
  cek("kode undangan hanya sekali pakai", !!(await maling.kirim("daftar-konselor", kons("Maling", "m@x.example", undangan[0]))).galat);
  console.log("\nVerifikasi dua langkah");
  cek("konsultan tanpa verifikasi dua langkah belum bisa apa-apa", (await faiz.kirim("mode-daftar", { nilai: "persetujuan" })).kode === 403 && faiz.state.saya.terkunci);
  const kini = () => Math.floor(Date.now() / 30e3), kunci = {}; for (const [nama, o] of [["faiz", faiz], ["diza", diza]]) { kunci[nama] = (await o.kirim("totp-mulai")).rahasia; const r = await o.kirim("totp-aktif", { kode: totp(kunci[nama], kini()) }); if (r.galat) throw new Error(r.galat); }
  const F = (await faiz.lihat()).saya.admin, D = (await diza.lihat()).saya.admin;
  const curi = new Orang(); cek("sandi yang dicuri saja tidak cukup", (await curi.kirim("masuk", { email: "faiz@x.example", sandi })).perluKode && !curi.state.saya.admin);
  cek("kode yang sudah dipakai ditolak", !!(await curi.kirim("masuk", { email: "faiz@x.example", sandi, kode: totp(kunci.faiz, kini()) })).galat);
  cek("mode 'siapa saja' tidak bisa dinyalakan", (await faiz.kirim("mode-daftar", { nilai: "bebas" })).kode === 403);
  console.log("\nHak akses tiket");
  const isi = { mode: "terbuka", nama: "Nama Rahasia", kategori: "Skripsi", cerita: RAHASIA, kontak: "kontak-rahasia", konsultan: F }, T = await mhs.kirim("konsultasi", isi); await faiz.kirim("ubah-status", { id: T.id, nilai: "diproses" }); await faiz.kirim("chat-kons", { id: T.id, pesan: "PESAN-RAHASIA" });
  const bocor = (x) => /CERITA-SANGAT|Nama Rahasia|kontak-rahasia|PESAN-RAHASIA/.test(JSON.stringify(x));
  cek("orang luar tidak menerima isi tiket", !bocor(await maling.lihat())); cek("konsultan lain tidak menerima isi tiket", !bocor(await diza.lihat())); cek("konsultan tiket itu menerimanya, tanpa kontak", bocor(await faiz.lihat()) && !/kontak-rahasia/.test(JSON.stringify(faiz.state)));
  await maling.kirim("konsultasi", { ...isi, cerita: "lain", konsultan: "" }); let tembus = 0; for (const [a, d] of [["chat-mhs", { pesan: "x" }], ["hapus-tiket"], ["pin-baru"], ["izin", { izin: true }], ["batal-mhs"], ["followup", { skala: 5 }]]) if (!(await maling.kirim(a, { id: T.id, ...d })).galat) tembus++; cek("mahasiswa lain tidak bisa mengubah tiket ini", !tembus);
  tembus = 0; for (const [a, d] of [["chat-kons", { pesan: "x" }], ["lihat-kontak"], ["ubah-status", { nilai: "selesai" }], ["alihkan", { ke: D }], ["rekap", { faktor: [] }]]) if (!(await diza.kirim(a, { id: T.id, ...d })).galat) tembus++; cek("konsultan lain tidak bisa mengubah atau mengambil tiket ini", !tembus);
  tembus = 0; for (const a of ["setujui", "tolak", "ubah-akses", "artikel", "lihat-kontak", "profil", "berhenti", "catatan"]) if ((await maling.kirim(a, { id: T.id, kunci: F })).kode !== 403) tembus++; cek("mahasiswa tidak bisa memakai fitur konsultan", !tembus);
  await faiz.kirim("lihat-kontak", { id: T.id }); cek("pembukaan kontak tercatat", (await faiz.lihat()).akses.some((x) => x.id === T.id && x.oleh === F));
  const T2 = await mhs.kirim("konsultasi", { ...isi, konsultan: D }); await faiz.kirim("setujui", { kunci: faiz.state.konsultan.find((x) => x.nama === "Palsu").kunci }); await faiz.kirim("ubah-aktif", { kunci: D });
  cek("konsultan tidak bisa menghentikan rekannya lalu mengambil tiketnya", (await faiz.kirim("alihkan", { id: T2.id, ke: F })).kode === 403); await faiz.kirim("ubah-akses", { kunci: D });
  cek("akses yang dicabut langsung berakhir", !(await diza.lihat()).saya.admin && diza.state.tiket.length === 0);
  console.log("\nPercobaan berulang dan permintaan palsu");
  const tebak = new Orang(); let r; for (let i = 0; i < 9; i++) r = await tebak.kirim("masuk", { email: "faiz@x.example", sandi: "salah" + i }); cek("tebakan kata sandi dihentikan setelah 8 kali", r.kode === 429);
  for (let i = 0; i < 31; i++) r = await tebak.kirim("lacak", { id: T.id, pin: "AAAAAAAAA" + (i % 9) }); cek("tebakan PIN dihentikan setelah 30 kali", r.kode === 429); cek("PIN cukup panjang (10 karakter)", T.pin.length === 10);
  const kue = mhs.kue, badan = { aksi: "hapus-tiket", data: { id: T.id } };
  cek("permintaan titipan dari situs lain ditolak", (await minta("/api", { badan, kue, kepala: { Origin: "https://jahat.example" } })).kode === 403 && (await minta("/api", { badan, kue, kepala: { "Content-Type": "text/plain" } })).kode === 403);
  cek("cookie tidak bisa dibaca JavaScript atau dikirim situs lain", /HttpOnly/.test(mhs.kepalaKue) && /SameSite=Strict/.test(mhs.kepalaKue));
  cek("isian rusak tidak mematikan server", (await minta("/api", { badan: "{rusak" })).kode === 400 && (await mhs.kirim("__proto__", {})).kode === 404 && (await mhs.kirim("constructor", {})).kode === 404 && (await mhs.kirim("konsultasi", { mode: ["x"], cerita: { a: 1 } })).kode === 400 && (await minta("/api", { badan: { aksi: "x", data: { a: "x".repeat(300000) } } }).catch(() => ({ kode: 413 }))).kode === 413);
  console.log("\nBerkas dan data");
  tembus = 0; for (const x of ["/server.js", "/../server.js", "/%2e%2e/server.js", "/data/kunci.txt", "/data/mindcare.db"]) if ((await minta(x)).kode !== 404) tembus++; cek("berkas server dan kunci tidak bisa diunduh", !tembus);
  const csp = (await minta("/")).h["content-security-policy"]; cek("kode sisipan diblokir browser (CSP)", /script-src 'self';/.test(csp) && !/script-src[^;]*unsafe/.test(csp));
  const mentah = fs.readFileSync(path.join(DIR, "mindcare.db")).toString("latin1"); cek("database terenkripsi", !/CERITA-SANGAT|faiz@x|Skripsi/.test(mentah));
  srv.kill(); await new Promise((x) => srv.on("exit", x)); [srv] = await nyalakan(); await mhs.lihat(); cek("data tetap ada setelah server dinyalakan ulang", mhs.state.tiket.some((t) => t.cerita === RAHASIA));
  await mhs.kirim("hapus-tiket", { id: T.id }); cek("tiket yang dihapus benar-benar hilang", !(await faiz.lihat()).tiket.some((t) => t.id === T.id));
  srv.kill(); await new Promise((x) => srv.on("exit", x)); const b = fs.readFileSync(path.join(DIR, "mindcare.db")); b[60] ^= 1; fs.writeFileSync(path.join(DIR, "mindcare.db"), b); cek("berkas data yang diubah orang ditolak", await nyalakan().then(([p]) => (p.kill(), false), () => true));
  const luar = spawn(process.execPath, [path.join(__dirname, "server.js")], { env: { ...env, HOST: "0.0.0.0" } }); cek("server menolak dibuka ke jaringan tanpa HTTPS", (await new Promise((x) => luar.on("exit", x))) === 1);
  fs.rmSync(DIR, { recursive: true, force: true }); console.log(`\n${n - gagal} dari ${n} uji lolos.`); process.exit(gagal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

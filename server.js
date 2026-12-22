/* Server MindCare. Jalankan: node server.js --coba   (uji di laptop)
                              node server.js          (dipakai sungguhan, lihat BACA-SAYA.md)
   Aturan utama: browser tidak pernah dipercaya. Setiap permintaan diperiksa di sini. */
"use strict";
process.env.TZ = "Asia/Jakarta";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), C = require("node:crypto");
const { promisify } = require("node:util");
const P = require("./public/pengaturan.js");
const scrypt = promisify(C.scrypt);

/* ================= 1. PENGATURAN SERVER ================= */
const COBA = process.argv.includes("--coba");
const env = (n, awal) => process.env[n] ?? awal;
const PORT = Number(env("PORT", 3000)), HOST = COBA ? "127.0.0.1" : env("HOST", "127.0.0.1");
const HTTPS = !COBA && env("HTTPS", "0") === "1";
const PROXY = !COBA && env("TRUST_PROXY", "0") === "1";
const IP_HEADER = COBA ? "" : env("IP_HEADER", "").toLowerCase(); // header IP asli yang ditulis ulang oleh hosting, misalnya cf-connecting-ip di Render
const WAJIB_2FA = !COBA && env("WAJIB_2FA", "1") === "1";
const HAPUS_HARI = Number(env("HAPUS_HARI", 180));      // tiket selesai dihapus setelah sekian hari
const DIR = path.resolve(env("DATA_DIR", path.join(__dirname, COBA ? "data-coba" : "data")));
const MENIT = 60e3, JAM = 60 * MENIT, HARI = 24 * JAM;
if (!COBA && !HTTPS && !["127.0.0.1", "::1", "localhost"].includes(HOST)) {
  console.error("Ditolak: web tidak boleh dibuka ke jaringan tanpa HTTPS. Pasang HTTPS lalu jalankan dengan HTTPS=1. Lihat BACA-SAYA.md."); process.exit(1);
}

/* ================= 2. PENYIMPANAN TERENKRIPSI (AES-256-GCM) ================= */
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const BERKAS = path.join(DIR, "mindcare.db"), BERKAS_KUNCI = path.join(DIR, "kunci.txt");
function ambilKunci() {
  let k = process.env.MINDCARE_KUNCI;
  if (!k && fs.existsSync(BERKAS_KUNCI)) k = fs.readFileSync(BERKAS_KUNCI, "utf8").trim();
  if (!k) {
    if (fs.existsSync(BERKAS)) { console.error("Data ada, tetapi kuncinya tidak ditemukan. Kembalikan MINDCARE_KUNCI atau kunci.txt."); process.exit(1); }
    k = C.randomBytes(32).toString("hex"); fs.writeFileSync(BERKAS_KUNCI, k, { mode: 0o600 });
  }
  if (/^[0-9a-f]{64}$/i.test(k)) return Buffer.from(k, "hex");
  if (/^[A-Za-z0-9+/]{43}=$/.test(k)) return Buffer.from(k, "base64"); // bentuk yang dibuat otomatis oleh Render
  console.error("MINDCARE_KUNCI harus 32 byte acak: 64 karakter heksadesimal atau base64."); process.exit(1);
}
const KUNCI = ambilKunci();
const hmac = (x) => C.createHmac("sha256", KUNCI).update(x).digest("hex");
const sama = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && C.timingSafeEqual(x, y); };
const dataAwal = () => ({
  tiket: [], akun: [], konsultan: [], nonaktif: {}, tutup: [], notifAdmin: [], akses: [], log: [], catatanLaporan: {}, stat: {}, arsipRekap: [], sesi: {}, undangan: [],
  modeDaftar: COBA ? "bebas" : "persetujuan",
  artikel: P.ARTIKEL_AWAL.map(([jenis, judul, isi], i) => ({ id: "awal" + i, jenis, judul, isi, tautan: "", tampil: jenis !== "Video" })),
});
function muat() {
  if (!fs.existsSync(BERKAS)) return dataAwal();
  const b = fs.readFileSync(BERKAS), d = C.createDecipheriv("aes-256-gcm", KUNCI, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  try { return { ...dataAwal(), ...JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")) }; }
  catch { console.error("Data tidak bisa dibuka: kuncinya salah atau berkasnya berubah."); process.exit(1); }
}
function simpan() {
  const iv = C.randomBytes(12), e = C.createCipheriv("aes-256-gcm", KUNCI, iv);
  const isi = Buffer.concat([e.update(JSON.stringify(db), "utf8"), e.final()]);
  const sementara = BERKAS + ".baru", f = fs.openSync(sementara, "w", 0o600);
  fs.writeSync(f, Buffer.concat([iv, e.getAuthTag(), isi])); fs.fsyncSync(f); fs.closeSync(f); fs.renameSync(sementara, BERKAS);
}
let db = muat();
if (!COBA) db.modeDaftar = "persetujuan";

/* ================= 3. ALAT BANTU ================= */
class Galat extends Error { constructor(p, kode = 400) { super(p); this.kode = kode; } }
const tolak = (p, kode) => { throw new Galat(p, kode); };
const acak = (n, huruf = "ABCDEFGHJKMNPQRSTUVWXYZ23456789") => Array.from({ length: n }, () => huruf[C.randomInt(huruf.length)]).join("");
const teks = (x, maks, nama, wajib = true) => {
  if (typeof x !== "string") x = x == null ? "" : tolak("Isian tidak sah.");
  x = x.trim(); if (wajib && !x) tolak(`${nama} belum diisi.`); if (x.length > maks) tolak(`${nama} terlalu panjang.`); return x;
};
const pilih = (x, daftar, nama) => (daftar.includes(x) ? x : tolak(`${nama} belum dipilih.`));
const NAMA_SAH = (x) => /^[\p{L}\p{M} .,'-]+$/u.test(x) && /\p{L}/u.test(x);
const namaSah = (x) => { x = teks(x, 60, "Nama"); return NAMA_SAH(x) ? x : tolak("Nama hanya boleh berisi huruf, spasi, titik, koma, dan tanda hubung."); };
const email = (x) => { x = teks(x, 120, "Email").toLowerCase(); return /^[^\s@<>"]+@[^\s@<>"]+$/.test(x) ? x : tolak("Email tidak sah."); };
const LEMAH = ["password", "12345678", "123456789", "1234567890", "qwerty123", "mindcare", "mindcare123", "teknikmesin", "indonesia"];
const sandiBaru = (x, ulang, min) => {
  if (typeof x !== "string" || x.length < min) tolak(`Kata sandi minimal ${min} karakter.`);
  if (x.length > 100) tolak("Kata sandi terlalu panjang."); if (x !== ulang) tolak("Kedua kata sandi belum sama.");
  if (LEMAH.includes(x.toLowerCase()) || /^(.)\1+$/.test(x)) tolak("Kata sandi terlalu mudah ditebak. Pilih yang lain."); return x;
};
const hashSandi = async (x) => { const g = C.randomBytes(16); return g.toString("hex") + ":" + (await scrypt(x, g, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })).toString("hex"); };
const cekSandi = async (x, h) => {
  const [g, y] = (h || "00000000000000000000000000000000:" + "0".repeat(64)).split(":"); // tanpa akun tetap dihitung, supaya waktunya sama
  const z = await scrypt(String(x ?? "").slice(0, 100), Buffer.from(g, "hex"), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return C.timingSafeEqual(z, Buffer.from(y, "hex")) && !!h;
};
/* Pembatas percobaan, hanya di memori. Alamat IP tidak pernah disimpan ke berkas */
const hitungan = new Map();
function batasi(nama, maks, jendela) {
  const kini = Date.now(), x = (hitungan.get(nama) || []).filter((t) => t > kini - jendela);
  if (x.length >= maks) tolak(`Terlalu banyak percobaan. Coba lagi sekitar ${Math.ceil((x[0] + jendela - kini) / MENIT)} menit lagi.`, 429);
  x.push(kini); hitungan.set(nama, x);
}
setInterval(() => { const t = Date.now() - JAM; for (const [k, x] of hitungan) if (x.at(-1) < t) hitungan.delete(k); }, 10 * MENIT).unref();
/* Kode verifikasi dua langkah (TOTP, RFC 6238) */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const rahasiaBaru = () => acak(32, B32);
function totp(rahasia, langkah) {
  let bit = ""; for (const c of rahasia) bit += B32.indexOf(c).toString(2).padStart(5, "0");
  const kunci = Buffer.from(bit.match(/.{8}/g).map((b) => parseInt(b, 2))), n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(langkah));
  const h = C.createHmac("sha1", kunci).update(n).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
function cekTotp(x, rahasia, kode) {
  const kini = Math.floor(Date.now() / 30e3); kode = String(kode ?? "").replace(/\s/g, "");
  for (const l of [kini - 1, kini, kini + 1]) if (l > (x.totpTerakhir || 0) && sama(totp(rahasia, l), kode)) { x.totpTerakhir = l; return true; } // satu kode hanya sekali pakai
  return false;
}

/* ================= 4. ATURAN AKSES ================= */
const orang = (k) => db.konsultan.find((x) => x.kunci === k);
const masihKonsultan = (x) => !!x && x.status === "aktif";
const aktif = (k) => masihKonsultan(orang(k)) && !db.nonaktif[k];
const namaK = (k) => orang(k)?.nama || "Siapa saja";
const boleh = (t, k) => !t.konsultan || t.konsultan === k;
const bisaAlih = (t, k) => boleh(t, k) || !aktif(t.konsultan);
const konsultanLain = (k) => db.konsultan.filter((x) => x.kunci !== k && masihKonsultan(x));
const cariTiket = (id) => db.tiket.find((t) => t.id === id);
const kabariMhs = (t, x) => t.notif.unshift({ tiket: t.id, teks: x, waktu: Date.now(), baca: false });
const kabari = (k, x) => db.notifAdmin.unshift({ untuk: k, teks: x, waktu: Date.now(), baca: false });
const kabariKonsultan = (t, x) => db.konsultan.filter((y) => masihKonsultan(y) && boleh(t, y.kunci)).forEach((y) => kabari(y.kunci, `${t.id}: ${x}`));
const catat = (k, x) => db.log.push({ teks: `${namaK(k)} ${x}`, waktu: Date.now() });
const berjalan = (k) => db.tiket.filter((t) => t.konsultan === k && t.status !== "selesai");
const isoTgl = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const namaTgl = (x) => new Date(x + "T00:00").toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" });
function hariKerja() { const h = [], d = new Date(); while (h.length < 5) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) h.push(isoTgl(d)); } return h; }
const emailDipakai = (e) => [...db.akun, ...db.konsultan].some((x) => x.email === e);
const akunIni = (s) => db.akun.find((a) => a.email === s.akun);
const tiketSesi = (s) => [...new Set([...(akunIni(s)?.tiket || []), ...(s.tiket || [])])].map(cariTiket).filter(Boolean);
const milikku = (s, id) => tiketSesi(s).find((t) => t.id === id) || tolak("Tiket tidak ditemukan.", 404);
const tiketK = (c, id) => { const t = cariTiket(id); return t && boleh(t, c.k) ? t : tolak("Tiket tidak ditemukan.", 404); };
function terima(t, k) {
  t.konsultan = k; t.status = "diproses"; db.notifAdmin = db.notifAdmin.filter((n) => n.untuk === k || !n.teks.startsWith(t.id + ":"));
  kabariMhs(t, `Konsultasimu diterima ${namaK(k)}. Chat dan pilihan jadwal sudah terbuka.`);
}

/* ================= 5. APA YANG BOLEH DILIHAT SIAPA =================
   Browser hanya menerima data yang memang menjadi haknya. */
const samar = (n) => (n >= P.BATAS_SENSOR ? n : null);
function lihat(s) {
  const k = s.admin, a = akunIni(s), x = orang(k), terkunci = !!k && WAJIB_2FA && !x.totp;
  const hasil = {
    saya: { admin: k, akun: a?.email, totp: !!x?.totp, terkunci, coba: COBA, hapusHari: HAPUS_HARI }, modeDaftar: db.modeDaftar, nonaktif: Object.keys(db.nonaktif), tutup: db.tutup,
    sibuk: db.tiket.filter((t) => t.status === "dijadwalkan").map((t) => `${t.konsultan} ${t.jadwal.tgl} ${t.jadwal.jam}`),
    orang: Object.fromEntries(db.konsultan.filter((y) => y.status !== "menunggu").map((y) => [y.kunci, { nama: y.nama, gender: y.gender, peran: y.peran, tentang: y.tentang || "", jam: y.jam || "", foto: y.foto || "", warna: y.warna, email: k && !terkunci ? y.email : "", berhenti: y.status === "berhenti", dicabut: y.status !== "aktif" }])),
    tiket: [], akun: a ? [{ nama: a.nama, email: a.email, tiket: a.tiket }] : [], konsultan: [], notifAdmin: [], akses: [], log: [], catatanLaporan: {},
    artikel: db.artikel.filter((y) => (k && !terkunci) || y.tampil),
  };
  if (k && !terkunci) {
    hasil.tiket = db.tiket.map((t) => {
      if (!boleh(t, k)) return { id: t.id, status: t.status, dibuat: t.dibuat, konsultan: t.konsultan, bisaAlih: bisaAlih(t, k) };
      const { pin, notif, kontak, ...y } = t; return { ...y, kontak: !!kontak, bisaAlih: true };
    });
    hasil.konsultan = db.konsultan.map((y) => ({ kunci: y.kunci, nama: y.nama, gender: y.gender, peran: y.peran, email: y.email, status: y.status, waktu: y.waktu, belumDiperiksa: !!y.belumDiperiksa, keterangan: y.keterangan || "" }));
    hasil.notifAdmin = db.notifAdmin.filter((n) => n.untuk === k); hasil.akses = db.akses; hasil.log = db.log; hasil.catatanLaporan = db.catatanLaporan;
    const kini = new Date(), bulan = Array.from({ length: 6 }, (_, i) => isoTgl(new Date(kini.getFullYear(), kini.getMonth() - 5 + i, 1)).slice(0, 7));
    hasil.stat = { bulan, kategori: Object.fromEntries(P.KATEGORI.map((c) => [c, bulan.map((b) => samar(db.stat[b]?.[c] || 0))])) };
    const data = [...db.arsipRekap, ...db.tiket.filter((t) => t.rekap && t.izinRekap && t.status === "selesai").map((t) => t.rekap.faktor)];
    hasil.rekap = { N: samar(data.length), unit: Object.fromEntries(Object.entries(P.UNIT).map(([u, y]) => [u, samar(data.filter((f) => f.some((z) => y.faktor[z])).length)])), faktor: Object.fromEntries(Object.keys(P.FAKTOR).map((z) => [z, samar(data.filter((f) => f.includes(z)).length)])) };
  } else if (!k) {
    hasil.tiket = tiketSesi(s).map(({ pin, kontak, rekap, ...t }) => t);
  }
  return hasil;
}

/* ================= 6. TINDAKAN =================
   umum: siapa saja; mhs: pemilik tiket; kons: konsultan yang sudah lolos pemeriksaan */
const PALING = 400; // batas notifikasi yang disimpan
function tiketBaru(c, d, jenis) {
  batasi("buat:" + c.ip, 30, JAM);
  const mode = pilih(d.mode, ["anonim", "terbuka"], "Identitas"), kategori = pilih(d.kategori, P.KATEGORI, "Kategori");
  const cerita = jenis === "chat" ? teks(d.pesan, 2000, "Pesan") : teks(d.cerita, 3000, "Cerita");
  const kategoriLain = kategori === "Lainnya" ? teks(d.kategoriLain, 80, "Masalahmu") : "", nama = mode === "terbuka" ? teks(d.nama, 80, "Nama") : "";
  const k = d.konsultan || ""; if ((k || jenis === "chat") && !aktif(k)) tolak("Konsultan itu sedang tidak menerima konsultasi baru. Pilih konsultan lain.");
  const pin = acak(10); let id; do id = "MC-" + acak(7); while (cariTiket(id));
  const kini = Date.now(), t = { id, pin: hmac("pin:" + id + pin), jenis, mode, nama, kategori, kategoriLain, konsultan: k, cerita, kontak: jenis === "chat" ? "" : teks(d.kontak, 100, "Kontak", false), status: "menunggu", dibuat: kini, ubah: kini, chat: jenis === "chat" ? [{ dari: "mahasiswa", teks: cerita, waktu: kini }] : [], jadwal: null, followup: null, notif: [] };
  db.tiket.push(t);
  const b = isoTgl(new Date()).slice(0, 7); (db.stat[b] ??= {})[kategori] = (db.stat[b][kategori] || 0) + 1;
  kabariKonsultan(t, jenis === "chat" ? "chat baru." : "konsultasi baru."); kabariMhs(t, jenis === "chat" ? `Chat dengan ${namaK(k)} sudah dimulai.` : "Konsultasimu sudah masuk dan menunggu konsultan.");
  if (d.simpanAkun && akunIni(c.s)) akunIni(c.s).tiket.push(id);
  (c.s.tiket ??= []).push(id);
  return { id, pin };
}
const umum = {
  konsultasi: (c, d) => tiketBaru(c, d, "form"),
  "mulai-chat": (c, d) => tiketBaru(c, d, "chat"),
  lacak(c, d) {
    batasi("pin:" + c.ip, 30, 15 * MENIT);
    const id = teks(d.id, 20, "ID").toUpperCase(), t = cariTiket(id), pin = teks(d.pin, 20, "PIN").toUpperCase().replace(/[\s-]/g, "");
    if (!sama(t?.pin ?? hmac("kosong"), hmac("pin:" + id + pin)) || !t) tolak("ID atau PIN tidak cocok. Periksa kembali keduanya.");
    if (!(c.s.tiket ??= []).includes(id)) c.s.tiket.push(id);
    if (d.simpan && akunIni(c.s) && !akunIni(c.s).tiket.includes(id)) akunIni(c.s).tiket.push(id);
    return { id };
  },
  async daftar(c, d) {
    batasi("daftar:" + c.ip, 20, JAM);
    const nama = teks(d.nama, 80, "Nama"), e = email(d.email), hash = await hashSandi(sandiBaru(d.sandi, d.ulang, 8));
    if (emailDipakai(e)) tolak("Email ini sudah terdaftar. Silakan masuk.");
    db.akun.push({ nama, email: e, hash, tiket: [] }); c.masukkan({ akun: e, tiket: c.s.tiket });
  },
  async "daftar-konselor"(c, d) {
    batasi("daftar:" + c.ip, 20, JAM);
    const nama = namaSah(d.nama), gender = pilih(d.gender, ["Laki-laki", "Perempuan"], "Jenis kelamin"), peran = pilih(d.peran, P.PERAN, "Peran"), keterangan = teks(d.keterangan, 500, "Keterangan"), e = email(d.email);
    const hash = await hashSandi(sandiBaru(d.sandi, d.ulang, 12)), kode = teks(d.undangan, 40, "Kode undangan", false).toUpperCase().replace(/[\s-]/g, "");
    if (emailDipakai(e)) tolak("Email ini sudah terdaftar. Silakan masuk.");
    const iKode = kode ? db.undangan.indexOf(hmac("undangan:" + kode)) : -1; if (kode && iKode < 0) tolak("Kode undangan salah atau sudah dipakai.");
    if (iKode >= 0) db.undangan.splice(iKode, 1);
    const langsung = iKode >= 0 || db.modeDaftar === "bebas", kunci = "k" + acak(10, "abcdefghijkmnpqrstuvwxyz23456789"), warna = ["#7fd0c7", "#ffcb47", "#a9d08a", "#a8dcec", "#ffb59b"][db.konsultan.length % 5];
    const x = { kunci, nama, gender, peran, keterangan, email: e, hash, warna, status: langsung ? "aktif" : "menunggu", waktu: Date.now(), belumDiperiksa: langsung && iKode < 0 };
    konsultanLain("").forEach((y) => kabari(y.kunci, langsung ? `${nama} bergabung sebagai konsultan.` : "Ada pendaftaran konsultan yang menunggu persetujuan."));
    db.konsultan.push(x);
    if (langsung) { catat(kunci, iKode >= 0 ? "bergabung dengan kode undangan." : "mendaftar dan langsung aktif sebagai konsultan."); c.masukkan({ admin: kunci }); }
    return { langsung };
  },
  async masuk(c, d) {
    const e = teks(d.email, 120, "Email").toLowerCase(); batasi("masuk:" + c.ip, 60, 15 * MENIT); batasi("masuk:" + c.ip + ":" + e, 8, 15 * MENIT);
    const x = db.konsultan.find((y) => y.email === e), a = db.akun.find((y) => y.email === e);
    if (!(await cekSandi(d.sandi, (x || a)?.hash))) tolak("Email atau kata sandi tidak cocok.");
    if (a) return c.masukkan({ akun: e, tiket: c.s.tiket }), { ke: "akun" };
    if (x.status === "menunggu") tolak("Pendaftaranmu masih menunggu persetujuan konsultan yang sudah aktif.");
    if (x.status === "berhenti") tolak("Kamu sudah berhenti sebagai konsultan. Minta konsultan yang masih aktif untuk mengaktifkanmu lagi.");
    if (x.status !== "aktif") tolak("Aksesmu sudah dicabut. Hubungi pengelola MindCare.");
    if (x.totp) { if (!d.kode) return { perluKode: true }; if (!cekTotp(x, x.totp, d.kode)) tolak("Kode verifikasi salah atau sudah dipakai."); }
    c.masukkan({ admin: x.kunci }); return { ke: "admin" };
  },
  keluar(c) { c.akhiri(); },
  "tutup-tiket"(c) { c.s.tiket = []; },
  async "ganti-sandi"(c, d) {
    const x = c.k ? orang(c.k) : akunIni(c.s); if (!x) tolak("Masuk dulu.", 401);
    batasi("sandi:" + x.email, 8, 15 * MENIT); if (!(await cekSandi(d.lama, x.hash))) tolak("Kata sandi lama tidak cocok.");
    x.hash = await hashSandi(sandiBaru(d.sandi, d.ulang, c.k ? 12 : 8)); c.keluarkanLain(); if (c.k) catat(c.k, "mengganti kata sandinya.");
  },
  "hapus-akun"(c) { const a = akunIni(c.s) || tolak("Masuk dulu.", 401); db.akun = db.akun.filter((y) => y !== a); c.keluarkanLain(); c.akhiri(); },
  "totp-mulai"(c) { const x = orang(c.k) || tolak("Khusus konsultan.", 403); if (x.totp) tolak("Verifikasi dua langkah sudah aktif."); x.totpCalon = rahasiaBaru(); return { rahasia: x.totpCalon, akun: x.email }; },
  "totp-aktif"(c, d) {
    const x = orang(c.k) || tolak("Khusus konsultan.", 403); batasi("totp:" + c.k, 10, 15 * MENIT);
    if (!x.totpCalon || !cekTotp(x, x.totpCalon, d.kode)) tolak("Kode tidak cocok. Pastikan jam di HP kamu otomatis.");
    x.totp = x.totpCalon; delete x.totpCalon; c.keluarkanLain(); catat(c.k, "mengaktifkan verifikasi dua langkah.");
  },
};
const mhs = {
  "chat-mhs"(c, d) { batasi("chat:" + c.sid, 40, MENIT); const t = milikku(c.s, d.id), x = teks(d.pesan, 2000, "Pesan"); if (t.status === "menunggu" && t.jenis !== "chat") tolak("Chat belum terbuka."); if (t.chat.length >= 5000) tolak("Percakapan ini sudah penuh. Mulai chat baru."); t.chat.push({ dari: "mahasiswa", teks: x, waktu: Date.now() }); t.ubah = Date.now(); kabariKonsultan(t, "pesan baru."); },
  booking(c, d) {
    const t = milikku(c.s, d.id), { tgl, jam } = d; if (t.status !== "diproses") tolak("Jadwal belum bisa dipilih.");
    if (!hariKerja().includes(tgl) || !P.JAM.includes(jam)) tolak("Jam itu tidak tersedia.");
    if (db.tutup.includes(`${t.konsultan} ${tgl} ${jam}`) || db.tiket.some((y) => y.konsultan === t.konsultan && y.status === "dijadwalkan" && y.jadwal.tgl === tgl && y.jadwal.jam === jam)) tolak("Jam itu baru saja diambil. Pilih jam lain.");
    t.jadwal = { tgl, jam, media: pilih(d.media, ["Chat", "Panggilan suara", "Tatap muka"], "Cara bertemu") }; t.status = "dijadwalkan"; t.ubah = Date.now();
    kabariKonsultan(t, `memilih jadwal ${namaTgl(tgl)}, ${jam}.`); kabariMhs(t, `Jadwalmu dengan ${namaK(t.konsultan)}: ${namaTgl(tgl)}, ${jam}.`);
  },
  "batal-mhs"(c, d) { const t = milikku(c.s, d.id); if (t.status !== "dijadwalkan") tolak("Tidak ada jadwal."); t.jadwal = null; t.status = "diproses"; kabariKonsultan(t, "membatalkan jadwal."); },
  followup(c, d) { const t = milikku(c.s, d.id), n = Number(d.skala); if (t.status !== "selesai" || t.followup?.skala || ![1, 2, 3, 4, 5].includes(n)) tolak("Follow-up tidak bisa dikirim."); t.followup = { skala: n, catatan: teks(d.catatan, 1000, "Catatan", false) }; kabariKonsultan(t, `mengisi follow-up (${n} dari 5).`); },
  izin(c, d) { milikku(c.s, d.id).izinRekap = d.izin === true; },
  "pin-baru"(c, d) { const t = milikku(c.s, d.id), pin = acak(10); batasi("pinbaru:" + t.id, 5, JAM); t.pin = hmac("pin:" + t.id + pin); return { id: t.id, pin }; },
  "hapus-tiket"(c, d) { const t = milikku(c.s, d.id); hapusTiket(t); },
  "baca-mhs"(c, d) { const t = milikku(c.s, d.id); (t.dibaca ??= {}).mahasiswa = Math.max(Date.now(), ...t.chat.map((y) => y.waktu)); t.notif.forEach((n) => { if (n.teks.startsWith("Pesan baru")) n.baca = true; }); },
  "notif-mhs"(c) { tiketSesi(c.s).forEach((t) => t.notif.forEach((n) => (n.baca = true))); },
};
function hapusTiket(t) {
  db.tiket = db.tiket.filter((x) => x !== t); db.notifAdmin = db.notifAdmin.filter((n) => !n.teks.startsWith(t.id + ":"));
  db.akun.forEach((a) => (a.tiket = a.tiket.filter((x) => x !== t.id))); Object.values(db.sesi).forEach((s) => { if (s.tiket) s.tiket = s.tiket.filter((x) => x !== t.id); });
}
const lainnya = (k, d) => { const x = orang(d.kunci); return x && x.kunci !== k ? x : tolak("Konsultan tidak ditemukan."); };
const kons = {
  "chat-kons"(c, d) { batasi("chat:" + c.sid, 60, MENIT); const t = tiketK(c, d.id), x = teks(d.pesan, 2000, "Pesan"); if (t.status === "menunggu" && t.jenis !== "chat") tolak("Terima konsultasi dulu."); if (t.status === "menunggu") terima(t, c.k); t.chat.push({ dari: "konsultan", teks: x, waktu: Date.now() }); t.ubah = Date.now(); kabariMhs(t, `Pesan baru dari ${namaK(c.k)}.`); },
  "baca-kons"(c, d) { const t = tiketK(c, d.id); (t.dibaca ??= {}).konsultan = Math.max(Date.now(), ...t.chat.map((y) => y.waktu)); db.notifAdmin.forEach((n) => { if (n.untuk === c.k && n.teks.startsWith(t.id + ": pesan baru")) n.baca = true; }); },
  "notif-kons"(c) { db.notifAdmin.forEach((n) => { if (n.untuk === c.k) n.baca = true; }); },
  "ubah-status"(c, d) {
    const t = tiketK(c, d.id), s = d.nilai, lama = t.status; t.ubah = Date.now();
    if (lama === "menunggu" && s === "diproses") return terima(t, c.k);
    if (s === "selesai" && ["diproses", "dijadwalkan"].includes(lama)) { t.status = s; t.selesaiPada = Date.now(); t.followup = {}; return kabariMhs(t, "Konsultasi selesai. Ceritakan kabarmu lewat follow-up."); }
    if (s === "diproses" && lama === "selesai") { t.status = s; t.jadwal = t.followup = null; delete t.selesaiPada; return kabariMhs(t, "Konsultasimu dibuka kembali."); }
    tolak("Status tidak bisa diubah.");
  },
  "batal-kons"(c, d) { const t = tiketK(c, d.id); if (t.status !== "dijadwalkan") tolak("Tidak ada jadwal."); t.jadwal = null; t.status = "diproses"; kabariMhs(t, "Konsultan membatalkan jadwal. Silakan pilih waktu lain."); },
  "lihat-kontak"(c, d) { const t = tiketK(c, d.id); if (!t.kontak) tolak("Tidak ada kontak."); db.akses.push({ oleh: c.k, id: t.id, waktu: Date.now() }); return { id: t.id, kontak: t.kontak }; },
  "tutup-slot"(c, d) { if (!hariKerja().includes(d.tgl) || !P.JAM.includes(d.jam)) tolak("Jam tidak sah."); const n = `${c.k} ${d.tgl} ${d.jam}`; db.tutup = db.tutup.includes(n) ? db.tutup.filter((x) => x !== n) : [...db.tutup, n]; },
  rekap(c, d) { const t = tiketK(c, d.id); if (t.status !== "selesai" || t.konsultan !== c.k) tolak("Rekapan belum bisa diisi."); if (!Array.isArray(d.faktor) || d.faktor.some((x) => !Object.hasOwn(P.FAKTOR, x))) tolak("Isian tidak sah."); t.rekap = { faktor: [...new Set(d.faktor)], waktu: Date.now() }; },
  catatan(c, d) { if (!Object.hasOwn(P.UNIT, d.unit)) tolak("Unit tidak sah."); db.catatanLaporan[d.unit] = teks(d.isi, 1500, "Catatan", false); },
  alihkan(c, d) {
    const t = cariTiket(d.id), x = orang(d.ke); if (!t || t.status === "selesai" || !bisaAlih(t, c.k)) tolak("Tiket ini tidak bisa kamu alihkan.", 403); if (!aktif(d.ke) || d.ke === t.konsultan) tolak("Konsultan tujuan tidak tersedia.");
    const lama = t.konsultan, sebab = db.nonaktif[lama]?.oleh || orang(lama)?.dicabutOleh; // yang menghentikan rekannya tidak boleh mengambil sendiri tiketnya
    if (lama && lama !== c.k && d.ke === c.k && sebab === c.k && db.konsultan.some((y) => y.kunci !== c.k && aktif(y.kunci))) tolak(`Kamu yang menghentikan ${namaK(lama)}, jadi tiketnya harus dialihkan ke konsultan lain.`, 403);
    const ada = !!t.jadwal; t.konsultan = d.ke; t.ubah = Date.now(); if (ada) { t.jadwal = null; t.status = "diproses"; }
    db.notifAdmin = db.notifAdmin.filter((n) => n.untuk === d.ke || !n.teks.startsWith(t.id + ":"));
    kabariMhs(t, `Tiketmu dialihkan ke ${x.nama}.${ada ? " Jadwal lama dibatalkan, silakan pilih waktu baru." : ""}`); kabari(d.ke, `${t.id}: dialihkan kepadamu oleh ${namaK(c.k)}.`);
    catat(c.k, `mengalihkan tiket ${t.id} dari ${lama ? namaK(lama) : "belum ada konsultan"} ke ${x.nama}.`);
  },
  artikel(c, d) {
    const judul = teks(d.judul, 120, "Judul"), isi = teks(d.isi, 10000, "Isi"), jenis = pilih(d.jenis, P.JENIS_ARTIKEL, "Jenis"); let tautan = teks(d.tautan, 500, "Tautan", false);
    if (tautan) { try { const u = new URL(tautan); if (u.protocol !== "https:") throw 0; tautan = u.href; } catch { tolak("Tautan harus diawali https://"); } }
    let a = db.artikel.find((x) => x.id === d.id); const baru = !a; if (baru) { if (db.artikel.length >= 500) tolak("Artikel sudah terlalu banyak."); db.artikel.unshift((a = { id: "a" + acak(8, "abcdefghijkmnpqrstuvwxyz23456789") })); }
    Object.assign(a, { judul, isi, tautan, jenis, tampil: d.tampil === true, diubah: Date.now() }); catat(c.k, `${baru ? "menambah" : "mengubah"} artikel "${judul}".`);
  },
  "tampil-artikel"(c, d) { const a = db.artikel.find((x) => x.id === d.id) || tolak("Artikel tidak ditemukan."); a.tampil = !a.tampil; catat(c.k, `${a.tampil ? "menampilkan" : "menyembunyikan"} artikel "${a.judul}".`); },
  "hapus-artikel"(c, d) { const a = db.artikel.find((x) => x.id === d.id) || tolak("Artikel tidak ditemukan."); db.artikel = db.artikel.filter((x) => x !== a); catat(c.k, `menghapus artikel "${a.judul}".`); },
  "mode-daftar"(c, d) { const m = pilih(d.nilai, ["bebas", "persetujuan"], "Aturan"); if (m === "bebas" && !COBA) tolak("Pendaftaran terbuka hanya tersedia di mode coba.", 403); db.modeDaftar = m; catat(c.k, m === "bebas" ? "membuka pendaftaran konsultan untuk siapa saja." : "mewajibkan persetujuan untuk pendaftaran konsultan."); },
  setujui(c, d) { const x = lainnya(c.k, d); if (x.status !== "menunggu") tolak("Pendaftaran sudah diproses."); x.status = "aktif"; delete x.keterangan; catat(c.k, `menyetujui ${x.nama} sebagai ${x.peran.toLowerCase()}.`); },
  tolak(c, d) { const x = lainnya(c.k, d); if (x.status !== "menunggu") tolak("Pendaftaran sudah diproses."); db.konsultan = db.konsultan.filter((y) => y !== x); catat(c.k, "menolak satu pendaftaran konsultan."); },
  "sudah-diperiksa"(c, d) { const x = lainnya(c.k, d); x.belumDiperiksa = false; delete x.keterangan; catat(c.k, `menandai ${x.nama} sudah diperiksa.`); },
  "ubah-akses"(c, d) {
    const x = lainnya(c.k, d); if (!["aktif", "dicabut", "berhenti"].includes(x.status)) tolak("Tidak bisa diubah.");
    const cabut = x.status === "aktif"; x.status = cabut ? "dicabut" : "aktif"; if (cabut) { x.dicabutOleh = c.k; putuskan((s) => s.admin === x.kunci); } else delete x.dicabutOleh;
    catat(c.k, `${cabut ? "mencabut" : "memulihkan"} akses ${x.nama}.`);
  },
  "ubah-aktif"(c, d) { const x = orang(d.kunci); if (!masihKonsultan(x)) tolak("Konsultan tidak ditemukan."); const mati = !db.nonaktif[x.kunci]; if (mati) db.nonaktif[x.kunci] = { oleh: c.k, waktu: Date.now() }; else delete db.nonaktif[x.kunci]; if (x.kunci !== c.k) kabari(x.kunci, `${namaK(c.k)} ${mati ? "menghentikan sementara" : "mengaktifkan lagi"} penerimaan konsultasimu.`); catat(c.k, `${mati ? "menghentikan sementara" : "mengaktifkan"} penerimaan konsultasi ${x.nama}.`); },
  profil(c, d) {
    const x = orang(c.k), nama = namaSah(d.nama), foto = d.foto ?? x.foto ?? ""; if (foto && (foto.length > 120000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(foto))) tolak("Foto tidak sah.");
    const peran = pilih(d.peran, P.PERAN, "Peran"), gender = pilih(d.gender, ["Laki-laki", "Perempuan"], "Jenis kelamin"), tentang = teks(d.tentang, 400, "Tentang saya", false), jam = teks(d.jam, 80, "Jam layanan", false);
    if (peran !== x.peran) konsultanLain(c.k).forEach((y) => kabari(y.kunci, `${x.nama} mengubah perannya menjadi ${peran}. Pastikan ini benar.`));
    catat(c.k, peran !== x.peran ? `memperbarui profilnya dan mengubah peran menjadi ${peran}.` : "memperbarui profilnya.");
    Object.assign(x, { nama, foto, peran, gender, tentang, jam });
  },
  berhenti(c) {
    const x = orang(c.k); if (berjalan(c.k).length) tolak("Masih ada tiket yang belum selesai."); if (!konsultanLain(c.k).length) tolak("Kamu satu-satunya konsultan.");
    catat(c.k, "berhenti sebagai konsultan."); x.status = "berhenti"; x.foto = x.tentang = x.jam = ""; delete db.nonaktif[c.k]; db.tutup = db.tutup.filter((y) => !y.startsWith(c.k + " ")); db.notifAdmin = db.notifAdmin.filter((n) => n.untuk !== c.k);
    konsultanLain(c.k).forEach((y) => kabari(y.kunci, `${x.nama} berhenti sebagai konsultan.`)); putuskan((s) => s.admin === c.k); c.akhiri();
  },
};

/* ================= 7. SESI ================= */
const UMUR = (s) => (s.admin ? JAM : 12 * JAM);              // konsultan keluar otomatis setelah 1 jam tanpa kegiatan
const putuskan = (cocok) => { for (const [k, s] of Object.entries(db.sesi)) if (cocok(s, k)) delete db.sesi[k]; };
function sesiDari(req) {
  const token = /(?:^|; )mc_sesi=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || "")?.[1], sid = token && hmac("sesi:" + token), s = sid && Object.hasOwn(db.sesi, sid) ? db.sesi[sid] : null;
  if (!s || s.kegiatan + UMUR(s) < Date.now() || s.mulai + 12 * JAM < Date.now() || (s.admin && !masihKonsultan(orang(s.admin)))) return { s: {}, sid: null };
  return { s, sid };
}
const kue = (nilai, umur) => `mc_sesi=${nilai}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${umur}${HTTPS ? "; Secure" : ""}`;
function konteks(req, res) {
  const { s, sid } = sesiDari(req);
  const c = { s, sid, get k() { return this.s.admin; }, ip: (IP_HEADER && String(req.headers[IP_HEADER] || "").trim()) || (PROXY && String(req.headers["x-forwarded-for"] || "").split(",").at(-1).trim()) || req.socket.remoteAddress,
    masukkan(isi) { if (this.sid) delete db.sesi[this.sid]; const token = C.randomBytes(32).toString("base64url"); this.sid = hmac("sesi:" + token); this.s = db.sesi[this.sid] = { ...isi, mulai: Date.now(), kegiatan: Date.now() }; res.setHeader("Set-Cookie", kue(token, 12 * 3600)); }, // token selalu baru setelah login
    akhiri() { if (this.sid) delete db.sesi[this.sid]; this.sid = null; this.s = {}; res.setHeader("Set-Cookie", kue("", 0)); },
    keluarkanLain() { const { admin, akun } = this.s; putuskan((x, k) => k !== this.sid && ((admin && x.admin === admin) || (akun && x.akun === akun))); } };
  return c;
}

/* ================= 8. HTTP ================= */
const BERKAS_WEB = { "/": ["index.html", "text/html"], "/index.html": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/pengaturan.js": ["pengaturan.js", "text/javascript"], "/gaya.css": ["gaya.css", "text/css"], "/logo.png": ["logo.png", "image/png"] };
const KEPALA = {
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=()", "Cache-Control": "no-store",
  ...(HTTPS ? { "Strict-Transport-Security": "max-age=31536000" } : {}),
};
const jawab = (res, kode, isi) => { res.writeHead(kode, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(isi)); };
const bacaBadan = (req) => new Promise((ok, gagal) => { let n = 0; const b = []; req.on("data", (x) => { n += x.length; if (n > 200000) { gagal(new Galat("Isian terlalu besar.", 413)); req.pause(); } else b.push(x); }); req.on("end", () => ok(Buffer.concat(b).toString("utf8"))); req.on("error", gagal); });
const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(KEPALA)) res.setHeader(k, v);
  try {
    const url = req.url.split("?")[0];
    if (req.method === "GET" && url === "/api/state") return jawab(res, 200, { state: lihat(konteks(req, res).s) });
    if (req.method === "POST" && url === "/api") {
      let asal; try { asal = new URL(req.headers.origin).host; } catch {}
      if (!asal || asal !== req.headers.host || !/^application\/json/.test(req.headers["content-type"] || "")) tolak("Permintaan ditolak.", 403); // permintaan titipan dari situs lain
      const c = konteks(req, res); batasi("semua:" + c.ip, 1200, 5 * MENIT);
      let m; try { m = JSON.parse(await bacaBadan(req)); } catch (e) { throw e instanceof Galat ? e : new Galat("Isian tidak sah."); }
      const d = m && typeof m.data === "object" && m.data && !Array.isArray(m.data) ? m.data : {}, n = m?.aksi;
      let f;
      if (typeof n === "string" && Object.hasOwn(umum, n)) f = umum[n]; else if (typeof n === "string" && Object.hasOwn(mhs, n) && !c.k) f = mhs[n];
      else if (typeof n === "string" && Object.hasOwn(kons, n)) { if (!c.k) tolak("Khusus konsultan. Silakan masuk lagi.", 403); if (WAJIB_2FA && !orang(c.k).totp) tolak("Aktifkan verifikasi dua langkah dulu.", 403); f = kons[n]; }
      if (!f) tolak("Tindakan tidak dikenal.", 404);
      if (c.k && ["konsultasi", "mulai-chat", "lacak"].includes(n)) tolak("Keluar dari akun konsultan dulu.", 403);
      if (!c.sid && ["konsultasi", "mulai-chat", "lacak"].includes(n)) c.s = { tiket: [] }; // sesi baru dibuat setelah tindakannya berhasil
      const hasil = await f(c, d); if (!c.sid && c.s.tiket?.length) c.masukkan({ tiket: c.s.tiket });
      if (c.sid) c.s.kegiatan = Date.now(); if (db.notifAdmin.length > PALING * Math.max(1, db.konsultan.length)) db.notifAdmin.length = PALING * db.konsultan.length;
      simpan(); return jawab(res, 200, { state: lihat(c.s), hasil: hasil ?? {} });
    }
    const b = req.method === "GET" && Object.hasOwn(BERKAS_WEB, url) && BERKAS_WEB[url];
    if (!b) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Tidak ditemukan"); }
    res.writeHead(200, { "Content-Type": b[1] + (b[1].startsWith("image") ? "" : "; charset=utf-8") }); res.end(fs.readFileSync(path.join(__dirname, "public", b[0])));
  } catch (e) {
    if (!(e instanceof Galat)) console.error(new Date().toISOString(), "Kesalahan server:", e.stack?.split("\n").slice(0, 3).join(" ")); // tanpa isi permintaan
    if (e.kode === 413) { res.setHeader("Connection", "close"); res.on("finish", () => req.destroy()); }
    if (!res.headersSent) jawab(res, e.kode && e instanceof Galat ? e.kode : 500, { galat: e instanceof Galat ? e.message : "Terjadi kesalahan di server. Coba lagi." });
  }
});
server.requestTimeout = 15000; server.headersTimeout = 10000; server.maxRequestsPerSocket = 1000;

/* ================= 9. PERAWATAN & PERINTAH ================= */
function rawat() {
  const kini = Date.now(); let n = 0;
  for (const t of [...db.tiket]) if ((t.status === "selesai" && (t.selesaiPada || t.ubah) < kini - HAPUS_HARI * HARI) || (t.ubah || t.dibuat) < kini - 2 * HAPUS_HARI * HARI) { if (t.rekap && t.izinRekap && t.status === "selesai") db.arsipRekap.push(t.rekap.faktor); hapusTiket(t); n++; }
  putuskan((s) => s.kegiatan + UMUR(s) < kini); db.log = db.log.filter((x) => x.waktu > kini - 365 * HARI); db.akses = db.akses.filter((x) => x.waktu > kini - 365 * HARI);
  const hari = new Set(hariKerja().concat(isoTgl(new Date()))); db.tutup = db.tutup.filter((x) => hari.has(x.split(" ")[1])); simpan();
  if (!COBA) { fs.copyFileSync(BERKAS, path.join(DIR, `cadangan-${isoTgl(new Date())}.db`)); fs.readdirSync(DIR).filter((f) => /^cadangan-.*\.db$/.test(f)).sort().slice(0, -7).forEach((f) => fs.unlinkSync(path.join(DIR, f))); }
  if (n) console.log(`${n} tiket lama dihapus.`);
}
module.exports = { totp };
if (require.main === module) (async () => {
  // Satu data hanya boleh dipakai satu server, supaya tidak saling menimpa
  const PID = path.join(DIR, "server.pid"), [mesin, no] = fs.existsSync(PID) ? fs.readFileSync(PID, "utf8").split("|") : [], lama = Number(no), ini = require("node:os").hostname();
  if (lama && mesin === ini && lama !== process.pid) { let hidup = true; try { process.kill(lama, 0); } catch (e) { hidup = e.code === "EPERM"; } if (hidup) { console.error(`Server lain (proses ${lama}) sedang memakai data ini. Hentikan dulu. Jika yakin tidak ada, hapus ${PID}.`); process.exit(1); } }
  fs.writeFileSync(PID, `${ini}|${process.pid}`); process.on("exit", () => { try { fs.unlinkSync(PID); } catch {} }); for (const x of ["SIGINT", "SIGTERM"]) process.on(x, () => process.exit(0));
  const i = process.argv.indexOf("reset-konsultan");
  if (i > 0) { // hentikan server dulu, lalu: node server.js reset-konsultan email
    const x = db.konsultan.find((y) => y.email === process.argv[i + 1]?.toLowerCase()); if (!x) { console.error("Email konsultan tidak ditemukan."); process.exit(1); }
    const s = acak(16); x.hash = await hashSandi(s); delete x.totp; putuskan((y) => y.admin === x.kunci); db.log.push({ teks: `Pengelola server mereset login ${x.nama}.`, waktu: Date.now() }); simpan();
    console.log(`Kata sandi sementara untuk ${x.nama}: ${s}\nMinta ia segera menggantinya dan memasang lagi verifikasi dua langkah.`); process.exit(0);
  }
  if (!db.konsultan.some(masihKonsultan)) {
    const kode = [acak(16), acak(16)]; db.undangan = kode.map((x) => hmac("undangan:" + x));
    console.log("\nBelum ada konsultan. Kode undangan (masing-masing sekali pakai) untuk dua konsultan pertama:"); kode.forEach((x) => console.log("  " + x.match(/.{4}/g).join("-"))); console.log("Isi di halaman Daftar > Konsultan. Kode berganti setiap server dinyalakan sampai konsultan pertama terdaftar.\n");
  }
  rawat(); setInterval(rawat, 6 * JAM).unref();
  server.listen(PORT, HOST, () => console.log(`MindCare berjalan di http://${HOST}:${PORT}${COBA ? "  (MODE COBA, jangan pakai data asli)" : ""}`));
})();

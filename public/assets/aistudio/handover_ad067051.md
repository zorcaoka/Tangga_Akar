# Handover: Tangga Akar

Dokumen ini menjelaskan isi proyek, cara kerjanya, dan cara melanjutkan pengembangan. Untuk detail tiap baris kode, lihat komentar di `index.html` dan `hero2d.js`.

---

## 1. Ringkasan game

Seorang petualang berjubah memanjat tangga batu spiral yang melilit pohon raksasa di dalam menara. Pemain:

- naik dan turun tangga,
- memungut peti kayu yang berjatuhan (maksimal 10 di punggung),
- menjaga keseimbangan beban ke kiri atau kanan agar tidak oleng,
- menaruh beban di pos (tiap 30 anak tangga) untuk direkap dan mendapat poin,
- memakai poin untuk upgrade (hanya di pos).

Jika oleng terlalu lama, karakter jatuh. Ia meluncur turun beberapa anak tangga sesuai berat beban, dan sebagian peti tercecer. Peti yang tercecer bisa diambil lagi, tetapi kualitasnya turun dan harganya ikut turun.

Gaya visual: 1-bit, hitam-putih dengan dither, dibuat dengan three.js.

---

## 2. Isi berkas

| Berkas | Isi |
|---|---|
| `index.html` | HTML, CSS, dan seluruh logika game: dunia, peti, keseimbangan, jatuh, kamera, HUD, render, dan post-process 1-bit. |
| `hero2d.js` | Karakter sebagai sprite 2D. Rasterizer sendiri, IK kaki dan lengan, pose jatuh, dan semua gambar tubuh. |
| `handover.md` | Dokumen ini. |

Tidak ada bundler dan tidak ada build step. Dependensi hanya three.js dari CDN (lihat bagian 3).

---

## 3. Menjalankan proyek

1. `index.html` dan `hero2d.js` harus berada di folder yang sama. `hero2d.js` dimuat sebagai ES module relatif terhadap `index.html`.
2. Jalankan lewat server statis. Membuka file langsung (`file://`) akan gagal karena module.
   ```bash
   python3 -m http.server 8000
   # lalu buka http://localhost:8000/index.html
   ```
3. Koneksi internet diperlukan untuk:
   - three.js r160 dari `cdn.jsdelivr.net` (lihat import map di `index.html`),
   - font Silkscreen dan VT323 dari Google Fonts.

Catatan untuk pengujian lokal tanpa internet: salin three.js ke folder `/three/` lalu ganti URL CDN di salinan uji, seperti yang dilakukan saat QA.

---

## 4. Kontrol

| Aksi | Keyboard | Sentuh |
|---|---|---|
| Naik / maju | ↑, W, Spasi, Enter | ▲ |
| Turun / mundur | ↓, S | ▼ |
| Geser beban kiri | ←, A | ◀ (tahan) |
| Geser beban kanan | →, D | ▶ (tahan) |
| Ambil / taruh peti (aksi) | E, F | tombol AMBIL / TARUH |
| Buka upgrade di pos | U atau Esc | tombol UPGRADE |

Menu aksi di peti terdekat menawarkan "Bawa di punggung" atau "Lewati". Melangkahi peti berarti melewatinya.

---

## 5. Alur permainan

```
Layar judul (ketuk)
  -> start(): cerita pembuka, hint
  -> loop frame():
       langkah (step / begin) ─┐
       ambil peti (doTake)     ├─> cargo[] bertambah
       keseimbangan (updateBalance) ─> oleng penuh > 0.35 s ─> fall()
       jatuh (updateFall):  ph0 jatuh -> ph1 meluncur -> ph2 berbaring -> ph3 bangun & pusing
       pos (stationHere):   doPut -> makeRecap -> poin (pts) -> openUpg (panel REKAP & UPGRADE)
```

Tahap jatuh:

- **ph0**: jatuh, 0.6 s (mundur) atau 0.7 s (maju). Setengah beban (dibulatkan ke atas) terlempar, dengan kualitas dikali 0.7.
- **ph1**: meluncur turun `N = min(6, 1 + floor(bobot / 3.5))` anak tangga. Peti yang terlempar dijatuhkan di sepanjang jalan.
- **ph2**: berbaring, 0.7 s.
- **ph3**: bangun, 1.2 s, lalu `dizzy = 1` (pusing).

---

## 6. Arsitektur

### 6.1 Dunia (index.html)

- Dunia dibangun per **chunk**. Satu chunk = satu putaran tangga = 24 anak tangga (`SPT`).
- `ensureChunks(idx)` membangun chunk pemain beserta dua di atas dan satu di bawah. Chunk lain dibuang beserta peti dan pos-nya (`depopulate`).
- Setiap chunk berisi: batang (serat yang memilin), akar melintang, anak tangga (`rockBox`), lumut, jamur, dinding menara dengan 2 jendela. Chunk 0 juga punya tanah dan akar besar.
- Jendela bisa berisi **cyclops** yang mengintip (`updateCyclops`). Kanvasnya digambar ulang di `drawCyc()`.
- Kelelawar (`bats`) hanya dekorasi.
- Tetesan air (`updateDrops`) hanya visual. Tidak ada suara air.

### 6.2 Render dan post-process 1-bit

1. Scene 3D dirender ke `rt`, render target berukuran kecil (1 piksel = `H/600`).
2. Shader `post` mengubah hasilnya menjadi hitam-putih:
   - luminans (setelah `smoothstep`) dibandingkan dengan ambang dither Bayer 8x8 (`b8`),
   - piksel yang berada di belakang tepi depan (selisih kedalaman) dibuat hitam,
   - tepi depan yang menghadap kamera dibuat putih sebagai garis tepi.
3. `renderer.render(postScene)` menampilkan hasil ke layar.
4. `#raw` di URL melewati langkah 2 (untuk debug).

### 6.3 Karakter (hero2d.js + updateHero)

- `Hero2D` menggambar satu frame ke buffer RGBA 352x272 (`buf`) setiap `update()`, lalu buffer itu dipasang sebagai `DataTexture` di `quad`. `quad` adalah anak kamera.
- Semua gambar memakai unit desain, dikali `K = 1.2`. Titik asal ada di `AX, AY`.
- Pipeline gambar per frame:
  1. kaki (IK dua segmen, dengan gerak langkah dan pose jatuh),
  2. pinggul (dibatasi jangkauan kaki),
  3. badan, tiang lentera, lengan, jubah, tudung,
  4. `ink()`: garis tinta hitam di tepi bentuk yang menumpuk,
  5. garis tepi: 2 px hitam lalu 1 px putih.
- Pose jatuh memakai **keyframe** (`KP`) dan dicampur dengan `fmix`. Pose berguling ke belakang memakai rotasi `XF` yang diterapkan ke titik bentuk, bukan memutar buffer.

#### Kontrak input `hero.update(dt, t, c)`

| Field | Arti |
|---|---|
| `idx, from, prog` | indeks anak tangga, asal langkah, progres 0..1 |
| `stepId` | berubah setiap langkah baru |
| `sizes[], quals[]` | ukuran dan kualitas tiap peti di punggung |
| `weight` | bobot total |
| `tilt` | kemiringan beban (negatif kiri, positif kanan) |
| `fall` | `null` atau `{mode, ph, k, roll}` |
| `dizzy`, `pain` | pusing dan sakit (mata silang, bintang berputar) |
| `pick` | `{p, crate, cx, cy, sz, q}` saat mengambil atau menaruh |
| `rootX, rootY` | posisi akar karakter di layar |
| `stair(k)` | posisi anak tangga k relatif karakter, dalam unit layar |
| `hit` | efek tumbukan 0..1 |
| `slip` | selalu `false` (lihat bagian 9) |

Output yang dipakai `index.html`:

- `hero.quad`: posisi dan skalanya,
- `hero.lantern`: posisi lentera, dipakai untuk lampu dan cahaya `halo`,
- `QOFF`, `HW`, `HH`: konstanta penempatan quad.

### 6.4 Keseimbangan

- `bal.b` adalah posisi (-1 kiri, 1 kanan), `bal.v` kecepatan, `bal.fail` akumulasi waktu saat `|b| = 1`.
- Setiap 1.2–3.5 detik, `bal.v` mendapat dorongan acak. Ukurannya bergantung pada bobot.
- Input geser menambah `bal.v` sebesar `5.5 * (1 + 0.1 * grip)`.
- Langkah memberi dorongan lewat `stepImpulse`.
- Jika `fail > 0.35`, `fall()` dipanggil.

### 6.5 UI (HUD)

| Elemen | Fungsi | Anchor |
|---|---|---|
| `#flag` | angka tangga (idx) | tetap |
| `#best` | terjauh, kiriman, poin | tetap |
| `#gauge` | keseimbangan (kiri-kanan) | tetap |
| `#log` | pesan singkat, hilang 5 detik | tetap |
| `#pk` | label beban: kg dan jumlah peti | badan karakter (`heroScr`) |
| `#say` | gelembung ucapan: oleng, jatuh, pusing | badan karakter (`heroScr`) |
| `.tip` | label peti (gaya Death Stranding) | posisi peti di layar |
| `#acts` | menu Bawa / Lewati | peti terdekat |
| `#bAct` | tombol aksi kontekstual | tetap |
| `#upg` | panel rekap dan upgrade | modal |

`heroScr` diisi di `updateHero()`: `x = rx * sc`, `y = (ry - 150) * sc`. Posisinya di badan, sehingga tidak ikut ayunan lentera.

---

## 7. Data penting

| Nama | Tipe | Keterangan |
|---|---|---|
| `cargo` | array | peti di punggung: `{t (tier 0-2), q (kualitas 0-1), r (bintang 1-5), n (nama)}` |
| `crates` | Map | peti di dunia, kunci = indeks anak tangga |
| `taken` | Set | id peti yang sudah diambil, agar tidak muncul lagi |
| `pts`, `up` | angka, objek | poin dan level upgrade (`bal`, `str`, `grip`) |
| `best`, `delivered` | angka | skor terjauh dan jumlah peti yang sudah dikirim |
| `fallS` | objek atau null | state jatuh (`dir`, `ph`, `k`, `roll`, `lost`, `slides`, ...) |
| `picking`, `putting` | objek atau null | animasi ambil dan taruh |

Penyimpanan di `localStorage`:

- `tangga-akar-best`: skor terjauh
- `tangga-akar-pts`: poin
- `tangga-akar-up`: level upgrade (JSON)

### Konstanta penting (untuk tuning)

| Konstanta | Nilai | Lokasi | Fungsi |
|---|---|---|---|
| `STEP_H` | 0.3 | index.html | tinggi anak tangga |
| `SPT` | 24 | index.html | anak tangga per putaran |
| `PATH_R` | 3.45 | index.html | jari-jari jalur karakter |
| `WALL_R` | 20 | index.html | jari-jari dinding menara |
| `STATION` | 30 | index.html | jarak antar pos |
| `MAXLOAD` | 10 | index.html | maksimal peti di punggung |
| `TIERS` | 3 ukuran | index.html | skala `s`, bobot `w`, harga dasar `r` |
| `RM` | [1, 1.4, 2, 3, 5] | index.html | pengali harga per bintang |
| `rollRar` | 42/28/17/9/4 % | index.html | peluang bintang 1-5 |
| `UPG` | 3 upgrade | index.html | biaya `10 * (level + 1)`, maksimal level 5 |
| `K` | 1.2 | hero2d.js | skala unit desain ke piksel buffer |
| `L1, L2` | 36, 36 | hero2d.js | panjang paha dan betis |

---

## 8. Cara menguji

Pengujian yang dilakukan selama pengembangan memakai Playwright (Chromium) dengan `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.

Alat bantu di browser (hanya untuk QA, boleh dihapus untuk rilis):

- `window.__dbg()`: status singkat (idx, load, bal, fall, pts, ...).
- `window.__t.give(n, tier)`: beri n peti ke punggung.
- `window.__t.fall(d)`: paksa jatuh ke arah d.
- `window.__t.glow()`: buat peti berbintang tinggi di depan karakter.
- `window.__t.cyc()`, `__t.cycOn()`, `__t.cycImg()`, `__t.cycWin()`: kontrol dan cek cyclops.
- `window.__t.rc()`: buka panel rekap contoh.

Yang sudah diperiksa: tidak ada error halaman (`pageerror`), pose langkah, pose jatuh ke depan dan belakang, label dan menu peti, dan posisi label beban dan gelembung mengikuti badan karakter.

Yang belum diperiksa: suara (belum pernah didengar), tampilan di perangkat sentuh sungguhan, dan performa di perangkat lemah.

---

## 9. Kode sisa dan catatan teknis

Kode berikut tidak dipakai atau belum berguna. Aman dihapus, tetapi belum dihapus karena pekerjaan ini hanya menambah dokumentasi:

| Lokasi | Keterangan |
|---|---|
| `hero2d.js`: `b32` | alias 32-bit dari `buf`, tidak dipakai |
| `hero2d.js`: `LUMT` | tabel tingkat terang, tidak dipakai |
| `hero2d.js`: `LAMP` | ditulis di `update()`, tidak dibaca. Index.html membaca `hero.lantern` |
| `hero2d.js`: `slotUV_old` | fungsi versi lama, tidak dipanggil |
| `hero2d.js`: `hemY`, `gx`/`gy` | variabel dan properti yang tidak dipakai |
| `hero2d.js`: `c.slip` | index.html selalu mengirim `false`, jadi cabang terpeleset tidak pernah aktif |
| `index.html`: `fallA` | variabel yang tidak dipakai |
| `index.html`: `M.cloak`, `M.cloth`, `M.pack`, `M.roll`, `M.metal`, `M.glow`, `M.dark` | material sisa dari versi 3D |
| `index.html`: `__t`, `__dbg` | alat uji, sebaiknya dihapus untuk rilis |

Catatan lain:

- Kedua file memakai nama `cl` dan `lerp` sendiri. Itu tidak bentrok karena keduanya berada di module yang berbeda.
- `hero2d.js` tidak mengekspor `buf`. Tekstur dibuat sekali di konstruktor dan memakai array yang sama.
- Posisi jendela dan cyclops dicari dengan raycast setiap kali cyclops hendak muncul (`pickWindow`). Ini cukup murah karena hanya dijalankan saat timer habis.

---

## 10. Riwayat dan status

- Permainan dipublikasikan di `https://claude.ai/artifact/TUSVhmksUQYECnmpC4DqmC` (slug `d6626612-f783-4ba8-8bbd-6006d7acea73`).
- Perubahan terakhir:
  - ular dihapus seluruhnya,
  - label beban dan gelembung ucapan mengikuti badan karakter, bukan lentera,
  - latar di belakang karakter dibuat lebih bersih dengan bayangan gelap,
  - panel UI dibuat berlatar hitam penuh,
  - komentar dan dokumentasi ditambahkan (`handover.md`).
- Suara air sengaja dihapus. Efek air tetap ada sebagai visual.

### Cara publish ulang

Gunakan `publish_files` dengan slug di atas dan `base_version` versi terakhir. Kirim `index.html` dan `hero2d.js` keduanya agar tetap sinkron.

---

## 11. Ide pengembangan lanjutan

- Hapus kode sisa di bagian 9, lalu hapus `__t` dan `__dbg` untuk rilis.
- Pisahkan `index.html` menjadi beberapa module: `world.js` (dunia), `crates.js` (peti), `balance.js` (keseimbangan dan jatuh), `ui.js` (HUD).
- Perbaiki atau hapus cabang `slip` di `hero2d.js`, jika memang tidak akan dipakai.
- Tambahkan kontrol sentuh yang lebih baik, termasuk dukungan multi-touch untuk geser beban dan langkah bersamaan.
- Uji suara di perangkat sungguhan dan atur ulang volume dan durasinya.

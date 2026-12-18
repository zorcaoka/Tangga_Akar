# GDD — Tangga Akar

Dokumen desain dan teknis hidup (*living GDD*) untuk **Tangga Akar** — game pendakian menara spiral 3D bergaya 1-bit pixel art dengan karakter rasterizer 2D kustom (`Hero2D`). Versi terbaru: **V2.9** (tampil kecil di layar judul).

> Catatan versi: bagian Changelog memuat riwayat lengkap. Bagian ADR-001 sampai ADR-006 ditulis untuk v1.x; ADR-006 (Cyclops kosmetik) sebagian digantikan ADR-009.

---

## 1. Konsep Inti & MDA

- **Core Loop (Satu Kalimat)**: Naik tangga batu spiral dengan **lava yang terus naik dari dasar** → pungut peti dan botol minyak di sepanjang jalan → jaga lentera tetap menyala → tiba di pos tiap 50 anak tangga untuk menjual peti, belanja, mengambil kontrak, atau pulang ke Rumah → makin tinggi, makin cepat lava dan makin banyak rintangan.
- **MDA (Mechanics → Dynamics → Aesthetics)**:
  - *Mechanics*: Langkah diskret di tangga spiral (`0,7 m` per langkah), lava naik dengan kecepatan dasar yang bertambah per zona, **amukan lava** acak lalu **surut**, tas sampai 16 peti (makin berat makin lambat dan makin boros minyak), minyak lentera, item pakai-habis (botol minyak, tali pengaman, sepatu berpaku, portal pulang), pos tiap 50 tangga (rekap, toko, dua pilihan kontrak), **Rumah** (craft dan pohon skill dengan bahan langka), **batu penghalang** (palu + Pandai Besi), **tambang kristal/emas**, **tebing samping**, **jurang balok akar**, dan **mitra kunang-kunang**.
  - *Dynamics*: Pemain terus berlomba dengan lava. Setiap peti yang diambil memperlambat langkah, tetapi peti adalah satu-satunya sumber koin dan bahan. Pemain memutuskan kapan berhenti memungut, kapan memakai item, dan apakah berani memakai pos dan Rumah selagi lava mengejar.
  - *Aesthetics*: Tegang, claustrophobic, sunyi seperti menara tua di tengah hutan berpendar (lumut, tanaman menggantung, akar menjuntai). Lentera satu-satunya cahaya. Musik ambient menjadi lebih rendah dan tertekan saat minyak menipis, dan detak jantung muncul saat minyak di bawah 20%.

---

## 2. Kontrol

| Aksi | Keyboard | Sentuh / Layar |
|---|---|---|
| Naik / maju | `↑`, `W`, `Spasi`, `Enter` | Tombol `▲` |
| Turun / mundur | `↓`, `S` | Tombol `▼` |
| Ambil peti / botol, setor di pos, dorong balok, bebaskan mitra, palu batu / tambang | `E`, `F` (palu: klik mouse juga) | Tombol aksi (label: `AMBIL`, `TARUH`, `DORONG (E)`, `BEBASKAN (E)`, `PALU BATU`, `TAMBANG`); ketuk layar = ayunan palu |
| Inventory dan item | `I`, lalu `1` `2` `3` untuk memakai item | Tombol `PETI` dan tombol item |
| Buka pos | `U` | Tombol `POS / KONTRAK` |
| Jeda / lanjut | `Esc`, `P` | Tombol `II` / `▶` |
| Bisukan suara | `M` | Tombol `♪` (dicoret saat mati) |
| Panel Dev | `?dev` di URL | Tombol `DEV` di layar judul |

Pengaturan di layar judul dan menu jeda: **Kurangi gerakan**, **Ukuran teks** (normal/besar/sangat besar), **Getaran**, **Musik**, volume efek. Dukungan multi-touch independen per tombol (`pointerId`).

---

## 3. Balancing & Ekonomi

Angka berasal dari `src/game/constants.ts`. **Semua angka yang ditandai "usulan" belum diuji main manusia.**

- **Lava**: mulai di tangga `-12`, kecepatan dasar `0,75` tangga/dtk, `+0,16` per zona ketinggian (tiap 30 tangga), `+tangga/420`, maksimum `1,28`; mulai tangga 700 batas ini naik `+0,05` per 100 tangga sampai `1,7` (V3.0.16). Bila pemain >26 tangga di atas lava (dulu 42), lava mengejar lebih cepat (rubber-band, maks `+0,55`). Peringatan di jarak 16 tangga, kritis di 8. Saat menu pos terbuka lava melambat ke `0,35×`.
- **Terkena lava**: terlempar **naik** `5` tangga dengan langkah cepat beranimasi (`LAVA_KNOCKBACK_STEPS`), lava surut halus (`LAVA_PUSHBACK_SPEED = 16`), berhenti di bawah batu yang belum pecah. **Terbakar ke-4 dalam satu run = game over** (`RUN_FALL_LIMIT = 4`). Jatuh ke-4 dari tangga (bukan lava) diselamatkan tangan Cyclops ke checkpoint terakhir.
- **Amukan dan surut lava** (usulan): mulai setelah tangga 40, interval acak 55–110 dtk (menyusut 4% per zona), hanya bila jarak lava ≥14 tangga. Peringatan 3 dtk, lalu lava berlari `2,4×` maksimum 7 dtk atau sampai jarak tinggal 8 tangga. Lalu **surut** 8–12 dtk mengembalikan 85% jarak hasil amukan; peti sisa 2–4 muncul di bagian yang ditinggalkan lava.
- **Peti**: tier Kecil/Sedang/Besar (`basePrice 1/3/8`), kelangkaan bintang 1–5 (pengali `[1, 1.4, 2, 3, 5]`), sifat khusus `fragile` (+35%) dan `vib` (+25%). Tas maksimum `16`; langkah melambat `2,5%` per peti sampai 10 peti (maks 25%), lalu `2%` per peti (batas 40%), dikurangi 12% per tingkat skill Tenaga. Pengali keserakahan `+0,15` per peti di atas 10, maksimum ×1,9. **Mekanik keseimbangan (oleng) saat ini dinonaktifkan** (`balanceK = 0`); kode dan tombol disembunyikan.
- **Minyak lentera**: menyusut `1,9`/dtk saat melangkah dan `1,1`/dtk saat diam, `+2,5%` per peti dibawa. Botol minyak `+45%`. Pada 0% cahaya menyempit dan hero goyah. Cabang skill **Lentera Irit** (maks 3 tingkat) mengurangi pengurasan 8% per tingkat (usulan).
- **Ambil berani** (V3.0.x): peti yang diambil saat lava ≤10 tangga (`DARING_GAP`) dijual `+60%` di pos berikutnya (`DARING_BONUS`), terkunci di gudang seperti keserakahan; baris rekap tersendiri.
- **Item pakai-habis**: Botol Minyak 25 koin (maks 3), Tali Pengaman 60 (maks 2), Sepatu Berpaku 35 (maks 3), Portal Pulang 150 (maks 1; menghentikan lava selama di Rumah).
- **Pos (tiap 50 tangga)**: rekap hitung-naik, jual ke gudang, toko, dan **dua dari empat kontrak** ditawarkan (pilih satu atau tolak): Utuh (18), Cepat (15), Langka (20), Besar (25, risiko tinggi). Hadiah berupa bahan.
- **Rumah dan skill**: craft item permanen (Lentera Hemat, Sarung Karet) dan pohon skill lima cabang dengan bahan langka: Tahan Panas, Tenaga, Kelincahan (maks 5 tingkat), Lentera Irit dan Tangan Cekatan (maks 3). Penghuni Rumah menampilkan kunang-kunang yang pernah dibebaskan.
- **Batu penghalang** (usulan, V2.4): mulai tangga 40, satu batu per jendela 34 tangga (jitter 10), tidak di pos/tebing/jurang. Menutup satu anak tangga; pecahkan dengan klik/ketuk/`E` (maks ±8 klik/dtk). Lima material, nyawa pada palu level 0: Tanah Liat 12, Batu Kapur 24, Granit 42, Basal 66, Obsidian 100. Tingkat naik menurut kedalaman (tiap 150 tangga) ±1 acak deterministik. Lontaran lava/tali tidak menembus batu.
- **Palu dan Pandai Besi** (tab di POS): level 0–5 (Palu Kayu, Besi, Baja, Tempa, Gunung, Cyclops), kikis per klik `1; 1,6; 2,5; 3,8; 5,5; 8`, harga koin `35, 90, 180, 340, 600`. Level tersimpan di save (`hammer`). Palu maks memecah Obsidian dalam 13 klik.
- **Tambang di dinding pohon** (usulan): ±1 simpul per 70–100 tangga (peluang jendela 0,7 minus bentrokan), 28% emas. Kristal Akar: 14 klik, berat 3,4, 2 ruang tas, ≈11 koin. Bongkah Emas: 26 klik, berat 5,2, 3 ruang tas, ≈16 koin. Maks 8 ruang tas untuk tambang; ruang tas dihitung bersama peti (`MAX_LOAD`) dan memperlambat jalan. Masuk gudang saat setor di pos (tanpa bonus keserakahan). Satu bongkah hilang tiap terbakar lava/jatuh.
- **Tebing samping** (usulan): mulai tangga 120, tiap 80 tangga, panjang 8–14, memanjat `0,6×` kecepatan, animasi tergelincir kosmetik dan capek bila diam >4 dtk.
- **Jurang dan balok akar** (usulan): mulai tangga 60, tiap ±32, panjang 1–3. Dorong balok (`E`) untuk menjembataninya; tangga tidak bisa dilewati sebelum dijembatani.
- **Mitra kunang-kunang** (usulan): 15% per blok 60 tangga tersangkut; bila dibebaskan mengikuti, menambah radius lentera 15%, meringankan gelap, memakai minyak `0,1`/dtk, dan pergi bila minyak habis 20 dtk atau terkena lava.
- **Achievement**: 22 pencapaian dengan tier perunggu (hadiah 10), perak (25), emas (60), dua tersembunyi (`Ditatap Balik`, `Kuli Lamban`). Hadiah berupa bahan dan nilainya usulan.
- **Mode harian**: seed dari tanggal UTC. Urutan acak (peti, amukan, hadiah) sama untuk semua pemain, tetapi tidak dijamin identik langkah demi langkah karena kejadian acak dipicu perilaku pemain. Skor harian terpisah (`tangga-akar-daily-v1`).
- **Render**: resolusi internal tinggi 600 px, dither Bayer 1-bit. Resolusi dinamis **mati secara default** (aktif lewat `?dynres`) karena mengubah ukuran piksel saat berjalan.

---

## 4. Changelog

### V2.9 (Optimasi performa)
- Kanvas raster hero diperkecil ke 0.75× (352×432 → 264×324; `HERO_RES`), ukuran tampil di layar tetap (`HERO_WORLD_W/H`, `HERO_IO` untuk input/output pose).
- Perangkat sentuh (pointer kasar tanpa hover) dibatasi ~30 FPS (`MOBILE_FRAME_MIN_MS`).
- Saat hero diam tenang, raster CPU hanya tiap ke-3 frame (`IDLE_RASTER_EVERY`; tiap ke-2 bila membawa muatan).
- Tidak diterapkan: menurunkan resolusi internal di HP — ukuran sprite/efek terikat ke tinggi internal sehingga tampilan berubah.

### V2.8 (Rilis itch.io)
- Judul game menjadi **Ember Ascent** (sempat Tree Tower). Seluruh teks game diterjemahkan ke bahasa Inggris (nama item, kontrak, achievement, log, UI). Panel Dev dihapus dari build (`?dev` dan tombol DEV tidak ada lagi). `index.html` berbahasa Inggris, README Inggris, paket `tree-tower-itch.zip`. Catatan: nama artefak di save lama (katalog/gudang) memakai nama Indonesia dan tidak cocok dengan nama baru; pemain lama akan melihat katalog kosong.

### V2.7 (Tool tip tambang)
- Simpul kristal/emas dalam jarak 10 tangga menampilkan tool tip melayang: nama, jarak, dan ruang tas yang dimakan.

### V2.6 (Serpihan)
- Tiap pukulan melontarkan 5 serpihan kecil (2 bila kurangi gerakan aktif); pecah total = semburan 18. Serpihan digambar di depan badan hero.

### V2.5 (Animasi palu, indikator pukulan)
- Hero mengayun palu setiap klik (hantam saat klik, terangkat lagi saat menunggu). Jumlah pukulan tersisa tampil sebagai angka `Nx` dengan cincin progres di atas batu/simpul (tanpa kotak).

### V2.4 (Lava naik 5 tangga, batu, palu, tambang)
- Lava kini melempar pemain naik 5 tangga (bukan mundur 3). Dagang/suap Cyclops dihapus seluruhnya (Cyclops tetap menatap dan menyelamatkan).
- Batu penghalang 5 material, palu 6 level di tab Pandai Besi, tambang kristal/emas di batang pohon dengan bobot/ruang tas lebih besar dari peti. Panel Dev: tombol ke batu material 1–5, ke tambang, level palu. Semua angka usulan, belum diuji playtest.

### V2.3 — 2026-12-17 (Penyelesaian audit juice, tutorial, kontrak, mode harian, pengaturan)
- Nama zona di HUD dan banner masuk zona; game over baru (rekor baru / kurang N tangga, rekor dan artefak baru, tombol koleksi, jeda 1 dtk); riwayat 20 run terakhir; ekspor-impor data dan peringatan "tidak tersimpan" bila `localStorage` diblokir.
- Pengaturan: kurangi gerakan, ukuran teks, getaran HP, musik ambient (drone sine bernada zona dan melemah saat minyak habis), detak jantung saat minyak <20%.
- 22 achievement bertier plus dua tersembunyi; tanda silang (rapuh) dan garis bergelombang (getar) di punggung hero; retak berkedip pada peti rapuh di tanah.
- Tutorial 3 langkah (dapat dilewati dan diulang), dua pilihan kontrak per pos (kontrak Besar baru), mode harian, dua cabang skill baru, hero terkulai saat dibawa Cyclops, teks HP lebih besar, tombol status suara.
- `three.js` dipisah menjadi chunk sendiri (bundle awal 494 KB + three 592 KB, sebelumnya satu berkas ±1,09 MB). Panel Dev dimuat malas.

### V2.2 — 2026-12-17
- Nomor commit otomatis di judul Panel Dev (`#abcdef0`; `tanpa-git` bila build tanpa git).

### V2.1 (Amukan lava, dagang Cyclops, tebing, balok akar, mitra, ornamen)
- Amukan dan surut lava, dagang Cyclops, tebing samping, jurang balok akar, mitra kunang-kunang, ornamen hutan berpendar (lumut, tanaman menggantung, akar, tanaman bercahaya).
- Audio spasial (`StereoPanner`), kedip lentera diredam, hit stop lava 85 ms, squash and stretch hero, pendar lava di shader.

### V2.0 (Ekonomi lava)
- Lava sebagai bahaya inti, item pakai-habis, Rumah, craft dan pohon skill; pos tiap 50 tangga.

### v1.4.0 - 2026-12-14 (Zona A/B, Batu Rapuh & Lubang, Cyclops Kosmetik, Rekap Hitung-Naik)
- **Pembersihan (langkah 1)**: Menghapus ular, kamera HP (`portraitBias`), `PCFSoftShadowMap` (diganti `PCFShadowMap`), dependensi `@google/genai`, aset `public/assets/aistudio/`, dan menetapkan `base: './'` di `vite.config.ts`.
- **Cyclops kosmetik (langkah 2)**: Tangan menjadi satu animasi `reach` `4,4` detik tanpa efek gameplay. Efek tatapan dihapus dari simulasi, pencapaian `dodge_cyclops_5` diganti `gaze_cyclops_20`, `STORY_LINES[33]` diperbarui.
- **Keseimbangan zona A/B (langkah 3)**: `MAX_LOAD 16`, `BASE_LOAD 10`, fungsi `balanceK`, `loadSlow`, `greedMult`. Pengurasan minyak ikut jumlah peti, angin hanya di zona B, meter keseimbangan dan `◀▶` hanya di zona B, `full_load_pos` menjadi "Punggung Baja" (16 peti).
- **Batu rapuh & lubang (langkah 4)**: Peluang rapuh `0/4/7/11/15%` per zona, status batu disimpan di `simulation`, tanda bahaya dengan jendela `1,0` dtk (`0,7` saat gelap), pose menggantung dan memanjat di `hero2d.ts`, `runFalls` dan batas jatuh ke-4, `legFalls` untuk kontrak.
- **Rekap hitung-naik (P4)**: Baris rekap tampil tiap 120 ms dengan bunyi ketukan kayu (maks. 8), Total menghitung naik 800 ms, LANJUT menunggu animasi selesai atau bisa dilewati dengan sentuhan, menghormati `prefers-reduced-motion`.
- **Perbaikan build**: Teks `\n` literal di `doTake` (`simulation.ts`) yang membuat `tsc` dan `vite build` gagal diganti baris baru sungguhan.

### v1.3.0 — 2026-12-13 (Optimasi Rendering, HUD Mobile, Minyak Lentera, Eskalasi Ketinggian & Koleksi)
- **Perbaikan Bonus Peti Spesial & Tangga Retak**:
  - Memastikan `cratePrice()` menerapkan bonus **`+35%` (`RAPUH`)** dan **`+25%` (`GETAR`)** dengan kenaikan minimal `+1 ★`, serta menampilkannya secara eksplisit di tooltip peti, log pengambilan, dan baris rekap POS.
  - Menambahkan stres beban bertahap (`CRACK_WARN_WEIGHT`, `CRACK_HEAVY_WEIGHT`) dan fase pemulihan `6.0` detik (`CRACK_RECOVERY_SEC`) pada anak tangga retak agar batu dapat pulih kembali setelah ditinggalkan.
- **Botol Minyak Lentera, Bahaya Minyak `0%` & Penunjuk Jarak POS**:
  - Menambahkan pickup **Botol Minyak Lentera (`+45%`)** di tangga (diambil otomatis saat melangkah atau tekan `E`) plus spawn darurat saat minyak `< 32%`.
  - Menambahkan konsekuensi saat minyak habis (`0%`): langkah melambat, jarak cahaya/kabut menyempit, dan beban mengalami oleng sinusoidal lebih berat (`1.55×` instabilitas).
  - Menambahkan penunjuk jarak menuju **POS berikutnya** (sisa anak tangga & meter) di bawah penghitung utama `#flag`.
- **Kurva Kesulitan Bertingkat & Katalog Koleksi / Rekor**:
  - Menambahkan tier ketinggian tiap 30 langkah (`getAltitudeTier`) yang meningkatkan kepadatan tangga retak/lumut, kekuatan/frekuensi angin (dapat tumpang tindih dengan Cyclops mulai tangga 60+), dan kecepatan siklus intip/tatap/sambar Cyclops sambil menjaga peringatan `2.0` detik tetap adil.
  - Menambahkan format penyimpanan `SaveDataV2` (`tangga-akar-save-v2`, migrasi otomatis dari `v1`) dengan **Katalog 25 Artefak** dan **8 Rekor Pencapaian** yang dapat dibuka lewat modal **KOLEKSI & REKOR** di layar judul, jeda, dan pos.
- **Optimasi Performa & Tata Letak HUD Mobile (`<= 15%`)**:
  - Memindahkan buffer snapshot alfa `Hero2D` ke tingkat modul, melewati rasterisasi pada frame diam/jeda (`dt <= 0` atau frame idle bergantian), dan mengganti `shadowMap.autoUpdate` menjadi pembaruan adaptif per langkah/serangan/cadence.
  - Meng-cache dimensi `.tip` dan `#acts` di `App.tsx` untuk menghilangkan *layout thrashing* per frame, memberi prioritas penempatan pada `#cyclopsWarnPin` / `#escapePin` agar tidak tertimpa label peti, dan merapatkan HUD atas mobile di `<= 640px` agar tinggi total tetap ringan (`<= 15%` layar) dengan area sentuh minimal `44×44 px`.

### v1.2.1 — 2026-12-13 (Peringatan 2 Detik Cyclops, Sembunyi di Balik Pohon & Animasi Terpental)
- **Peringatan 2 Detik, Arah Datang & Tanda Tangga Pelarian**: Menambahkan fase `warning` selama `2.0` detik sebelum tangan Cyclops keluar, lengkap dengan hitung mundur di `#hazardBanner`, sinyal suara `playCyclopsWarn()`, penanda arah langsung di layar (`#cyclopsWarnPin`) berisi lambang peringatan segitiga `!` + arah datang (`DARI KIRI/KANAN/ATAS/BAWAH`) + panah terarah menuju pemain, serta penanda mengambang 3D (`#escapePin`) yang menunjukkan nomor & arah tangga aman di balik batang pohon.
- **Mekanik Bersembunyi di Balik Pohon**: Menghitung oklusi garis pandang dari jendela Cyclops terhadap batang pohon (`trunkRadius`); jika pemain bersembunyi dan tidak terlihat sebelum jeda 2 detik berakhir, tangan Cyclops tidak muncul.
- **Batas Batang Pohon & Animasi Terpental (`recoil`)**: Menambahkan pembatasan jarak radial dan segmen pada pergelangan, siku, lengan atas/bawah, serta ujung cakar di `CyclopsArm` agar tidak pernah menembus pohon tengah, serta animasi tangan **terpental** dan bergetar saat gagal menangkap pemain.

### v1.2.0 — 2026-12-13 (Pembaruan Atmosfer, Bahaya Menara, Kontrak & Perbaikan Tangan Cyclops)
- **Pencahayaan & Atmosfer 1-Bit**:
  - Menambahkan bayangan dinamis (`PCFSoftShadowMap`), lampu lentera (`lamp`) dan cahaya pantul (`bounceLight`), cahaya bulan jendela (`moon`), serta penyesuaian kurva dither Bayer 8×8 (`pow(..., 0.48)`, `smoothstep(0.12, 0.85, l)`).
  - Menambahkan sistem **Minyak Lentera** (`oil`) yang menyusut seiring waktu, memengaruhi intensitas cahaya/kabut/halo, dan diisi ulang di pos; ditambah penghitung jarak meter (`#flag`) dan spanduk peringatan bahaya (`#hazardBanner`).
- **Bahaya & Dunia Menara**:
  - Menambahkan rintangan tangga pasca anak tangga 30 (`crack` retak & `moss` berlumut), hembusan angin jendela (`WindField` + efek audio angin), serta penyempurnaan sayap bergerigi kelelawar (`BatFlock`).
  - Menambahkan tatapan Cyclops (`gaze`) dan serangan menjulurkan tangan (`telegraph` → `snap`) dengan layar **Game Over (`TERTANGKAP CYCLOPS`)** dan ringkasan statistik sesi tanpa mereset upgrade permanen.
- **Ekonomi Peti & Pos**:
  - Menambahkan peti spesial `fragile` (pecah saat jatuh dengan suara `playShatter`) dan `vib` (bergetar & mengganggu keseimbangan), serta sistem **Kontrak Opsional Pos** di modal pos dan `#contractHud`.
- **Perbaikan Rig Tangan Cyclops (`src/game/cyclopsArm.ts`)**:
  - Memisahkan skala segmen lengan dari duri dorsal agar duri tidak ikut memanjang/gepeng.
  - Menggunakan basis ortonormal telapak tangan (`Matrix4.makeBasis`) yang mengarahkan bagian dalam telapak (`+Z`) ke arah target/bawah dan `+Y` ke arah cengkeraman sehingga jari menekuk melingkupi hero alih-alih menyamping.
  - Menghitung tekukan siku ke arah luar menara (`bendSign`) agar siku tidak menembus batang pohon pusat, memberi panjang awal aman saat `telegraph` (bebas `NaN`), serta menambahkan ruas jari bertaper, buku jari, bantalan thenar, cakar melengkung, dan jempol berlawanan arah 2 sendi.

### v1.1.0 — 2026-12-13 (Migrasi Modular, Keandalan & Pembersihan Rilis)
- **Migrasi Arsitektur**: Memindahkan aplikasi dari prototipe HTML tunggal + CDN Three.js ke proyek Vite + React + TypeScript modular dengan `three` terpasang lokal.
- **Pembersihan Kode & Debug**:
  - Menghapus simbol mati terdokumentasi di `Hero2D` (`b32`, `LUMT`, `LAMP`, `slotUV_old`, `hemY`, `gx`/`gy`) dan cabang logika `c.slip` yang tidak aktif (pose keyframe jatuh ke belakang tetap dipertahankan).
  - Menghapus material 3D sisa versi lama (`cloak`, `cloth`, `pack`, `roll`, `metal`, `glow`, `dark`), `spiralTex`, variabel `fallA`, serta global debug `window.__dbg` dan `window.__t`.
  - Memperbarui `<meta name="description">` dan tag OpenGraph di `index.html`.
- **Keandalan & Kontrol Baru**:
  - Kontrol **Mute** (`M`) dan slider **Volume SFX** dengan persistensi di `localStorage`.
  - **Auto-pause** dan pembersihan input saat tab tersembunyi (`visibilitychange`) atau jendela kehilangan fokus (`blur`), ditambah tombol jeda manual & fitur **Ulang Pendakian** tanpa reload.
  - Dukungan **multi-touch** berbasis `Set<number>` `pointerId` dengan target sentuh minimal `44 px` (`64×64 px` untuk tombol arah/keseimbangan).
  - Guard rendering WebGL software (`detectSoftwareWebGL` + `afterDraw` fence sync) untuk mencegah pembekuan main-thread saat shader dither Bayer 8×8 berjalan di CPU rasterizer.
  - Migrasi otomatis `localStorage` versi lama (`tangga-akar-best`, `tangga-akar-pts`, `tangga-akar-up`) ke format berversi `tangga-akar-save-v1`.

### v1.0.0 — Prototipe Awal (Pra-Migrasi)
- Implementasi dunia spiral prosedural per chunk, shader post-process Bayer 8×8 1-bit, rasterizer 2D `Hero2D`, cyclops jendela, kelelawar, tetesan hujan, ekonomi peti & pos upgrade, serta dokumen `handover.md`.

---


---

## 5. Peta Kode Singkat

| Area | Berkas |
|---|---|
| Simulasi (fixed-timestep, aturan game) | `src/game/simulation.ts` |
| Render, kamera, pasca-proses 1-bit | `src/game/engine.ts` |
| Konstanta dan balance | `src/game/constants.ts` |
| Dunia dan ornamen | `world.ts`, `environment.ts`, `bridge.ts`, `ally.ts` |
| Hero 2D, lengan Cyclops | `hero2d.ts`, `cyclopsArm.ts` |
| Audio (SFX, musik, detak) dan getar | `audio.ts`, `haptics.ts` |
| Save, riwayat, ekspor-impor | `storage.ts`; pengaturan `prefs.ts`; acak/harian `rng.ts` |
| UI | `src/App.tsx`, `src/Settings.tsx`, `src/DevPanel.tsx`, `src/index.css` |

---

## 6. Architecture Decision Records (ADR)

### ADR-001: Memisahkan Simulasi Fixed-Timestep & Renderer Three.js dari React State
- **Konteks**: Loop 3D dan proyeksi label HUD berjalan pada 60 FPS; menyimpan posisi atau sudut kamera di state React akan memicu re-render 60 kali per detik dan berisiko me-reset konteks WebGL.
- **Keputusan**: `GameEngine` dipasang sekali ke container DOM melalui `useRef`, menjalankan simulasi di `GameSimulation` pada langkah tetap 60 Hz (`accumulator`), mengirim `HudSnapshot` ke React hanya saat nilai diskret berubah, dan mengirim `OverlayFrameData` ke callback ref DOM langsung untuk koordinat 60 FPS (`#pk`, `#say`, `#gm`, `.tip`, `#acts`, `#oilBar`).
- **Konsekuensi**: Logika game terisolasi murni dalam TypeScript tanpa ketergantungan UI, konteks WebGL stabil saat HUD diperbarui, dan bebas GC spike dari re-render React.

### ADR-002: Menghapus Total Kode Mati, Cabang `slip`, dan Global Debug
- **Konteks**: Prototipe awal menyisakan sejumlah simbol tidak terpakai (`b32`, `LUMT`, `LAMP`, material 3D hero), cabang `c.slip` yang selalu `false`, serta alat QA `window.__dbg` dan `window.__t`.
- **Keputusan**: Seluruh kode sisa, cabang `c.slip`, dan global debug dihapus (sambil tetap mempertahankan keyframe pose jatuh mundur bernama `slip` di dalam `KP` yang aktif dipakai animasi jatuh).
- **Konsekuensi**: Kontrak tipe `HeroPoseInput` menjadi akurat, tidak ada jalan pintas debug di build produksi, dan permukaan pemeliharaan `Hero2D` menyusut signifikan.

### ADR-003: Multi-Touch Per-Tombol Berbasis `pointerId` & Guard Software WebGL
- **Konteks**: Mekanik inti menuntut pemain menahan tombol keseimbangan (`◀`/`▶`) sambil menekan tombol langkah (`▲`/`▼`), serta mencegah layar membeku saat dibuka di lingkungan tanpa akselerasi GPU.
- **Keputusan**: Setiap tombol arah melacak `Set<number>` berisi `pointerId` aktif melalui `setPointerCapture`, dan `GameEngine` mendeteksi renderer software (`SwiftShader`/`llvmpipe`/`softpipe`) untuk menyisipkan `afterDraw` fence-sync pacing (~80 ms) tanpa mengubah isi scene atau visual 1-bit.
- **Konsekuensi**: Kontrol sentuh bersamaan bekerja tanpa saling memutus, dan aplikasi tetap responsif baik di GPU hardware maupun software fallback.

### ADR-004: Rig Lengan Cyclops Berbasis Matriks Ortonormal & Tekukan Siku Keluar Menara
- **Konteks**: Implementasi awal lengan Cyclops pada HTML v1.2 memiliki sejumlah cacat geometri: duri dorsal ikut ter-stretch saat segmen lengan di-scale, orientasi telapak tangan tidak terkunci terhadap posisi hero (jari menekuk ke samping), panjang lengan bernilai `0` di awal `telegraph` berisiko menghasilkan vektor nol/`NaN`, serta tekukan siku tidak memperhitungkan batang pohon pusat sehingga sering menembus (*clipping*) ke dalam batang.
- **Keputusan**: Memisahkan rig ke modul khusus `src/game/cyclopsArm.ts` dengan: (1) pemisahan grup segmen silinder dari duri dorsal yang diposisikan ulang tiap frame, (2) konstruksi basis `Matrix4.makeBasis` untuk mengunci sumbu `+Y` ke arah cengkeraman dan `+Z` ke arah hero/bawah agar ke-4 jari + jempol berlawanan (`YXZ` 2 ruas) menutup ke arah pemain, (3) jangkauan minimum `reach = 0.14` dari dalam bingkai jendela, dan (4) arah siku `bendSign` berdasarkan dot-product proyeksi horizontal keluar menara.
- **Konsekuensi**: Siluet tangan Cyclops terbaca jelas di shader 1-bit dari sudut kamera spiral mana pun, bebas clipping terhadap pohon tengah, dan aman dari `NaN` transformasi.

### ADR-005: Caching Pengukuran Overlay DOM, Pre-Alokasi Buffer Raster, & Update Shadow Map Adaptif
- **Konteks**: Pemanggilan `el.offsetWidth`/`offsetHeight` dan alokasi `Uint8Array` (~96 KB per frame) di loop 60 FPS serta rendering ulang `shadowMap` pada frame diam/jeda menimbulkan beban GC dan CPU/GPU berlebih, terutama di perangkat mobile dan software WebGL.
- **Keputusan**: (1) Memindahkan buffer snapshot alfa `Hero2D` ke tingkat modul dan melewati rasterisasi pada frame jeda atau idle bergantian, (2) mematikan `renderer.shadowMap.autoUpdate` dan hanya menandai `needsUpdate` saat langkah berpindah, lengan Cyclops aktif, atau sesuai cadence frame, dan (3) meng-cache dimensi kotak `.tip`/`#acts` di `App.tsx` sehingga pembacaan layout DOM hanya terjadi saat teks atau visibilitas berubah, ditambah threshold delta `>= 0.5 px` sebelum menulis style koordinat.
- **Konsekuensi**: Zero *forced reflow* pada frame normal, lonjakan GC dari rasterizer `Hero2D` turun drastis, dan biaya shadow pass berkurang di perangkat kelas menengah maupun mobile.

### ADR-006: Cyclops Dijadikan Kosmetik, Bahaya Inti Pindah ke Batu Rapuh & Lubang
- **Konteks**: Ancaman Cyclops (peringatan, sembunyi di balik pohon, Game Over) bertabrakan dengan sistem keseimbangan dan membuat zona beban rendah tanpa risiko apa pun ataupun pilihan yang berarti.
- **Keputusan**: Tangan Cyclops hanya animasi suasana. Risiko diberikan oleh batu rapuh yang meninggalkan lubang (peluang naik per zona), tanda bahaya yang bisa lolos dengan menekan naik tepat waktu, dan kekalahan pada jatuh ke-4. Keseimbangan dan angin hanya aktif di zona B (11–16 peti), dengan pengali keserakahan sebagai imbalannya.
- **Konsekuensi**: Zona A tetap punya risiko ringan, zona B punya risiko dan imbalan jelas, dan logika Cyclops tidak lagi memengaruhi simulasi. Konsekuensi lain: angka minyak, angin, dan frekuensi lubang harus disetel lewat playtest.

---


### ADR-007: Lava Sebagai Bahaya Inti dan Ekonomi Berbasis Peti
Setiap sumber koin dan bahan berasal dari peti yang dijual di pos; lava memberi tekanan waktu. Keputusan "kecepatan lava lebih lambat dari pemain tak berbeban, lebih cepat dari pemain berbeban penuh" menjaga pilihan memungut vs lari.

### ADR-008: Resolusi Tetap, Resolusi Dinamis Opsional
Dither 1-bit bergantung pada ukuran piksel; mengubahnya saat bermain terlihat sebagai "piksel berubah". Resolusi dinamis dimatikan secara default dan hanya aktif dengan `?dynres`. Sprite hero dihitung dalam satuan piksel tingkat 0 agar ukurannya tetap bila resolusi berubah.

### ADR-009: Cyclops Sebagai Pedagang dan Penyelamat
Cyclops tidak menangkap pemain. Ia menatap (kosmetik) dan menyelamatkan (fitur suap dihapus di V2.4) pemain pada jatuh ke-4 dari tangga. Ini menggantikan ADR-006 untuk perilaku Cyclops.

### ADR-010: Pengaturan dan Data Terpisah
Pengaturan pemain (`tangga-akar-prefs`) dan skor harian (`tangga-akar-daily-v1`) disimpan di luar `SaveDataV2` agar impor/ekspor save tidak menimpanya dan kegagalan menyimpan tidak merusak progres.

---

## 7. Roadmap

- **Berikutnya (butuh perangkat dan pemain nyata)**:
  - Playtest di HP nyata: FPS, keterbacaan hero, kehalusan dither, ornamen, hit stop dan getar.
  - Playtest balance: amukan ×2,4, surut 85%, kekerasan batu dan harga palu, kelangkaan/harga tambang, tebing 0,6×, harga skill, hadiah achievement.
  - Verifikasi visual retak peti rapuh dan tanda di punggung hero pada layar nyata.
- **Setelah itu**:
  - Mitra sebagai penghuni Rumah yang berfungsi (kini hanya daftar), dan jenis mitra lain (tupai).
  - Kosmetik lentera (ditunda: pipeline 1-bit tidak menampilkan warna).
  - Penanda arah untuk jurang dan tanda bahaya (sistem lubang lama sudah tidak ada).
- **Ide**: leaderboard harian daring (butuh server; saat ini hanya lokal).

---

## 8. Batasan & Bug yang Diketahui

- **Belum diuji di perangkat nyata**: seluruh uji otomatis memakai renderer perangkat lunak yang lambat. FPS dan tampilan di GPU/HP belum terbukti.
- **Mekanik keseimbangan nonaktif** (`balanceK = 0`): achievement dan umpan balik "seimbang" yang bergantung padanya dihapus dari rencana; haptic "oleng" tidak akan pernah menyala.
- **Mode harian tidak identik langkah demi langkah**: acak mengikuti kejadian yang dipicu pemain.
- **Model lava** (`lava_model_v2.py`) kasar: tidak memodelkan perilaku pemain nyata; gunakan hanya untuk tren.
- **Mode Debug `#raw`**: mematikan shader post-process 1-bit untuk inspeksi.
- **`localStorage`**: progres tersimpan lokal per peramban; mode privat memunculkan peringatan "Progres tidak disimpan" dan menyediakan ekspor-impor.
- **HUD HP sempit (≤390 px)**: kotak langkah di tengah sedikit menimpa ujung kotak lentera/lava di kiri atas.

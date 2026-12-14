# GDD — Tangga Akar

Dokumen desain dan teknis hidup (*living GDD*) untuk **Tangga Akar** — game pendakian menara spiral 3D bergaya 1-bit pixel art dengan karakter rasterizer 2D kustom (`Hero2D`).

---

## 1. Konsep Inti & MDA

- **Core Loop (Satu Kalimat)**: Naik/turun tangga batu spiral → pungut peti (10 peti aman, 11–16 peti berisiko tapi lebih mahal) → jaga lentera tetap menyala dan hindari batu rapuh yang meninggalkan lubang → tiba di pos tiap 30 anak tangga → setor peti, lihat rekap poin yang dihitung naik, selesaikan kontrak opsional, dan beli upgrade.
- **MDA (Mechanics → Dynamics → Aesthetics)**:
  - *Mechanics*: Langkah diskret di tangga spiral (`0.42 m` per langkah), tas 10 peti (zona A) sampai 16 peti (zona B), peti 3 tier berat dengan sifat khusus `fragile` dan `vib`, minyak lentera yang menyusut dan terisi penuh di pos, **batu rapuh** yang roboh dan menjadi lubang, **tanda bahaya** di tepi lubang (menggantung lalu memanjat), batas **4 kali jatuh per run**, lumut licin, angin jendela (hanya zona B), dan pos setor + kontrak + upgrade tiap 30 anak tangga.
  - *Dynamics*: Keputusan inti adalah seberapa serakah memanggul peti. Sampai 10 peti pemain tenang tetapi untungnya kecil. Di atas 10 peti keseimbangan menyala, langkah melambat, minyak lebih cepat habis, tetapi pengali poin naik. Batu rapuh menjaga ancaman tetap ada walau pemain memanggul sedikit.
  - *Aesthetics*: Kesunyian dan teror menara tua 1-bit yang claustrophobic (lampu lentera bergerak + bayangan `PCFShadowMap`), ketegangan fisik kurir menara, kelegaan memanjat dari tepi lubang, dan kepuasan rekap poin yang dihitung naik di pos. Tangan Cyclops di jendela menjadi unsur suasana, bukan ancaman.

---

## 2. Kontrol

| Aksi | Keyboard | Sentuh / Layar |
|---|---|---|
| Naik / maju | `↑`, `W`, `Spasi`, `Enter` | Tombol `▲` |
| Turun / mundur | `↓`, `S` | Tombol `▼` (diabaikan saat tanda bahaya aktif) |
| Geser beban kiri | `←`, `A` | Tombol `◀` (tahan), hanya muncul di zona B |
| Geser beban kanan | `→`, `D` | Tombol `▶` (tahan), hanya muncul di zona B |
| Ambil / setor peti | `E`, `F` | Tombol `AMBIL` / `TARUH & REKAP` / menu peti |
| Buka upgrade di pos | `U` | Tombol `UPGRADE` |
| Jeda / lanjut | `Esc`, `P` | Tombol `II` / `▶` |
| Bisukan suara | `M` | Tombol `SFX` / `MUTE` + slider volume |
| Lewati hitung-naik rekap | - | Sentuh / klik area rekap |

Dukungan **multi-touch** aktif independen per tombol (`pointerId`), sehingga menahan `◀`/`▶` sambil mengetuk `▲` tidak saling membatalkan. Meter keseimbangan dan tombol `◀▶` disembunyikan selama tas berisi 10 peti atau kurang.

---

## 3. Balancing & Ekonomi

Angka di bagian ini berasal dari `src/game/constants.ts`. Angka zona A/B, pengurasan minyak, dan angin belum diuji main dan harus diukur saat playtest (target sisa minyak 30–50% di tiap pos).

- **Kapasitas & Zona**:
  - `BASE_LOAD = 10` dan `MAX_LOAD = 16`.
  - *Zona A (≤ 10 peti)*: keseimbangan mati (`balanceK = 0`), tanpa angin.
  - *Zona B (11–16 peti)*: `balanceK = (jumlah − 10) / 6 + 0.03 × (berat total − jumlah) + 0.06 × peti getar`, dibatasi 0–1. Keseimbangan aktif, angin jendela aktif.
  - *Perlambatan beban*: `min(0.4, 0.025 × min(n, 10) + 0.02 × max(0, n − 10))`, dikurangi 12% per level upgrade Tenaga.
  - *Pengali keserakahan* (aditif): `1 + 0.15 × (n − 10)`, maksimum ×1,9 pada 16 peti. Ditampilkan sebagai baris KESERAKAHAN di rekap.
- **Peti**:
  - Tier Kecil (`scale 0.75`, `weight 1`, `basePrice 1`) 50%; Sedang (`1.0`, `1.6`, `3`) 32%; Besar (`1.4`, `2.6`, `8`) 18%.
  - Sifat khusus: `fragile` (`RAPUH`, pecah bila jatuh, bonus **+35%**) dan `vib` (`GETAR`, menambah guncangan, bonus **+25%**), minimum `+1 ★`.
  - Kelangkaan bintang 1–5 (`42% / 28% / 17% / 9% / 4%`), pengali harga `[1, 1.4, 2, 3, 5]`.
- **Minyak Lentera (`oil`)**: Menyusut seiring waktu, lebih cepat saat melangkah (`OIL_DRAIN_MOVE 1.9`, `OIL_DRAIN_IDLE 1.1`), ditambah `OIL_DRAIN_PER_CRATE = 0.025` per peti sehingga tas penuh menguras minyak lebih cepat. Botol minyak memberi `+45%` dan muncul darurat saat minyak `< 32%`. Pada `0%`: langkah melambat, cahaya dan kabut menyempit, oleng `1.55×`, dan jendela tanda bahaya memendek dari `1,0` ke `0,7` detik.
- **Batu Rapuh & Lubang**:
  - Peluang batu rapuh per anak tangga: `0%` untuk 1–20, `4%` untuk 21–30, `7%` untuk 31–60, `11%` untuk 61–90, `15%` untuk 91+.
  - Tangga pos dan tetangganya tidak pernah rapuh, dan dua batu rapuh tidak pernah berurutan. Susunannya tetap selama satu run (seed per run) dan tidak hilang saat chunk dibangun ulang.
  - Batu getar `0,8` detik saat retak parah, lalu runtuh `0,5` detik setelah pemain pergi.
- **Tanda Bahaya, Menggantung & Jatuh**:
  - Di tepi lubang pemain punya `1,0` detik (`0,7` saat minyak `0%`) untuk menekan naik. Tombol turun diabaikan selama bahaya aktif (keputusan desain: tidak membatalkan bahaya).
  - Berhasil: menggantung dan memanjat selama `1,5` detik (kamera ikut naik). Gagal: jatuh ke lubang dengan turun minimal `2` anak tangga.
  - `runFalls` menghitung semua jatuh dalam satu run. Jatuh ke-**4** (`RUN_FALL_LIMIT`) mengakhiri run. `legFalls` menghitung jatuh per ruas antar pos dan hanya dipakai kontrak (mis. "tanpa jatuh").
- **Lumut & Angin**: Lumut licin memberi dorongan geser di semua zona. Angin jendela hanya bertiup di zona B dan makin kuat di ketinggian lanjut (`getAltitudeTier` tiap 30 tangga).
- **Cyclops (kosmetik)**: Tangan Cyclops menjulur satu animasi `reach` (`4,4` detik) lewat jendela dengan jeda acak, tanpa efek gameplay. Tidak ada peringatan, tatapan yang berefek, atau Game Over dari Cyclops. Pencapaian `gaze_cyclops_20` menghitung berapa kali pemain ditatap dan tetap melangkah.
- **Koleksi Artefak & Rekor (`SaveDataV2`)**:
  - Katalog 25 artefak dengan lencana sifat `RAPUH` / `GETAR`.
  - 8 pencapaian: tonggak ketinggian (30/90/150), `Tetap Melangkah` (ditatap Cyclops 20×), `Pemburu Minyak` (5 botol), `Bertahan dalam Gelap` (tiba di pos saat minyak 0%), `Punggung Baja` (setor 16 peti sekaligus), dan `Kurir Terpercaya` (3 kontrak).
- **Sink & Source Poin (`★`)**:
  - *Source*: Menyetor peti di pos tiap 30 anak tangga (`basePrice × pengali bintang × kualitas × bonus spesial`), dikali pengali keserakahan. Peti yang pernah jatuh turun nilainya (`× 0.7`, minimum `0.3`).
  - *Kontrak opsional*: satu kontrak per pos menuju pos berikutnya, bonus `+★` bila tuntas.
  - *Rekap pos*: baris tampil satu per satu tiap `120 ms` (`playWoodTap` per baris, maksimal 8 kali), lalu Total menghitung naik dari 0 dalam `800 ms`. Tombol LANJUT aktif setelah animasi selesai, atau sentuh area rekap untuk melewati. Dengan `prefers-reduced-motion` rekap langsung tampil penuh. Perhitungan poin di `simulation.ts` tidak diubah.
  - *Sink*: 3 upgrade hingga level 5 (`biaya = 10 × (level + 1)`): **Keseimbangan** (beban lebih stabil, lumut dan angin lebih jinak), **Tenaga** (beban terasa ringan, langkah lebih cepat), **Refleks** (geser beban lebih kuat dan cepat).

---

## 4. Changelog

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

## 5. Bagian Terdampak (v1.4.0)

- **Sistem**:
  - `src/game/simulation.ts` - zona A/B, batu rapuh dan lubang, tanda bahaya, menggantung dan memanjat, `runFalls` / `legFalls`, pengurasan minyak per peti, angin zona B.
  - `src/game/hero2d.ts` - pose menggantung dan memanjat.
  - `src/game/environment.ts` & `src/game/cyclopsArm.ts` - tangan Cyclops satu animasi `reach` kosmetik.
  - `src/game/world.ts` - render batu rapuh dari status per run (`bindRun`).
  - `src/game/engine.ts` - `PCFShadowMap`, kamera tanpa `portraitBias`.
- **Data**: `src/game/constants.ts` (konstanta zona, `fragileProb`, `DANGER_WINDOW`, `RUN_FALL_LIMIT`, pencapaian baru), `src/game/types.ts`.
- **UI**: `src/App.tsx` & `src/index.css` - meter keseimbangan dan `◀▶` hanya di zona B, ikon tanda bahaya, rekap hitung-naik (`useCountUp`, `RecapPoints`).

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

## 7. Roadmap

- **Berikutnya**:
  - Playtest nyata: pose menggantung, posisi ikon bahaya (`top: 24%`), kehalusan kamera saat memanjat, dan frekuensi lubang per zona.
  - Ukur pengurasan minyak (target sisa `30–50%` di tiap pos) dan kekuatan angin di zona B.
  - Tinjau durasi tangan Cyclops (`4,4` dtk, jarak `11`, jeda `8–24` dtk) secara visual.
  - Rapikan sisa CSS lama (`.escape-pin`, `#hazardBanner.safe`) dan fungsi `playCyclopsWarn` di `audio.ts` yang tidak terpakai.
- **Setelah Itu**:
  - Toggle audio ambient menara dan penanda arah suara halus.
  - Variasi rintangan di ketinggian sangat lanjut (mis. akar menjuntai).
- **Ide**:
  - Mode tantangan harian dengan seed menara deterministik yang sama.

---

## 8. Batasan & Bug yang Diketahui

- **Build dan tipe lolos, runtime belum diuji**: `tsc --noEmit` dan `vite build` lolos pada v1.4.0, tetapi WebGL, audio, gestur sentuh, dan seluruh mekanik baru belum dimainkan langsung.
- **Angka belum diuji main**: pengurasan minyak, angin, dan peluang lubang adalah angka rencana (bagian 10 dokumen keputusan), bukan hasil ukur.
- **Penyimpangan kecil dari rencana bagian 9**: dorongan saat mengambil peti (`0,06 + 0,14k`) dan melangkah ke peti (`0,06 + 0,12k`), serta dorongan geser pada lumut zona A, perlu ditinjau ulang terhadap rencana.
- **Mode Debug `#raw`**: Hash URL `#raw` mematikan shader post-process Bayer 8×8 untuk inspeksi pencahayaan 3D.
- **Keterbatasan `localStorage`**: Progres (`tangga-akar-save-v2`) tersimpan lokal per browser; mode privat ketat dapat mengembalikan nilai default saat tab ditutup.

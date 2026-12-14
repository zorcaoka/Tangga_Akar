# GDD — Tangga Akar

Dokumen desain dan teknis hidup (*living GDD*) untuk **Tangga Akar** — game pendakian menara spiral 3D bergaya 1-bit pixel art dengan karakter rasterizer 2D kustom (`Hero2D`).

---

## 1. Konsep Inti & MDA

- **Core Loop (Satu Kalimat)**: Naik/turun tangga batu spiral → pungut peti berbintang & peti spesial (maks. 10) → jaga keseimbangan sambil menghadapi hembusan angin jendela, anak tangga retak/berlumut, dan tatapan/sambaran tangan Cyclops → jaga minyak lentera tetap menyala hingga tiba di pos tiap 30 tangga → setor peti, selesaikan kontrak opsional, dan beli upgrade.
- **MDA (Mechanics → Dynamics → Aesthetics)**:
  - *Mechanics*: Langkah diskret berantre di tangga spiral (`0.42 m` per langkah), kapasitas tas 10 peti (3 tier berat + sifat khusus `fragile` dan `vib`), minyak lentera yang menyusut seiring waktu dan terisi ulang penuh di pos, jendela menara dengan hembusan angin samping serta pengintaian Cyclops (`idle` → `gaze` → `telegraph` → `snap` Game Over), rintangan tangga pasca tangga 30 (`crack` runtuh setelah jeda singkat, `moss` licin menggeser keseimbangan), 4 fase jatuh yang memecahkan peti `fragile` dan menurunkan kualitas peti normal, pos setor + kontrak opsional + upgrade tiap 30 tangga.
  - *Dynamics*: Ketegangan antara keserakahan membawa peti berat/bergetar/rapuh atau mengejar bonus kontrak vs keharusan bergerak cepat sebelum minyak lentera redup, membaca sinyal jendela sebelum Cyclops menyambar, serta memilih langkah aman di anak tangga retak/berlumut.
  - *Aesthetics*: Kesunyian dan teror menara tua 1-bit yang claustrophobic (lampu lentera bergerak + bayangan tajam `PCFSoftShadowMap`), ketegangan fisik kurir menara (*weight & balance*), serta kepuasan selamat tiba di pos dengan rekap poin dan kontrak terpenuhi.

---

## 2. Kontrol

| Aksi | Keyboard | Sentuh / Layar |
|---|---|---|
| Naik / maju | `↑`, `W`, `Spasi`, `Enter` | Tombol `▲` |
| Turun / mundur | `↓`, `S` | Tombol `▼` |
| Geser beban kiri | `←`, `A` | Tombol `◀` (tahan) |
| Geser beban kanan | `→`, `D` | Tombol `▶` (tahan) |
| Ambil / setor peti | `E`, `F` | Tombol `AMBIL` / `TARUH & REKAP` / menu peti |
| Buka upgrade di pos | `U` | Tombol `UPGRADE` |
| Jeda / lanjut | `Esc`, `P` | Tombol `II` / `▶` |
| Bisukan suara | `M` | Tombol `SFX` / `MUTE` + slider volume |

Dukungan **multi-touch** aktif secara independen per tombol menggunakan `pointerId`, sehingga menahan `◀`/`▶` sambil mengetuk `▲`/`▼` tidak saling membatalkan.

---

## 3. Balancing & Ekonomi

- **Peti & Kapasitas**: Maksimal 10 peti di punggung.
  - Tier Kecil (`scale 0.75`, `weight 1`, `basePrice 1`) — peluang 50%.
  - Tier Sedang (`scale 1.0`, `weight 1.6`, `basePrice 3`) — peluang 32%.
  - Tier Besar (`scale 1.4`, `weight 2.6`, `basePrice 8`) — peluang 18%.
  - Sifat Khusus (pasca tangga 18): `fragile` (`RAPUH`, hancur berkeping jika terjatuh, bonus **+35%** nilai poin, min. `+1 ★`) dan `vib` (`GETAR`, menambah guncangan keseimbangan, bonus **+25%** nilai poin, min. `+1 ★`).
- **Kelangkaan**: Bintang 1–5 (`42% / 28% / 17% / 9% / 4%`) dengan pengali harga `[1, 1.4, 2, 3, 5]`.
- **Bahaya Lingkungan, Minyak & Eskalasi Ketinggian (`getAltitudeTier` tiap 30 tangga)**:
  - **Minyak Lentera (`oil`)**: Berkurang seiring waktu (dipercepat saat melangkah, diterpa angin, & di ketinggian lanjut) dan terisi penuh di pos; tersedia **botol minyak lentera (+45%)** di anak tangga dan spawn darurat saat minyak `< 32%`. Bila minyak mencapai **0%**, langkah melambat (`+0.18`), cahaya & kabut menyempit drastis, dan **kegelapan memicu oleng lebih berat** (`1.55×` instabilitas + goyangan sinusoidal gelap) hingga mencapai pos atau memungut botol minyak.
  - **Rintangan Tangga (`idx > 30`)**: Peluang anak tangga retak (`crack`) dan berlumut (`moss`) meningkat bertahap per tier ketinggian (`31–60`, `61–90`, `91+`). Anak tangga retak memberi getaran bertahap sesuai berat beban (`> 4.5` sedang, `> 6.8` berat), runtuh setelah batas `1.35 dtk`, lalu **pulih kembali dalam `6.0 dtk`** setelah ditinggalkan.
  - **Hembusan Angin Jendela (`wind`)**: Frekuensi dan kekuatan bertambah di ketinggian lanjut; mulai tier `>= 2` (`idx >= 60`), angin dapat bertiup bersamaan dengan pengawasan Cyclops.
  - **Cyclops Jendela**: Jeda kemunculan/gaze dan durasi jeda antar-serangan memendek di tier ketinggian lanjut, namun **peringatan 2,0 detik (`warning`)** tetap dipertahankan agar pemain selalu punya peluang adil bersembunyi di balik pohon.
- **Koleksi Artefak & Rekor (`SaveDataV2`)**:
  - **Katalog 25 Artefak**: Mencatat total kiriman per nama artefak beserta lencana sifat `RAPUH` / `GETAR`.
  - **8 Rekor Pencapaian**: Melacak tonggak ketinggian (30/90/150), menghindar dari Cyclops (5×), memungut botol minyak (5×), tiba di pos dalam gelap (`oil == 0`), setor 10 peti sekaligus, dan menyelesaikan 3 kontrak pos.
- **Sink & Source Poin (`★`)**:
  - *Source*: Menyetor peti di pos setiap kelipatan 30 anak tangga (`basePrice × pengali bintang × kualitas × bonus spesial`). Peti yang pernah jatuh saat tergelincir mengalami penurunan kualitas (`× 0.7`, minimum `0.3`).
  - *Kontrak Opsional Pos*: Di setiap pos ditawarkan 1 kontrak menuju pos berikutnya (mis. setor minimal N peti, tanpa terjatuh, atau selamatkan peti spesial/berbintang tinggi) dengan bonus `+★` bila tuntas saat tiba.
  - *Sink*: 3 jalur upgrade hingga level 5 (`biaya = 10 × (level + 1)`): **Keseimbangan** (menstabilkan beban), **Tenaga** (mengurangi perlambatan langkah), dan **Refleks** (memperkuat dorongan koreksi kiri/kanan).

---

## 4. Changelog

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
  - Menambahkan rintangan tangga pasca anak tangga 30 (`crack` retak & `moss` berlumut), hembusan angin jendela (`WindField` + efek audio angin), ular liar yang melata (`SnakeFlock`), serta penyempurnaan sayap bergerigi kelelawar (`BatFlock`).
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

## 5. Bagian Terdampak (v1.3.0)

- **Sistem**:
  - `src/game/hero2d.ts` — pre-alokasi buffer snapshot alfa di lingkup modul & skip rasterisasi saat frame jeda atau diam bergantian.
  - `src/game/engine.ts` — update shadow map adaptif (`autoUpdate = false`), proyeksi pin pickup minyak lentera, serta pencatatan statistik hindaran Cyclops.
  - `src/game/simulation.ts` — logika pickup minyak lentera (+45% + spawn darurat `< 32%`), bahaya oleng minyak 0%, stres & pemulihan tangga retak (`6.0` dtk), eskalasi bahaya per tier ketinggian, pencatatan katalog 25 artefak & pembukaan 8 rekor pencapaian, serta metrik jarak POS berikutnya.
  - `src/game/crates.ts` — objek 3D pickup minyak lentera per chunk beserta animasi mengambang & pembersihan memori.
  - `src/game/environment.ts` — penyesuaian ritme kemunculan/gaze/grab Cyclops mengikuti `getAltitudeTier`.
  - `src/game/audio.ts` — efek suara `playOilPickup()` dan `playAchievement()`.
- **Data**:
  - `src/game/constants.ts`, `src/game/types.ts`, `src/game/storage.ts` — konstanta balancing v1.3, tabel 25 artefak & 8 pencapaian, perbaikan `cratePrice()` spesial, serta skema & migrasi `SaveDataV2` (`tangga-akar-save-v2`).
- **UI**:
  - `src/App.tsx` & `src/index.css` — caching dimensi `.tip` & `#acts` anti layout-thrash, prioritas pin peringatan Cyclops, sub-indikator jarak POS di `#flag`, label khusus minyak & bonus spesial di rekap, tata letak HUD mobile ringkas (`<= 15%`), dan modal **Koleksi & Rekor**.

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

---

## 7. Roadmap

- **Berikutnya**:
  - Pengujian langsung di perangkat nyata (desktop WebGL + mobile iOS Safari / Android Chrome) untuk memverifikasi tata letak HUD mobile `<= 15%`, kontras botol minyak lentera di shader 1-bit, serta rasa keseimbangan minyak `0%` dan eskalasi tier ketinggian `>= 60`.
  - Penyelarasan lanjutan durasi `6.0` detik pemulihan tangga retak dan frekuensi spawn botol minyak berdasarkan hasil uji main nyata.
- **Setelah Itu**:
  - Toggle opsional audio ambient menara dan penanda arah suara halus untuk membedakan ancaman kiri/kanan.
  - Variasi rintangan baru di ketinggian sangat lanjut (mis. akar menjuntai yang menghalangi jalur atas).
- **Ide**:
  - Mode tantangan harian dengan seed menara deterministik yang sama untuk membandingkan rekor jarak, koleksi artefak, & kontrak selesai.

---

## 8. Batasan & Bug yang Diketahui

- **Uji Main WebGL, Audio & Sentuh Perangkat Fisik Belum Dijalankan**: Perubahan v1.3.0 diverifikasi lewat penelusuran kode, `compile_applet`, dan `lint_applet`; eksekusi runtime WebGL, audio `AudioContext`, serta gestur multi-touch/scroll modal di perangkat mobile fisik belum dijalankan langsung di sesi ini.
- **Mode Debug `#raw`**: Hash URL `#raw` masih dipertahankan di `GameEngine` untuk menonaktifkan shader post-process Bayer 8×8 bila diperlukan saat inspeksi pencahayaan 3D.
- **Keterbatasan `localStorage`**: Progres (`tangga-akar-save-v2`) disimpan lokal per browser/perangkat (mode privat ketat dapat membuat penyimpanan kembali ke nilai default saat tab ditutup).

# Tangga Akar

Game 3D browser bergaya 1-bit: seorang kurir menaiki tangga batu spiral yang melilit pohon raksasa, memanggul peti, menjaga lentera tetap menyala, dan terus naik menjauhi **lava yang naik dari dasar menara**. Dibangun dengan Vite, React, TypeScript, dan three.js r187 di Google AI Studio.

Desain lengkap, angka balancing, changelog, dan keputusan arsitektur ada di [GDD.md](./GDD.md). Versi saat ini: **V2.3**.

## Menjalankan secara lokal

Prasyarat: Node.js 22 atau lebih baru.

```
npm install --legacy-peer-deps
npm run dev      # http://localhost:3000, tanpa API key
npm run lint     # tsc --noEmit
npm run build    # hasil di dist/, memakai base './'
```

## Cara bermain singkat

- Naik dengan `↑`/`W`/`Spasi`/`Enter`, turun dengan `↓`/`S`. Ambil peti atau botol minyak, setor di pos, dorong balok, atau bebaskan kunang-kunang dengan `E`/`F`. `I` membuka inventory, `1`–`3` memakai item, `G` menyuap Cyclops, `Esc`/`P` jeda, `M` bisukan suara.
- Lava naik terus. Terbakar membuatmu terpental mundur; terbakar ke-4 kali berarti game over. Sesekali lava mengamuk lalu surut.
- Di pos (tiap 50 anak tangga): jual peti, belanja, pilih satu dari dua kontrak opsional, atau pakai Portal Pulang ke Rumah untuk craft dan pohon skill.
- Mode **HARIAN** di layar judul memakai seed tanggal UTC. Pengaturan (kurangi gerakan, ukuran teks, getaran, musik) ada di layar judul dan menu jeda.

## Catatan

- Progres tersimpan di `localStorage` (`tangga-akar-save-v2`); ekspor dan impor ada di Koleksi › DATA. Bila penyimpanan diblokir (mode privat), layar judul memberi peringatan.
- Panel Dev: tambahkan `?dev` pada URL. Menampilkan versi, nomor commit, dan tombol uji adegan.
- Hash URL `#raw` mematikan shader post-process 1-bit untuk inspeksi. `?dynres` mengaktifkan resolusi dinamis (eksperimental).
- Aplikasi tidak memakai API Gemini; tidak ada variabel lingkungan yang wajib.

Aplikasi di AI Studio: https://ai.studio/apps/afff529d-091a-4b0a-9f25-a513b6c75573

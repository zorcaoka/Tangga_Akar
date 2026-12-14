# Tangga Akar

Game 3D browser bergaya 1-bit: seorang kurir menara menaiki tangga batu spiral yang melilit pohon raksasa sambil memanggul peti, menjaga keseimbangan, dan menjaga lentera tetap menyala. Dibangun dengan Vite, React, TypeScript, dan three.js r187 di Google AI Studio.

Desain lengkap, angka balancing, changelog, dan keputusan arsitektur ada di [GDD.md](./GDD.md).

## Menjalankan secara lokal

Prasyarat: Node.js 22 atau lebih baru.

```
npm install --legacy-peer-deps
npm run dev      # http://localhost:3000, tanpa API key
npm run lint     # tsc --noEmit
npm run build    # hasil di dist/, memakai base './'
```

## Cara bermain singkat

- Naik dengan `↑`/`W`/`Spasi`/`Enter`, turun dengan `↓`/`S`. Ambil atau setor peti dengan `E`/`F`.
- Sampai 10 peti (zona A), keseimbangan mati dan tas aman. Peti ke-11 sampai ke-16 (zona B) mengaktifkan keseimbangan `←`/`→` (`A`/`D`) dan angin jendela, tetapi poin setor naik (pengali keserakahan sampai ×1,9).
- Batu rapuh runtuh setelah dilewati dan meninggalkan lubang. Bila muncul tanda bahaya di tepi lubang, tekan naik dalam 1 detik untuk menggantung lalu memanjat. Jatuh ke-4 dalam satu pendakian mengakhiri run.
- Tangan Cyclops di jendela hanya hiasan. Ia tidak menangkap pemain.
- Di pos (tiap 30 anak tangga): rekap poin dihitung naik (sentuh untuk melewati, LANJUT aktif setelah selesai), ambil kontrak opsional, dan beli upgrade.

Kontrol lengkap ada di bagian 2 GDD.

## Catatan

- Progres tersimpan di `localStorage` (`tangga-akar-save-v2`).
- Hash URL `#raw` mematikan shader post-process 1-bit untuk inspeksi.
- Aplikasi tidak memakai API Gemini; tidak ada variabel lingkungan yang wajib.

Aplikasi di AI Studio: https://ai.studio/apps/afff529d-091a-4b0a-9f25-a513b6c75573

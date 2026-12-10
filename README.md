# Rifqi Motion Studio — Local Edition

Studio motion lokal dengan **render video sungguhan**: kode HTML/JS ditangkap frame per frame memakai Chrome headless, lalu dikodekan oleh FFmpeg menjadi file MP4 (H.264) atau MOV (ProRes) yang benar-benar tersimpan di folder `renders/` dan bisa diunduh langsung dari browser.

## Menjalankan

```powershell
cd "D:\Rifqi Irfansyah\PUBLISHED\WEB HTML VIDEO"
npm install
npm start
```

Lalu buka **http://localhost:4173**.

Yang dibutuhkan:
- Node.js 18+
- Google Chrome atau Microsoft Edge terpasang (default terdeteksi otomatis). Bisa diganti lewat environment variable `CHROME_PATH`.
- FFmpeg: sudah ada di `node_modules/ffmpeg-static/ffmpeg.exe`. Jika binary belum terunduh setelah `npm install`, jalankan `npm approve-scripts ffmpeg-static` lalu `npm rebuild ffmpeg-static`.

## Cara pakai

1. Tulis/tempel kode HTML lengkap di panel **HTML / JS**, atau unggah file `.html`. Bisa beberapa kode sekaligus — tiap kode jadi satu video.
2. Kode **boleh** mendefinisikan:

   ```js
   window.renderFrame = function (timeMs, audioData) {
     // gambar satu frame lengkap untuk waktu timeMs (milidetik)
   };
   ```

   Baik ada `renderFrame` maupun tidak, renderer memakai clock deterministik yang sama dengan Live Preview: `requestAnimationFrame`, `setTimeout`/`setInterval`, CSS animation, `performance.now()`, dan `Date.now()` mengikuti timeline export, bukan waktu screenshot. Jadi animasi tidak bercepat saat render 4K/60fps. `audioData` berupa array sample audio (−1 sampai 1), atau kosong bila tidak ada audio; sample juga tersedia sebagai `window.__audioData`. Contoh `renderFrame` ada di `template.html`.
3. Atur Aspect Ratio, Resolution, FPS, Duration, tipe file (MP4/MOV), dan opsi background transparan di panel **Export**.
   Renderer otomatis memakai ukuran layout Live Preview sebagai *design space*, lalu menangkap frame dengan `deviceScaleFactor` sesuai resolusi export. Jadi elemen berukuran tetap (px) tidak mengecil saat export 4K — proporsinya sama seperti di preview.
4. Klik **Render**. Progres ditampilkan langsung; setelah selesai, klik **Unduh video** atau **Metadata JSON**.

Kode dan pengaturan bisa disimpan ke browser lewat tombol **Simpan Code** / **Simpan pengaturan** (localStorage).

## Format output

| Format | Opaque                      | Transparent                 |
| ---    | ---                         | ---                         |
| MP4    | H.264 / yuv420p + AAC       | tidak didukung (memakai MOV)|
| MOV    | ProRes 422 HQ 10-bit + PCM  | ProRes 4444 + alpha         |

Render berjalan antrean satu job per sesi. File hasil berada di `renders/<job-id>/` dan endpoint unduhnya adalah `/api/download/<job-id>/<index>?kind=video` (atau `kind=metadata`).

## Catatan performa

4K 60 fps membutuhkan CPU dan ruang disk besar. Untuk percobaan cepat, pakai 1080p 30 fps dan durasi pendek. Estimasi frame: `duration × fps`; tiap frame diambil sebagai screenshot Chrome lalu langsung dialirkan ke FFmpeg (tidak disimpan sebagai gambar sementara).

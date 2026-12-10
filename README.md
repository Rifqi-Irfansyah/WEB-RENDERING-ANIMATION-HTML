# Rifqi Motion Studio

Studio motion untuk mengubah kode HTML/JS menjadi video. Ada dua mesin render:

- **Browser (default)** — render berjalan di komputer user memakai WebCodecs + Canvas. Server hanya mengirim file statis, jadi tidak berat. Output MP4 (H.264) dengan audio AAC bila browser mendukung.
- **Server lokal** — Chrome headless menangkap frame lalu FFmpeg mengodekannya. Dipakai untuk MOV/ProRes, background transparan, atau NVENC. Hanya tersedia saat `npm start` berjalan.

## Menjalankan

```powershell
cd "D:\WEB HTML VIDEO"
npm install
npm start
```

Lalu buka **http://localhost:4173**.

Yang dibutuhkan:
- Node.js 18+
- Google Chrome atau Microsoft Edge terpasang (untuk mode server). Bisa diganti lewat environment variable `CHROME_PATH`.
- FFmpeg: sudah ada di `node_modules/ffmpeg-static/ffmpeg.exe`. Jika binary belum terunduh setelah `npm install`, jalankan `npm approve-scripts ffmpeg-static` lalu `npm rebuild ffmpeg-static`.

## Deploy ke Vercel

Deployment di Vercel bersifat **statis**: `server.js` tidak dijalankan di sana (tidak ada Chrome/FFmpeg dan filesystem read-only). Karena itu:

- `server.js` dikecualikan lewat `.vercelignore`.
- `vercel.json` memakai `"framework": null` (preset "Other") dan melewati install command.
- Semua render di deployment berjalan di browser user.

Kalau project Vercel lama masih menampilkan 500, pastikan Framework Preset di dashboard diset **Other** (atau biarkan `vercel.json` yang menentukan), lalu redeploy.

## Cara pakai

1. Tulis/tempel kode HTML lengkap di panel **HTML / JS**, atau unggah file `.html`. Bisa beberapa kode sekaligus — tiap kode jadi satu video.
2. Kode **boleh** mendefinisikan:

   ```js
   window.renderFrame = function (timeMs, audioData) {
     // gambar satu frame lengkap untuk waktu timeMs (milidetik)
   };
   ```

   Baik ada `renderFrame` maupun tidak, renderer memakai clock deterministik yang sama dengan Live Preview: `requestAnimationFrame`, `setTimeout`/`setInterval`, CSS animation, `performance.now()`, dan `Date.now()` mengikuti timeline export, bukan waktu screenshot. Jadi animasi tidak bercepat saat render 4K/60fps. `audioData` berupa array sample audio (−1 sampai 1), atau kosong bila tidak ada audio; sample juga tersedia sebagai `window.__audioData`.
3. Pilih **Render di**: Browser (default) atau Server lokal.
4. Atur Aspect Ratio, Resolution, FPS, Duration, tipe file (MP4/MOV), dan opsi background transparan di panel **Export**.
   Renderer server otomatis memakai ukuran layout Live Preview sebagai *design space*, lalu menangkap frame dengan `deviceScaleFactor` sesuai resolusi export. Mode browser melakukan hal yang sama dengan mengatur `devicePixelRatio` di iframe render.
5. Klik **Render**. Progres ditampilkan langsung; setelah selesai, klik **Unduh video** atau **Metadata JSON**.

Kode dan pengaturan bisa disimpan ke browser lewat tombol **Simpan Code** / **Simpan pengaturan** (localStorage).

## Format output

| Mode    | Format | Catatan |
| ------- | ------ | ------- |
| Browser | MP4    | H.264 via WebCodecs + AAC (jika didukung). Tidak ada alpha. |
| Server  | MP4    | H.264 / yuv420p + AAC (CPU `libx264` atau NVENC). |
| Server  | MOV    | ProRes 422 HQ 10-bit + PCM. Transparan: ProRes 4444 + alpha. |

Mode browser menangkap canvas secara langsung (cepat, pixel-perfect). Kalau halaman memakai DOM/SVG/CSS tanpa canvas penuh, renderer memakai rasterisasi DOM (modern-screenshot) yang lebih lambat tetapi menangkap seluruh halaman.

## Catatan performa

- Mode browser memakai CPU/GPU komputer user. 4K 60 fps durasi panjang butuh memori besar karena file ditahan di memori sebelum diunduh.
- Render DOM/SVG jauh lebih lambat daripada canvas; mulai dari resolusi/durasi kecil.
- Mode server: 4K 60 fps membutuhkan CPU dan ruang disk besar. Estimasi frame: `duration × fps`; tiap frame diambil sebagai screenshot Chrome lalu langsung dialirkan ke FFmpeg (tidak disimpan sebagai gambar sementara).

## Library pihak ketiga

- `vendor/mp4-muxer.js` — mp4-muxer (MIT)
- `vendor/modern-screenshot.js` — modern-screenshot (MIT)

Lisensi ada di folder `vendor/`.

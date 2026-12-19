'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const puppeteer = require('puppeteer-core');
const ffmpegPath = require('ffmpeg-static');

const ROOT = __dirname;
const VIRTUAL_CLOCK_SCRIPT = fs.readFileSync(path.join(ROOT, 'virtual-clock.js'), 'utf8');
const RENDERS_DIR = path.join(ROOT, 'renders');
const AUDIO_DIR = path.join(RENDERS_DIR, 'audio');
const PORT = Number(process.env.PORT || 4173);

fs.mkdirSync(AUDIO_DIR, { recursive: true });

function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a;
}

/* Render CSS layout at the Live Preview's scale, then capture at device pixels. */
function resolveDesign(body, width, height) {
    const requested = Math.max(240, Math.min(3840, Math.round(Number(body.designWidth) || 640)));
    const common = gcd(width, height);
    const desired = width / requested;
    let scale = 1;
    for (let candidate = 1; candidate <= Math.min(24, common); candidate++) {
        if (common % candidate !== 0) continue;
        const current = Math.abs(Math.log(scale / desired));
        const next = Math.abs(Math.log(candidate / desired));
        if (next < current) scale = candidate;
    }
    return { width: width / scale, height: height / scale, scale };
}


function findChrome() {
    const candidates = [
        process.env.CHROME_PATH,
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    ].filter(Boolean);
    return candidates.find(candidate => {
        try { return fs.statSync(candidate).isFile(); } catch { return false; }
    }) || null;
}

const CHROME_PATH = findChrome();
// Set CHROME_SOFTWARE_RENDER=1 to force the old CPU-only Chrome rendering path.
const SOFTWARE_RENDER = process.env.CHROME_SOFTWARE_RENDER === '1';
if (!CHROME_PATH) {
    console.error('[setup] Chrome/Edge tidak ditemukan. Set CHROME_PATH ke file chrome.exe.');
    process.exit(1);
}

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

const jobs = new Map();
const queue = [];
let activeJob = null;

function sendJson(res, status, data) {
    const body = Buffer.from(JSON.stringify(data));
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store'
    });
    res.end(body);
}

function readBody(req, limit = 32 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > limit) {
                reject(new Error('Payload terlalu besar (maksimal 32 MB).'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

function jobView(job) {
    return {
        id: job.id,
        state: job.state,
        phase: job.phase,
        detail: job.detail,
        progress: Math.round(job.progress * 10) / 10,
        format: job.settings.format,
        error: job.error || null,
        results: job.results.map(item => ({
            index: item.index,
            name: item.name,
            downloadName: item.downloadName || item.name,
            state: item.state,
            error: item.error || null,
            url: item.file ? `/api/download/${job.id}/${item.index}?kind=video` : null,
            metadataUrl: item.metadataFile ? `/api/download/${job.id}/${item.index}?kind=metadata` : null,
            bytes: item.bytes || 0
        }))
    };
}

function makeMetadata(job, item) {
    return {
        app: 'Rifqi Motion Studio (Local)',
        title: item.name,
        createdAt: new Date().toISOString(),
        settings: job.settings,
        code: item.code
    };
}

function decodeAudioToSamples(audioPath) {
    return new Promise((resolve, reject) => {
        const ffmpeg = spawn(ffmpegPath, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', audioPath,
            '-f', 's16le', '-ac', '1', '-ar', '22050', 'pipe:1'
        ], { stdio: ['ignore', 'pipe', 'pipe'] });
        const chunks = [];
        let stderr = '';
        ffmpeg.stdout.on('data', chunk => chunks.push(chunk));
        ffmpeg.stderr.on('data', chunk => { stderr += chunk.toString(); });
        ffmpeg.on('error', reject);
        ffmpeg.on('close', code => {
            if (code !== 0) return reject(new Error(`Gagal membaca audio: ${stderr.trim()}`));
            const raw = Buffer.concat(chunks);
            const samples = new Float32Array(Math.floor(raw.length / 2));
            for (let i = 0; i < samples.length; i++) samples[i] = raw.readInt16LE(i * 2) / 32768;
            resolve({ samples, sampleRate: 22050 });
        });
    });
}

function audioChunk(audio, timeMs) {
    if (!audio || !audio.samples.length) return [];
    const start = Math.floor((timeMs / 1000) * audio.sampleRate);
    const count = 512;
    const result = new Array(count);
    for (let i = 0; i < count; i++) {
        result[i] = audio.samples[(start + i) % audio.samples.length] || 0;
    }
    return result;
}

function spawnFFmpeg(args) {
    const ffmpeg = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    ffmpeg.stderr.on('data', chunk => { stderr += chunk.toString(); });
    return { ffmpeg, getStderr: () => stderr };
}

function ffmpegArgs(job, outputFile, audioPath) {
    const { width, height, fps, duration, format, transparent, encoder } = job.settings;
    const inputCodec = transparent ? 'png' : 'mjpeg';
    const args = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', inputCodec, '-i', 'pipe:0'
    ];
    if (audioPath) args.push('-i', audioPath);

    args.push('-map', '0:v:0');
    if (audioPath) args.push('-map', '1:a:0');

    if (format === 'mov') {
        if (encoder === 'nvenc' && !transparent) {
            // MOV container with GPU-encoded H.264 (no alpha support via NVENC/H.264).
            args.push(
                '-c:v', 'h264_nvenc',
                '-preset', 'p5',
                '-tune', 'hq',
                '-rc', 'vbr',
                '-cq', '18',
                '-b:v', '0',
                '-pix_fmt', 'yuv420p',
                '-profile:v', 'high',
                '-movflags', '+faststart',
                '-r', String(fps)
            );
            if (audioPath) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
        } else {
            args.push('-c:v', 'prores_ks');
            if (transparent) args.push('-profile:v', '4444', '-pix_fmt', 'yuva444p10le');
            else args.push('-profile:v', '3', '-pix_fmt', 'yuv422p10le');
            args.push('-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709');
            if (audioPath) args.push('-c:a', 'pcm_s16le', '-ar', '48000');
        }
    } else {
        if (encoder === 'nvenc') {
            args.push(
                '-c:v', 'h264_nvenc',
                '-preset', 'p5',
                '-tune', 'hq',
                '-rc', 'vbr',
                '-cq', '18',
                '-b:v', '0',
                '-pix_fmt', 'yuv420p',
                '-profile:v', 'high',
                '-movflags', '+faststart',
                '-r', String(fps)
            );
        } else {
            args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p');
            args.push('-profile:v', 'high', '-level', '4.2', '-movflags', '+faststart', '-r', String(fps));
        }
        if (audioPath) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    }
    args.push('-t', String(duration), outputFile);
    return args;
}

async function renderItem(job, item, browser, audio) {
    const { width, height, fps, duration, format, transparent } = job.settings;
    const designWidth = job.settings.designWidth || width;
    const designHeight = job.settings.designHeight || height;
    const designScale = job.settings.designScale || 1;
    const outputDir = path.join(RENDERS_DIR, job.id);
    fs.mkdirSync(outputDir, { recursive: true });
    const extension = format === 'mov' ? 'mov' : 'mp4';
    const outputFile = path.join(outputDir, `${item.index}.${extension}`);
    const metadataFile = path.join(outputDir, `${item.index}.json`);

    item.state = 'rendering';
    job.phase = `Merender ${item.name}`;
    job.detail = `Menyiapkan frame ${width}×${height} @ ${fps} fps`;

    const page = await browser.newPage();
    await page.setViewport({
        width: designWidth,
        height: designHeight,
        deviceScaleFactor: designScale,
        hasTouch: false,
        isMobile: false
    });

    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(String(error.message || error)));

    const harnessHead = `<style>html,body{margin:0!important;width:100%!important;height:100%!important;overflow:hidden!important}canvas{display:block}</style><script>${VIRTUAL_CLOCK_SCRIPT}</script><script>window.isAppRendering = true;</script>`;
    const html = `${harnessHead}\n${item.code}`;

    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate(() => {
        window.__fitCanvases = () => {
            for (const canvas of document.querySelectorAll('canvas')) {
                const rect = canvas.getBoundingClientRect();
                if (rect.width < window.innerWidth * 0.9 || rect.height < window.innerHeight * 0.9) {
                    canvas.style.width = '100%';
                    canvas.style.height = '100%';
                    canvas.style.maxWidth = 'none';
                    canvas.style.maxHeight = 'none';
                    canvas.style.display = 'block';
                }
            }
        };
        window.__fitCanvases();
        if (window.__vc) window.__vc.enable();
    });
    const hasRenderFrame = await page.evaluate(() => typeof window.renderFrame === 'function');
    job.detail = hasRenderFrame
        ? 'Memakai window.renderFrame + clock deterministik untuk tiap frame.'
        : 'Tanpa renderFrame — clock deterministik menggerakkan rAF/CSS.';

    const totalFrames = Math.max(1, Math.round(duration * fps));
    const { ffmpeg, getStderr } = spawnFFmpeg(ffmpegArgs(job, outputFile, job.settings.audioPath || null));
    let ffmpegError = null;
    ffmpeg.on('error', error => { ffmpegError = error; });
    const ffmpegDone = once(ffmpeg, 'close').then(args => args[0]);

    try {
        for (let frame = 0; frame < totalFrames; frame++) {
            if (job.cancelRequested) throw new Error('Dibatalkan');

            const timeMs = Math.round((frame * 1000) / fps);
            const samples = audioChunk(audio, timeMs);
            const renderError = await page.evaluate((t, data) => {
                window.__audioData = data;
                window.__renderError = null;
                window.__vcError = null;
                try {
                    if (window.__fitCanvases) window.__fitCanvases();
                    if (window.__vc) window.__vc.tick(t);
                    if (typeof window.renderFrame === 'function') window.renderFrame(t, data);
                } catch (error) {
                    return String(error && error.message ? error.message : error);
                }
                return window.__vcError || null;
            }, timeMs, samples);
            if (renderError) throw new Error(`Gagal pada frame ${frame}: ${renderError}`);

            const screenshot = await page.screenshot({
                type: transparent ? 'png' : 'jpeg',
                quality: transparent ? undefined : 94,
                omitBackground: transparent,
                captureBeyondViewport: false,
                scale: 'device',
                optimizeForSpeed: true
            });
            if (!ffmpeg.stdin.write(screenshot)) await once(ffmpeg.stdin, 'drain');

            const percent = ((frame + 1) / totalFrames) * 100;
            item.progress = percent;
            job.progress = ((job.results.findIndex(r => r === item) + percent / 100) / job.results.length) * 100;
            if (frame % 5 === 0 || frame === totalFrames - 1) {
                job.phase = `Merender ${item.name}`;
                job.detail = `Frame ${frame + 1}/${totalFrames} • ${((timeMs) / 1000).toFixed(2)} detik`;
            }
        }
        ffmpeg.stdin.end();
        const exitCode = await ffmpegDone;
        if (ffmpegError) throw ffmpegError;
        if (exitCode !== 0) throw new Error(`FFmpeg gagal (kode ${exitCode}): ${getStderr().trim()}`);
        if (!fs.existsSync(outputFile) || fs.statSync(outputFile).size === 0) {
            throw new Error(`File video tidak dihasilkan: ${getStderr().trim()}`);
        }
    } finally {
        await page.close().catch(() => {});
    }

    fs.writeFileSync(metadataFile, JSON.stringify(makeMetadata(job, item), null, 2));
    item.file = outputFile;
    item.metadataFile = metadataFile;
    item.bytes = fs.statSync(outputFile).size;
    item.progress = 100;
    item.state = 'done';
}

async function renderJob(job) {
    job.state = 'rendering';
    job.phase = 'Menyiapkan renderer';
    let browser = null;
    let audio = null;

    try {
        if (job.settings.audioPath && fs.existsSync(job.settings.audioPath)) {
            job.detail = 'Membaca audio';
            audio = await decodeAudioToSamples(job.settings.audioPath);
        }
        browser = await puppeteer.launch({
            executablePath: CHROME_PATH,
            headless: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--hide-scrollbars',
                '--force-device-scale-factor=1',
                '--mute-audio',
                ...(SOFTWARE_RENDER
                    ? ['--disable-gpu']
                    : [
                        '--enable-gpu-rasterization',
                        '--ignore-gpu-blocklist',
                        '--enable-zero-copy',
                        '--use-angle=d3d11',
                        '--force_high_performance_gpu'
                    ]),
                `--window-size=${job.settings.width},${job.settings.height}`
            ]
        });

        for (const item of job.results) {
            if (job.cancelRequested) throw new Error('Dibatalkan');
            await renderItem(job, item, browser, audio);
        }
        job.state = 'done';
        job.phase = 'Selesai';
        job.progress = 100;
        job.detail = `${job.results.length} video siap diunduh.`;
    } catch (error) {
        if (job.cancelRequested || /Dibatalkan/i.test(String(error.message))) {
            job.state = 'canceled';
            job.phase = 'Dibatalkan';
            job.detail = 'Render dihentikan.';
        } else {
            job.state = 'error';
            job.phase = 'Gagal';
            job.error = String(error.message || error);
            job.detail = job.error;
        }
        for (const item of job.results) {
            if (item.state === 'rendering' || item.state === 'queued') {
                item.state = job.state === 'canceled' ? 'canceled' : 'error';
                item.error = job.error || 'Dibatalkan';
            }
        }
    } finally {
        if (browser) await browser.close().catch(() => {});
        activeJob = null;
        setImmediate(processQueue);
    }
}

function processQueue() {
    if (activeJob || queue.length === 0) return;
    activeJob = queue.shift();
    if (activeJob.state === 'canceled') {
        activeJob = null;
        return processQueue();
    }
    renderJob(activeJob).catch(error => {
        activeJob.state = 'error';
        activeJob.error = String(error.message || error);
        activeJob = null;
        setImmediate(processQueue);
    });
}

function serveStatic(res, filePath) {
    fs.readFile(filePath, (error, data) => {
        if (error) return sendJson(res, 404, { error: 'File tidak ditemukan.' });
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
            'Content-Length': data.length
        });
        res.end(data);
    });
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
        if (req.method === 'GET' && url.pathname === '/api/health') {
            return sendJson(res, 200, { ok: true, chrome: CHROME_PATH, ffmpeg: ffmpegPath, encoders: ['libx264', 'nvenc'] });
        }

        if (req.method === 'POST' && url.pathname === '/api/audio') {
            const body = await readBody(req, 32 * 1024 * 1024);
            if (!body.length) return sendJson(res, 400, { error: 'File audio kosong.' });
            const rawName = url.searchParams.get('name') || 'audio';
            const ext = path.extname(rawName).toLowerCase() || '.bin';
            const safeExt = /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.bin';
            const id = crypto.randomUUID();
            const filePath = path.join(AUDIO_DIR, `${id}${safeExt}`);
            fs.writeFileSync(filePath, body);
            return sendJson(res, 200, { id, name: path.basename(rawName), size: body.length, path: filePath });
        }

        if (req.method === 'POST' && url.pathname === '/api/render') {
            const body = JSON.parse((await readBody(req)).toString('utf8'));
            const items = Array.isArray(body.items) ? body.items : [];
            if (!items.length) return sendJson(res, 400, { error: 'Minimal satu kode diperlukan.' });

            const width = Math.max(128, Math.min(7680, Math.round(Number(body.width) || 1920)));
            const height = Math.max(128, Math.min(7680, Math.round(Number(body.height) || 1080)));
            const fps = [24, 25, 30, 50, 60].includes(Number(body.fps)) ? Number(body.fps) : 30;
            const duration = Math.max(0.5, Math.min(120, Number(body.duration) || 10));
            const format = body.format === 'mov' ? 'mov' : 'mp4';
            const encoder = body.encoder === 'nvenc' ? 'nvenc' : 'libx264';
            const transparent = Boolean(body.transparent);
            const resolvedAudio = typeof body.audioPath === 'string' ? path.resolve(body.audioPath) : '';
            const audioPath = resolvedAudio.startsWith(AUDIO_DIR + path.sep) && fs.existsSync(resolvedAudio)
                ? resolvedAudio
                : null;
            const id = crypto.randomUUID();
            const design = resolveDesign(body, width, height);

            const job = {
                id,
                state: 'queued',
                phase: 'Menunggu antrean',
                detail: 'Belum dimulai.',
                progress: 0,
                error: null,
                cancelRequested: false,
                settings: {
                    width, height, fps, duration, format, encoder, transparent, audioPath,
                    designWidth: design.width, designHeight: design.height, designScale: design.scale
                },
                results: items.map((item, index) => ({
                    index,
                    name: String(item.name || `Kode ${index + 1}`).slice(0, 120),
                    downloadName: String(item.downloadName || item.name || `Kode ${index + 1}`).slice(0, 120),
                    code: String(item.code || ''),
                    state: 'queued',
                    progress: 0,
                    error: null,
                    file: null,
                    metadataFile: null,
                    bytes: 0
                }))
            };
            jobs.set(id, job);
            queue.push(job);
            processQueue();
            return sendJson(res, 202, { jobId: id, position: queue.length });
        }

        const jobMatch = url.pathname.match(/^\/api\/job\/([^/]+)$/);
        if (req.method === 'GET' && jobMatch) {
            const job = jobs.get(jobMatch[1]);
            if (!job) return sendJson(res, 404, { error: 'Job tidak ditemukan.' });
            return sendJson(res, 200, jobView(job));
        }

        const cancelMatch = url.pathname.match(/^\/api\/job\/([^/]+)\/cancel$/);
        if (req.method === 'POST' && cancelMatch) {
            const job = jobs.get(cancelMatch[1]);
            if (!job) return sendJson(res, 404, { error: 'Job tidak ditemukan.' });
            job.cancelRequested = true;
            job.detail = 'Menghentikan render...';
            return sendJson(res, 200, { ok: true });
        }

        const downloadMatch = url.pathname.match(/^\/api\/download\/([^/]+)\/(\d+)$/);
        if (req.method === 'GET' && downloadMatch) {
            const job = jobs.get(downloadMatch[1]);
            if (!job) return sendJson(res, 404, { error: 'Job tidak ditemukan.' });
            const item = job.results[Number(downloadMatch[2])];
            if (!item) return sendJson(res, 404, { error: 'Hasil tidak ditemukan.' });
            const kind = url.searchParams.get('kind') === 'metadata' ? 'metadataFile' : 'file';
            const filePath = item[kind];
            if (!filePath || !fs.existsSync(filePath)) return sendJson(res, 404, { error: 'File belum tersedia.' });
            const ext = path.extname(filePath);
            const baseName = String(item.downloadName || item.name || `kode_${item.index + 1}`)
                .replace(/[^\w\- .]+/g, '_')
                .replace(/["\\]/g, '_')
                .trim() || `kode_${item.index + 1}`;
            const fileName = kind === 'metadataFile'
                ? `${baseName}_metadata.json`
                : `${baseName}${ext}`;
            const type = kind === 'metadataFile' ? 'application/json; charset=utf-8' : (ext === '.mov' ? 'video/quicktime' : 'video/mp4');
            res.writeHead(200, {
                'Content-Type': type,
                'Content-Length': fs.statSync(filePath).size,
                'Content-Disposition': `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
                'Cache-Control': 'no-store'
            });
            return fs.createReadStream(filePath).pipe(res);
        }

        if (req.method === 'GET' && url.pathname === '/') {
            return serveStatic(res, path.join(ROOT, 'index.html'));
        }
        if (req.method === 'GET' && /^\/[a-zA-Z0-9_\-./]+\.(html|css|js|json|jpg|jpeg|png|svg|ico)$/.test(url.pathname)) {
            const filePath = path.join(ROOT, decodeURIComponent(url.pathname));
            if (!filePath.startsWith(ROOT)) return sendJson(res, 403, { error: 'Dilarang.' });
            return serveStatic(res, filePath);
        }

        return sendJson(res, 404, { error: 'Rute tidak ditemukan.' });
    } catch (error) {
        if (!res.headersSent) sendJson(res, 500, { error: String(error.message || error) });
        else res.end();
    }
});

server.listen(PORT, () => {
    console.log(`Rifqi Motion Studio (Local) berjalan di http://localhost:${PORT}`);
    console.log(`Chrome : ${CHROME_PATH}`);
    console.log(`FFmpeg : ${ffmpegPath}`);
});

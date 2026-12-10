'use strict';

/*
 * Client-side renderer.
 *
 * The animation runs in a hidden sandboxed iframe with the same deterministic
 * clock as the live preview. Each frame is captured (canvas directly, or the
 * whole DOM through modern-screenshot) and encoded to MP4 with WebCodecs.
 * Everything happens on the user's machine - no server work at all.
 */

import { Muxer, ArrayBufferTarget } from './vendor/mp4-muxer.js';
import { domToCanvas } from './vendor/modern-screenshot.js';

const SAMPLE_RATE = 22050;
const AUDIO_CHUNK = 512;

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function abortError() {
    return new DOMException('Render dibatalkan.', 'AbortError');
}

function throwIfAborted(signal) {
    if (signal && signal.aborted) throw abortError();
}

export function isSupported() {
    return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function';
}

/* ------------------------------------------------------------------ clock */

let clockSourcePromise = null;
function loadClockSource() {
    if (!clockSourcePromise) {
        clockSourcePromise = fetch('./virtual-clock.js')
            .then(response => (response.ok ? response.text() : ''))
            .catch(() => '');
    }
    return clockSourcePromise;
}

/* ------------------------------------------------------------------ audio */

async function resampleMono(audioBuffer, sampleRate, seconds) {
    const frames = Math.max(1, Math.ceil(seconds * sampleRate));
    const context = new OfflineAudioContext(1, frames, sampleRate);
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(context.destination);
    source.start(0);
    const rendered = await context.startRendering();
    return rendered.getChannelData(0);
}

async function prepareAudio(file, duration) {
    if (!file) return null;
    const arrayBuffer = await file.arrayBuffer();
    const decodeContext = new OfflineAudioContext(1, 1, 48000);
    const audioBuffer = await decodeContext.decodeAudioData(arrayBuffer);
    const seconds = Math.max(0.1, Math.min(duration, audioBuffer.duration || duration));
    return {
        samples: await resampleMono(audioBuffer, SAMPLE_RATE, seconds),
        pcm: await resampleMono(audioBuffer, 48000, seconds),
        pcmRate: 48000
    };
}

function audioChunk(samples, timeMs) {
    if (!samples || !samples.length) return [];
    const start = Math.floor((timeMs / 1000) * SAMPLE_RATE);
    const result = new Array(AUDIO_CHUNK);
    for (let index = 0; index < AUDIO_CHUNK; index++) {
        result[index] = samples[(start + index) % samples.length] || 0;
    }
    return result;
}

async function encodeAudio(muxer, pcm, config) {
    let error = null;
    const encoder = new AudioEncoder({
        output: (chunk, meta) => {
            try { muxer.addAudioChunk(chunk, meta); } catch (cause) { error = cause; }
        },
        error: cause => { error = cause; }
    });
    encoder.configure(config);
    const chunkSize = 1024;
    for (let offset = 0; offset < pcm.length; offset += chunkSize) {
        const frames = Math.min(chunkSize, pcm.length - offset);
        const data = pcm.slice(offset, offset + frames);
        const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate: config.sampleRate,
            numberOfFrames: frames,
            numberOfChannels: 1,
            timestamp: Math.round((offset / config.sampleRate) * 1000000),
            data
        });
        encoder.encode(audioData);
        audioData.close();
    }
    await encoder.flush();
    encoder.close();
    if (error) throw error;
}

/* ---------------------------------------------------------------- encoder */

async function pickVideoConfig(width, height, fps) {
    const bitrate = Math.min(80000000, Math.max(4000000, Math.round(width * height * fps * 0.08)));
    const codecs = [
        'avc1.64003C', 'avc1.640034', 'avc1.640033', 'avc1.64002A',
        'avc1.640028', 'avc1.4D0034', 'avc1.42E034', 'avc1.42E028'
    ];
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
        for (const codec of codecs) {
            const config = {
                codec,
                width,
                height,
                bitrate,
                framerate: fps,
                hardwareAcceleration,
                latencyMode: 'quality'
            };
            try {
                const support = await VideoEncoder.isConfigSupported(config);
                if (support.supported) return support.config || config;
            } catch { /* coba konfigurasi berikutnya */ }
        }
    }
    throw new Error('Browser tidak mendukung encoder H.264 untuk ukuran ini. Coba resolusi lebih kecil atau render di server lokal.');
}

/* ---------------------------------------------------------------- harness */

function buildHarness({ code, fps, scale, clockSource }) {
    const dprScript = `(function(){var s=${JSON.stringify(Number(scale) || 1)};try{Object.defineProperty(window,'devicePixelRatio',{configurable:true,get:function(){return s;}});}catch(e){}})();`;
    const fitScript = `window.__fitCanvases=function(){for(var c of document.querySelectorAll('canvas')){var r=c.getBoundingClientRect();if(r.width<innerWidth*0.9||r.height<innerHeight*0.9){c.style.width='100%';c.style.height='100%';c.style.maxWidth='none';c.style.maxHeight='none';c.style.display='block';}}};`;
    const errorScript = `window.addEventListener('error',function(e){window.__renderError=String((e&&e.message)||'Error');});`;
    return `<!doctype html><html><head>` +
        `<style>html,body{margin:0!important;width:100%!important;height:100%!important;overflow:hidden!important}canvas{display:block}</style>` +
        `<script>${dprScript}</script>` +
        `<script>${clockSource}</script>` +
        `<script>window.isAppRendering=true;window.__exportFps=${Number(fps) || 30};${fitScript}${errorScript}</script>` +
        `</head>${code}`;
}

async function createHarness(options) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.setAttribute('tabindex', '-1');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = `position:fixed;left:-200000px;top:0;width:${options.designWidth}px;height:${options.designHeight}px;border:0;pointer-events:none;`;
    document.body.append(iframe);

    const loaded = new Promise((resolve, reject) => {
        iframe.addEventListener('load', () => resolve(), { once: true });
        iframe.addEventListener('error', () => reject(new Error('Gagal memuat halaman render.')), { once: true });
    });
    iframe.srcdoc = buildHarness(options);
    try {
        await loaded;
    } catch (error) {
        iframe.remove();
        throw error;
    }

    const frameWindow = iframe.contentWindow;
    try {
        frameWindow.__fitCanvases?.();
        frameWindow.__vc?.enable();
    } catch { /* biarkan kode user menangani sendiri */ }

    return {
        window: frameWindow,
        destroy() { iframe.remove(); }
    };
}

/* ---------------------------------------------------------------- capture */

function detectCaptureMode(frameWindow, designWidth, designHeight) {
    const canvases = [...frameWindow.document.querySelectorAll('canvas')];
    if (!canvases.length) return 'dom';
    const viewport = Math.max(1, designWidth * designHeight);
    let covered = 0;
    for (const canvas of canvases) {
        const rect = canvas.getBoundingClientRect();
        covered = Math.max(covered, Math.max(0, rect.width) * Math.max(0, rect.height));
    }
    return covered >= viewport * 0.8 ? 'canvas' : 'dom';
}

async function captureFrame({ frameWindow, context, width, height, designWidth, designHeight, mode }) {
    context.clearRect(0, 0, width, height);

    const bodyStyle = frameWindow.getComputedStyle(frameWindow.document.body);
    const background = bodyStyle.backgroundColor;
    context.fillStyle = background && background !== 'rgba(0, 0, 0, 0)' ? background : '#ffffff';
    context.fillRect(0, 0, width, height);

    if (mode === 'canvas') {
        const scaleX = width / designWidth;
        const scaleY = height / designHeight;
        for (const canvas of frameWindow.document.querySelectorAll('canvas')) {
            const rect = canvas.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            try {
                context.drawImage(canvas, rect.left * scaleX, rect.top * scaleY, rect.width * scaleX, rect.height * scaleY);
            } catch { /* canvas tidak bisa dibaca */ }
        }
        return;
    }

    const captured = await domToCanvas(frameWindow.document.body, {
        width: designWidth,
        height: designHeight,
        scale: width / designWidth
    });
    context.drawImage(captured, 0, 0, width, height);
}

/* ----------------------------------------------------------------- render */

export async function render(options) {
    if (!isSupported()) {
        throw new Error('Browser ini belum mendukung WebCodecs. Pakai Chrome/Edge terbaru, atau render di server lokal.');
    }

    const {
        code,
        fps = 30,
        duration = 10,
        designWidth = 640,
        designHeight = 360,
        audioFile = null,
        transparent = false,
        signal = null,
        onProgress = null
    } = options;

    const requestedWidth = Math.max(2, Math.round(Number(options.width) || 1920));
    const requestedHeight = Math.max(2, Math.round(Number(options.height) || 1080));
    const width = requestedWidth - (requestedWidth % 2);
    const height = requestedHeight - (requestedHeight % 2);
    const designW = Math.max(1, Math.round(Number(designWidth) || width));
    const designH = Math.max(1, Math.round(Number(designHeight) || height));
    const totalFrames = Math.max(1, Math.round(duration * fps));
    const warnings = [];
    if (width !== requestedWidth || height !== requestedHeight) {
        warnings.push(`Ukuran ${requestedWidth}×${requestedHeight} digenapkan ke ${width}×${height} (H.264 butuh dimensi genap).`);
    }
    if (transparent) {
        warnings.push('MP4 tidak mendukung background transparan, jadi alpha dibuang. Untuk transparan, render di server lokal (MOV ProRes 4444).');
    }

    onProgress?.({ percent: 0, frame: 0, totalFrames, phase: 'prepare' });

    const clockSource = await loadClockSource();
    const harness = await createHarness({
        code,
        designWidth: designW,
        designHeight: designH,
        fps,
        scale: width / designW,
        clockSource
    });

    const frameWindow = harness.window;
    const mode = detectCaptureMode(frameWindow, designW, designH);

    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    const context = output.getContext('2d', { alpha: true });

    try {
        let audio = null;
        if (audioFile) {
            try {
                audio = await prepareAudio(audioFile, duration);
            } catch (error) {
                warnings.push(`Audio tidak bisa dibaca: ${error.message}`);
            }
        }

        let aacConfig = null;
        if (audio && typeof AudioEncoder === 'function') {
            const config = { codec: 'mp4a.40.2', sampleRate: audio.pcmRate, numberOfChannels: 1, bitrate: 192000 };
            try {
                if ((await AudioEncoder.isConfigSupported(config)).supported) aacConfig = config;
            } catch { /* tidak didukung */ }
        }
        if (audio && !aacConfig) {
            warnings.push('Audio tidak disertakan karena browser tidak mendukung encoder AAC. Visual tetap mengikuti audio.');
        }

        const target = new ArrayBufferTarget();
        const muxer = new Muxer({
            target,
            video: { codec: 'avc', width, height, frameRate: fps },
            ...(aacConfig ? { audio: { codec: 'aac', sampleRate: audio.pcmRate, numberOfChannels: 1 } } : {}),
            fastStart: 'in-memory'
        });

        let encoderError = null;
        const videoEncoder = new VideoEncoder({
            output: (chunk, meta) => {
                try { muxer.addVideoChunk(chunk, meta); } catch (error) { encoderError = error; }
            },
            error: error => { encoderError = error; }
        });

        try {
            videoEncoder.configure(await pickVideoConfig(width, height, fps));

            if (aacConfig) {
                onProgress?.({ percent: 0, frame: 0, totalFrames, phase: 'audio' });
                await encodeAudio(muxer, audio.pcm, aacConfig);
            }

            const keyEvery = Math.max(1, Math.round(fps * 2));
            const frameDuration = Math.round(1000000 / fps);
            for (let index = 0; index < totalFrames; index++) {
                throwIfAborted(signal);
                if (encoderError) throw encoderError;

                const timeMs = Math.round((index * 1000) / fps);
                const samples = audioChunk(audio?.samples, timeMs);
                frameWindow.__audioData = samples;
                frameWindow.__renderError = null;
                frameWindow.__vcError = null;
                try {
                    frameWindow.__fitCanvases?.();
                    frameWindow.__vc?.tick(timeMs);
                    if (typeof frameWindow.renderFrame === 'function') frameWindow.renderFrame(timeMs, samples);
                } catch (error) {
                    frameWindow.__renderError = String(error && error.message ? error.message : error);
                }

                const renderError = frameWindow.__renderError || frameWindow.__vcError;
                if (renderError) throw new Error(`Gagal pada frame ${index}: ${renderError}`);

                await captureFrame({ frameWindow, context, width, height, designWidth: designW, designHeight: designH, mode });

                const frame = new VideoFrame(output, {
                    timestamp: Math.round((index * 1000000) / fps),
                    duration: frameDuration
                });
                videoEncoder.encode(frame, { keyFrame: index % keyEvery === 0 });
                frame.close();

                while (!encoderError && videoEncoder.encodeQueueSize > 6 && videoEncoder.state === 'configured') {
                    await wait(4);
                }

                onProgress?.({
                    percent: ((index + 1) / totalFrames) * 100,
                    frame: index + 1,
                    totalFrames,
                    phase: mode
                });
            }

            await videoEncoder.flush();
            if (encoderError) throw encoderError;
            muxer.finalize();

            return {
                blob: new Blob([target.buffer], { type: 'video/mp4' }),
                extension: 'mp4',
                mime: 'video/mp4',
                width,
                height,
                fps,
                duration,
                totalFrames,
                mode,
                warnings
            };
        } finally {
            try { videoEncoder.close(); } catch { /* sudah tertutup */ }
        }
    } finally {
        harness.destroy();
    }
}

window.BrowserRenderer = { isSupported, render };
window.dispatchEvent(new Event('browser-renderer-ready'));

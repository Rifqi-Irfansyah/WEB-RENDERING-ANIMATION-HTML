'use strict';

const WORK_KEY = 'rifqi-local-work-v1';
const SETTINGS_KEY = 'rifqi-local-settings-v1';
const API_KEY = 'rifqi-local-api-v1';
const THEME_KEY = 'rifqi-theme-v2';
const PREVIEW_KEY = 'rifqi-preview-enabled-v1';
const LEGACY_KEYS = {
    work: 'airskyy-local-work-v1',
    settings: 'airskyy-local-settings-v1',
    api: 'airskyy-local-api-v1'
};

function readStored(key, legacyKey) {
    const existing = localStorage.getItem(key);
    if (existing !== null) return existing;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy !== null) localStorage.setItem(key, legacy);
    return legacy;
}

const $ = id => document.getElementById(id);
const wrap = document.querySelector('.wrap');
const codeList = $('codeList');
const codeShortcuts = $('codeShortcuts');
const frame = $('frame');
const preview = $('preview');
const widthEl = $('width');
const heightEl = $('height');
const fpsEl = $('fps');
const durationEl = $('duration');
const outputFormatEl = $('outputFormat');
const encoderEl = $('encoder');
const engineEl = $('renderEngine');
const transparentEl = $('transparentBackground');
const audioEl = $('audio');
const renderBtn = $('renderBtn');
const cancelBtn = $('cancelRenderBtn');
const statusText = $('statusText');
const statusDetail = $('statusDetail');
const progressText = $('progressText');
const progressBar = $('progressBar');
const resultsEl = $('results');

const sizePresets = {
    '1920x1080': [1920, 1080],
    '3840x2160': [3840, 2160],
    '1080x1920': [1080, 1920],
    '2160x3840': [2160, 3840],
    '1080x1080': [1080, 1080],
    '2160x2160': [2160, 2160],
    '1080x1350': [1080, 1350],
    '2160x2700': [2160, 2700],
    '3840x1620': [3840, 1620],
    '2560x1080': [2560, 1080]
};
const apiEndpoints = {
    openai: 'https://api.openai.com/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/models',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions'
};

const state = {
    codes: [],
    activeId: null,
    audioFile: null,
    audioPath: null,
    audioName: '',
    serverAvailable: false,
    abortController: null,
    currentJob: null,
    polling: false,
    previewTimer: null,
    virtualClockScript: '',
    previewEnabled: true,
    renderedOutputs: new Map(),
    renderingIds: []
};

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function icon(name) {
    const icons = {
        upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>',
        sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/></svg>',
        save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>',
        key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="7.5" cy="15.5" r="3.5"/><path d="M10 13L21 2"/><path d="M15 8l3 3"/><path d="M18 5l3 3"/></svg>',
        movie: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M17 9h4M3 15h4M17 15h4"/></svg>',
        download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>',
        downloadAll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/><path d="M7 11l5 5 5-5"/><path d="M12 16V4"/></svg>',
        add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
        checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
        unchecked: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>',
        cancel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
        eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 20C5 20 1.3 14.3 1.3 12a18.6 18.6 0 0 1 3.2-4.3M9.9 4.2A10.9 10.9 0 0 1 12 4c7 0 10.7 5.7 10.7 8a18.3 18.3 0 0 1-2.1 3.1"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="M1 1l22 22"/></svg>',
        eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1.3 12S5 4 12 4s10.7 8 10.7 8-3.7 8-10.7 8S1.3 12 1.3 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
        landscape: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15l3-3 2 2 3-4 3 3"/></svg>',
        portrait: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 14l3-3 3 3"/></svg>',
        refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
        fullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></svg>',
        trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>',
        sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>',
        moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.8 13.1A8.7 8.7 0 0 1 10.9 3.2 8.8 8.8 0 1 0 20.8 13.1Z"/></svg>'
    };
    return `<span class="icon" data-icon="${name}" aria-hidden="true">${icons[name] || ''}</span>`;
}

function showSaveNotice(message) {
    $('saveNoticeText').textContent = message || 'Kode berhasil disimpan.';
    $('saveNotice').hidden = false;
}
function hideSaveNotice() { $('saveNotice').hidden = true; }
function showNotice(title, message) {
    $('appNoticeTitle').textContent = title;
    $('appNoticeText').textContent = message;
    $('appNotice').hidden = false;
}
function hideNotice() { $('appNotice').hidden = true; }

function injectIcons() {
    $('uploadHtml').innerHTML = icon('upload');
    $('promptCodeBtn').innerHTML = icon('sparkle');
    $('saveWorkBtn').innerHTML = icon('save');
    $('apiSettingsBtn').innerHTML = icon('key');
    renderBtn.innerHTML = icon('movie');
    cancelBtn.innerHTML = icon('cancel');
    $('downloadSelectedBtn').innerHTML = icon('download');
    $('renderAllBtn').innerHTML = `${icon('movie')}<span>Render semua</span>`;
    $('downloadAllBtn').innerHTML = `${icon('downloadAll')}<span>Unduh semua</span>`;
    $('addCodeBtn').innerHTML = icon('add');
    $('removeCodeBtn').innerHTML = icon('trash');
    $('refreshBtn').innerHTML = icon('refresh');
    $('fullscreenBtn').innerHTML = icon('fullscreen');
    const orientation = $('orientationChoices');
    if (orientation) orientation.innerHTML = `
      <button type="button" data-orientation="landscape" class="orientation-btn" title="Landscape" aria-label="Landscape">${icon('landscape')}</button>
      <button type="button" data-orientation="portrait" class="orientation-btn" title="Portrait" aria-label="Portrait">${icon('portrait')}</button>`;
}
injectIcons();

['saveNoticeClose', 'saveNoticeOk'].forEach(id => $(id).onclick = hideSaveNotice);
['appNoticeClose', 'appNoticeOk'].forEach(id => $(id).onclick = hideNotice);
$('saveNotice').onclick = event => { if (event.target === $('saveNotice')) hideSaveNotice(); };
$('appNotice').onclick = event => { if (event.target === $('appNotice')) hideNotice(); };

function applyTheme(theme) {
    const selected = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = selected;
    try { localStorage.setItem(THEME_KEY, selected); } catch { /* ignore */ }
    document.querySelectorAll('[data-ui-theme]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.uiTheme === selected));
    });
    const next = selected === 'dark' ? 'Light' : 'Dark';
    $('themeToggleMobile').innerHTML = icon(selected === 'dark' ? 'sun' : 'moon');
    $('themeToggleMobile').title = `${next} mode`;
    $('themeToggleMobile').setAttribute('aria-label', `${next} mode`);
}
document.querySelectorAll('[data-ui-theme]').forEach(button => {
    button.addEventListener('click', () => applyTheme(button.dataset.uiTheme));
});
$('themeToggleMobile').onclick = () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
};
applyTheme(localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark');

function kodeLabel(entry) {
    const index = entry ? state.codes.findIndex(item => item.id === entry.id) : -1;
    return `Kode ${Math.max(1, index + 1)}`;
}

function kodeNumber(entry) {
    const index = entry ? state.codes.findIndex(item => item.id === entry.id) : -1;
    return `Kode ${String(Math.max(1, index + 1)).padStart(2, '0')}`;
}

function extractHtmlTitle(code) {
    const match = String(code ?? '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (!match) return '';
    return match[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function codeTitleText(entry) {
    if (!entry) return 'Tanpa judul';
    return (entry.title || extractHtmlTitle(entry.code) || entry.name || 'Tanpa judul').trim();
}

function safeFileName(value) {
    return String(value ?? '')
        .replace(/<[^>]*>/g, '')
        .replace(/[\\/:*?"<>|]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^\.+/, '')
        .replace(/[. ]+$/g, '')
        .trim() || 'nama_html';
}

function downloadBaseName(entry) {
    return safeFileName(codeTitleText(entry) || (entry ? kodeLabel(entry) : 'nama_html'));
}

function updatePreviewHeader() {
    const entry = activeCode();
    const kodeEl = $('kodeHeading');
    const titleEl = $('codeTitleDisplay');
    if (kodeEl) kodeEl.textContent = kodeNumber(entry);
    if (titleEl) {
        const title = codeTitleText(entry);
        titleEl.textContent = title;
        titleEl.title = title;
    }
}

function addCode(code = '', name = '') {
    const entry = { id: uid(), name, title: '', code, visible: true };
    state.codes.push(entry);
    state.activeId = entry.id;
    renderCodeList();
    schedulePreview();
}

function removeCode(id) {
    if (state.codes.length <= 1) return;
    state.codes = state.codes.filter(item => item.id !== id);
    state.renderedOutputs.delete(id);
    if (state.activeId === id) state.activeId = state.codes[0].id;
    renderCodeList();
    schedulePreview();
}

function renderCodeList() {
    const entry = activeCode();
    codeList.innerHTML = '';
    if (!entry) return;

    const box = el('div', 'code-entry');
    const wrap = el('div', 'code-editor-wrap');
    const highlight = el('pre', 'code-highlight');
    highlight.setAttribute('aria-hidden', 'true');
    const code = el('code', 'code-highlight-code');
    highlight.append(code);

    const editor = el('textarea', 'code-editor');
    editor.spellcheck = false;
    editor.value = entry.code;
    editor.placeholder = 'Tempel kode HTML/JS lengkap di sini...';
    editor.setAttribute('autocapitalize', 'off');
    editor.setAttribute('autocomplete', 'off');
    editor.setAttribute('autocorrect', 'off');
    editor.setAttribute('wrap', 'off');

    const updateHighlight = () => {
        code.innerHTML = highlightHtml(editor.value);
        highlight.scrollTop = editor.scrollTop;
        highlight.scrollLeft = editor.scrollLeft;
    };

    editor.addEventListener('input', () => {
        entry.code = editor.value;
        updateHighlight();
        clearRendered(entry.id);
        updatePreviewHeader();
        schedulePreview();
    });
    editor.addEventListener('scroll', () => {
        highlight.scrollTop = editor.scrollTop;
        highlight.scrollLeft = editor.scrollLeft;
    });
    editor.addEventListener('keydown', event => handleEditorKeydown(event, editor, entry, updateHighlight));
    editor.addEventListener('blur', () => {
        const formatted = formatCode(editor.value);
        if (formatted !== editor.value) {
            editor.value = formatted;
            entry.code = formatted;
            updateHighlight();
            clearRendered(entry.id);
            schedulePreview();
        }
    });

    wrap.append(highlight, editor);
    box.append(wrap);
    codeList.append(box);
    updateHighlight();

    updatePreviewHeader();

    renderShortcuts();
    updateRenderLabel();
    updateDownloadButtons();
}

function renderShortcuts() {
    codeShortcuts.innerHTML = '';
    state.codes.forEach((entry, index) => {
        const rendered = state.renderedOutputs.has(entry.id);
        const button = el('button', 'btn code-shortcut');
        button.type = 'button';
        button.classList.toggle('active', entry.id === state.activeId);
        button.classList.toggle('rendered', rendered);
        button.classList.toggle('rendering', state.renderingIds.includes(entry.id));
        button.title = `${rendered ? 'Sudah dirender' : 'Belum dirender'} — ${kodeLabel(entry)}`;
        button.innerHTML = `${icon(rendered ? 'checkCircle' : 'unchecked')}<span>Kode ${index + 1}</span>`;
        button.onclick = () => {
            state.activeId = entry.id;
            renderCodeList();
            schedulePreview();
        };
        codeShortcuts.append(button);
    });
    updatePreviewHeader();
    updateDownloadButtons();
    requestPreviewResize();
}

if (window.ResizeObserver) {
    const previewResizeObserver = new ResizeObserver(() => requestPreviewResize());
    previewResizeObserver.observe(preview);
    if ($('previewShell')) previewResizeObserver.observe($('previewShell'));
}

function formatCode(text) {
    return String(text ?? '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/\t/g, '  ')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n');
}

function insertText(editor, text, start, end) {
    editor.value = editor.value.slice(0, start) + text + editor.value.slice(end ?? start);
    const caret = start + text.length;
    editor.selectionStart = caret;
    editor.selectionEnd = caret;
}

function handleEditorKeydown(event, editor, entry, updateHighlight) {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const value = editor.value;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = value.slice(start, end);

    if (event.shiftKey) {
        const blockStart = value.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = value.indexOf('\n', end);
        const blockEnd = lineEnd === -1 ? value.length : lineEnd;
        const block = value.slice(blockStart, blockEnd);
        const outdented = block.replace(/^(?: {1,2}|\t)/gm, '');
        editor.value = value.slice(0, blockStart) + outdented + value.slice(blockEnd);
        editor.selectionStart = blockStart;
        editor.selectionEnd = blockStart + outdented.length;
    } else if (selected.includes('\n')) {
        const blockStart = value.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = value.indexOf('\n', end);
        const blockEnd = lineEnd === -1 ? value.length : lineEnd;
        const block = value.slice(blockStart, blockEnd);
        const indented = block.replace(/^/gm, '\t');
        editor.value = value.slice(0, blockStart) + indented + value.slice(blockEnd);
        editor.selectionStart = blockStart;
        editor.selectionEnd = blockStart + indented.length;
    } else {
        insertText(editor, '\t', start, end);
    }

    entry.code = editor.value;
    updateHighlight();
    clearRendered(entry.id);
    updatePreviewHeader();
    schedulePreview();
}

function highlightHtml(text) {
    const escaped = escapeHtml(text);
    const stash = [];
    const hold = html => {
        const id = stash.length;
        stash.push(html);
        return `\u0000${id}\u0000`;
    };

    let output = escaped;
    output = output.replace(/&lt;!--[\s\S]*?--&gt;/g, m => hold(`<span class="tok-comment">${m}</span>`));
    output = output.replace(/&lt;!DOCTYPE[\s\S]*?&gt;/ig, m => hold(`<span class="tok-meta">${m}</span>`));
    output = output.replace(/&lt;[\s\S]*?&gt;/g, tag => hold(highlightTag(tag)));
    output = output.replace(/\b(const|let|var|function|return|if|else|for|while|async|await|new|class|extends|try|catch|throw|switch|case|default|break|continue|import|export|from|this|window|document|requestAnimationFrame|setTimeout|setInterval|clearTimeout|clearInterval)\b/g, '<span class="tok-keyword">$1</span>');
    output = output.replace(/\u0000(\d+)\u0000/g, (m, i) => stash[Number(i)] || '');
    return output;
}

function highlightTag(tag) {
    const stash = [];
    const hold = html => {
        const id = stash.length;
        stash.push(html);
        return `\u0000${id}\u0000`;
    };
    let output = tag;
    output = output.replace(/^(&lt;\/?)([a-zA-Z][a-zA-Z0-9:-]*)/, (m, p1, name) => `${p1}${hold(`<span class="tok-tag">${name}</span>`)}`);
    output = output.replace(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)(=)(&quot;[^&]*&quot;|&#39;[^&]*&#39;|[^\s&<>]+)/g, (m, name, eq, value) => `${hold(`<span class="tok-attr">${name}</span>`)}${eq}${hold(`<span class="tok-string">${value}</span>`)}`);
    output = output.replace(/\u0000(\d+)\u0000/g, (m, i) => stash[Number(i)] || '');
    return output;
}

function activeCode() {
    return state.codes.find(item => item.id === state.activeId) || state.codes[0];
}

function clearRendered(id) {
    if (state.renderedOutputs.delete(id)) renderShortcuts();
}

function requestPreviewResize() {
    preview.style.maxWidth = '100%';
    preview.style.width = '100%';
    if (!frame || !frame.contentWindow) return;
    try {
        frame.contentWindow.dispatchEvent(new Event('resize'));
        if (typeof frame.contentWindow.__fitCanvases === 'function') frame.contentWindow.__fitCanvases();
    } catch { /* iframe belum siap */ }
}

function schedulePreview() {
    if (!state.previewEnabled) return;
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(applyPreview, 350);
}

function applyPreview() {
    if (!state.previewEnabled) return;
    const entry = activeCode();
    if (!entry) return;
    updatePreviewHeader();
    const fps = Number(fpsEl.value) || 60;
    const clockScript = state.virtualClockScript
        ? `<script>${state.virtualClockScript}<\/script>`
        : '';
    const head = `<script>
      window.isAppRendering = true;
      window.__exportFps = ${fps};
      window.__fitCanvases = function(){
        for (var c of document.querySelectorAll('canvas')) {
          var r = c.getBoundingClientRect();
          if (r.width < innerWidth * 0.9 || r.height < innerHeight * 0.9) {
            c.style.width = '100%'; c.style.height = '100%';
            c.style.maxWidth = 'none'; c.style.maxHeight = 'none';
            c.style.display = 'block';
          }
        }
      };
      window.addEventListener('error',function(e){parent.postMessage({type:'motion-preview-error',message:e.message||'Error'},'*');});
    <\/script>\n${clockScript}`;
    const tail = `<script>(function(){
      var fps = window.__exportFps || 60;
      var frameMs = 1000 / fps;
      var vc = window.__vc;
      if (vc) vc.enable();
      var raf = (vc && vc.realRAF) ? vc.realRAF : window.requestAnimationFrame.bind(window);
      var nowFn = (vc && vc.realNow) ? vc.realNow : performance.now.bind(performance);
      var start = nowFn();
      function report(e){parent.postMessage({type:'motion-preview-error',message:String(e&&e.message?e.message:e)},'*');}
      function loop(){
        var t = Math.floor((nowFn() - start) / frameMs) * frameMs;
        try {
          if (window.__fitCanvases) window.__fitCanvases();
          if (vc) vc.tick(t);
          if (typeof window.renderFrame === 'function') window.renderFrame(t, []);
        } catch (e) { report(e); return; }
        raf(loop);
      }
      raf(loop);
    })();<\/script>`;
    frame.style.width = '100%';
    frame.style.height = '100%';
    frame.addEventListener('load', requestPreviewResize, { once: true });
    frame.srcdoc = head + '\n' + entry.code + '\n' + tail;
    requestAnimationFrame(requestPreviewResize);
}

function setPreviewEnabled(enabled) {
    state.previewEnabled = Boolean(enabled);
    try { localStorage.setItem(PREVIEW_KEY, String(state.previewEnabled)); } catch { /* ignore */ }
    const shell = $('previewShell');
    const button = $('previewToggleBtn');
    if (state.previewEnabled) {
        shell.classList.remove('preview-disabled');
        frame.hidden = false;
        button.innerHTML = icon('eyeOff');
        button.title = 'Preview ON — matikan untuk menghemat memori';
        button.setAttribute('aria-label', 'Preview ON');
        applyPreview();
        requestAnimationFrame(requestPreviewResize);
    } else {
        clearTimeout(state.previewTimer);
        shell.classList.add('preview-disabled');
        frame.hidden = true;
        frame.srcdoc = '';
        frame.src = 'about:blank';
        button.innerHTML = icon('eye');
        button.title = 'Preview OFF — aktifkan live preview';
        button.setAttribute('aria-label', 'Preview OFF');
        requestAnimationFrame(requestPreviewResize);
    }
}
$('previewToggleBtn').onclick = () => setPreviewEnabled(!state.previewEnabled);

window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow) return;
    if (event.data && event.data.type === 'motion-preview-error') {
        statusDetail.textContent = `Preview error: ${event.data.message}`;
    }
});

$('refreshBtn').onclick = applyPreview;
$('fullscreenBtn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else $('previewShell').requestFullscreen?.();
};

$('uploadHtml').onclick = () => $('htmlFiles').click();
$('addCodeBtn').onclick = () => addCode();
$('removeCodeBtn').onclick = () => {
    const entry = activeCode();
    if (entry) removeCode(entry.id);
};
$('htmlFiles').addEventListener('change', async event => {
    const files = [...event.target.files];
    for (const file of files) {
        const text = await file.text();
        addCode(text, file.name);
    }
    event.target.value = '';
});

$('saveWorkBtn').onclick = () => {
    localStorage.setItem(WORK_KEY, JSON.stringify(state.codes.map(item => ({
        name: item.name, title: item.title || '', code: item.code, visible: true
    }))));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings()));
    showSaveNotice('Kode dan pengaturan tersimpan di browser lokal.');
};

function currentSettings() {
    return {
        engine: engineEl ? engineEl.value : 'browser',
        width: clampInt(widthEl.value, 128, 7680, 1920),
        height: clampInt(heightEl.value, 128, 7680, 1080),
        fps: Number(fpsEl.value) || 30,
        duration: clampNumber(durationEl.value, .5, 120, 10),
        format: outputFormatEl.value,
        encoder: encoderEl ? encoderEl.value : 'libx264',
        transparent: transparentEl.checked
    };
}

function clampInt(value, min, max, fallback) {
    const number = Math.round(Number(value));
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}
function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

function markActive(selector, value, attribute) {
    document.querySelectorAll(selector).forEach(button => {
        button.classList.toggle('active', button.dataset[attribute] === value);
    });
}

function resolutionOptions(orientation) {
    return Object.keys(sizePresets)
        .filter(key => {
            const [width, height] = key.split('x').map(Number);
            if (orientation === 'landscape') return width >= height;
            if (orientation === 'portrait') return height > width;
            return true;
        })
        .sort((a, b) => sizePresets[a][0] - sizePresets[b][0] || sizePresets[a][1] - sizePresets[b][1]);
}

function renderResolutionChoices(orientation) {
    const select = $('sizeChoices');
    if (!select) return;
    const current = select.value;
    const keys = resolutionOptions(orientation);
    select.innerHTML = `<option value="" disabled>Pilih ukuran</option>` + keys
        .map(key => `<option value="${key}">${key.replace('x', ' × ')}</option>`)
        .join('');
    if (current && keys.includes(current)) select.value = current;
    markActive('#orientationChoices button', orientation, 'orientation');
}

function updateSettingsUI() {
    const { width, height, format, transparent, encoder, engine } = currentSettings();
    const browserEngine = engine !== 'server';
    const orientation = width >= height ? 'landscape' : 'portrait';
    renderResolutionChoices(orientation);
    if (outputFormatEl) {
        const movOption = outputFormatEl.querySelector('option[value="mov"]');
        if (movOption) movOption.disabled = browserEngine;
        if (browserEngine && outputFormatEl.value === 'mov') outputFormatEl.value = 'mp4';
        outputFormatEl.disabled = browserEngine;
    }
    const engineInfo = $('engineInfo');
    if (engineInfo) {
        engineInfo.textContent = browserEngine
            ? 'Render berjalan di browser kamu (WebCodecs). Server tidak dipakai sama sekali.'
            : (state.serverAvailable
                ? 'Render memakai server lokal (Chrome + FFmpeg). Pastikan npm start berjalan.'
                : 'Server lokal tidak tersedia di deployment ini.');
    }
    if (engineEl) {
        const serverOption = engineEl.querySelector('option[value="server"]');
        if (serverOption) {
            serverOption.disabled = !state.serverAvailable;
            serverOption.textContent = state.serverAvailable
                ? 'Server lokal • npm start (ProRes/MOV, transparan)'
                : 'Server lokal • tidak tersedia';
        }
    }

    const size = `${width}x${height}`;
    const sizeSelect = $('sizeChoices');
    if (sizeSelect && sizePresets[size]) sizeSelect.value = size;
    else if (sizeSelect) sizeSelect.value = '';
    preview.style.aspectRatio = `${width} / ${height}`;
    preview.classList.toggle('transparent', transparent);
    if (transparentEl) transparentEl.disabled = browserEngine;
    if (encoderEl) {
        const nvencBlocked = format === 'mov' && transparent;
        encoderEl.disabled = browserEngine || nvencBlocked;
        encoderEl.title = browserEngine
            ? 'Mode browser memakai encoder H.264 bawaan browser.'
            : (nvencBlocked
                ? 'MOV transparan butuh ProRes 4444 alpha (CPU). Matikan transparan untuk pakai NVENC.'
                : 'Pilih encoder (NVENC = GPU NVIDIA).');
    }
    requestPreviewResize();
    if (browserEngine) {
        $('formatInfo').textContent = transparent
            ? 'Browser: MP4 H.264. Background transparan tidak didukung di browser (alpha dibuang) — pakai server lokal untuk ProRes 4444.'
            : 'Browser: MP4 H.264 via WebCodecs + AAC opsional. Render memakai CPU/GPU komputer kamu.';
    } else if (format === 'mov') {
        if (transparent) {
            $('formatInfo').textContent = 'MOV transparan: ProRes 4444 10-bit + alpha (CPU). NVENC tidak mendukung alpha.';
        } else if (encoder === 'nvenc') {
            $('formatInfo').textContent = 'MOV: H.264 via NVIDIA NVENC (GPU) + AAC. (Bukan ProRes; lebih ringan & cepat.)';
        } else {
            $('formatInfo').textContent = 'MOV: ProRes 422 HQ 10-bit (CPU). Audio PCM.';
        }
    } else {
        $('formatInfo').textContent = encoder === 'nvenc'
            ? 'MP4: H.264 via NVIDIA NVENC (GPU, preset p5 hq cq 18) + AAC. Butuh GPU NVIDIA yang mendukung NVENC.'
            : 'MP4: H.264 (libx264 CPU, CRF 18) + AAC. Kompatibel untuk web dan media sosial.';
    }
    updateRenderLabel();
}

function updateRenderLabel() {
    const entry = activeCode();
    const label = entry ? kodeLabel(entry) : 'Kode 1';
    renderBtn.title = `Render ${label}`;
    renderBtn.setAttribute('aria-label', `Render ${label}`);
    updateDownloadButtons();
}

$('sizeChoices').addEventListener('change', event => {
    const value = event.target.value;
    if (!value) return;
    const [width, height] = sizePresets[value] || [1920, 1080];
    widthEl.value = String(width);
    heightEl.value = String(height);
    updateSettingsUI();
});
document.querySelectorAll('#orientationChoices button').forEach(button => button.onclick = () => {
    renderResolutionChoices(button.dataset.orientation);
});
[widthEl, heightEl, fpsEl, durationEl, outputFormatEl, encoderEl, engineEl].filter(Boolean).forEach(input => {
    const handle = () => {
        updateSettingsUI();
        if (input === fpsEl) schedulePreview();
    };
    input.addEventListener('input', handle);
    input.addEventListener('change', handle);
});
transparentEl.addEventListener('change', updateSettingsUI);

$('saveExportSettings').onclick = () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentSettings()));
    showSaveNotice('Pengaturan export tersimpan.');
};

audioEl.addEventListener('change', () => {
    const file = audioEl.files && audioEl.files[0];
    state.audioFile = file || null;
    state.audioPath = null;
    state.audioName = file ? file.name : '';
    statusDetail.textContent = file
        ? `Audio dipilih: ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB).`
        : 'Audio tidak dipakai.';
});

async function uploadAudioForServer() {
    if (!state.audioFile) return null;
    const file = state.audioFile;
    const response = await fetch(`/api/audio?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Gagal mengunggah audio.');
    state.audioPath = data.path;
    return data.path;
}

async function startRender(entries, renderingIds, label) {
    if (state.currentJob && !['done', 'error', 'canceled'].includes(state.currentJob.state)) return;
    if (!entries.length) return;
    const engine = engineEl ? engineEl.value : 'browser';
    if (engine === 'browser') return startBrowserRender(entries, renderingIds, label);
    if (!state.serverAvailable) {
        showNotice('Server lokal tidak tersedia', 'Deployment ini tidak punya server render. Pilih mode Browser, atau jalankan npm start di komputer lalu buka localhost:4173.');
        return;
    }
    const settings = currentSettings();
    const items = entries.map(entry => ({
        name: kodeLabel(entry),
        downloadName: downloadBaseName(entry),
        code: entry.code
    }));

    state.renderingIds = renderingIds;
    renderingIds.forEach(id => state.renderedOutputs.delete(id));
    renderShortcuts();
    renderBtn.disabled = true;
    $('renderAllBtn').disabled = true;
    cancelBtn.hidden = false;
    document.body.classList.add('rendering');
    statusText.textContent = 'Mengirim job...';
    statusDetail.textContent = `Menyiapkan renderer lokal untuk ${label}...`;
    progressBar.style.width = '0%';
    progressText.textContent = '0%';
    resultsEl.innerHTML = '';
    try {
        const audioPath = await uploadAudioForServer();
        const response = await fetch('/api/render', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ...settings,
                designWidth: Math.max(240, Math.round(frame.clientWidth || 640)),
                designHeight: Math.max(135, Math.round(frame.clientHeight || 360)),
                audioPath,
                items
            })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Gagal membuat job.');
        state.currentJob = { id: data.jobId, state: 'queued' };
        pollJob();
    } catch (error) {
        state.renderingIds = [];
        resetRenderControls();
        statusText.textContent = 'Gagal';
        statusDetail.textContent = error.message;
        showNotice('Render gagal', error.message);
    }
}

async function startBrowserRender(entries, renderingIds, label) {
    if (!window.BrowserRenderer) {
        showNotice('Renderer browser belum siap', 'Modul render browser belum termuat. Coba refresh halaman ini.');
        return;
    }
    if (!window.BrowserRenderer.isSupported()) {
        showNotice('Browser tidak mendukung', 'Browser ini belum mendukung WebCodecs. Pakai Chrome/Edge terbaru, atau pilih server lokal.');
        return;
    }

    const settings = currentSettings();
    const controller = new AbortController();
    const job = {
        id: `browser-${uid()}`,
        state: 'rendering',
        phase: 'Merender di browser',
        detail: `Menyiapkan renderer browser untuk ${label}...`,
        progress: 0,
        format: 'mp4',
        error: null,
        results: entries.map((entry, index) => ({
            index,
            name: kodeLabel(entry),
            downloadName: downloadBaseName(entry),
            state: 'queued',
            progress: 0,
            error: null,
            url: null,
            bytes: 0
        }))
    };

    state.currentJob = job;
    state.abortController = controller;
    state.renderingIds = renderingIds.slice();
    renderingIds.forEach(id => state.renderedOutputs.delete(id));
    renderShortcuts();
    renderBtn.disabled = true;
    $('renderAllBtn').disabled = true;
    cancelBtn.hidden = false;
    cancelBtn.disabled = false;
    document.body.classList.add('rendering');
    updateJobUI(job);

    const designWidth = Math.max(240, Math.round(frame.clientWidth || 640));
    const designHeight = Math.max(135, Math.round(frame.clientHeight || 360));
    const warnings = [];
    let lastUiUpdate = 0;

    try {
        for (let index = 0; index < entries.length; index++) {
            if (controller.signal.aborted) throw new DOMException('Dibatalkan', 'AbortError');
            const entry = entries[index];
            const item = job.results[index];
            item.state = 'rendering';
            job.phase = `Merender ${kodeLabel(entry)}`;
            job.detail = 'Menyiapkan frame di browser...';
            updateJobUI(job);

            const output = await window.BrowserRenderer.render({
                code: entry.code,
                width: settings.width,
                height: settings.height,
                fps: settings.fps,
                duration: settings.duration,
                designWidth,
                designHeight,
                transparent: settings.transparent,
                audioFile: state.audioFile,
                signal: controller.signal,
                onProgress(progress) {
                    item.progress = progress.percent;
                    job.progress = ((index + progress.percent / 100) / entries.length) * 100;
                    const now = performance.now();
                    if (now - lastUiUpdate < 100 && progress.frame !== progress.totalFrames) return;
                    lastUiUpdate = now;
                    if (progress.phase === 'prepare') job.detail = 'Menyiapkan encoder browser...';
                    else if (progress.phase === 'audio') job.detail = 'Mengenkode audio...';
                    else job.detail = `${kodeLabel(entry)} • frame ${progress.frame}/${progress.totalFrames}${progress.phase === 'dom' ? ' • mode DOM (lebih lambat)' : ''}`;
                    updateJobUI(job);
                }
            });

            const url = URL.createObjectURL(output.blob);
            Object.assign(item, {
                state: 'done',
                progress: 100,
                url,
                bytes: output.blob.size,
                downloadName: downloadBaseName(entry)
            });
            warnings.push(...(output.warnings || []));
            state.renderedOutputs.set(renderingIds[index], {
                name: kodeLabel(entry),
                downloadName: downloadBaseName(entry),
                format: 'mp4',
                url,
                bytes: output.blob.size,
                index
            });
            job.progress = ((index + 1) / entries.length) * 100;
            renderShortcuts();
        }

        job.state = 'done';
        job.phase = 'Selesai';
        job.progress = 100;
        job.detail = `${entries.length} video siap diunduh dari browser.`;
        updateJobUI(job);
        if (warnings.length) showNotice('Render selesai dengan catatan', warnings.join('\n'));
    } catch (error) {
        const canceled = controller.signal.aborted || error.name === 'AbortError';
        job.state = canceled ? 'canceled' : 'error';
        job.phase = canceled ? 'Dibatalkan' : 'Gagal';
        job.error = canceled ? null : String(error.message || error);
        job.detail = canceled ? 'Render dihentikan.' : job.error;
        job.results.forEach(item => {
            if (item.state === 'rendering' || item.state === 'queued') {
                item.state = canceled ? 'canceled' : 'error';
                item.error = job.error || 'Dibatalkan';
            }
        });
        updateJobUI(job);
        if (!canceled) showNotice('Render gagal', job.error);
    } finally {
        state.abortController = null;
        resetRenderControls();
        updateDownloadButtons();
    }
}

renderBtn.onclick = async () => {
    const entry = activeCode();
    if (!entry) return;
    if (!entry.code.trim()) {
        showNotice('Kode kosong', 'Kode terpilih harus diisi sebelum dirender.');
        return;
    }
    await startRender([entry], [entry.id], kodeLabel(entry));
};

$('renderAllBtn').onclick = async () => {
    const entries = state.codes.filter(entry => entry.code.trim() && !state.renderedOutputs.has(entry.id));
    if (!entries.length) {
        showNotice('Tidak ada yang perlu dirender', 'Semua kode sudah dirender.');
        return;
    }
    await startRender(entries, entries.map(entry => entry.id), `${entries.length} kode belum dirender`);
};

cancelBtn.onclick = async () => {
    if (state.abortController) {
        cancelBtn.disabled = true;
        state.abortController.abort();
        statusDetail.textContent = 'Menghentikan render...';
        return;
    }
    const job = state.currentJob;
    if (!job) return;
    cancelBtn.disabled = true;
    try {
        await fetch(`/api/job/${encodeURIComponent(job.id)}/cancel`, { method: 'POST' });
        statusDetail.textContent = 'Menghentikan render...';
    } catch (error) {
        statusDetail.textContent = `Gagal membatalkan: ${error.message}`;
    }
};

function resetRenderControls() {
    renderBtn.disabled = false;
    cancelBtn.hidden = true;
    cancelBtn.disabled = false;
    state.renderingIds = [];
    document.body.classList.remove('rendering');
    renderShortcuts();
}

async function pollJob() {
    if (state.polling || !state.currentJob) return;
    state.polling = true;
    try {
        const response = await fetch(`/api/job/${encodeURIComponent(state.currentJob.id)}`);
        const job = await response.json();
        if (!response.ok) throw new Error(job.error || 'Job tidak ditemukan.');
        state.currentJob = job;
        updateJobUI(job);
        if (['done', 'error', 'canceled'].includes(job.state)) {
            resetRenderControls();
            if (job.state === 'error') showNotice('Render gagal', job.error || job.detail);
            return;
        }
    } catch (error) {
        statusDetail.textContent = `Status gagal dibaca: ${error.message}`;
    } finally {
        state.polling = false;
        if (state.currentJob && !['done', 'error', 'canceled'].includes(state.currentJob.state)) {
            setTimeout(pollJob, 500);
        }
    }
}

function updateJobUI(job) {
    const labels = {
        queued: 'Menunggu antrean',
        rendering: 'Merender',
        done: 'Selesai',
        error: 'Gagal',
        canceled: 'Dibatalkan'
    };
    statusText.textContent = labels[job.state] || job.state;
    statusDetail.textContent = job.detail || job.phase || '';
    const progress = Math.max(0, Math.min(100, Number(job.progress) || 0));
    progressBar.style.width = `${progress}%`;
    progressText.textContent = `${progress.toFixed(0)}%`;
    resultsEl.innerHTML = '';

    if (job.state === 'done' && state.renderingIds.length) {
        const ids = state.renderingIds;
        job.results.forEach((result, idx) => {
            if (result.state !== 'done' || !result.url) return;
            const id = ids[idx];
            if (!id) return;
            const entry = state.codes.find(item => item.id === id);
            state.renderedOutputs.set(id, {
                ...result,
                name: kodeLabel(entry),
                downloadName: result.downloadName || downloadBaseName(entry),
                format: job.format || 'mp4',
                jobId: job.id,
                index: result.index
            });
        });
        renderShortcuts();
    }

    job.results.forEach((item, idx) => {
        const group = el('div', 'result-group');
        group.append(el('div', 'result-group-title', item.name));
        const body = el('div', 'result-group-items');
        const line = el('div', 'result-head');
        const stateLabel = { queued: 'Menunggu', rendering: `Merender ${Math.round(item.progress || 0)}%`, done: 'Selesai', error: 'Gagal', canceled: 'Dibatalkan' }[item.state] || item.state;
        line.textContent = `${stateLabel}${item.bytes ? ' • ' + (item.bytes/1024/1024).toFixed(1) + ' MB' : ''}`;
        body.append(line);
        if (item.error) body.append(el('div', 'muted', item.error));
        if (item.url) {
            const actions = el('div', 'result-actions');
            const format = (job.format || 'mp4').toUpperCase();
            const renderedId = state.renderingIds[idx] || null;
            const renderedEntry = renderedId ? state.codes.find(code => code.id === renderedId) : null;
            const downloadName = item.downloadName || downloadBaseName(renderedEntry) || safeFileName(item.name);
            const link = el('a', null);
            link.href = item.url;
            link.download = `${downloadName}.${format.toLowerCase()}`;
            link.title = `Unduh ${format}`;
            link.setAttribute('aria-label', `Unduh ${format}`);
            link.innerHTML = `${icon('download')}<span>${format}</span>`;
            actions.append(link);
            body.append(actions);
        }
        group.append(body);
        resultsEl.append(group);
    });
}

function updateDownloadButtons() {
    const entry = activeCode();
    const selected = entry ? state.renderedOutputs.get(entry.id) : null;
    const downloadBtn = $('downloadSelectedBtn');
    const allBtn = $('downloadAllBtn');
    const renderAllBtn = $('renderAllBtn');
    if (!downloadBtn || !allBtn || !renderAllBtn) return;
    downloadBtn.disabled = !selected || !selected.url;
    const downloadLabel = entry ? `Unduh ${kodeLabel(entry)}` : 'Unduh kode';
    downloadBtn.title = downloadLabel;
    downloadBtn.setAttribute('aria-label', downloadLabel);
    allBtn.disabled = state.renderedOutputs.size === 0;
    const hasUnrendered = state.codes.some(item => item.code.trim() && !state.renderedOutputs.has(item.id));
    renderAllBtn.disabled = state.renderingIds.length > 0 || !hasUnrendered;
    const removeBtn = $('removeCodeBtn');
    if (removeBtn) removeBtn.disabled = state.codes.length <= 1;
}

function downloadRendered(output) {
    if (!output || !output.url) return;
    const ext = output.format === 'mov' ? 'mov' : 'mp4';
    const name = output.downloadName || safeFileName(output.name);
    const link = document.createElement('a');
    link.href = output.url;
    link.download = `${name}.${ext}`;
    document.body.append(link);
    link.click();
    link.remove();
}

$('downloadSelectedBtn').onclick = () => {
    const entry = activeCode();
    if (!entry) return;
    downloadRendered(state.renderedOutputs.get(entry.id));
};

$('downloadAllBtn').onclick = async () => {
    const outputs = [...state.renderedOutputs.values()].filter(output => output.url);
    for (const output of outputs) {
        downloadRendered(output);
        await new Promise(resolve => setTimeout(resolve, 180));
    }
};

$('promptCodeBtn').onclick = () => {
    $('promptModal').hidden = false;
    $('promptCopyStatus').textContent = '';
};
$('promptCloseBtn').onclick = () => { $('promptModal').hidden = true; };
$('promptModal').onclick = event => { if (event.target === $('promptModal')) $('promptModal').hidden = true; };

function buildPrompt() {
    const style = $('promptStyle').value;
    const animation = $('promptAnimation').value;
    const theme = $('promptTheme').value;
    const { width, height, fps, duration, transparent } = currentSettings();
    const avoid = $('promptAvoid').value.trim();
    return [
        'You are an expert motion designer and frontend animation engineer.',
        `Create one polished ${animation} motion graphic about ${theme} in a ${style} visual style, for a stock footage library.`,
        `The animation loop must last exactly ${duration} seconds and seamless from last frame back to first.`,
        `Target export: ${width}x${height}px, ${fps} fps.`,
        'Create an original concept. Do not imitate existing artwork, brands, logos, characters, or products.',
        'Do not show any visible text, letters, numbers, watermarks, or logo-like marks.',
        avoid ? `Avoid these concepts: ${avoid}.` : 'Choose a fresh visual metaphor, deliberate palette, and distinct motion pattern.',
        '',
        'OUTPUT CONTRACT:',
        '- Return only one complete runnable HTML document in one code block, no explanations.',
        '- Use only inline HTML, CSS and JavaScript. No external fonts, images, imports, modules, or network access.',
        '- Prefer Canvas 2D. Keep all constants inside the document.',
        '- Define window.renderFrame(timeMs, audioData) which draws the full deterministic frame for the given time in milliseconds.',
        '- Do not use requestAnimationFrame, Date, performance.now, Math.random, setTimeout, or setInterval for the rendered result.',
        '- Support audioData when present, but work with null/empty audioData.',
        transparent ? '- Use a transparent background and draw only foreground elements.' : '- Use a designed opaque background.',
        '- Keep the animation seamless and visually complete for the entire loop.',
        '',
        'Use this exact scaffold and replace only the scene drawing section:',
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}canvas{display:block;width:100%;height:100%}</style></head><body>',
        '<canvas id="scene"></canvas><script>',
        '(() => {',
        `  const LOOP_MS = ${duration} * 1000;`,
        '  const canvas = document.getElementById("scene");',
        '  const ctx = canvas.getContext("2d", {alpha:true});',
        '  let width = 1, height = 1;',
        '  function resize(){ width = Math.max(1, window.innerWidth || 1); height = Math.max(1, window.innerHeight || 1); const dpr = Math.min(2, window.devicePixelRatio || 1); canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr); ctx.setTransform(dpr,0,0,dpr,0,0); }',
        '  resize(); window.addEventListener("resize", resize);',
        '  function drawScene(timeMs, audioData){ const t = ((timeMs % LOOP_MS) + LOOP_MS) % LOOP_MS; ctx.clearRect(0,0,width,height); /* draw scene here */ }',
        '  window.renderFrame = (timeMs, audioData) => drawScene(timeMs, audioData);',
        '})();',
        '<\/script></body></html>',
        '',
        'Now output the complete HTML document only.'
    ].join('\n');
}

$('promptGenerateBtn').onclick = async () => {
    const prompt = buildPrompt();
    $('promptOutput').value = prompt;
    try {
        await navigator.clipboard.writeText(prompt);
        $('promptCopyStatus').textContent = 'Master prompt berhasil disalin ke clipboard.';
    } catch {
        $('promptOutput').select();
        document.execCommand('copy');
        $('promptCopyStatus').textContent = 'Master prompt dibuat. Tekan Ctrl+C jika belum tersalin.';
    }
};

$('apiSettingsBtn').onclick = () => {
    let saved = {};
    try { saved = JSON.parse(readStored(API_KEY, LEGACY_KEYS.api) || '{}'); } catch { saved = {}; }
    $('apiProvider').value = saved.provider || 'openai';
    $('apiEndpoint').value = apiEndpoints[$('apiProvider').value];
    $('apiKeys').value = saved.keys || '';
    $('apiModel').value = saved.model || '';
    $('apiSaveStatus').textContent = '';
    $('apiModal').hidden = false;
};
$('apiProvider').onchange = () => { $('apiEndpoint').value = apiEndpoints[$('apiProvider').value]; };
$('apiCloseBtn').onclick = () => { $('apiModal').hidden = true; };
$('apiCloseBottom').onclick = () => { $('apiModal').hidden = true; };
$('apiModal').onclick = event => { if (event.target === $('apiModal')) $('apiModal').hidden = true; };
$('apiSaveBtn').onclick = () => {
    localStorage.setItem(API_KEY, JSON.stringify({
        provider: $('apiProvider').value,
        keys: $('apiKeys').value,
        model: $('apiModel').value
    }));
    $('apiSaveStatus').textContent = 'Tersimpan lokal di browser ini.';
};

function bindSplitter(splitter, leftPanel, rightPanel, leftVar, rightVar, minLeft, minRight) {
    if (!splitter) return;
    splitter.addEventListener('pointerdown', event => {
        if (window.matchMedia('(max-width: 1220px)').matches) return;
        event.preventDefault();
        const startX = event.clientX;
        const startLeft = leftPanel.getBoundingClientRect().width;
        const startRight = rightPanel.getBoundingClientRect().width;
        document.body.classList.add('resizing-panels');
        splitter.setPointerCapture(event.pointerId);
        const move = moveEvent => {
            const delta = moveEvent.clientX - startX;
            const left = Math.max(minLeft, startLeft + delta);
            const right = Math.max(minRight, startRight - delta);
            wrap.style.setProperty(leftVar, `${left}px`);
            wrap.style.setProperty(rightVar, `${right}px`);
        };
        const up = () => {
            document.body.classList.remove('resizing-panels');
            splitter.removeEventListener('pointermove', move);
            splitter.removeEventListener('pointerup', up);
            splitter.removeEventListener('pointercancel', up);
        };
        splitter.addEventListener('pointermove', move);
        splitter.addEventListener('pointerup', up);
        splitter.addEventListener('pointercancel', up);
    });
}
bindSplitter($('codePreviewSplitter'), $('code'), $('preview-panel'), '--code-panel-width', '--preview-panel-width', 300, 420);
bindSplitter($('previewSettingsSplitter'), $('preview-panel'), $('settings'), '--preview-panel-width', '--settings-panel-width', 420, 280);

async function init() {
    let codes = null;
    let savedSettings = null;
    try { codes = JSON.parse(readStored(WORK_KEY, LEGACY_KEYS.work) || 'null'); } catch { codes = null; }
    try { savedSettings = JSON.parse(readStored(SETTINGS_KEY, LEGACY_KEYS.settings) || 'null'); } catch { savedSettings = null; }

    if (savedSettings && typeof savedSettings === 'object') {
        if (savedSettings.width) widthEl.value = String(savedSettings.width);
        if (savedSettings.height) heightEl.value = String(savedSettings.height);
        if (savedSettings.fps) fpsEl.value = String(savedSettings.fps);
        if (savedSettings.duration) durationEl.value = String(savedSettings.duration);
        if (savedSettings.format) outputFormatEl.value = savedSettings.format;
        if (savedSettings.encoder && encoderEl) encoderEl.value = savedSettings.encoder;
        if (savedSettings.engine && engineEl) engineEl.value = savedSettings.engine;
        transparentEl.checked = Boolean(savedSettings.transparent);
    }

    let template = '<!doctype html><html><body></body></html>';
    try {
        const response = await fetch('./template.html');
        if (response.ok) template = await response.text();
    } catch { /* fallback */ }

    const oldDefault = /Airskyy Motion Studio — Kinetic Typography|AIRSKYY STUDIO/i;
    const savedIsOldDefault = Array.isArray(codes) && codes.length === 1
        && typeof codes[0].code === 'string' && oldDefault.test(codes[0].code);
    const usable = Array.isArray(codes) && codes.length && codes.every(item => typeof item.code === 'string');

    if (usable && !savedIsOldDefault) {
        state.codes = codes.map(item => ({
            id: uid(),
            name: item.name || '',
            title: item.title || '',
            code: item.code,
            visible: true
        }));
        state.activeId = state.codes[0].id;
        renderCodeList();
    } else {
        addCode(template);
        if (savedIsOldDefault) {
            localStorage.setItem(WORK_KEY, JSON.stringify(state.codes.map(item => ({
                name: item.name, title: item.title || '', code: item.code, visible: true
            }))));
        }
    }

    try {
        const clockResponse = await fetch('./virtual-clock.js');
        if (clockResponse.ok) state.virtualClockScript = await clockResponse.text();
    } catch { /* preview tetap berjalan tanpa clock tambahan */ }
    state.previewEnabled = localStorage.getItem(PREVIEW_KEY) !== 'false';
    setPreviewEnabled(state.previewEnabled);

    updateSettingsUI();

    try {
        const response = await fetch('/api/health');
        const health = await response.json();
        if (!response.ok || !health.ok) throw new Error('Engine tidak tersedia');
        state.serverAvailable = true;
        $('engineStatus').textContent = 'Engine server aktif';
        $('engineStatus').title = `Chrome: ${health.chrome}\nFFmpeg: ${health.ffmpeg}`;
    } catch {
        state.serverAvailable = false;
        $('engineStatus').textContent = 'Mode browser • render di komputer kamu';
        $('engineStatus').title = 'Tidak ada server render. Semua render berjalan di browser.';
        if (engineEl) {
            engineEl.value = 'browser';
            const serverOption = engineEl.querySelector('option[value="server"]');
            if (serverOption) {
                serverOption.disabled = true;
                serverOption.textContent = 'Server lokal • tidak tersedia';
            }
        }
    }
    updateSettingsUI();
}

init();

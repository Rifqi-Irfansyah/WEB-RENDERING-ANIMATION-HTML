'use strict';

/*
 * Top donation board (bottom-right).
 * Data comes from ./assets/top-donations.json:
 *   [{ "name": "Budi", "amount": 50000 }]
 * Maximum 10 entries are shown, sorted by amount (descending).
 */
(() => {
    const MAX_ITEMS = 10;
    const API_URL = './api/donations';
    const DATA_URL = './assets/top-donations.json';
    const COLLAPSE_KEY = 'rifqi-donation-board-collapsed-v1';

    const board = document.getElementById('donationBoard');
    if (!board) return;
    const list = document.getElementById('donationBoardList');
    const empty = document.getElementById('donationBoardEmpty');
    const toggle = document.getElementById('donationBoardToggle');
    const body = document.getElementById('donationBoardBody');

    function formatAmount(value) {
        const number = Number(value);
        if (!Number.isFinite(number) || number <= 0) return '';
        return 'Rp ' + number.toLocaleString('id-ID');
    }

    function render(entries) {
        const items = (Array.isArray(entries) ? entries : [])
            .filter(entry => entry && entry.name)
            .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
            .slice(0, MAX_ITEMS);

        list.textContent = '';
        for (const [index, entry] of items.entries()) {
            const item = document.createElement('li');
            item.className = 'donation-item';

            const rank = document.createElement('span');
            rank.className = 'donation-rank';
            rank.textContent = String(index + 1);

            const info = document.createElement('span');
            info.className = 'donation-info';

            const name = document.createElement('span');
            name.className = 'donation-name';
            name.textContent = String(entry.name);

            const amount = document.createElement('span');
            amount.className = 'donation-amount';
            amount.textContent = formatAmount(entry.amount);

            info.append(name);
            if (amount.textContent) info.append(amount);
            item.append(rank, info);
            list.append(item);
        }

        list.hidden = items.length === 0;
        empty.hidden = items.length > 0;
    }

    function setCollapsed(collapsed) {
        body.hidden = collapsed;
        toggle.textContent = collapsed ? '+' : '−';
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.title = collapsed ? 'Tampilkan' : 'Sembunyikan';
        try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* ignore */ }
    }

    toggle.addEventListener('click', () => setCollapsed(!body.hidden));

    let collapsed = false;
    try { collapsed = localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { /* ignore */ }
    setCollapsed(collapsed);

    function loadFallback() {
        return fetch(DATA_URL, { cache: 'no-store' })
            .then(response => (response.ok ? response.json() : []))
            .catch(() => []);
    }

    fetch(API_URL, { cache: 'no-store' })
        .then(response => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
        })
        .then(items => (Array.isArray(items) ? items : loadFallback()))
        .catch(loadFallback)
        .then(render);
})();

'use strict';

/*
 * Proxy for the Trakteer public API.
 * Returns the top 10 supporters of the current month (Asia/Jakarta).
 * The API key stays server-side in the TRAKTEER_API_KEY env var.
 */
const API_URL = 'https://api.trakteer.id/v1/public/supports';
const MAX_PAGES = 10;
const PAGE_SIZE = 10;

function currentMonth() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(new Date());
    const get = type => (parts.find(part => part.type === type) || {}).value || '';
    return `${get('year')}-${get('month')}`;
}

function sendJson(res, status, data, cacheControl) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cacheControl || 'no-store');
    res.end(JSON.stringify(data));
}

module.exports = async (req, res) => {
    const apiKey = process.env.TRAKTEER_API_KEY;
    if (!apiKey) return sendJson(res, 200, []);

    try {
        const month = currentMonth();
        const totals = new Map();

        for (let page = 1; page <= MAX_PAGES; page++) {
            const response = await fetch(`${API_URL}?limit=${PAGE_SIZE}&page=${page}`, {
                headers: {
                    key: apiKey,
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest'
                }
            });
            if (!response.ok) throw new Error(`Trakteer API HTTP ${response.status}`);
            const payload = await response.json();
            const data = (payload && payload.result && payload.result.data) || [];

            for (const item of data) {
                if (!String(item.updated_at || '').startsWith(month)) continue;
                const name = String(item.supporter_name || 'Anonim').trim() || 'Anonim';
                totals.set(name, (totals.get(name) || 0) + (Number(item.amount) || 0));
            }

            const pagination = payload && payload.result && payload.result.meta && payload.result.meta.pagination;
            const lastPage = pagination && (
                pagination.last_page ||
                (pagination.per_page ? Math.ceil(pagination.total / pagination.per_page) : 1)
            );
            if (data.length < PAGE_SIZE || (lastPage && page >= lastPage)) break;
        }

        const top = [...totals.entries()]
            .map(([name, amount]) => ({ name, amount }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 10);

        // Cache at the edge for 5 minutes; the widget does not need real-time data.
        return sendJson(res, 200, top, 's-maxage=300, stale-while-revalidate=600');
    } catch (error) {
        console.error('trakteer proxy error:', error.message);
        return sendJson(res, 200, []);
    }
};

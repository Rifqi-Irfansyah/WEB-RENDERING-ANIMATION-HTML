'use strict';

const path = require('node:path');
const puppeteer = require('puppeteer-core');

(async () => {
    const browser = await puppeteer.launch({
        executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        headless: true,
        args: ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files']
    });
    try {
        const page = await browser.newPage();
        const fileUrl = 'file:///' + path.resolve(__dirname, 'guide.html').replace(/\\/g, '/');
        await page.goto(fileUrl, { waitUntil: 'networkidle0' });
        const output = path.join(__dirname, 'Panduan-Membuat-Video-MP4.pdf');
        await page.pdf({
            path: output,
            format: 'A4',
            printBackground: true,
            preferCSSPageSize: true
        });
        console.log('PDF dibuat:', output);
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const HTMLtoDOCX = require('html-to-docx');

const WORD_CSS = `
  body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; color: #1a2332; line-height: 1.5; }
  h1 { font-size: 22pt; color: #0f766e; margin: 0 0 6pt; }
  h2 { font-size: 15pt; color: #0f766e; border-bottom: 1px solid #0f766e; margin: 18pt 0 6pt; }
  h3 { font-size: 12pt; margin: 12pt 0 4pt; }
  h4 { font-size: 11pt; margin: 0 0 3pt; }
  p { margin: 5pt 0; }
  ul, ol { margin: 5pt 0; }
  li { margin: 2pt 0; }
  .lead { color: #5a6b80; font-size: 11pt; }
  .badge { display: inline-block; border: 1px solid #d8e0ea; padding: 1px 8px; margin: 0 4px 4px 0; font-size: 9pt; color: #5a6b80; }
  .header { background: #0f766e; color: #ffffff; padding: 14pt 16pt; }
  .header h1 { color: #ffffff; }
  .header .lead { color: #d1fae5; }
  .header .badge { color: #ecfdf5; border-color: #99f6e4; }
  .step { border: 1px solid #d8e0ea; padding: 8pt 10pt; margin: 8pt 0; }
  .num { color: #0f766e; font-weight: bold; }
  .callout { background: #e6f4f1; border-left: 3px solid #0f766e; padding: 6pt 10pt; margin: 8pt 0; }
  .callout.warn { background: #fef3e2; border-left-color: #b45309; }
  .callout p { margin: 0; }
  pre { background: #f1f5f9; color: #0f172a; font-family: Consolas, monospace; font-size: 9pt; padding: 8pt; margin: 6pt 0; }
  code.inline { background: #eef2f7; font-family: Consolas, monospace; font-size: 9pt; }
  .shot img { width: 100%; }
  .caption { color: #5a6b80; font-size: 9pt; margin: 2pt 0 8pt; }
  table { border-collapse: collapse; width: 100%; font-size: 10pt; }
  th, td { border: 1px solid #d8e0ea; padding: 4pt 6pt; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  .mini { border: 1px solid #d8e0ea; padding: 6pt 8pt; margin: 4pt 0; }
  .mini p { margin: 0; color: #5a6b80; font-size: 10pt; }
  .footer { border-top: 1px solid #d8e0ea; margin-top: 16pt; padding-top: 6pt; color: #5a6b80; font-size: 9pt; }
  .kbd { background: #f1f5f9; border: 1px solid #d8e0ea; font-family: Consolas, monospace; font-size: 9pt; padding: 0 3pt; }
`;

(async () => {
    const sourcePath = path.join(__dirname, 'guide.html');
    const imagePath = path.join(__dirname, 'webapp.png');
    const outputPath = path.join(__dirname, 'Panduan-Membuat-Video-MP4.docx');

    let html = fs.readFileSync(sourcePath, 'utf8');

    // Embed the screenshot as a data URI (html-to-docx needs base64 images).
    if (fs.existsSync(imagePath)) {
        const base64 = fs.readFileSync(imagePath).toString('base64');
        html = html.replace('src="webapp.png"', `src="data:image/png;base64,${base64}"`);
    }

    // Swap the print CSS for a Word-friendly subset.
    html = html.replace(/<style>[\s\S]*?<\/style>/, `<style>${WORD_CSS}</style>`);

    const buffer = await HTMLtoDOCX(html, null, {
        footer: false,
        header: false,
        pageNumber: false,
        table: { row: { cantSplit: true } }
    });
    fs.writeFileSync(outputPath, buffer);
    console.log('Word dibuat:', outputPath);
})().catch(error => {
    console.error(error);
    process.exit(1);
});

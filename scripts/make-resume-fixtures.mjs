// Regenerates fixtures/resumes/* from fixtures/resumes/src/ (HTML for PDFs, RTF for DOCX so tabs survive). macOS only (textutil for DOCX).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const dir = new URL('../fixtures/resumes/', import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage();
for (const name of ['a-single-column', 'b-two-column', 'd-latex-style']) {
  await page.goto(`file://${dir}src/${name}.html`);
  await page.pdf({ path: `${dir}${name}.pdf`, format: 'Letter', printBackground: true, preferCSSPageSize: true });
}
await browser.close();
execFileSync('textutil', ['-convert', 'docx', `${dir}src/c-docx.rtf`, '-output', `${dir}c-docx.docx`]);
console.log('fixtures written');

import { docxHtmlToLines, extractPdf, type Line, type PdfJs } from './lines';
import { parseResume, type ParseResult } from './parse';

// Extension pages only. pdf.js and mammoth are loaded on first use so Settings opens without them.
// The worker is bundled with the extension, so parsing never touches the network.
async function toLines(file: File, data: ArrayBuffer): Promise<Line[] | null> {
  if (/\.pdf$/i.test(file.name)) {
    const [pdfjs, { default: workerUrl }] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    return extractPdf(data, pdfjs as unknown as PdfJs);
  }
  if (/\.docx$/i.test(file.name)) {
    const { default: mammoth } = await import('mammoth');
    return docxHtmlToLines((await mammoth.convertToHtml({ arrayBuffer: data })).value);
  }
  return null;
}

// `text` is the extracted plain text, kept for the "Parse with Claude" preview.
export async function readResume(file: File): Promise<ParseResult & { text: string }> {
  const data = await file.arrayBuffer();
  const lines = await toLines(file, data);
  if (!lines) throw new Error('Use a PDF or DOCX file');
  return { ...parseResume(lines), text: lines.map((l) => (l.bullet ? `• ${l.text}` : l.text)).join('\n') };
}

// Plain text of a paper, poster or abstract, for the Background library.
export async function readText(file: File): Promise<string> {
  if (/\.(txt|md)$/i.test(file.name)) return file.text();
  const data = await file.arrayBuffer();
  const lines = await toLines(file, data);
  if (!lines) throw new Error('Use a PDF, DOCX, TXT or MD file');
  // Blank lines between paragraphs-ish breaks (a line that ends a sentence) so passages split sensibly.
  return lines.map((l) => l.text + (/[.!?:]$/.test(l.text) ? '\n' : '')).join('\n');
}

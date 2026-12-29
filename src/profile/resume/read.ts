import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import { docxHtmlToLines, extractPdf, type PdfJs } from './lines';
import { parseResume, type ParseResult } from './parse';

// Extension pages only. The worker is bundled with the extension, so parsing never touches the network.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function readResume(file: File): Promise<ParseResult> {
  const data = await file.arrayBuffer();
  if (/\.pdf$/i.test(file.name)) return parseResume(await extractPdf(data, pdfjs as unknown as PdfJs));
  if (/\.docx$/i.test(file.name))
    return parseResume(docxHtmlToLines((await mammoth.convertToHtml({ arrayBuffer: data })).value));
  throw new Error('Use a PDF or DOCX file');
}

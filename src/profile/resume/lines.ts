// A logical resume line: wrapped bullet lines are already joined. `\t` marks a wide gap (right-aligned dates etc.).
export interface Line {
  text: string;
  bullet: boolean;
}

export const GLYPH = /^\s*[•●▪◦‣■□➢►✓*–-](?:\s+|$)/;

export interface PdfItem {
  str: string;
  x: number;
  y: number; // baseline, from the bottom of the page
  w: number;
  h: number;
}

interface PhysLine {
  text: string;
  x0: number;
  x1: number;
}

// Two-column layouts: find an x with (almost) no text crossing it and real text on both sides.
function splitColumns(items: PdfItem[], pageWidth: number): PdfItem[][] {
  const chars = (xs: PdfItem[]) => xs.reduce((n, i) => n + i.str.length, 0);
  const total = chars(items);
  let best: { x: number; cross: number } | null = null;
  for (let x = pageWidth * 0.2; x <= pageWidth * 0.8; x += 2) {
    const left = chars(items.filter((i) => i.x + i.w <= x));
    const right = chars(items.filter((i) => i.x >= x));
    const cross = total - left - right;
    if (cross <= total * 0.03 && left >= total * 0.15 && right >= total * 0.2 && (!best || cross < best.cross))
      best = { x, cross };
  }
  if (!best) return [items];
  const cut = best.x;
  return [items.filter((i) => i.x < cut), items.filter((i) => i.x >= cut)];
}

function physicalLines(items: PdfItem[]): PhysLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: PdfItem[][] = [];
  for (const it of sorted) {
    const g = groups.at(-1);
    if (g && Math.abs(g[0]!.y - it.y) <= Math.max(2, g[0]!.h * 0.5)) g.push(it);
    else groups.push([it]);
  }
  return groups.map((g) => {
    g.sort((a, b) => a.x - b.x);
    let text = '';
    for (let i = 0; i < g.length; i++) {
      const it = g[i]!;
      if (i > 0) {
        const prev = g[i - 1]!;
        const gap = it.x - (prev.x + prev.w);
        const h = Math.max(prev.h, it.h);
        if (gap > 2 * h) text += '\t';
        else if (gap > 0.15 * h && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' ';
      }
      text += it.str;
    }
    return { text: text.replace(/ +/g, ' ').trim(), x0: g[0]!.x, x1: Math.max(...g.map((i) => i.x + i.w)) };
  });
}

function logicalLines(phys: PhysLine[]): Line[] {
  if (phys.length === 0) return [];
  const left = Math.min(...phys.map((p) => p.x0));
  const right = Math.max(...phys.map((p) => p.x1));
  const glyphMode = phys.some((p) => GLYPH.test(p.text));
  const out: Line[] = [];
  const full = (l: PhysLine) => l.x1 >= right - Math.max(12, (right - left) * 0.15);
  let prev: PhysLine | null = null;
  let startX = left; // where the current logical line began
  for (const p of phys) {
    const last = out.at(-1);
    const indented = p.x0 - left >= 6;
    if (GLYPH.test(p.text)) {
      out.push({ text: p.text.replace(GLYPH, ''), bullet: true });
      startX = p.x0;
    } else if (indented && last?.bullet && prev && (glyphMode || (full(prev) && !/[.!?]$/.test(prev.text))))
      // Without glyphs, a wrapped bullet line follows a full line that didn't end a sentence.
      last.text += (last.text.endsWith('-') ? '' : ' ') + p.text;
    else if (glyphMode && last && !last.bullet && prev && p.x0 - startX >= 6 && full(prev))
      // Hanging indent (citations, awards): the paragraph's later lines sit right of its first line.
      last.text += (last.text.endsWith('-') ? '' : ' ') + p.text;
    else {
      out.push({ text: p.text, bullet: indented && !glyphMode });
      startX = p.x0;
    }
    prev = p;
  }
  return out;
}

export function pdfItemsToLines(pages: { width: number; items: PdfItem[] }[]): Line[] {
  return pages.flatMap(({ width, items }) => {
    const real = items.filter((i) => i.str.trim() !== '');
    return splitColumns(real, width).flatMap((col) => logicalLines(physicalLines(col)));
  });
}

// Minimal slice of pdfjs we use, so tests can pass the Node build and the extension the browser build.
export interface PdfJs {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        view: number[];
        getTextContent(): Promise<{ items: unknown[] }>;
      }>;
    }>;
  };
}

export async function extractPdf(data: ArrayBuffer, pdfjs: PdfJs): Promise<Line[]> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    pages.push({
      width: page.view[2]! - page.view[0]!,
      items: (items as { str?: string; transform?: number[]; width?: number; height?: number }[])
        .filter((i) => typeof i.str === 'string' && i.transform)
        .map((i) => ({ str: i.str!, x: i.transform![4]!, y: i.transform![5]!, w: i.width ?? 0, h: i.height ?? 0 })),
    });
  }
  return pdfItemsToLines(pages);
}

// DOCX via mammoth's HTML: list items and glyph-led paragraphs are bullets.
export function docxHtmlToLines(html: string): Line[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.body.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6')]
    .filter((el) => !el.querySelector('p, li'))
    .map((el) => {
      // A bold run followed by more text ("**Acme** Seattle, WA") is a field boundary, like a tab.
      el.querySelectorAll('strong').forEach((b) => b.nextSibling && b.after('\t'));
      const text = (el.textContent ?? '').trim();
      const glyph = GLYPH.test(text);
      return { text: (glyph ? text.replace(GLYPH, '') : text).trim(), bullet: glyph || el.tagName === 'LI' };
    })
    .filter((l) => l.text !== '');
}

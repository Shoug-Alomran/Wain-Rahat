/**
 * Rebuild a table from PDF text positions. PDFs have no table structure, only
 * text drawn at x/y coordinates, so we:
 *   1. group text items into lines by their y position,
 *   2. find the header line (Date / Description / Debit / Credit …),
 *   3. assign every later item to the column whose header is closest in x.
 * Each page re-anchors on its own header when it repeats one.
 *
 * Pure: takes plain items (from pdf.js getTextContent) and is unit-tested.
 */
import { headerScore, type Table } from "./parse";

export interface PdfItem {
  str: string;
  /** Left edge, baseline y (PDF units, y grows upwards), width, height. */
  x: number;
  y: number;
  w: number;
  h: number;
}

type Line = PdfItem[];

const ARABIC = /[؀-ۿ]/;

/** Group items into lines (top to bottom), items left to right. */
export function toLines(items: PdfItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const line = lines[lines.length - 1];
    const tol = Math.max(2, (item.h || 8) * 0.45);
    if (line && Math.abs(line[0].y - item.y) <= tol) line.push(item);
    else lines.push([item]);
  }
  for (const l of lines) l.sort((a, b) => a.x - b.x);
  return lines;
}

/** Join items into text, in reading order (right-to-left for Arabic). */
function joinText(items: PdfItem[]): string {
  const rtl = items.filter((i) => ARABIC.test(i.str)).length > items.length / 2;
  const ordered = [...items].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));
  return ordered
    .map((i) => i.str.trim())
    .filter(Boolean)
    .join(" ");
}

/** Split a line into cells wherever the horizontal gap is wide. */
export function splitByGaps(line: Line): Array<{ text: string; center: number }> {
  const cells: Line[] = [];
  for (const item of line) {
    const cell = cells[cells.length - 1];
    const prev = cell?.[cell.length - 1];
    const charW = prev ? prev.w / Math.max(1, prev.str.length) : 0;
    const gap = prev ? item.x - (prev.x + prev.w) : Infinity;
    if (cell && gap <= Math.max(3, charW * 1.5)) cell.push(item);
    else cells.push([item]);
  }
  return cells.map((c) => ({ text: joinText(c), center: (c[0].x + c[c.length - 1].x + c[c.length - 1].w) / 2 }));
}

/** Pages of items → a table whose columns follow the header line. */
export function pdfToTable(pages: PdfItem[][]): Table {
  const table: Table = [];
  let anchors: number[] | null = null;

  for (const page of pages) {
    for (const line of toLines(page)) {
      const cells = splitByGaps(line);
      const texts = cells.map((c) => c.text);
      if (headerScore(texts) >= 2) {
        anchors = cells.map((c) => c.center);
        table.push(texts);
        continue;
      }
      if (!anchors) {
        table.push(texts);
        continue;
      }
      // Assign each item to the nearest header column.
      const buckets: PdfItem[][] = anchors.map(() => []);
      for (const item of line) {
        const center = item.x + item.w / 2;
        let best = 0;
        for (let i = 1; i < anchors.length; i++) {
          if (Math.abs(anchors[i] - center) < Math.abs(anchors[best] - center)) best = i;
        }
        buckets[best].push(item);
      }
      table.push(buckets.map(joinText));
    }
  }
  return table;
}

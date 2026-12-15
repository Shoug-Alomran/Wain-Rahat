/**
 * Read a statement file in the browser (the file never leaves the device):
 * CSV/TXT, Excel (.xlsx/.xls) and PDF. Heavy libraries load only when needed.
 * Returns one table per sheet/document.
 */
import { decodeText, parseCsv } from "./csv";
import type { Table } from "./parse";
import { pdfToTable, type PdfItem } from "./pdf-layout";

export interface ReadResult {
  kind: "csv" | "excel" | "pdf";
  sheets: Array<{ name: string; table: Table }>;
}

export class PdfPasswordError extends Error {
  constructor(public incorrect: boolean) {
    super(incorrect ? "incorrect_password" : "password_required");
  }
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

const pad = (n: number) => String(n).padStart(2, "0");

/** Excel cell → string. Dates become "YYYY-MM-DD[ HH:mm]" (no time zone shift). */
function cellText(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const date = `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    return v.getHours() || v.getMinutes() ? `${date} ${pad(v.getHours())}:${pad(v.getMinutes())}` : date;
  }
  return v == null ? "" : String(v);
}

export async function readStatementFile(file: File, password?: string): Promise<ReadResult> {
  if (file.size > MAX_FILE_BYTES) throw new Error("file_too_large");
  const name = file.name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    return { kind: "pdf", sheets: [{ name: file.name, table: await readPdf(bytes, password) }] };
  }
  if (/\.(xlsx|xlsm|xls)$/.test(name)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(bytes, { type: "array", cellDates: true, dense: true });
    return {
      kind: "excel",
      sheets: wb.SheetNames.map((sheetName) => {
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: "", blankrows: false });
        return { name: sheetName, table: rows.map((r) => r.map(cellText)) };
      }),
    };
  }
  return { kind: "csv", sheets: [{ name: file.name, table: parseCsv(decodeText(bytes)) }] };
}

async function readPdf(bytes: Uint8Array, password?: string): Promise<Table> {
  const pdfjs = await import("pdfjs-dist");
  // Served from our origin (copied to /public by scripts/copy-pdf-worker.mjs).
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const task = pdfjs.getDocument({ data: bytes, password, disableFontFace: true, useSystemFonts: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    if (e instanceof pdfjs.PasswordException) {
      throw new PdfPasswordError(e.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw e;
  }

  const pages: PdfItem[][] = [];
  for (let p = 1; p <= Math.min(doc.numPages, 200); p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: PdfItem[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]) });
    }
    pages.push(items);
    page.cleanup();
  }
  await task.destroy();
  return pdfToTable(pages);
}

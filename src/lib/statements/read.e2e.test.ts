import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { findHeader, rowsFromTable, closingBalance } from "./parse";
import { readStatementFile } from "./read";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { GlobalWorkerOptions } from "pdfjs-dist";

// In Node (tests), point pdf.js at the installed worker file.
GlobalWorkerOptions.workerSrc = pathToFileURL(createRequire(import.meta.url).resolve("pdfjs-dist/build/pdf.worker.min.mjs")).href;

/** A tiny real PDF with text drawn at table positions (Helvetica). */
function makePdf(lines: Array<[number, number, string]>): Uint8Array {
  const content = lines.map(([x, y, s]) => `BT /F1 9 Tf ${x} ${y} Td (${s}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

describe("readStatementFile (real files)", () => {
  it("reads an Excel statement with real date cells", async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ["كشف حساب"],
      ["التاريخ", "البيان", "مدين", "دائن", "الرصيد"],
      [new Date(2025, 2, 2), "شراء مدى جاهز", 45.5, "", 954.5],
      [new Date(2025, 2, 3), "راتب", "", 9000, 9954.5],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Statement");
    for (const ext of ["xlsx", "xls"] as const) {
      const bytes = XLSX.write(wb, { type: "array", bookType: ext === "xls" ? "biff8" : "xlsx" });
      const res = await readStatementFile(new File([bytes], `s.${ext}`));
      const table = res.sheets[0].table;
      const h = findHeader(table)!;
      const { rows } = rowsFromTable(table, h.row, h.mapping, { order: "DMY", amountSign: "negative-out" });
      expect(rows.map((r) => [r.type, r.amount, r.kind])).toEqual([
        ["expense", 45.5, "purchase"],
        ["income", 9000, "deposit"],
      ]);
      expect(closingBalance(rows)?.amount).toBe(9954.5);
    }
  });

  it("reads a Windows-1256 CSV", async () => {
    // "التاريخ,البيان,المبلغ" header in cp1256 + one row
    const header = [0xc7, 0xe1, 0xca, 0xc7, 0xd1, 0xed, 0xce, 0x2c, 0xc7, 0xe1, 0xc8, 0xed, 0xc7, 0xe4, 0x2c, 0xc7, 0xe1, 0xe3, 0xc8, 0xe1, 0xdb];
    const row = [...new TextEncoder().encode("\n02/03/2025,JAHEZ,-45.50")];
    const res = await readStatementFile(new File([new Uint8Array([...header, ...row])], "s.csv"));
    expect(res.sheets[0].table[0]).toEqual(["التاريخ", "البيان", "المبلغ"]);
    const h = findHeader(res.sheets[0].table)!;
    expect(rowsFromTable(res.sheets[0].table, h.row, h.mapping, { order: "DMY", amountSign: "negative-out" }).rows[0].amount).toBe(45.5);
  });

  it("reads a text PDF into aligned columns", async () => {
    const pdf = makePdf([
      [40, 700, "Date"], [120, 700, "Description"], [330, 700, "Debit"], [400, 700, "Credit"], [470, 700, "Balance"],
      [40, 680, "02/03/2025"], [120, 680, "POS JAHEZ RIYADH"], [335, 680, "45.50"], [472, 680, "954.50"],
      [40, 660, "03/03/2025"], [120, 660, "SALARY"], [398, 660, "9,000.00"], [468, 660, "9,954.50"],
    ]);
    const res = await readStatementFile(new File([new Uint8Array(pdf)], "s.pdf", { type: "application/pdf" }));
    const table = res.sheets[0].table;
    const h = findHeader(table)!;
    const { rows } = rowsFromTable(table, h.row, h.mapping, { order: "DMY", amountSign: "negative-out", mergeContinuation: true });
    expect(rows.map((r) => [r.type, r.amount, r.merchant])).toEqual([
      ["expense", 45.5, "JAHEZ RIYADH"],
      ["income", 9000, "SALARY"],
    ]);
  });
});

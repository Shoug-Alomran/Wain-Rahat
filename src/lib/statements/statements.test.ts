import { describe, expect, it } from "vitest";
import { toLocalInputValue } from "@/lib/dates";
import { decodeText, parseCsv } from "./csv";
import {
  closingBalance,
  detectDateOrder,
  findHeader,
  merchantFromDescription,
  parseAmount,
  parseStatementDate,
  rowsFromTable,
} from "./parse";
import { pdfToTable, type PdfItem } from "./pdf-layout";

const riyadh = (iso: string) => toLocalInputValue(new Date(iso)).replace("T", " ");

describe("parseAmount", () => {
  it.each([
    ["1,250.00", 1250],
    ["(45.50)", -45.5],
    ["45.50-", -45.5],
    ["-45.50", -45.5],
    ["45.50 DR", -45.5],
    ["45.50 CR", 45.5],
    ["١٬٢٥٠٫٠٠", 1250],
    ["SAR 12", 12],
    ["12.00 ر.س", 12],
    [1234.5, 1234.5],
  ])("%s → %s", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it("returns null for empty cells and text", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("-")).toBeNull();
    expect(parseAmount("Opening")).toBeNull();
  });
});

describe("parseStatementDate", () => {
  it("reads day-first numeric dates as date-only at noon Riyadh", () => {
    const r = parseStatementDate("13/02/2025", "DMY")!;
    expect(riyadh(r.date.toISOString())).toBe("2025-02-13 12:00");
    expect(r.dateOnly).toBe(true);
  });

  it("keeps a time when present (12h, Arabic meridiem)", () => {
    expect(riyadh(parseStatementDate("2025-02-13 21:05", "DMY")!.date.toISOString())).toBe("2025-02-13 21:05");
    expect(riyadh(parseStatementDate("13/02/2025 09:05 م", "DMY")!.date.toISOString())).toBe("2025-02-13 21:05");
  });

  it("reads month names (English and Arabic), Arabic digits and Excel serials", () => {
    expect(riyadh(parseStatementDate("05-Mar-2025", "DMY")!.date.toISOString())).toBe("2025-03-05 12:00");
    expect(riyadh(parseStatementDate("٥ مارس ٢٠٢٥", "DMY")!.date.toISOString())).toBe("2025-03-05 12:00");
    expect(riyadh(parseStatementDate(45721, "DMY")!.date.toISOString())).toBe("2025-03-05 12:00");
  });

  it("rejects non-dates", () => {
    expect(parseStatementDate("Opening balance", "DMY")).toBeNull();
    expect(parseStatementDate("31/02/2025", "DMY")).toBeNull();
  });

  it("detects the date order from samples", () => {
    expect(detectDateOrder(["01/02/2025", "13/02/2025"])).toBe("DMY");
    expect(detectDateOrder(["02/13/2025"])).toBe("MDY");
    expect(detectDateOrder(["2025-02-13"])).toBe("YMD");
  });
});

describe("statement tables", () => {
  const english = parseCsv(
    [
      "Account Statement,,,,",
      "Account: SA** **** 1234,,,,",
      "Date,Description,Debit,Credit,Balance",
      "01/03/2025,Opening balance,,,5000.00",
      '02/03/2025,"POS Purchase JAHEZ RIYADH 4567****1234",45.50,,4954.50',
      "03/03/2025,SALARY MAR,,9000.00,13954.50",
      "04/03/2025,ATM Withdrawal 0021 OLAYA,500.00,,13454.50",
    ].join("\n"),
  );

  it("finds the header below the title rows and maps the columns", () => {
    const h = findHeader(english)!;
    expect(h.row).toBe(2);
    expect(h.mapping).toMatchObject({ date: 0, description: 1, debit: 2, credit: 3, balance: 4, amount: null });
  });

  it("builds transactions, skipping the opening balance", () => {
    const h = findHeader(english)!;
    const { rows, skipped } = rowsFromTable(english, h.row, h.mapping, { order: "DMY", amountSign: "negative-out" });
    expect(skipped).toBe(1);
    expect(rows.map((r) => [r.type, r.amount, r.kind, r.merchant])).toEqual([
      ["expense", 45.5, "purchase", "JAHEZ RIYADH"],
      ["income", 9000, "deposit", "SALARY MAR"],
      ["expense", 500, "withdrawal", "ATM Withdrawal OLAYA"],
    ]);
    expect(closingBalance(rows)).toMatchObject({ amount: 13454.5 });
  });

  it("handles Arabic headers, a single signed amount column and newest-first order", () => {
    const arabic = parseCsv(
      ["التاريخ;البيان;المبلغ;الرصيد", "٠٥/٠٣/٢٠٢٥;شراء مدى - هايبر بنده;-٢٣٠٫٧٥;٤٧٦٩٫٢٥", "٠١/٠٣/٢٠٢٥;حوالة واردة;٥٠٠٠;٥٠٠٠"].join("\n"),
    );
    const h = findHeader(arabic)!;
    expect(h.mapping).toMatchObject({ date: 0, description: 1, amount: 2, balance: 3 });
    const { rows } = rowsFromTable(arabic, h.row, h.mapping, { order: "DMY", amountSign: "negative-out" });
    expect(rows.map((r) => [r.type, r.amount, r.kind])).toEqual([
      ["expense", 230.75, "purchase"],
      ["income", 5000, "deposit"], // "حوالة واردة" = money in
    ]);
    expect(closingBalance(rows)?.amount).toBe(4769.25);
  });

  it("merges wrapped description lines (PDF)", () => {
    const table = [
      ["Date", "Description", "Debit", "Credit"],
      ["02/03/2025", "Transfer to", "300.00", ""],
      ["", "Mohammed Saleh", "", ""],
    ];
    const h = findHeader(table)!;
    const { rows } = rowsFromTable(table, h.row, h.mapping, { order: "DMY", amountSign: "negative-out", mergeContinuation: true });
    expect(rows).toHaveLength(1);
    expect(rows[0].description).toBe("Transfer to Mohammed Saleh");
    expect(rows[0].kind).toBe("transfer");
  });
});

describe("merchantFromDescription", () => {
  it("strips card masks, references and generic words", () => {
    expect(merchantFromDescription("POS PURCHASE STARBUCKS 4567****1234 REF 99812233")).toBe("STARBUCKS");
    expect(merchantFromDescription("عملية شراء نقاط البيع جرير 12/03")).toBe("جرير");
  });
});

describe("csv", () => {
  it("parses quoted cells with commas and escaped quotes", () => {
    expect(parseCsv('a,"b, c","d ""e"""\n1,2,3')).toEqual([
      ["a", "b, c", 'd "e"'],
      ["1", "2", "3"],
    ]);
  });

  it("decodes UTF-8 with BOM and falls back to Windows-1256", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("a");
    // "سحب" in Windows-1256
    expect(decodeText(new Uint8Array([0xd3, 0xcd, 0xc8]))).toBe("سحب");
  });
});

describe("pdfToTable", () => {
  const item = (str: string, x: number, y: number): PdfItem => ({ str, x, y, w: str.length * 5, h: 9 });

  it("aligns values under the header columns, including empty columns", () => {
    const page = [
      item("Date", 40, 700),
      item("Description", 120, 700),
      item("Debit", 330, 700),
      item("Credit", 400, 700),
      item("Balance", 470, 700),
      item("02/03/2025", 40, 680),
      item("JAHEZ", 120, 680),
      item("RIYADH", 155, 680),
      item("45.50", 335, 680),
      item("954.50", 472, 680),
      item("03/03/2025", 40, 660),
      item("SALARY", 120, 660),
      item("9,000.00", 398, 660),
      item("9,954.50", 468, 660),
    ];
    const table = pdfToTable([page]);
    expect(table[1]).toEqual(["02/03/2025", "JAHEZ RIYADH", "45.50", "", "954.50"]);
    expect(table[2]).toEqual(["03/03/2025", "SALARY", "", "9,000.00", "9,954.50"]);
  });
});

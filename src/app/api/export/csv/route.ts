import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth";
import { accountsCol, categoriesCol, toAccount, toCategory } from "@/lib/firebase/schema";
import { categoryLabel, getRecentTransactions } from "@/lib/data";
import { toDateKey, localParts } from "@/lib/dates";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { rateLimit } from "@/lib/rate-limit";
import { filterTransactions } from "@/lib/transaction-filter";
import { transactionQuery } from "@/lib/validation";

const MAX_ROWS = 20_000;

/**
 * Escape a CSV cell. Cells starting with = + - @ (or tab/CR) are prefixed
 * with ' so spreadsheet apps don't execute them as formulas (CSV injection).
 */
function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** GET /api/export/csv?<same filters as /transactions> */
export async function GET(request: NextRequest) {
  const auth = await getApiUser();
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { uid } = auth;
  if (!(await rateLimit("export", uid))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  const query = transactionQuery.parse(Object.fromEntries(request.nextUrl.searchParams));
  const lang = request.cookies.get("lang")?.value === "en" ? "en" : "ar";
  const t = dictionaries[lang];

  const [all, catSnap, accSnap] = await Promise.all([
    getRecentTransactions(uid, MAX_ROWS),
    categoriesCol(uid).get(),
    accountsCol(uid).get(),
  ]);
  const catById = new Map(catSnap.docs.map((d) => [d.id, toCategory(d)]));
  const accById = new Map(accSnap.docs.map((d) => [d.id, toAccount(d).name]));
  const rows = filterTransactions(all, query);

  const header = ["date", "time", "amount", "currency", "type", "kind", "category", "merchant", "bank", "card_last4", "payment_method", "source", "note", "account", "own_transfer"];
  const lines = [header.join(",")];
  for (const r of rows) {
    const when = new Date(r.occurred_at);
    const p = localParts(when);
    lines.push(
      [
        toDateKey(when),
        `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
        Number(r.amount).toFixed(2),
        r.currency,
        r.type,
        r.kind,
        r.category_id ? categoryLabel(catById.get(r.category_id), t) : "",
        r.merchant,
        r.bank,
        r.card_last4,
        r.payment_method,
        r.source,
        r.note,
        r.account_id ? (accById.get(r.account_id) ?? "") : "",
        r.transfer_id ? "yes" : "",
      ]
        .map(cell)
        .join(","),
    );
  }

  // UTF-8 BOM so Excel shows Arabic correctly.
  const body = `﻿${lines.join("\r\n")}\r\n`;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="wain-rahat-${toDateKey(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

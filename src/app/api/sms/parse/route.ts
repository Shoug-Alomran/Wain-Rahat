import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth";
import { db } from "@/lib/firebase/admin";
import { transactionsCol, userDoc } from "@/lib/firebase/schema";
import { dedupHash } from "@/lib/dedup";
import { rateLimit } from "@/lib/rate-limit";
import { parseMany } from "@/lib/sms";
import { loadAccountMatcher, loadCategorizer } from "@/lib/transactions";
import { parseSmsInput } from "@/lib/validation";

/** Max request body (bytes). The text itself is capped at 50k chars by Zod. */
const MAX_BODY = 250_000;

export interface PreviewRow {
  /** Stable key for the client list. */
  key: string;
  raw: string;
  amount: number;
  currency: string;
  merchant: string | null;
  occurredAt: string;
  kind: string;
  type: "expense" | "income";
  cardLast4: string | null;
  bank: string | null;
  paymentMethod: string | null;
  warnings: string[];
  categoryId: string | null;
  /** Suggested account (bank + card last 4), editable in the preview. */
  accountId: string | null;
  duplicate: boolean;
}

export interface ParseResponse {
  rows: PreviewRow[];
  failed: Array<{ key: string; raw: string; reason: string }>;
  storeRaw: boolean;
}

/**
 * POST { text, defaultBank? } → parsed preview rows. Nothing is saved here;
 * the client shows the preview and calls the saveSmsTransactions action.
 */
export async function POST(request: NextRequest) {
  const auth = await getApiUser();
  if (!auth) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { uid } = auth;

  if (!(await rateLimit("smsParse", uid))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "pasteTooLong" }, { status: 413 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalidInput" }, { status: 400 });
  }
  const parsed = parseSmsInput.safeParse(body);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message;
    return NextResponse.json({ error: msg === "pasteTooLong" ? "pasteTooLong" : "pasteRequired" }, { status: 400 });
  }

  const results = parseMany(parsed.data.text, { defaultBank: parsed.data.defaultBank ?? null });
  const [{ categorize }, accounts] = await Promise.all([loadCategorizer(uid), loadAccountMatcher(uid)]);

  const rows: PreviewRow[] = [];
  const failed: ParseResponse["failed"] = [];
  const hashes: string[] = [];
  results.forEach((r, i) => {
    const key = String(i);
    if (!r.ok) {
      failed.push({ key, raw: r.raw, reason: r.reason });
      return;
    }
    hashes.push(dedupHash(uid, r.amount, r.merchant, r.occurredAt));
    rows.push({
      key,
      raw: r.raw,
      amount: r.amount,
      currency: r.currency,
      merchant: r.merchant,
      occurredAt: r.occurredAt,
      kind: r.kind,
      type: r.type,
      cardLast4: r.cardLast4,
      bank: r.bank,
      paymentMethod: r.paymentMethod,
      warnings: r.warnings,
      categoryId: categorize(r.merchant, r.kind),
      accountId: accounts.match({ bank: r.bank, cardLast4: r.cardLast4 }),
      duplicate: false,
    });
  });

  // Duplicates: already in the database (SMS imports use the hash as the
  // document id), or repeated within this paste.
  const existing = new Set<string>();
  const unique = [...new Set(hashes)];
  for (let i = 0; i < unique.length; i += 300) {
    const refs = unique.slice(i, i + 300).map((h) => transactionsCol(uid).doc(h));
    const snaps = await db().getAll(...refs, { fieldMask: [] });
    for (const s of snaps) if (s.exists) existing.add(s.id);
  }
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const h = hashes[i];
    row.duplicate = existing.has(h) || seen.has(h);
    seen.add(h);
  });

  const profile = await userDoc(uid).get();

  return NextResponse.json(
    { rows, failed, storeRaw: profile.get("storeRawSms") === true } satisfies ParseResponse,
    { headers: { "Cache-Control": "no-store" } },
  );
}

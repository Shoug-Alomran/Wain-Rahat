"use server";

import { revalidatePath } from "next/cache";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { requireUser } from "@/lib/auth";
import { normalizeMerchant } from "@/lib/categorize";
import { toDateKey } from "@/lib/dates";
import { statementHash } from "@/lib/dedup";
import { db } from "@/lib/firebase/admin";
import { accountsCol, toTransaction, transactionData, transactionsCol, userDoc } from "@/lib/firebase/schema";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { rateLimit } from "@/lib/rate-limit";
import { maskSensitive } from "@/lib/sms";
import { loadAccountMatcher, loadCategorizer, pairTransfersNear, rememberMerchantRules } from "@/lib/transactions";
import { statementPreviewInput, statementSaveInput } from "@/lib/validation";
import type { ActionResult } from "./transactions";

export interface StatementPreviewRow {
  categoryId: string | null;
  /** This exact statement row was already imported. */
  duplicate: boolean;
  /** Something with the same amount, type and day already exists (e.g. from SMS). */
  possibleDuplicate: boolean;
}

const DAY = 86_400_000;
const ALREADY_EXISTS = 6;

/**
 * Suggest categories and flag duplicates for parsed statement rows. The file
 * itself never reaches the server; only the rows the browser extracted.
 */
export async function previewStatement(input: unknown): Promise<{ rows?: StatementPreviewRow[]; error?: string }> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  if (!(await rateLimit("statement", uid))) return { error: t.common.tooMany };
  const parsed = statementPreviewInput.safeParse(input);
  if (!parsed.success) return { error: t.errors.invalidInput };

  const [{ categorize }, accounts] = await Promise.all([loadCategorizer(uid), loadAccountMatcher(uid)]);
  const accountId = accounts.valid(parsed.data.accountId);
  const rows = parsed.data.rows;

  // Exact re-imports: the row's id already exists.
  const ids = rows.map((r) => statementHash(uid, accountId, r, r.occurrence));
  const existing = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const snaps = await db().getAll(...ids.slice(i, i + 300).map((id) => transactionsCol(uid).doc(id)), { fieldMask: [] });
    for (const s of snaps) if (s.exists) existing.add(s.id);
  }

  // Same amount + type + Riyadh day already recorded another way (SMS / manual).
  const times = rows.map((r) => new Date(r.occurredAt).getTime());
  const nearby = await transactionsCol(uid)
    .where("occurredAt", ">=", new Date(Math.min(...times) - DAY))
    .where("occurredAt", "<=", new Date(Math.max(...times) + DAY))
    .select("amount", "type", "occurredAt", "accountId", "source")
    .limit(20_000)
    .get();
  const seen = new Map<string, number>();
  for (const d of nearby.docs) {
    const tx = toTransaction(d);
    if (tx.source === "statement") continue;
    if (accountId && tx.account_id && tx.account_id !== accountId) continue;
    const key = `${toDateKey(new Date(tx.occurred_at))}|${tx.type}|${tx.amount.toFixed(2)}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }

  return {
    rows: rows.map((r, i) => {
      const key = `${toDateKey(new Date(r.occurredAt))}|${r.type}|${r.amount.toFixed(2)}`;
      const left = seen.get(key) ?? 0;
      if (left > 0) seen.set(key, left - 1); // each existing one matches once
      return {
        categoryId: categorize(r.merchant ?? r.description, r.kind),
        duplicate: existing.has(ids[i]),
        possibleDuplicate: left > 0,
      };
    }),
  };
}

/** Save a chunk of statement rows (the client sends ≤ 1000 at a time). */
export async function saveStatement(input: unknown): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  if (!(await rateLimit("statement", uid))) return { error: t.common.tooMany };
  const parsed = statementSaveInput.safeParse(input);
  if (!parsed.success) return { error: t.errors.invalidInput };

  const [profile, { categoryIds }, accounts] = await Promise.all([userDoc(uid).get(), loadCategorizer(uid), loadAccountMatcher(uid)]);
  const storeRaw = profile.get("storeRawSms") === true;
  const accountId = accounts.valid(parsed.data.accountId);

  let saved = 0;
  let skipped = 0;
  const writer = db().bulkWriter();
  writer.onWriteError((err) => (err.code === ALREADY_EXISTS ? false : err.failedAttempts < 3));
  const writes: Promise<unknown>[] = [];

  for (const r of parsed.data.rows) {
    const description = maskSensitive(r.description);
    const merchant = r.merchant ? maskSensitive(r.merchant) : null;
    const id = statementHash(uid, accountId, r, r.occurrence);
    writes.push(
      writer
        .create(transactionsCol(uid).doc(id), {
          ...transactionData({
            amount: r.amount,
            currency: "SAR",
            type: r.type,
            kind: r.kind,
            categoryId: r.categoryId && categoryIds.has(r.categoryId) ? r.categoryId : null,
            merchant: merchant ?? description.slice(0, 120),
            merchantKey: normalizeMerchant(merchant ?? description),
            occurredAt: new Date(r.occurredAt),
            bank: null,
            cardLast4: null,
            paymentMethod: null,
            source: "statement",
            // The description is the statement's "raw text": kept only if the user opted in.
            rawSms: storeRaw ? description : null,
            accountId,
            dateOnly: r.dateOnly,
          }),
          createdAt: FieldValue.serverTimestamp(),
        })
        .then(() => saved++)
        .catch((e: { code?: number }) => {
          if (e.code === ALREADY_EXISTS) skipped++;
          else throw e;
        }),
    );
  }
  try {
    await writer.close();
    await Promise.all(writes);
  } catch (e) {
    console.error("[saveStatement]", (e as Error).message);
    return { error: t.common.somethingWrong, saved };
  }

  await rememberMerchantRules(
    uid,
    parsed.data.rows.filter((r) => r.rememberCategory).map((r) => ({ merchant: r.merchant, categoryId: r.categoryId && categoryIds.has(r.categoryId) ? r.categoryId : null })),
  );
  if (accountId) {
    await pairTransfersNear(uid, parsed.data.rows.map((r) => new Date(r.occurredAt))).catch((e) =>
      console.error("[pairTransfers]", (e as Error).message),
    );
  }

  // "Balance after the last statement row": transactions after it keep counting.
  const closing = parsed.data.closingBalance;
  if (accountId && closing) {
    await accountsCol(uid).doc(accountId).update({
      openingBalance: Math.round(closing.amount * 100) / 100,
      balanceDate: Timestamp.fromDate(new Date(closing.at)),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  revalidatePath("/dashboard");
  revalidatePath("/transactions");
  revalidatePath("/accounts");
  return {
    ok: true,
    saved,
    skipped,
    message: fmt(t.add.savedCount, { count: saved }) + (skipped ? ` ${fmt(t.add.skippedDup, { count: skipped })}` : ""),
  };
}

"use server";

import { revalidatePath } from "next/cache";
import { FieldValue } from "firebase-admin/firestore";
import { requireUser } from "@/lib/auth";
import { normalizeMerchant } from "@/lib/categorize";
import { fromLocalInputValue } from "@/lib/dates";
import { dedupHash } from "@/lib/dedup";
import { db } from "@/lib/firebase/admin";
import { transactionData, transactionsCol, userDoc } from "@/lib/firebase/schema";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { rateLimit } from "@/lib/rate-limit";
import { maskSensitive } from "@/lib/sms";
import { loadAccountMatcher, loadCategorizer, pairTransfersNear, rememberMerchantRules } from "@/lib/transactions";
import { idInput, saveSmsInput, transactionInput, transactionUpdateInput } from "@/lib/validation";

export interface ActionResult {
  ok?: boolean;
  error?: string;
  message?: string;
  saved?: number;
  skipped?: number;
}

function revalidateAll() {
  revalidatePath("/dashboard");
  revalidatePath("/transactions");
  revalidatePath("/accounts");
}

/** gRPC status code Firestore uses when create() hits an existing document. */
const ALREADY_EXISTS = 6;

/** Save the rows the user kept in the SMS preview. */
export async function saveSmsTransactions(input: unknown): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  if (!(await rateLimit("smsSave", uid))) return { error: t.common.tooMany };

  const parsed = saveSmsInput.safeParse(input);
  if (!parsed.success) return { error: t.errors.invalidInput };

  const [profile, { categoryIds }, accounts] = await Promise.all([userDoc(uid).get(), loadCategorizer(uid), loadAccountMatcher(uid)]);
  const storeRaw = profile.get("storeRawSms") === true;

  // The dedup hash is the document id, so create() atomically refuses a
  // transaction that was already imported (same amount + merchant + minute).
  let saved = 0;
  let skipped = 0;
  const writer = db().bulkWriter();
  writer.onWriteError((err) => {
    if (err.code === ALREADY_EXISTS) return false; // duplicate: don't retry
    return err.failedAttempts < 3;
  });
  const writes: Promise<unknown>[] = [];
  const seen = new Set<string>();

  for (const r of parsed.data.rows) {
    // Never trust the client: re-mask, and drop category ids that aren't the user's.
    const merchant = r.merchant ? maskSensitive(r.merchant) : null;
    const categoryId = r.categoryId && categoryIds.has(r.categoryId) ? r.categoryId : null;
    const id = dedupHash(uid, r.amount, merchant, r.occurredAt);
    if (seen.has(id)) {
      skipped++;
      continue;
    }
    seen.add(id);
    const data = transactionData({
      amount: r.amount,
      currency: r.currency,
      type: r.type,
      kind: r.kind,
      categoryId,
      merchant,
      merchantKey: normalizeMerchant(merchant),
      occurredAt: new Date(r.occurredAt),
      bank: r.bank,
      cardLast4: r.cardLast4,
      paymentMethod: r.paymentMethod,
      source: "sms",
      rawSms: storeRaw && r.raw ? maskSensitive(r.raw) : null,
      accountId: accounts.valid(r.accountId),
    });
    writes.push(
      writer
        .create(transactionsCol(uid).doc(id), { ...data, createdAt: FieldValue.serverTimestamp() })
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
    console.error("[saveSms]", (e as Error).message);
    return { error: t.common.somethingWrong, saved };
  }

  // Two SMS of one transfer between the user's own accounts → pair them.
  await pairTransfersNear(uid, parsed.data.rows.filter((r) => r.accountId).map((r) => new Date(r.occurredAt))).catch((e) =>
    console.error("[pairTransfers]", (e as Error).message),
  );

  await rememberMerchantRules(
    uid,
    parsed.data.rows
      .filter((r) => r.rememberCategory)
      .map((r) => ({ merchant: r.merchant, categoryId: r.categoryId && categoryIds.has(r.categoryId) ? r.categoryId : null })),
  );

  revalidateAll();
  return {
    ok: true,
    saved,
    skipped,
    message: fmt(t.add.savedCount, { count: saved }) + (skipped ? ` ${fmt(t.add.skippedDup, { count: skipped })}` : ""),
  };
}

function formToObject(formData: FormData) {
  return {
    id: formData.get("id") ?? undefined,
    amount: formData.get("amount"),
    type: formData.get("type"),
    kind: formData.get("kind") || undefined,
    categoryId: formData.get("categoryId"),
    merchant: formData.get("merchant"),
    occurredAt: formData.get("occurredAt"),
    paymentMethod: formData.get("paymentMethod"),
    bank: formData.get("bank"),
    cardLast4: formData.get("cardLast4"),
    note: formData.get("note"),
    accountId: formData.get("accountId"),
    rememberRule: formData.get("rememberRule"),
  };
}

function firstError(issues: { path: PropertyKey[] }[], t: Awaited<ReturnType<typeof getDict>>["t"]) {
  const field = issues[0]?.path[0];
  if (field === "amount") return t.errors.amountRequired;
  if (field === "occurredAt") return t.errors.dateRequired;
  return t.errors.invalidInput;
}

export async function createTransaction(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = transactionInput.safeParse(formToObject(formData));
  if (!parsed.success) return { error: firstError(parsed.error.issues, t) };
  const v = parsed.data;
  const occurred = fromLocalInputValue(v.occurredAt);
  if (!occurred) return { error: t.errors.dateRequired };

  const [{ categoryIds, categorize }, accounts] = await Promise.all([loadCategorizer(uid), loadAccountMatcher(uid)]);
  const accountId = accounts.valid(v.accountId);
  const kind = v.kind === "other" ? (v.type === "income" ? "deposit" : "purchase") : v.kind;
  const categoryId = v.categoryId && categoryIds.has(v.categoryId) ? v.categoryId : categorize(v.merchant, kind);
  const merchant = v.merchant ? maskSensitive(v.merchant) : null;

  try {
    await transactionsCol(uid).add({
      ...transactionData({
        amount: v.amount,
        currency: "SAR",
        type: v.type,
        kind,
        categoryId,
        merchant,
        merchantKey: normalizeMerchant(merchant),
        occurredAt: occurred,
        paymentMethod: v.paymentMethod,
        bank: v.bank,
        cardLast4: v.cardLast4,
        note: v.note,
        source: "manual",
        accountId,
      }),
      createdAt: FieldValue.serverTimestamp(),
    });
    if (accountId) await pairTransfersNear(uid, [occurred]);
  } catch (e) {
    console.error("[createTransaction]", (e as Error).message);
    return { error: t.common.somethingWrong };
  }
  if (v.rememberRule) await rememberMerchantRules(uid, [{ merchant: v.merchant, categoryId }]);
  revalidateAll();
  return { ok: true, message: t.add.added };
}

export async function updateTransaction(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = transactionUpdateInput.safeParse(formToObject(formData));
  if (!parsed.success) return { error: firstError(parsed.error.issues, t) };
  const v = parsed.data;
  const occurred = fromLocalInputValue(v.occurredAt);
  if (!occurred) return { error: t.errors.dateRequired };

  const [{ categoryIds }, accounts] = await Promise.all([loadCategorizer(uid), loadAccountMatcher(uid)]);
  const categoryId = v.categoryId && categoryIds.has(v.categoryId) ? v.categoryId : null;
  const merchant = v.merchant ? maskSensitive(v.merchant) : null;
  const accountId = accounts.valid(v.accountId);
  const ref = transactionsCol(uid).doc(v.id);

  try {
    const current = await ref.get();
    if (!current.exists) return { error: t.errors.invalidInput };
    const transferId = current.get("transferId") as string | null;
    const batch = db().batch();
    batch.update(ref, {
      amount: v.amount,
      type: v.type,
      kind: v.kind,
      categoryId,
      merchant,
      merchantKey: normalizeMerchant(merchant),
      occurredAt: occurred,
      paymentMethod: v.paymentMethod,
      bank: v.bank,
      cardLast4: v.cardLast4,
      note: v.note,
      accountId,
      updatedAt: FieldValue.serverTimestamp(),
    });
    // Keep both legs of an own-account transfer in step (same amount and time).
    if (transferId) {
      const legs = await transactionsCol(uid).where("transferId", "==", transferId).get();
      for (const leg of legs.docs) {
        if (leg.id !== v.id) batch.update(leg.ref, { amount: v.amount, occurredAt: occurred, updatedAt: FieldValue.serverTimestamp() });
      }
    }
    await batch.commit();
    if (accountId && !transferId) await pairTransfersNear(uid, [occurred]);
  } catch (e) {
    console.error("[updateTransaction]", (e as Error).message);
    return { error: t.common.somethingWrong };
  }
  if (v.rememberRule) await rememberMerchantRules(uid, [{ merchant: v.merchant, categoryId }]);
  revalidateAll();
  return { ok: true, message: t.common.saved };
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };
  const ref = transactionsCol(uid).doc(parsed.data.id);
  const snap = await ref.get();
  const transferId = snap.get("transferId") as string | undefined;
  if (transferId) {
    // An own-account transfer is one movement: delete both legs together.
    const legs = await transactionsCol(uid).where("transferId", "==", transferId).get();
    const batch = db().batch();
    for (const leg of legs.docs) batch.delete(leg.ref);
    await batch.commit();
  } else {
    await ref.delete();
  }
  revalidateAll();
  return { ok: true, message: t.common.deleted };
}

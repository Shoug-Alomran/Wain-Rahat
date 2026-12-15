import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { normalizeMerchant, resolveCategoryId } from "@/lib/categorize";
import { accountsCol, categoriesCol, ruleId, rulesCol, toAccount, toRule, toTransaction, transactionsCol } from "@/lib/firebase/schema";
import { findTransferPairs, matchAccount, TRANSFER_WINDOW_MS } from "@/lib/accounts";
import { db } from "@/lib/firebase/admin";
import type { TxnKind } from "@/lib/types";

/** Everything needed to auto-categorize: user rules + default slug → id map. */
export async function loadCategorizer(uid: string) {
  const [rules, cats] = await Promise.all([rulesCol(uid).get(), categoriesCol(uid).get()]);
  const slugToId = new Map<string, string>();
  const ids = new Set<string>();
  for (const doc of cats.docs) {
    ids.add(doc.id);
    const slug = doc.get("slug");
    if (typeof slug === "string") slugToId.set(slug, doc.id);
  }
  const ruleList = rules.docs.map(toRule);
  return {
    categoryIds: ids,
    categorize: (merchant: string | null, kind: TxnKind) => resolveCategoryId(merchant, kind, ruleList, slugToId),
  };
}

/** Remember "this merchant belongs to this category" for future imports. */
export async function rememberMerchantRules(
  uid: string,
  pairs: Array<{ merchant: string | null; categoryId: string | null }>,
) {
  const batch = db().batch();
  let n = 0;
  const seen = new Set<string>();
  for (const { merchant, categoryId } of pairs) {
    const pattern = normalizeMerchant(merchant);
    if (!pattern || !categoryId || seen.has(pattern)) continue;
    seen.add(pattern);
    batch.set(rulesCol(uid).doc(ruleId(pattern)), { pattern, categoryId, updatedAt: FieldValue.serverTimestamp() });
    if (++n >= 450) break; // stay under the 500-writes batch limit
  }
  if (n) await batch.commit();
}

/** The user's accounts, for validating ids and matching SMS rows to accounts. */
export async function loadAccountMatcher(uid: string) {
  const accounts = (await accountsCol(uid).get()).docs.map(toAccount);
  const ids = new Set(accounts.map((a) => a.id));
  return {
    accounts,
    accountIds: ids,
    /** Keep a client-sent account id only if it's one of the user's accounts. */
    valid: (id: string | null | undefined) => (id && ids.has(id) ? id : null),
    match: (row: { bank: string | null; cardLast4: string | null }) => matchAccount(row, accounts),
  };
}

/**
 * Pair transfers between the user's own accounts around the given moments:
 * an expense leaving one account and the same amount arriving in another
 * within an hour get a shared transferId (and leave spending analytics).
 * Returns how many pairs were made.
 */
export async function pairTransfersNear(uid: string, moments: Date[]): Promise<number> {
  if (!moments.length) return 0;
  const times = moments.map((d) => d.getTime());
  const from = new Date(Math.min(...times) - TRANSFER_WINDOW_MS);
  const to = new Date(Math.max(...times) + TRANSFER_WINDOW_MS);
  const snap = await transactionsCol(uid).where("occurredAt", ">=", from).where("occurredAt", "<=", to).limit(2000).get();
  const pairs = findTransferPairs(snap.docs.map(toTransaction));
  if (!pairs.length) return 0;
  const batch = db().batch();
  for (const [outId, inId] of pairs) {
    const transferId = transactionsCol(uid).doc().id;
    for (const id of [outId, inId]) {
      batch.update(transactionsCol(uid).doc(id), { transferId, kind: "transfer", updatedAt: FieldValue.serverTimestamp() });
    }
  }
  await batch.commit();
  return pairs.length;
}

import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { normalizeMerchant, resolveCategoryId } from "@/lib/categorize";
import { categoriesCol, ruleId, rulesCol, toRule } from "@/lib/firebase/schema";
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

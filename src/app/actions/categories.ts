"use server";

import { revalidatePath } from "next/cache";
import { FieldValue } from "firebase-admin/firestore";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/firebase/admin";
import { budgetsCol, categoriesCol, rulesCol, transactionsCol } from "@/lib/firebase/schema";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { getDict } from "@/lib/i18n/server";
import { budgetInput, categoryInput, categoryUpdateInput, idInput } from "@/lib/validation";
import type { ActionResult } from "./transactions";

function revalidate() {
  revalidatePath("/categories");
  revalidatePath("/dashboard");
  revalidatePath("/transactions");
}

function categoryFields(formData: FormData) {
  return {
    id: formData.get("id") ?? undefined,
    name: formData.get("name"),
    color: formData.get("color"),
    icon: formData.get("icon"),
  };
}

export async function createCategory(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = categoryInput.safeParse(categoryFields(formData));
  if (!parsed.success) return { error: t.errors.invalidInput };
  const count = (await categoriesCol(uid).count().get()).data().count;
  if (count >= 100) return { error: t.errors.invalidInput };
  await categoriesCol(uid).add({ ...parsed.data, slug: null, isDefault: false, createdAt: FieldValue.serverTimestamp() });
  revalidate();
  return { ok: true, message: t.common.saved };
}

export async function updateCategory(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = categoryUpdateInput.safeParse(categoryFields(formData));
  if (!parsed.success) return { error: t.errors.invalidInput };
  const { id, ...fields } = parsed.data;

  const ref = categoriesCol(uid).doc(id);
  const current = await ref.get();
  if (!current.exists) return { error: t.errors.invalidInput };

  // Default categories keep name = null (so they stay translated in both
  // languages) unless the user actually typed a different name.
  const slug = current.get("slug") as keyof typeof dictionaries.en.categoryNames | null;
  const untouched =
    slug && slug in dictionaries.en.categoryNames &&
    [dictionaries.en.categoryNames[slug], dictionaries.ar.categoryNames[slug]].includes(fields.name);
  await ref.update({ ...fields, name: untouched ? null : fields.name });

  // Optional budget field on the same form: empty removes the budget.
  const rawLimit = String(formData.get("monthlyLimit") ?? "").trim();
  if (!rawLimit) {
    await budgetsCol(uid).doc(id).delete();
  } else {
    const b = budgetInput.safeParse({ categoryId: id, monthlyLimit: rawLimit });
    if (!b.success) return { error: t.errors.amountRequired };
    await budgetsCol(uid).doc(id).set({ monthlyLimit: b.data.monthlyLimit, updatedAt: FieldValue.serverTimestamp() });
  }

  revalidate();
  return { ok: true, message: t.common.saved };
}

/**
 * Delete a category: its transactions become uncategorized, and its budget
 * and remembered merchant rules are removed.
 */
export async function deleteCategory(id: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };

  const [txns, rules] = await Promise.all([
    transactionsCol(uid).where("categoryId", "==", parsed.data.id).select().get(),
    rulesCol(uid).where("categoryId", "==", parsed.data.id).select().get(),
  ]);
  const writer = db().bulkWriter();
  for (const d of txns.docs) void writer.update(d.ref, { categoryId: null });
  for (const d of rules.docs) void writer.delete(d.ref);
  void writer.delete(budgetsCol(uid).doc(parsed.data.id));
  void writer.delete(categoriesCol(uid).doc(parsed.data.id));
  try {
    await writer.close();
  } catch (e) {
    console.error("[deleteCategory]", (e as Error).message);
    return { error: t.common.somethingWrong };
  }
  revalidate();
  return { ok: true, message: t.common.deleted };
}

export async function deleteMerchantRule(id: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };
  await rulesCol(uid).doc(parsed.data.id).delete();
  revalidatePath("/categories");
  return { ok: true };
}

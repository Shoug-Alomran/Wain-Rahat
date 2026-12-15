"use server";

import { revalidatePath } from "next/cache";
import { FieldValue } from "firebase-admin/firestore";
import { requireUser } from "@/lib/auth";
import { incomesCol, userDoc } from "@/lib/firebase/schema";
import { getDict } from "@/lib/i18n/server";
import { idInput, incomeInput, savingsGoalInput } from "@/lib/validation";
import type { ActionResult } from "./transactions";

const MAX_INCOMES = 20;

function revalidate() {
  revalidatePath("/plan");
  revalidatePath("/dashboard");
}

/** Add a regular income, or update it when `id` is given. */
export async function saveIncome(input: { id?: string; name: string; amount: string; frequency: string }): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = incomeInput.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: field === "amount" ? t.errors.amountRequired : field === "name" ? t.plan.nameRequired : t.errors.invalidInput };
  }
  const { id, ...fields } = parsed.data;
  if (id) {
    try {
      await incomesCol(uid).doc(id).update({ ...fields, updatedAt: FieldValue.serverTimestamp() });
    } catch {
      return { error: t.errors.invalidInput };
    }
  } else {
    const count = (await incomesCol(uid).count().get()).data().count;
    if (count >= MAX_INCOMES) return { error: t.plan.tooManyIncomes };
    await incomesCol(uid).add({ ...fields, createdAt: FieldValue.serverTimestamp() });
  }
  revalidate();
  return { ok: true, message: t.common.saved };
}

export async function deleteIncome(id: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };
  await incomesCol(uid).doc(parsed.data.id).delete();
  revalidate();
  return { ok: true, message: t.common.deleted };
}

/** Set how much to save regularly. An empty or zero amount removes the goal. */
export async function saveSavingsGoal(input: { amount: string; frequency: string }): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = savingsGoalInput.safeParse(input);
  if (!parsed.success) return { error: t.errors.invalidInput };
  await userDoc(uid).update({ savingsGoal: parsed.data.amount > 0 ? parsed.data : null });
  revalidate();
  return { ok: true, message: t.common.saved };
}

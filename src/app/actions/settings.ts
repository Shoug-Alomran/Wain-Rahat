"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, SESSION_COOKIE } from "@/lib/auth";
import { adminAuth, db } from "@/lib/firebase/admin";
import { transactionsCol, userDoc } from "@/lib/firebase/schema";
import { getDict } from "@/lib/i18n/server";
import { profileInput } from "@/lib/validation";
import type { ActionResult } from "./transactions";

export async function updateProfile(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = profileInput.safeParse({
    displayName: formData.get("displayName"),
    storeRawSms: formData.get("storeRawSms"),
    budgetAlertPct: formData.get("budgetAlertPct"),
  });
  if (!parsed.success) return { error: t.errors.invalidInput };
  await userDoc(uid).set(
    {
      displayName: parsed.data.displayName,
      storeRawSms: parsed.data.storeRawSms,
      budgetAlertPct: parsed.data.budgetAlertPct,
    },
    { merge: true },
  );
  // Turning raw storage off also erases SMS text already stored.
  if (!parsed.data.storeRawSms) {
    const stored = await transactionsCol(uid).where("rawSms", "!=", null).select().get();
    if (!stored.empty) {
      const writer = db().bulkWriter();
      for (const d of stored.docs) void writer.update(d.ref, { rawSms: null });
      await writer.close();
    }
  }
  revalidatePath("/settings");
  return { ok: true, message: t.common.saved };
}

/**
 * Permanently delete the account: every document under users/{uid}
 * (profile, transactions, categories, rules, budgets), then the auth user.
 */
export async function deleteAccount(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  if (formData.get("confirm") !== t.settings.deleteConfirmWord) return { error: t.errors.invalidInput };
  try {
    await db().recursiveDelete(userDoc(uid));
    await adminAuth().deleteUser(uid);
  } catch (e) {
    console.error("[deleteAccount]", (e as Error).message);
    return { error: t.common.somethingWrong };
  }
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/?deleted=1");
}

/**
 * Turn off TOTP 2FA. The browser must re-authenticate first (password or
 * Google, plus the current TOTP code) and send that fresh ID token, so a
 * stolen session cookie alone can't remove the second factor.
 */
export async function disableTotp(idToken: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  if (typeof idToken !== "string" || idToken.length > 4096) return { error: t.errors.invalidInput };
  try {
    const decoded = await adminAuth().verifyIdToken(idToken, true);
    const fresh = Date.now() / 1000 - decoded.auth_time < 5 * 60;
    if (decoded.uid !== uid || !fresh) return { error: t.auth.wrongAccount };
    await adminAuth().updateUser(uid, { multiFactor: { enrolledFactors: null } });
  } catch (e) {
    console.error("[disableTotp]", (e as Error).message);
    return { error: t.common.somethingWrong };
  }
  revalidatePath("/settings");
  return { ok: true, message: t.settings.mfaDisabled };
}

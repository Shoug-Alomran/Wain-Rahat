"use server";

import { revalidatePath } from "next/cache";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { requireUser } from "@/lib/auth";
import { normalizeMerchant } from "@/lib/categorize";
import { fromLocalInputValue } from "@/lib/dates";
import { db } from "@/lib/firebase/admin";
import { accountsCol, categoriesCol, toAccount, transactionData, transactionsCol } from "@/lib/firebase/schema";
import { getDict } from "@/lib/i18n/server";
import {
  accountBalanceInput,
  accountInput,
  accountUpdateInput,
  idInput,
  internalTransferInput,
  linkTransferInput,
} from "@/lib/validation";
import type { ActionResult } from "./transactions";

const MAX_ACCOUNTS = 50;

function revalidate() {
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/transactions");
}

function accountFields(fd: FormData) {
  return {
    id: fd.get("id") ?? undefined,
    name: fd.get("name"),
    bank: fd.get("bank"),
    type: fd.get("type"),
    last4: fd.get("last4"),
    color: fd.get("color"),
    balance: fd.get("balance"),
  };
}

export async function createAccount(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = accountInput.safeParse(accountFields(formData));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: field === "balance" ? t.errors.amountRequired : field === "name" ? t.accounts.nameRequired : t.errors.invalidInput };
  }
  const count = (await accountsCol(uid).count().get()).data().count;
  if (count >= MAX_ACCOUNTS) return { error: t.errors.invalidInput };
  const { balance, ...fields } = parsed.data;
  await accountsCol(uid).add({
    ...fields,
    // "The balance is X right now": later linked transactions move it from here.
    openingBalance: balance,
    balanceDate: Timestamp.now(),
    archived: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  revalidate();
  return { ok: true, message: t.accounts.added };
}

export async function updateAccount(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = accountUpdateInput.safeParse(accountFields(formData));
  if (!parsed.success) return { error: t.errors.invalidInput };
  const { id, ...fields } = parsed.data;
  try {
    await accountsCol(uid).doc(id).update({ ...fields, updatedAt: FieldValue.serverTimestamp() });
  } catch {
    return { error: t.errors.invalidInput };
  }
  revalidate();
  return { ok: true, message: t.common.saved };
}

/** Correct the balance to what the bank shows now (reconciliation). */
export async function setAccountBalance(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = accountBalanceInput.safeParse({ id: formData.get("id"), balance: formData.get("balance") });
  if (!parsed.success) return { error: t.errors.amountRequired };
  try {
    await accountsCol(uid).doc(parsed.data.id).update({
      openingBalance: parsed.data.balance,
      balanceDate: Timestamp.now(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch {
    return { error: t.errors.invalidInput };
  }
  revalidate();
  return { ok: true, message: t.common.saved };
}

export async function setAccountArchived(id: string, archived: boolean): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };
  await accountsCol(uid).doc(parsed.data.id).update({ archived: Boolean(archived) });
  revalidate();
  return { ok: true };
}

/**
 * Delete an account. Its transactions stay (unlinked); transfers that
 * involved it become ordinary transactions again.
 */
export async function deleteAccount(id: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };

  const linked = await transactionsCol(uid).where("accountId", "==", parsed.data.id).get();
  const transferIds = new Set(linked.docs.map((d) => d.get("transferId") as string | null).filter((x): x is string => Boolean(x)));
  const writer = db().bulkWriter();
  for (const d of linked.docs) void writer.update(d.ref, { accountId: null, transferId: null });
  for (const tid of transferIds) {
    const legs = await transactionsCol(uid).where("transferId", "==", tid).get();
    for (const leg of legs.docs) if (leg.get("accountId") !== parsed.data.id) void writer.update(leg.ref, { transferId: null });
  }
  void writer.delete(accountsCol(uid).doc(parsed.data.id));
  try {
    await writer.close();
  } catch (e) {
    console.error("[deleteAccount]", (e as Error).message);
    return { error: t.common.somethingWrong };
  }
  revalidate();
  return { ok: true, message: t.common.deleted };
}

/** The "Transfers" category id when the user still has it. */
async function transfersCategory(uid: string): Promise<string | null> {
  return (await categoriesCol(uid).doc("transfers").get()).exists ? "transfers" : null;
}

/** Record money moved between two of the user's accounts (two linked legs). */
export async function createInternalTransfer(_: ActionResult, formData: FormData): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = internalTransferInput.safeParse({
    fromId: formData.get("fromId"),
    toId: formData.get("toId"),
    amount: formData.get("amount"),
    occurredAt: formData.get("occurredAt"),
    note: formData.get("note"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.message === "sameAccount") return { error: t.accounts.sameAccount };
    if (issue?.path[0] === "amount") return { error: t.errors.amountRequired };
    if (issue?.path[0] === "occurredAt") return { error: t.errors.dateRequired };
    return { error: t.errors.invalidInput };
  }
  const v = parsed.data;
  const occurred = fromLocalInputValue(v.occurredAt);
  if (!occurred) return { error: t.errors.dateRequired };

  const [from, to] = await Promise.all([accountsCol(uid).doc(v.fromId).get(), accountsCol(uid).doc(v.toId).get()]);
  if (!from.exists || !to.exists) return { error: t.errors.invalidInput };
  const fromName = toAccount(from).name;
  const toName = toAccount(to).name;
  const categoryId = await transfersCategory(uid);
  const transferId = transactionsCol(uid).doc().id;

  const leg = (accountId: string, type: "expense" | "income", merchant: string) => ({
    ...transactionData({
      amount: v.amount,
      currency: "SAR",
      type,
      kind: "transfer",
      categoryId,
      merchant,
      merchantKey: normalizeMerchant(merchant),
      occurredAt: occurred,
      bank: null,
      cardLast4: null,
      paymentMethod: "bank_transfer",
      source: "manual",
      note: v.note,
      accountId,
      transferId,
    }),
    createdAt: FieldValue.serverTimestamp(),
  });

  const batch = db().batch();
  batch.set(transactionsCol(uid).doc(), leg(v.fromId, "expense", toName));
  batch.set(transactionsCol(uid).doc(), leg(v.toId, "income", fromName));
  await batch.commit();
  revalidate();
  return { ok: true, message: t.accounts.transferSaved };
}

/**
 * Mark an existing transaction as one side of a transfer with another of the
 * user's accounts. Pairs with a matching opposite transaction in that account
 * (same amount, within 3 days) when there is one, otherwise creates it.
 */
export async function linkAsInternalTransfer(input: { id: string; counterAccountId: string }): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = linkTransferInput.safeParse(input);
  if (!parsed.success) return { error: t.errors.invalidInput };
  const { id, counterAccountId } = parsed.data;

  const [snap, counter] = await Promise.all([transactionsCol(uid).doc(id).get(), accountsCol(uid).doc(counterAccountId).get()]);
  if (!snap.exists || !counter.exists) return { error: t.errors.invalidInput };
  const d = snap.data()!;
  if (d.transferId) return { error: t.accounts.alreadyLinked };
  if (!d.accountId) return { error: t.accounts.pickAccountFirst };
  if (d.accountId === counterAccountId) return { error: t.accounts.sameAccount };

  const when = (d.occurredAt as Timestamp).toDate();
  const oppositeType = d.type === "income" ? "expense" : "income";
  const window = 3 * 24 * 60 * 60 * 1000;
  const candidates = await transactionsCol(uid).where("accountId", "==", counterAccountId).get();
  const match = candidates.docs
    .filter((c) => {
      const cd = c.data();
      return (
        !cd.transferId &&
        cd.type === oppositeType &&
        Math.abs(Number(cd.amount) - Number(d.amount)) < 0.005 &&
        Math.abs((cd.occurredAt as Timestamp).toMillis() - when.getTime()) <= window
      );
    })
    .sort(
      (a, b) =>
        Math.abs((a.get("occurredAt") as Timestamp).toMillis() - when.getTime()) -
        Math.abs((b.get("occurredAt") as Timestamp).toMillis() - when.getTime()),
    )[0];

  const transferId = transactionsCol(uid).doc().id;
  const batch = db().batch();
  batch.update(snap.ref, { transferId, kind: "transfer", updatedAt: FieldValue.serverTimestamp() });
  if (match) {
    batch.update(match.ref, { transferId, kind: "transfer", updatedAt: FieldValue.serverTimestamp() });
  } else {
    const own = await accountsCol(uid).doc(d.accountId as string).get();
    const merchant = own.exists ? toAccount(own).name : null;
    batch.set(transactionsCol(uid).doc(), {
      ...transactionData({
        amount: Number(d.amount),
        currency: String(d.currency ?? "SAR"),
        type: oppositeType,
        kind: "transfer",
        categoryId: (d.categoryId as string | null) ?? null,
        merchant,
        merchantKey: normalizeMerchant(merchant),
        occurredAt: when,
        bank: null,
        cardLast4: null,
        paymentMethod: "bank_transfer",
        source: "manual",
        accountId: counterAccountId,
        transferId,
      }),
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
  revalidate();
  return { ok: true, message: t.accounts.linked };
}

/** Undo a pairing: both legs become ordinary transactions again. */
export async function unlinkTransfer(id: string): Promise<ActionResult> {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const parsed = idInput.safeParse({ id });
  if (!parsed.success) return { error: t.errors.invalidInput };
  const snap = await transactionsCol(uid).doc(parsed.data.id).get();
  const transferId = snap.get("transferId") as string | undefined;
  if (!transferId) return { ok: true };
  const legs = await transactionsCol(uid).where("transferId", "==", transferId).get();
  const batch = db().batch();
  for (const leg of legs.docs) batch.update(leg.ref, { transferId: null, updatedAt: FieldValue.serverTimestamp() });
  await batch.commit();
  revalidate();
  return { ok: true, message: t.accounts.unlinked };
}

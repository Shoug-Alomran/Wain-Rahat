import "server-only";
import { createHash } from "node:crypto";
import { normalizeMerchant } from "@/lib/categorize";

/**
 * Duplicate key for SMS imports: same user + amount + merchant + minute.
 * Used as the Firestore document id of SMS imports, and saved with create(),
 * so pasting the same message twice never creates two transactions.
 */
export function dedupHash(userId: string, amount: number, merchant: string | null, occurredAt: string): string {
  const minute = new Date(occurredAt).toISOString().slice(0, 16); // YYYY-MM-DDTHH:mm (UTC)
  return createHash("sha256")
    .update(`${userId}|${amount.toFixed(2)}|${normalizeMerchant(merchant)}|${minute}`)
    .digest("hex");
}

/**
 * Document id for a statement row: same account + instant + amount + type +
 * description, plus its occurrence number among identical rows in the file
 * (two identical coffees on one day stay two). Re-importing the same or an
 * overlapping statement therefore skips rows already saved.
 */
export function statementHash(
  userId: string,
  accountId: string | null,
  row: { occurredAt: string; amount: number; type: string; description: string },
  occurrence: number,
): string {
  return createHash("sha256")
    .update(
      ["stmt", userId, accountId ?? "-", new Date(row.occurredAt).toISOString(), row.amount.toFixed(2), row.type, normalizeMerchant(row.description), occurrence].join("|"),
    )
    .digest("hex");
}

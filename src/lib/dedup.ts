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

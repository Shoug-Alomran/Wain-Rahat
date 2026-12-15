import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { Timestamp } from "firebase-admin/firestore";
import { db } from "@/lib/firebase/admin";

/**
 * Fixed-window rate limiter stored in Firestore (rateLimits/{key}), so the
 * limit is shared by every serverless instance. Keys are hashed: no e-mail
 * or IP address is stored. Each doc has `expiresAt` for a Firestore TTL
 * policy (see README) to clean old windows up.
 *
 * If Firestore is unreachable it falls back to a per-process window rather
 * than locking everyone out.
 */
export const LIMITS = {
  session: { max: 10, windowSec: 300 }, // session creation per IP
  smsParse: { max: 20, windowSec: 60 }, // per user
  smsSave: { max: 20, windowSec: 60 },
  export: { max: 10, windowSec: 60 },
  statement: { max: 30, windowSec: 60 }, // statement preview + save calls (chunked)
  passwordReset: { max: 3, windowSec: 900 },
} as const;
export type LimitName = keyof typeof LIMITS;

const memory = new Map<string, { start: number; hits: number }>();

function memoryHit(key: string, max: number, windowSec: number): boolean {
  const now = Date.now();
  const e = memory.get(key);
  if (!e || now - e.start > windowSec * 1000) {
    if (memory.size > 10_000) memory.clear();
    memory.set(key, { start: now, hits: 1 });
    return true;
  }
  e.hits++;
  return e.hits <= max;
}

/** Returns true if the request is allowed. */
export async function rateLimit(name: LimitName, identifier: string): Promise<boolean> {
  const { max, windowSec } = LIMITS[name];
  const key = `${name}_${createHash("sha256").update(identifier).digest("hex").slice(0, 40)}`;
  const ref = db().collection("rateLimits").doc(key);
  try {
    return await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = Date.now();
      const d = snap.data() as { windowStart?: Timestamp; hits?: number } | undefined;
      const expired = !d?.windowStart || now - d.windowStart.toMillis() > windowSec * 1000;
      const hits = expired ? 1 : (d?.hits ?? 0) + 1;
      tx.set(ref, {
        windowStart: expired ? Timestamp.fromMillis(now) : d!.windowStart,
        hits,
        expiresAt: Timestamp.fromMillis(now + windowSec * 1000 + 86_400_000),
      });
      return hits <= max;
    });
  } catch (e) {
    console.error("[rate-limit] firestore failed:", (e as Error).message);
    return memoryHit(key, max, windowSec);
  }
}

/** Best-effort client IP (Vercel sets x-real-ip / x-forwarded-for). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

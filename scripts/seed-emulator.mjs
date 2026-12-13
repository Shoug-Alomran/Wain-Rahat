/**
 * Seed the local Firebase emulators with a demo account and ~4 months of
 * realistic Saudi transactions.
 *
 *   firebase emulators:start          (in another terminal)
 *   npm run seed
 *
 * Log in with demo@wainrahat.test / Demo12345
 *
 * Refuses to run against a real project: both emulator hosts must be set.
 */
import { createHash } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp, FieldValue } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "demo-wain-rahat";

initializeApp({ projectId });
const auth = getAuth();
const db = getFirestore();

const EMAIL = "demo@wainrahat.test";
const PASSWORD = "Demo12345";

const CATEGORIES = [
  ["food", "#f97316", "utensils"],
  ["groceries", "#22c55e", "shopping-basket"],
  ["transport", "#3b82f6", "fuel"],
  ["shopping", "#ec4899", "shopping-bag"],
  ["bills", "#eab308", "receipt"],
  ["subscriptions", "#8b5cf6", "repeat"],
  ["entertainment", "#06b6d4", "clapperboard"],
  ["health", "#ef4444", "heart-pulse"],
  ["education", "#14b8a6", "graduation-cap"],
  ["transfers", "#64748b", "arrow-left-right"],
  ["income", "#10b981", "wallet"],
  ["other", "#94a3b8", "circle-ellipsis"],
];

// [merchant, category, min, max, weight]
const SPEND = [
  ["Starbucks", "food", 18, 42, 9],
  ["Al Baik", "food", 22, 65, 7],
  ["Kudu", "food", 25, 70, 4],
  ["HungerStation", "food", 45, 160, 6],
  ["Jahez", "food", 40, 140, 5],
  ["Panda", "groceries", 60, 480, 6],
  ["Tamimi Markets", "groceries", 90, 620, 4],
  ["Danube", "groceries", 70, 520, 3],
  ["ALDREES", "transport", 60, 140, 5],
  ["Uber", "transport", 18, 75, 4],
  ["Careem", "transport", 15, 70, 3],
  ["Jarir Bookstore", "shopping", 40, 900, 2],
  ["Noon", "shopping", 35, 700, 3],
  ["Amazon.sa", "shopping", 30, 550, 3],
  ["Nahdi Pharmacy", "health", 25, 220, 2],
  ["VOX Cinemas", "entertainment", 55, 180, 2],
];
const MONTHLY = [
  ["Netflix", "subscriptions", 56, 3],
  ["Shahid", "subscriptions", 29.9, 9],
  ["STC", "bills", 230, 12],
  ["Saudi Electricity", "bills", 310, 17],
];
const BANKS = ["alrajhi", "snb", "stcpay"];

// Deterministic pseudo-random so re-seeding gives the same data.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = () => {
  const total = SPEND.reduce((s, m) => s + m[4], 0);
  let r = rand() * total;
  for (const m of SPEND) if ((r -= m[4]) < 0) return m;
  return SPEND[0];
};
const round2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim();
const sha = (alg, s) => createHash(alg).update(s).digest("hex");

/** Riyadh is UTC+3 with no DST. */
const riyadh = (y, m, d, h, min) => new Date(Date.UTC(y, m, d, h - 3, min));

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("Emulator hosts are not set; refusing to seed a real project.");
  }

  let user;
  try {
    user = await auth.getUserByEmail(EMAIL);
    await db.recursiveDelete(db.collection("users").doc(user.uid));
  } catch {
    user = await auth.createUser({ email: EMAIL, password: PASSWORD, emailVerified: true, displayName: "Demo" });
  }
  const uid = user.uid;
  const userRef = db.collection("users").doc(uid);
  const writer = db.bulkWriter();

  void writer.set(userRef, {
    displayName: "Demo",
    language: "ar",
    currency: "SAR",
    theme: "system",
    storeRawSms: false,
    budgetAlertPct: 80,
    createdAt: FieldValue.serverTimestamp(),
  });
  CATEGORIES.forEach(([slug, color, icon], i) =>
    void writer.set(userRef.collection("categories").doc(slug), {
      slug, name: null, color, icon, isDefault: true, createdAt: Timestamp.fromMillis(Date.now() + i),
    }),
  );
  for (const [categoryId, monthlyLimit] of [["food", 1200], ["groceries", 1800], ["shopping", 800], ["transport", 600]]) {
    void writer.set(userRef.collection("budgets").doc(categoryId), { monthlyLimit, updatedAt: FieldValue.serverTimestamp() });
  }
  for (const [pattern, categoryId] of [["starbucks", "food"], ["panda", "groceries"], ["aldrees", "transport"]]) {
    void writer.set(userRef.collection("merchantRules").doc(sha("sha1", pattern)), { pattern, categoryId, updatedAt: FieldValue.serverTimestamp() });
  }

  const now = new Date();
  const txns = [];
  const add = (t) => txns.push(t);
  for (let back = 3; back >= 0; back--) {
    const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const y = base.getUTCFullYear();
    const m = base.getUTCMonth();
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

    add({ merchant: "Salary", categoryId: "income", amount: 14500, type: "income", kind: "deposit", at: riyadh(y, m, Math.min(27, days), 9, 5) });
    for (const [merchant, categoryId, amount, day] of MONTHLY) {
      add({ merchant, categoryId, amount, type: "expense", kind: "purchase", at: riyadh(y, m, Math.min(day, days), 10, 30) });
    }
    add({ merchant: "Transfer to Mohammed", categoryId: "transfers", amount: round2(500 + rand() * 1500), type: "expense", kind: "transfer", at: riyadh(y, m, 5, 20, 14) });

    for (let d = 1; d <= days; d++) {
      const count = Math.floor(rand() * 3) + (rand() < 0.3 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const [merchant, categoryId, lo, hi] = weighted();
        const hour = pick([8, 9, 12, 13, 14, 17, 19, 20, 21, 22, 23]);
        add({ merchant, categoryId, amount: round2(lo + rand() * (hi - lo)), type: "expense", kind: "purchase", at: riyadh(y, m, d, hour, Math.floor(rand() * 60)) });
      }
    }
  }

  let n = 0;
  for (const t of txns) {
    if (t.at > now) continue;
    const bank = pick(BANKS);
    const id = sha("sha256", [uid, t.amount.toFixed(2), norm(t.merchant), t.at.toISOString().slice(0, 16)].join("|"));
    void writer.set(userRef.collection("transactions").doc(id), {
      amount: t.amount,
      currency: "SAR",
      type: t.type,
      kind: t.kind,
      categoryId: t.categoryId,
      merchant: t.merchant,
      merchantKey: norm(t.merchant),
      occurredAt: Timestamp.fromDate(t.at),
      bank,
      cardLast4: t.type === "expense" ? "4821" : null,
      paymentMethod: t.type === "expense" ? (bank === "stcpay" ? "wallet" : "mada") : "bank_transfer",
      source: "sms",
      rawSms: null,
      note: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    n++;
  }
  await writer.close();
  console.log(`Seeded ${n} transactions for ${EMAIL} (password: ${PASSWORD}) in project ${projectId}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

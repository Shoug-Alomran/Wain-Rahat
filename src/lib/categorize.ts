import type { TxnKind } from "@/lib/sms/types";

/** Slugs of the default categories created for every user (see migration). */
export const DEFAULT_CATEGORY_SLUGS = [
  "food",
  "groceries",
  "transport",
  "shopping",
  "bills",
  "subscriptions",
  "entertainment",
  "health",
  "education",
  "transfers",
  "income",
  "other",
] as const;
export type CategorySlug = (typeof DEFAULT_CATEGORY_SLUGS)[number];

/**
 * Normalize a merchant name into a stable key for rules and matching:
 * lowercase, Arabic letter variants unified, branch/terminal numbers and
 * payment-processor prefixes removed, whitespace collapsed.
 *   "ALDREES 4512"      -> "aldrees"
 *   "SQ *BARNS COFFEE"  -> "barns coffee"
 *   "HUNGERSTATION.COM" -> "hungerstation.com"
 */
export function normalizeMerchant(merchant: string | null | undefined): string {
  if (!merchant) return "";
  return merchant
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/^(?:sq|sp|pp|paypal|tst|ezpay)\s*\*\s*/i, "")
    .replace(/\*/g, " ")
    .replace(/\b\d{3,}\b/g, " ") // branch / terminal numbers
    .replace(/[^\p{L}\p{N}&.\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * Built-in merchant keywords per category. Keywords are matched against the
 * normalized merchant; short ones (<= 4 chars) must match a whole word so
 * "stc" doesn't match "stcpay-unrelated-text" and "max" doesn't match "maxim".
 */
const MERCHANT_KEYWORDS: Record<Exclude<CategorySlug, "income" | "other">, string[]> = {
  food: [
    "hungerstation", "hunger station", "jahez", "mrsool", "toyou", "the chefz", "chefz", "keeta",
    "careem food", "kudu", "albaik", "al baik", "mcdonald", "burger king", "kfc", "herfy", "shawarmer",
    "starbucks", "dunkin", "barns", "half million", "tim hortons", "costa", "dr.cafe", "dr cafe",
    "pizza", "domino", "papa john", "little caesars", "subway", "five guys", "shake shack",
    "restaurant", "cafe", "coffee", "bakery", "مطعم", "مطاعم", "كافيه", "قهوه", "مخبز", "هنقرستيشن",
    "جاهز", "مرسول", "البيك", "كودو", "هرفي", "شاورمر", "ستاربكس", "بارنز",
  ],
  groceries: [
    "panda", "othaim", "al othaim", "tamimi", "danube", "carrefour", "lulu", "nana", "bindawood",
    "farm superstores", "al raya", "manuel", "spar", "supermarket", "hypermarket", "grocery",
    "بنده", "العثيم", "التميمي", "الدانوب", "كارفور", "لولو", "نعناع", "بن داود", "سوبرماركت", "تموينات",
  ],
  transport: [
    "aldrees", "al drees", "petromin", "sasco", "naft", "adnoc", "uber", "careem", "bolt", "jeeny",
    "kayan", "saptco", "riyadh metro", "darb", "flynas", "flyadeal", "saudia", "parking", "fuel",
    "petrol", "station", "الدريس", "بترومين", "ساسكو", "نفط", "اوبر", "كريم", "وقود", "محطه", "مواقف",
  ],
  shopping: [
    "noon", "amazon", "namshi", "shein", "jarir", "extra", "ikea", "centrepoint", "centerpoint",
    "max", "h&m", "zara", "nike", "adidas", "apple store", "sephora", "home centre", "ace",
    "saco", "al nahdi fashion", "mall", "نون", "امازون", "نمشي", "شي ان", "جرير", "اكسترا", "ايكيا",
  ],
  bills: [
    "stc", "mobily", "zain", "sec", "saudi electricity", "nwc", "national water", "sadad",
    "electricity", "water", "internet", "fiber", "absher", "ejar", "insurance", "tawuniya", "bupa",
    "الكهرباء", "كهرباء", "المياه", "مياه", "سداد", "موبايلي", "زين", "اتصالات", "ابشر", "ايجار", "تامين",
  ],
  subscriptions: [
    "netflix", "shahid", "spotify", "anghami", "apple.com", "apple.com/bill", "icloud", "osn",
    "youtube", "google", "chatgpt", "openai", "disney", "amazon prime", "prime video", "starzplay",
    "tod", "playstation plus", "xbox", "microsoft", "adobe", "canva", "nord", "patreon", "شاهد", "انغامي",
  ],
  entertainment: [
    "vox", "muvi", "amc", "cinema", "boulevard", "riyadh season", "webook", "playstation", "steam",
    "bowling", "game", "sports", "fitness", "gym", "سينما", "بوليفارد", "موسم الرياض",
  ],
  health: [
    "nahdi", "al nahdi", "dawaa", "al-dawaa", "pharmacy", "hospital", "clinic", "medical", "dental",
    "lab", "صيدليه", "صيدليات", "النهدي", "الدواء", "مستشفي", "عياده", "مجمع طبي",
  ],
  education: [
    "school", "university", "college", "academy", "udemy", "coursera", "institute", "course",
    "kindergarten", "مدرسه", "جامعه", "كليه", "اكاديميه", "معهد", "روضه",
  ],
  transfers: [],
};

function keywordMatches(normalized: string, keyword: string): boolean {
  const k = normalizeMerchant(keyword) || keyword.toLowerCase();
  if (k.length <= 4) {
    // Whole-word match for short keywords.
    return normalized.split(/[\s.&-]+/).includes(k);
  }
  return normalized.includes(k);
}

/** Built-in guess of a category slug for a merchant (no user rules). */
export function guessCategorySlug(merchant: string | null, kind: TxnKind): CategorySlug {
  if (kind === "deposit") return "income";
  const n = normalizeMerchant(merchant);
  if (n) {
    for (const [slug, words] of Object.entries(MERCHANT_KEYWORDS)) {
      if (words.some((w) => keywordMatches(n, w))) return slug as CategorySlug;
    }
  }
  if (kind === "transfer") return "transfers";
  return "other";
}

export interface MerchantRule {
  merchant_pattern: string;
  category_id: string;
}

/**
 * Resolve the category id for a transaction:
 *   1. the user's remembered correction for this exact merchant,
 *   2. a user rule whose pattern is contained in the merchant,
 *   3. the built-in keyword guess mapped to the user's default category.
 */
export function resolveCategoryId(
  merchant: string | null,
  kind: TxnKind,
  rules: MerchantRule[],
  slugToId: Map<string, string>,
): string | null {
  const n = normalizeMerchant(merchant);
  if (n) {
    const exact = rules.find((r) => r.merchant_pattern === n);
    if (exact) return exact.category_id;
    const partial = rules
      .filter((r) => r.merchant_pattern.length >= 3 && n.includes(r.merchant_pattern))
      .sort((a, b) => b.merchant_pattern.length - a.merchant_pattern.length)[0];
    if (partial) return partial.category_id;
  }
  return slugToId.get(guessCategorySlug(merchant, kind)) ?? slugToId.get("other") ?? null;
}

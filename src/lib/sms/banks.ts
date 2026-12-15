import type { BankPattern } from "./types";

/**
 * Registry of supported banks and wallets.
 *
 * Detection order matters: the first pattern whose `detect` returns true wins,
 * so put the most specific fingerprints first.
 *
 * Arabic note: JavaScript's \b only understands ASCII letters, so Arabic
 * names that can appear inside other words (e.g. "ساب" inside "حساب") are
 * matched with explicit start/space boundaries instead.
 */
const AR_START = "(?:^|[\\s:(\\-])";
const AR_END = "(?=$|[\\s:).\\-])";

export const BANKS: BankPattern[] = [
  {
    id: "stcpay",
    name: { en: "STC Pay", ar: "STC Pay" },
    detect: (t) => /stc\s?pay|إس تي سي باي|اس تي سي باي/i.test(t),
  },
  {
    id: "urpay",
    name: { en: "urpay", ar: "يور باي" },
    detect: (t) => /\burpay\b|يور\s?باي/i.test(t),
  },
  {
    id: "barq",
    name: { en: "barq", ar: "برق" },
    // Only at the start: other banks' messages name barq as the merchant when
    // the user tops up the wallet, and "برق" is also an ordinary word.
    detect: (t) => new RegExp(`^\\s*(?:barq\\b|برق${AR_END})`, "i").test(t),
  },
  {
    id: "alrajhi",
    name: { en: "Al Rajhi Bank", ar: "مصرف الراجحي" },
    // Al Rajhi writes the card as "4567;mada" / "بطاقة:4567;مدى".
    detect: (t) =>
      /al\s?rajhi|الراجحي/i.test(t) || /(?:بطاقة|by)\s*:\s*\d{4}\s*;/i.test(t),
    dateOrder: "YMD",
  },
  {
    id: "snb",
    name: { en: "SNB (AlAhli)", ar: "البنك الأهلي السعودي" },
    detect: (t) => /\bSNB\b|al\s?ahli|الأهلي|الاهلي/i.test(t),
  },
  {
    id: "riyad",
    name: { en: "Riyad Bank", ar: "بنك الرياض" },
    detect: (t) => /riyad\s?bank|بنك الرياض/i.test(t),
  },
  {
    id: "sab",
    name: { en: "SAB", ar: "ساب" },
    detect: (t) =>
      /\bSABB?\b/.test(t) ||
      /البنك السعودي الأول/.test(t) ||
      new RegExp(`${AR_START}ساب${AR_END}`).test(t),
  },
  {
    id: "alinma",
    name: { en: "Alinma Bank", ar: "مصرف الإنماء" },
    detect: (t) => /alinma|الإنماء|الانماء/i.test(t),
  },
  {
    id: "albilad",
    name: { en: "Bank Albilad", ar: "بنك البلاد" },
    // Plain "البلاد" means "the country", so require "بنك".
    detect: (t) => /al\s?bilad|بنك البلاد/i.test(t),
  },
  {
    id: "anb",
    name: { en: "Arab National Bank", ar: "البنك العربي الوطني" },
    detect: (t) => /\bANB\b|arab national bank|العربي الوطني/i.test(t),
  },
  {
    id: "bsf",
    name: { en: "Banque Saudi Fransi", ar: "البنك السعودي الفرنسي" },
    detect: (t) => /\bBSF\b|saudi fransi|الفرنسي/i.test(t),
  },
];

export function findBank(id: string | null | undefined): BankPattern | undefined {
  return id ? BANKS.find((b) => b.id === id) : undefined;
}

/** Display name: the known bank's name, or the name the user typed. */
export function bankLabel(bank: string | null, locale: "en" | "ar"): string | null {
  return findBank(bank)?.name[locale] ?? bank;
}

/** Typed names of known banks become their id, so SMS matching and filters still work. */
export function resolveBank(value: string | null): string | null {
  const key = value?.toLowerCase();
  return BANKS.find((b) => [b.id, b.name.en, b.name.ar].some((n) => n.toLowerCase() === key))?.id ?? value;
}

export function detectBank(text: string, banks: BankPattern[] = BANKS): BankPattern | undefined {
  return banks.find((b) => b.detect(text));
}

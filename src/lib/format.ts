/**
 * Locale-aware formatting. Arabic uses Arabic-Indic digits and the Gregorian
 * calendar ("ar-SA" alone would default to the Hijri calendar). Times are
 * always shown in Asia/Riyadh, 12-hour with AM/PM (ص/م).
 */
export type Locale = "ar" | "en";

const TZ = "Asia/Riyadh";
const intlLocale = (l: Locale) => (l === "ar" ? "ar-SA-u-ca-gregory-nu-arab" : "en-US");

const numberCache = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: Locale, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(opts);
  let f = numberCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(intlLocale(locale), opts);
    numberCache.set(key, f);
  }
  return f;
}

const CURRENCY_LABEL: Record<string, { en: string; ar: string }> = {
  SAR: { en: "SAR", ar: "ر.س" },
  USD: { en: "USD", ar: "دولار" },
  EUR: { en: "EUR", ar: "يورو" },
  AED: { en: "AED", ar: "درهم" },
};

/** 1250 -> "1,250.00 SAR" (en) / "١٬٢٥٠٫٠٠ ر.س" (ar) */
export function formatMoney(amount: number, locale: Locale, currency = "SAR"): string {
  const n = numberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  const label = CURRENCY_LABEL[currency]?.[locale] ?? currency;
  return `${n} ${label}`;
}

/** Compact amount for chart axes: 12500 -> "12.5K" / "١٢٫٥ ألف" */
export function formatCompact(amount: number, locale: Locale): string {
  return numberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(amount);
}

export function formatNumber(n: number, locale: Locale, fractionDigits = 0): string {
  return numberFormat(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(n);
}

export function formatPercent(ratio: number, locale: Locale): string {
  return numberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(ratio);
}

const dtCache = new Map<string, Intl.DateTimeFormat>();
function dateFormat(locale: Locale, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(opts);
  let f = dtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: TZ, ...opts });
    dtCache.set(key, f);
  }
  return f;
}

const asDate = (d: Date | string) => (typeof d === "string" ? new Date(d) : d);

/** "9:41 PM" / "٩:٤١ م" */
export function formatTime(d: Date | string, locale: Locale): string {
  return dateFormat(locale, { hour: "numeric", minute: "2-digit", hour12: true }).format(asDate(d));
}

/** "Dec 8, 2024" / "٨ ديسمبر ٢٠٢٤" */
export function formatDate(d: Date | string, locale: Locale): string {
  return dateFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(asDate(d));
}

/** "Dec 8, 2024, 9:41 PM" */
export function formatDateTime(d: Date | string, locale: Locale): string {
  return dateFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(asDate(d));
}

/** Label for a chart bucket. */
export function formatBucket(d: Date | string, granularity: "day" | "week" | "month" | "year", locale: Locale): string {
  const date = asDate(d);
  switch (granularity) {
    case "day":
    case "week":
      return dateFormat(locale, { day: "numeric", month: "short" }).format(date);
    case "month":
      return dateFormat(locale, { month: "short", year: "2-digit" }).format(date);
    case "year":
      return dateFormat(locale, { year: "numeric" }).format(date);
  }
}

/** "December 2024" */
export function formatMonth(d: Date | string, locale: Locale): string {
  return dateFormat(locale, { month: "long", year: "numeric" }).format(asDate(d));
}

/** Localized weekday names starting from Sunday. */
export function weekdayNames(locale: Locale, style: "short" | "long" = "short"): string[] {
  // 2024-12-01 was a Sunday; use noon Riyadh to stay on the same day.
  return Array.from({ length: 7 }, (_, i) =>
    dateFormat(locale, { weekday: style }).format(new Date(Date.UTC(2024, 11, 1 + i, 9))),
  );
}

/** "12 AM", "1 PM"… for an hour 0–23. */
export function formatHour(hour: number, locale: Locale): string {
  return dateFormat(locale, { hour: "numeric", hour12: true }).format(new Date(Date.UTC(2024, 0, 1, hour - 3)));
}

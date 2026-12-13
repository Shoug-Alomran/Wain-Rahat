/**
 * Date helpers. All calendar logic (today, this week, buckets…) uses
 * Asia/Riyadh time, which is a fixed UTC+3 with no daylight saving, so we
 * can do exact arithmetic without a timezone library and get identical
 * results on the server and in the browser.
 */

export const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Granularity = "day" | "week" | "month" | "year";
export type RangePreset = "today" | "week" | "month" | "year" | "custom";

/** A UTC instant shifted so that its UTC fields read as Riyadh local time. */
const toLocal = (d: Date) => new Date(d.getTime() + RIYADH_OFFSET_MS);
const fromLocal = (d: Date) => new Date(d.getTime() - RIYADH_OFFSET_MS);

/** Start of the Riyadh day containing `d`. */
export function startOfDay(d: Date): Date {
  const l = toLocal(d);
  return fromLocal(new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate())));
}

/** Saudi weeks start on Sunday. */
export function startOfWeek(d: Date): Date {
  const s = startOfDay(d);
  const dow = toLocal(s).getUTCDay(); // 0 = Sunday
  return new Date(s.getTime() - dow * DAY_MS);
}

export function startOfMonth(d: Date): Date {
  const l = toLocal(d);
  return fromLocal(new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), 1)));
}

export function startOfYear(d: Date): Date {
  const l = toLocal(d);
  return fromLocal(new Date(Date.UTC(l.getUTCFullYear(), 0, 1)));
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

/** Add calendar months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(d: Date, n: number): Date {
  const l = toLocal(d);
  const target = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return fromLocal(
    new Date(
      Date.UTC(
        target.getUTCFullYear(),
        target.getUTCMonth(),
        Math.min(l.getUTCDate(), lastDay),
        l.getUTCHours(),
        l.getUTCMinutes(),
        l.getUTCSeconds(),
      ),
    ),
  );
}

/** Riyadh-local calendar parts of an instant. */
export function localParts(d: Date) {
  const l = toLocal(d);
  return {
    year: l.getUTCFullYear(),
    month: l.getUTCMonth() + 1,
    day: l.getUTCDate(),
    hour: l.getUTCHours(),
    minute: l.getUTCMinutes(),
    weekday: l.getUTCDay(),
  };
}

/** "YYYY-MM-DD" for the Riyadh day of `d`. */
export function toDateKey(d: Date): string {
  return toLocal(d).toISOString().slice(0, 10);
}

/** Parse "YYYY-MM-DD" as the start of that Riyadh day. Returns null if invalid. */
export function parseDateKey(key: string | null | undefined): Date | null {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return fromLocal(dt);
}

/** "YYYY-MM-DDTHH:mm" Riyadh local, for <input type="datetime-local">. */
export function toLocalInputValue(d: Date): string {
  return toLocal(d).toISOString().slice(0, 16);
}

/** Inverse of toLocalInputValue. */
export function fromLocalInputValue(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00Z`);
  return Number.isNaN(d.getTime()) ? null : fromLocal(d);
}

export interface DateRange {
  /** Inclusive start instant. */
  from: Date;
  /** Exclusive end instant. */
  to: Date;
}

/** Resolve a preset (or custom from/to date keys) into a concrete range. */
export function resolveRange(
  preset: RangePreset,
  now: Date,
  custom?: { from?: string | null; to?: string | null },
): DateRange {
  switch (preset) {
    case "today": {
      const from = startOfDay(now);
      return { from, to: addDays(from, 1) };
    }
    case "week": {
      const from = startOfWeek(now);
      return { from, to: addDays(from, 7) };
    }
    case "year": {
      const from = startOfYear(now);
      return { from, to: startOfYear(addDays(from, 370)) };
    }
    case "custom": {
      const from = parseDateKey(custom?.from) ?? startOfMonth(now);
      const toDay = parseDateKey(custom?.to) ?? startOfDay(now);
      const to = addDays(toDay, 1);
      return to > from ? { from, to } : { from: toDay, to: addDays(from, 1) };
    }
    case "month":
    default: {
      const from = startOfMonth(now);
      return { from, to: startOfMonth(addDays(from, 32)) };
    }
  }
}

/**
 * The period right before `range`, with the same length. For calendar
 * presets it is the previous calendar period (last month, last year…).
 */
export function previousRange(preset: RangePreset, range: DateRange): DateRange {
  if (preset === "month") return { from: addMonths(range.from, -1), to: range.from };
  if (preset === "year") return { from: addMonths(range.from, -12), to: range.from };
  const len = range.to.getTime() - range.from.getTime();
  return { from: new Date(range.from.getTime() - len), to: range.from };
}

/** Default chart bucket size for a range. */
export function defaultGranularity(range: DateRange): Granularity {
  const days = (range.to.getTime() - range.from.getTime()) / DAY_MS;
  if (days <= 62) return "day";
  if (days <= 190) return "week";
  if (days <= 3 * 366) return "month";
  return "year";
}

/** Start of the bucket containing `d`. */
export function bucketStart(d: Date, g: Granularity): Date {
  switch (g) {
    case "day":
      return startOfDay(d);
    case "week":
      return startOfWeek(d);
    case "month":
      return startOfMonth(d);
    case "year":
      return startOfYear(d);
  }
}

export function nextBucket(d: Date, g: Granularity): Date {
  switch (g) {
    case "day":
      return addDays(d, 1);
    case "week":
      return addDays(d, 7);
    case "month":
      return addMonths(d, 1);
    case "year":
      return addMonths(d, 12);
  }
}

/** Number of Riyadh calendar days touched by the range (at least 1). */
export function daysInRange(range: DateRange): number {
  return Math.max(1, Math.round((startOfDay(new Date(range.to.getTime() - 1)).getTime() - range.from.getTime()) / DAY_MS) + 1);
}

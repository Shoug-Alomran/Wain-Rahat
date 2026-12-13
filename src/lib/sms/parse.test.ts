import { describe, expect, it } from "vitest";
import { parseMany, parseSms } from "./parse";
import { maskSensitive } from "./mask";
import { normalizeSms, splitMessages } from "./normalize";
import { SMS_SAMPLES, SAMPLE_PASTE } from "./samples";
import type { BankPattern } from "./types";

const NOW = new Date("2024-12-13T09:00:00Z");

/** Format an ISO timestamp as Riyadh local "YYYY-MM-DD HH:mm". */
function riyadh(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 3 * 3600_000);
  return d.toISOString().slice(0, 16).replace("T", " ");
}

describe("parseSms — sample messages", () => {
  for (const sample of SMS_SAMPLES) {
    it(sample.name, () => {
      const r = parseSms(sample.text, { now: NOW });
      const e = sample.expect;
      if (!e.ok) {
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toBe(e.reason);
        return;
      }
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) return;
      expect(r.amount).toBe(e.amount);
      expect(r.currency).toBe(e.currency ?? "SAR");
      expect(r.kind).toBe(e.kind);
      expect(r.type).toBe(e.kind === "deposit" || e.kind === "refund" ? "income" : "expense");
      expect(r.merchant).toBe(e.merchant);
      expect(r.cardLast4).toBe(e.cardLast4);
      expect(r.bank).toBe(e.bank);
      if (e.riyadhTime) expect(riyadh(r.occurredAt)).toBe(e.riyadhTime);
      if (e.paymentMethod !== undefined) expect(r.paymentMethod).toBe(e.paymentMethod);
    });
  }
});

describe("parseSms — behaviour", () => {
  it("never returns a full card number in the raw text", () => {
    const r = parseSms("Purchase SAR 10.00 at UBER card 4847 1234 5678 9012", { now: NOW });
    expect(r.raw).not.toMatch(/4847/);
    expect(r.raw).toContain("****9012");
  });

  it("uses `now` and warns when the message has no date", () => {
    const r = parseSms("Purchase of SAR 15.00 at CAREEM", { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.occurredAt).toBe(NOW.toISOString());
    expect(r.warnings).toContain("date_missing");
    expect(r.warnings).toContain("bank_unknown");
  });

  it("warns about a foreign currency when no SAR amount is present", () => {
    const r = parseSms("Online purchase USD 20.00 at STEAM card **1111 on 2024-12-01", { now: NOW });
    expect(r.ok && r.currency).toBe("USD");
    expect(r.ok && r.warnings).toContain("foreign_currency");
  });

  it("applies the user's default bank when none is detected", () => {
    const r = parseSms("Purchase SAR 10.00 at UBER on 2024-12-10", { now: NOW, defaultBank: "snb" });
    expect(r.ok && r.bank).toBe("snb");
    expect(r.ok && r.warnings).not.toContain("bank_unknown");
  });

  it("supports a pluggable bank pattern", () => {
    const myBank: BankPattern = {
      id: "mybank",
      name: { en: "My Bank", ar: "بنكي" },
      detect: (t) => /MYBANK/.test(t),
      dateOrder: "YMD",
      refine: (_text, p) => ({ ...p, merchant: p.merchant?.toUpperCase() ?? null }),
    };
    const r = parseSms("MYBANK purchase SAR 9.00 at coffee lab on 24-12-01 10:00", {
      now: NOW,
      banks: [myBank],
    });
    expect(r.ok && r.bank).toBe("mybank");
    expect(r.ok && r.merchant).toBe("COFFEE LAB");
    expect(r.ok && riyadh(r.occurredAt)).toBe("2024-12-01 10:00");
  });

  it("does not treat the balance as the amount", () => {
    const r = parseSms("Balance: SAR 9,999.00\nPurchase SAR 12.00 at KFC", { now: NOW });
    expect(r.ok && r.amount).toBe(12);
  });
});

describe("parseMany", () => {
  it("splits messages on blank lines and parses all samples", () => {
    const results = parseMany(SAMPLE_PASTE, { now: NOW });
    expect(results).toHaveLength(SMS_SAMPLES.length);
    expect(results.filter((r) => r.ok)).toHaveLength(SMS_SAMPLES.filter((s) => s.expect.ok).length);
  });
});

describe("normalize & mask", () => {
  it("converts Arabic-Indic digits and separators", () => {
    expect(normalizeSms("١٬٢٥٠٫٠٠ ريال")).toBe("1,250.00 ريال");
  });

  it("splits on blank lines and dashed separators", () => {
    expect(splitMessages("a\nb\n\n\nc\n---\nd")).toEqual(["a\nb", "c", "d"]);
  });

  it("masks IBANs, grouped and long numbers but not dates or amounts", () => {
    const out = maskSensitive(
      "IBAN SA0380000000608010167519 card 4847-1234-5678-9012 acc 1234567890 date 2024-12-10 amt 1,250.00",
    );
    expect(out).toBe("IBAN ****7519 card ****9012 acc ****7890 date 2024-12-10 amt 1,250.00");
  });

  it("masks bank-masked card numbers down to last 4", () => {
    expect(maskSensitive("card 484783******1234")).toBe("card ****1234");
  });
});

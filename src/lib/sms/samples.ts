/**
 * Sample Saudi bank / wallet SMS messages for testing the parser.
 *
 * These are representative of the layouts banks use (Arabic and English,
 * multi-line "label: value" and single-sentence forms). They are written for
 * testing, not copied from real accounts: names, cards and amounts are fake.
 * When you meet a real format the parser misses, add it here with the
 * expected result and make the test pass (see README).
 */
import type { FailReason, TxnKind } from "./types";

export interface SmsSample {
  name: string;
  text: string;
  expect:
    | {
        ok: true;
        amount: number;
        currency?: string;
        kind: TxnKind;
        merchant: string | null;
        cardLast4: string | null;
        bank: string | null;
        /** Local Riyadh time "YYYY-MM-DD HH:mm" */
        riyadhTime?: string;
        paymentMethod?: string | null;
      }
    | { ok: false; reason: FailReason };
}

export const SMS_SAMPLES: SmsSample[] = [
  {
    name: "Al Rajhi — Arabic POS purchase (mada Apple Pay)",
    text: "شراء عبر نقاط البيع\nبطاقة:4567;مدى-ابل باي\nمبلغ:SAR 45.50\nلدى:HUNGERSTATION\nفي:24-12-10 21:35",
    expect: { ok: true, amount: 45.5, kind: "purchase", merchant: "HUNGERSTATION", cardLast4: "4567", bank: "alrajhi", riyadhTime: "2024-12-10 21:35", paymentMethod: "apple_pay" },
  },
  {
    name: "Al Rajhi — English POS purchase",
    text: "PoS Purchase\nBy:8812;mada-Apple Pay\nAmount:SAR 120.00\nAt:ALDREES 4512\nDate:2024-12-09 08:05",
    expect: { ok: true, amount: 120, kind: "purchase", merchant: "ALDREES 4512", cardLast4: "8812", bank: "alrajhi", riyadhTime: "2024-12-09 08:05" },
  },
  {
    name: "Al Rajhi — Arabic online purchase in USD (SAR amount wins)",
    text: "شراء إنترنت\nبطاقة:4567;فيزا\nمن:NETFLIX.COM\nمبلغ:USD 15.99 (SAR 60.25)\nفي:24-12-05 03:10",
    expect: { ok: true, amount: 60.25, currency: "SAR", kind: "purchase", merchant: "NETFLIX.COM", cardLast4: "4567", bank: "alrajhi", riyadhTime: "2024-12-05 03:10", paymentMethod: "card" },
  },
  {
    name: "Al Rajhi — Arabic outgoing transfer",
    text: "حوالة داخلية صادرة\nمن:***2210\nمبلغ:SAR 500.00\nإلى:محمد عبدالله\nفي:24-12-08 14:20\nمصرف الراجحي",
    expect: { ok: true, amount: 500, kind: "transfer", merchant: "محمد عبدالله", cardLast4: "2210", bank: "alrajhi", riyadhTime: "2024-12-08 14:20", paymentMethod: "bank_transfer" },
  },
  {
    name: "Al Rajhi — Arabic incoming transfer (salary)",
    text: "حوالة واردة\nمبلغ:SAR 8,500.00\nمن:شركة الأفق المحدودة\nإلى:***2210\nفي:24-11-27 09:00\nالراجحي",
    expect: { ok: true, amount: 8500, kind: "deposit", merchant: "شركة الأفق المحدودة", cardLast4: "2210", bank: "alrajhi", riyadhTime: "2024-11-27 09:00" },
  },
  {
    name: "SNB — Arabic online purchase",
    text: "شراء عبر الإنترنت\nبطاقة: مدى ****3344\nلدى: KUDU\nالمبلغ: 32.00 SAR\nالتاريخ: 10/12/2024 13:45\nSNB الأهلي",
    expect: { ok: true, amount: 32, kind: "purchase", merchant: "KUDU", cardLast4: "3344", bank: "snb", riyadhTime: "2024-12-10 13:45", paymentMethod: "mada" },
  },
  {
    name: "SNB — English one-line purchase with balance",
    text: "SNB: Purchase of SAR 89.75 at JAHEZ with mada card ending 3344 on 08/12/2024 at 9:41 PM. Available balance: SAR 4,210.15",
    expect: { ok: true, amount: 89.75, kind: "purchase", merchant: "JAHEZ", cardLast4: "3344", bank: "snb", riyadhTime: "2024-12-08 21:41", paymentMethod: "mada" },
  },
  {
    name: "Riyad Bank — Arabic credit card purchase",
    text: "بنك الرياض\nعملية شراء بمبلغ 250.00 ريال\nلدى: PANDA RETAIL CO\nبطاقة ائتمانية ****9001\nبتاريخ 2024-12-07 18:22",
    expect: { ok: true, amount: 250, kind: "purchase", merchant: "PANDA RETAIL CO", cardLast4: "9001", bank: "riyad", riyadhTime: "2024-12-07 18:22", paymentMethod: "card" },
  },
  {
    name: "Riyad Bank — English credit card",
    text: "Riyad Bank: Your credit card ****9001 was used for SAR 1,250.00 at IKEA RIYADH on 2024-12-01 16:10.",
    expect: { ok: true, amount: 1250, kind: "purchase", merchant: "IKEA RIYADH", cardLast4: "9001", bank: "riyad", riyadhTime: "2024-12-01 16:10" },
  },
  {
    name: "SAB — English debit card, named month",
    text: "SAB: Debit card purchase SAR 18.50 at STARBUCKS KSA. Card **5566. 11-Dec-2024 07:55",
    expect: { ok: true, amount: 18.5, kind: "purchase", merchant: "STARBUCKS KSA", cardLast4: "5566", bank: "sab", riyadhTime: "2024-12-11 07:55" },
  },
  {
    name: "SAB — Arabic ATM withdrawal",
    text: "ساب: سحب نقدي من الصراف الآلي\nالمبلغ: 1,000.00 ريال\nالبطاقة: ***5566\nالموقع: ATM OLAYA\nالتاريخ: 05/12/2024 22:30",
    expect: { ok: true, amount: 1000, kind: "withdrawal", merchant: "ATM OLAYA", cardLast4: "5566", bank: "sab", riyadhTime: "2024-12-05 22:30", paymentMethod: "cash" },
  },
  {
    name: "Alinma — Arabic POS with 12h Arabic time suffix",
    text: "مصرف الإنماء\nشراء نقاط بيع\nالمبلغ: 64.00 ر.س\nالمتجر: نون NOON\nالبطاقة: **7012\nالتاريخ: 2024/12/06 11:15 م",
    expect: { ok: true, amount: 64, kind: "purchase", merchant: "نون NOON", cardLast4: "7012", bank: "alinma", riyadhTime: "2024-12-06 23:15" },
  },
  {
    name: "Alinma — English refund",
    text: "Alinma Bank: Refund of SAR 199.00 from NAMSHI credited to card **7012 on 03/12/2024 10:02",
    expect: { ok: true, amount: 199, kind: "refund", merchant: "NAMSHI", cardLast4: "7012", bank: "alinma", riyadhTime: "2024-12-03 10:02" },
  },
  {
    name: "Albilad — Arabic debit without colons",
    text: "بنك البلاد\nخصم من حساب ****6655\nمبلغ 75.00 ريال\nلدى STC\nفي 2024-12-04 19:40",
    expect: { ok: true, amount: 75, kind: "purchase", merchant: "STC", cardLast4: "6655", bank: "albilad", riyadhTime: "2024-12-04 19:40" },
  },
  {
    name: "STC Pay — English payment",
    text: "stc pay: You paid SAR 23.00 to Barns Coffee on 12/12/2024 08:30 AM",
    expect: { ok: true, amount: 23, kind: "purchase", merchant: "Barns Coffee", cardLast4: null, bank: "stcpay", riyadhTime: "2024-12-12 08:30", paymentMethod: "wallet" },
  },
  {
    name: "STC Pay — Arabic transfer",
    text: "STC Pay\nتم تحويل 150.00 ريال إلى سارة أحمد\nبتاريخ 11/12/2024 20:15",
    expect: { ok: true, amount: 150, kind: "transfer", merchant: "سارة أحمد", cardLast4: null, bank: "stcpay", riyadhTime: "2024-12-11 20:15", paymentMethod: "wallet" },
  },
  {
    name: "urpay — Arabic incoming",
    text: "urpay: تم استلام 300 ريال من خالد العتيبي في 10/12/2024 04:30 م",
    expect: { ok: true, amount: 300, kind: "deposit", merchant: "خالد العتيبي", cardLast4: null, bank: "urpay", riyadhTime: "2024-12-10 16:30" },
  },
  {
    name: "barq — Arabic incoming",
    text: "برق: تم استلام 300 ريال من خالد العتيبي في 10/12/2024 04:30 م",
    expect: { ok: true, amount: 300, kind: "deposit", merchant: "خالد العتيبي", cardLast4: null, bank: "barq", riyadhTime: "2024-12-10 16:30", paymentMethod: "wallet" },
  },
  {
    name: "ANB — English spent",
    text: "ANB: SAR 42.00 spent at MCDONALDS on card ending 1188 on 09-12-2024 13:05",
    expect: { ok: true, amount: 42, kind: "purchase", merchant: "MCDONALDS", cardLast4: "1188", bank: "anb", riyadhTime: "2024-12-09 13:05" },
  },
  {
    name: "Arabic-Indic digits (Al Rajhi layout)",
    text: "شراء\nبطاقة:٤٥٦٧;مدى\nمبلغ:SAR ١٢٣٫٥٠\nلدى:JAHEZ\nفي:٢٤-١٢-١١ ٠٩:١٥",
    expect: { ok: true, amount: 123.5, kind: "purchase", merchant: "JAHEZ", cardLast4: "4567", bank: "alrajhi", riyadhTime: "2024-12-11 09:15" },
  },
  {
    name: "Full card number gets masked",
    text: "Purchase SAR 10.00 at UBER card 4847123456789012 on 2024-12-10",
    expect: { ok: true, amount: 10, kind: "purchase", merchant: "UBER", cardLast4: "9012", bank: null, riyadhTime: "2024-12-10 12:00" },
  },
  {
    name: "Arabic bill payment",
    text: "سداد فاتورة الكهرباء SEC بمبلغ 310.40 ريال من حساب ****2210 بتاريخ 01/12/2024",
    expect: { ok: true, amount: 310.4, kind: "purchase", merchant: "الكهرباء SEC", cardLast4: "2210", bank: null, riyadhTime: "2024-12-01 12:00" },
  },
  {
    name: "OTP message is rejected",
    text: "رمز التحقق: 482910 لعملية شراء بمبلغ 120.00 ريال لدى AMAZON. لا تشارك الرمز مع أحد",
    expect: { ok: false, reason: "not_transaction" },
  },
  {
    name: "Declined purchase is rejected",
    text: "Al Rajhi: Purchase of SAR 350.00 at EXTRA declined - insufficient balance",
    expect: { ok: false, reason: "declined" },
  },
  {
    name: "Balance notification is rejected",
    text: "رصيدك الحالي في حساب ****2210 هو 12,450.00 ريال",
    expect: { ok: false, reason: "not_transaction" },
  },
  {
    name: "Promotion is rejected",
    text: "Get 20% cashback up to SAR 100 on Jahez orders this weekend!",
    expect: { ok: false, reason: "not_transaction" },
  },
  {
    name: "Text without an amount",
    text: "Welcome to online banking. Your login was successful.",
    expect: { ok: false, reason: "no_amount" },
  },
];

/** All successful samples joined as one paste, separated by blank lines. */
export const SAMPLE_PASTE = SMS_SAMPLES.map((s) => s.text).join("\n\n");

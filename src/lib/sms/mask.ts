/**
 * Masks card numbers, account numbers and IBANs, keeping only the last 4
 * digits. Applied to every SMS before it is stored or echoed back.
 */

const keepLast4 = (match: string): string => {
  const digits = match.replace(/\D/g, "");
  return `****${digits.slice(-4)}`;
};

const MASKS: RegExp[] = [
  // Saudi IBAN: SA + 22 digits, optionally grouped by spaces
  /\bSA\d{2}(?:[ ]?\d){20}\b/gi,
  // Partially masked card from banks, e.g. 484783******1234 or 4847XXXXXXXX1234
  /\b\d{4,6}[*xX•]{4,}\d{4}\b/g,
  // Card number grouped in 4s: 4847 1234 5678 9012 / 4847-1234-5678-9012
  /\b\d{4}(?:[ -]\d{4}){2,3}\b/g,
  // Any long run of digits (account / card / phone numbers): 8+ digits
  /\b\d{8,}\b/g,
];

export function maskSensitive(text: string): string {
  let out = text;
  for (const re of MASKS) out = out.replace(re, keepLast4);
  return out;
}

/** Extract the last 4 digits of whatever digit/mask run is given, if any. */
export function last4(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

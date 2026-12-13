/**
 * Text normalization applied before any pattern matching, so every regex
 * only has to deal with ASCII digits and one kind of punctuation.
 */

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩"; // U+0660..U+0669
const PERSIAN = "۰۱۲۳۴۵۶۷۸۹"; // U+06F0..U+06F9 (sometimes used by phones)

export function toAsciiDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const a = ARABIC_INDIC.indexOf(ch);
    if (a >= 0) {
      out += String(a);
      continue;
    }
    const p = PERSIAN.indexOf(ch);
    out += p >= 0 ? String(p) : ch;
  }
  return out;
}

export function normalizeSms(input: string): string {
  return (
    toAsciiDigits(input)
      // Arabic decimal / thousands separators -> ASCII
      .replace(/٫/g, ".") // ٫
      .replace(/٬/g, ",") // ٬
      .replace(/،/g, ",") // Arabic comma ،
      // Full-width / Arabic colon variants -> ':'
      .replace(/[：؛]/g, (m) => (m === "؛" ? ";" : ":"))
      // Strip bidi control characters that phones insert around numbers
      .replace(/[‎‏‪-‮⁦-⁩؜]/g, "")
      // Tatweel (ـ) is decorative
      .replace(/ـ/g, "")
      // Non-breaking & other unicode spaces -> normal space
      .replace(/[  -​  　]/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+/g, " ")
      .split("\n")
      .map((l) => l.trim())
      .join("\n")
      .trim()
  );
}

/**
 * Split a paste containing many messages into individual messages.
 * Messages are separated by one or more blank lines, or a line of dashes.
 */
export function splitMessages(paste: string): string[] {
  return paste
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*(?:-{3,}|={3,})?[ \t]*\n(?:[ \t]*\n)*/)
    .map((m) => m.trim())
    .filter((m) => m.length > 0);
}

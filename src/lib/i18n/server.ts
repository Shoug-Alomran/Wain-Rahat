import "server-only";
import { cookies } from "next/headers";
import { dictionaries, type Dict } from "./dictionaries";
import type { Locale } from "@/lib/format";

export const LOCALE_COOKIE = "lang";
export const THEME_COOKIE = "theme";
export type Theme = "system" | "light" | "dark";

/** Current UI language from the `lang` cookie (default Arabic). */
export async function getLocale(): Promise<Locale> {
  const v = (await cookies()).get(LOCALE_COOKIE)?.value;
  return v === "en" ? "en" : "ar";
}

export async function getTheme(): Promise<Theme> {
  const v = (await cookies()).get(THEME_COOKIE)?.value;
  return v === "light" || v === "dark" ? v : "system";
}

export async function getDict(): Promise<{ locale: Locale; t: Dict }> {
  const locale = await getLocale();
  return { locale, t: dictionaries[locale] };
}

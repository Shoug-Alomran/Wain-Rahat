"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth";
import { userDoc } from "@/lib/firebase/schema";
import { LOCALE_COOKIE, THEME_COOKIE } from "@/lib/i18n/server";
import { preferenceInput } from "@/lib/validation";

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Language / theme live in cookies (so the very first HTML is rendered in the
 * right direction and colors) and are mirrored to the profile when signed in.
 */
export async function setPreference(input: { language?: "ar" | "en"; theme?: "system" | "light" | "dark" }) {
  const parsed = preferenceInput.safeParse(input);
  if (!parsed.success) return;
  const { language, theme } = parsed.data;

  const jar = await cookies();
  const opts = { path: "/", maxAge: ONE_YEAR, sameSite: "lax" as const, httpOnly: true, secure: process.env.NODE_ENV === "production" };
  if (language) jar.set(LOCALE_COOKIE, language, opts);
  if (theme) jar.set(THEME_COOKIE, theme, opts);

  const user = await getSessionUser();
  if (user?.emailVerified) {
    await userDoc(user.uid).set({ ...(language ? { language } : {}), ...(theme ? { theme } : {}) }, { merge: true });
  }
  revalidatePath("/", "layout");
}

import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuth } from "@/lib/firebase/admin";
import { isFirebaseConfigured } from "@/lib/env";

/**
 * Session handling (Data Access Layer).
 *
 * After the browser signs in with Firebase Auth (incl. the TOTP second factor
 * when enrolled), /api/auth/session exchanges the ID token for a Firebase
 * *session cookie*: HTTP-only, Secure, SameSite=Lax, 14 days. Every request
 * verifies it with `checkRevoked`, so "sign out of all devices"
 * (revokeRefreshTokens) takes effect immediately.
 *
 * Firebase only issues an ID token after all factors are verified, so a valid
 * session always satisfies 2FA.
 */
export const SESSION_COOKIE = "__session";
export const SESSION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  provider: string | null;
}

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (!isFirebaseConfigured()) return null;
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  try {
    const t = await adminAuth().verifySessionCookie(cookie, true);
    return {
      uid: t.uid,
      email: t.email ?? null,
      emailVerified: t.email_verified === true,
      name: typeof t.name === "string" ? t.name : null,
      provider: t.firebase?.sign_in_provider ?? null,
    };
  } catch {
    return null; // expired, revoked or tampered
  }
});

/** For pages and Server Actions: redirects to /login when there is no valid session. */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.emailVerified) redirect("/verify-email");
  return user;
});

/** For Route Handlers: null instead of a redirect (the handler answers 401). */
export async function getApiUser(): Promise<SessionUser | null> {
  const user = await getSessionUser();
  return user && user.emailVerified ? user : null;
}

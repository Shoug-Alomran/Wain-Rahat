"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser, SESSION_COOKIE } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";

/** Sign out of this browser: drop the session cookie. */
export async function signOut(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}

/**
 * Sign out of every device: revoke all refresh tokens. Every existing
 * session cookie then fails verifySessionCookie(…, checkRevoked = true).
 */
export async function signOutEverywhere(): Promise<void> {
  const user = await getSessionUser();
  if (user) await adminAuth().revokeRefreshTokens(user.uid);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

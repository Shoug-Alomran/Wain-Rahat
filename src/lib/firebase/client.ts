"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { AUTH_EMULATOR_HOST, FIREBASE_CONFIG } from "@/lib/env";

/**
 * Browser Firebase Auth, used only to *sign in* (password, Google, TOTP).
 * Persistence is in-memory: right after sign-in the ID token is exchanged for
 * an HTTP-only session cookie (/api/auth/session) and the browser copy is
 * dropped, so no token ever sits in localStorage/IndexedDB.
 */
let auth: Auth | null = null;

export function clientAuth(): Auth {
  if (auth) return auth;
  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  auth = getAuth(app);
  void setPersistence(auth, inMemoryPersistence);
  if (AUTH_EMULATOR_HOST) connectAuthEmulator(auth, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  return auth;
}

export class SessionError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Exchange the signed-in user's ID token for a server session cookie. */
export async function establishSession(user: User): Promise<void> {
  const idToken = await user.getIdToken(true);
  const res = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  await signOut(clientAuth());
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new SessionError(body.error ?? "session_failed");
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";
import { ensureUserSetup } from "@/lib/firebase/schema";
import { LOCALE_COOKIE } from "@/lib/i18n/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const body = z.object({ idToken: z.string().min(20).max(4096) });
const secure = process.env.NODE_ENV === "production";

/** Same-origin check: this endpoint sets the auth cookie, so refuse cross-site posts. */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === request.nextUrl.origin;
}

/**
 * POST { idToken } → HTTP-only session cookie.
 * Called by the browser right after a successful Firebase sign-in (all
 * factors done). Requires a verified e-mail and a fresh sign-in.
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!(await rateLimit("session", await clientIp()))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(parsed.data.idToken, true);
  } catch {
    return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  }
  // Only mint a session from a sign-in that just happened.
  if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
    return NextResponse.json({ error: "stale_login" }, { status: 401 });
  }
  if (!decoded.email_verified) return NextResponse.json({ error: "email_not_verified" }, { status: 403 });

  const sessionCookie = await adminAuth().createSessionCookie(parsed.data.idToken, { expiresIn: SESSION_MAX_AGE_MS });

  const cookieLang = request.cookies.get(LOCALE_COOKIE)?.value === "en" ? "en" : "ar";
  const profile = await ensureUserSetup(decoded.uid, {
    displayName: typeof decoded.name === "string" ? decoded.name : null,
    language: cookieLang,
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, sessionCookie, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS / 1000,
  });
  // UI language follows the saved profile preference.
  res.cookies.set(LOCALE_COOKIE, profile.language, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 31_536_000 });
  return res;
}

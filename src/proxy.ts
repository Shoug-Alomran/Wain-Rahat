import { NextResponse, type NextRequest } from "next/server";
import { AUTH_EMULATOR_HOST, FIREBASE_CONFIG } from "@/lib/env";

/**
 * Runs before every page request:
 *   1. builds a per-request CSP nonce,
 *   2. sends visitors without a session cookie away from app pages.
 * The cookie itself is verified (signature, expiry, revocation) by
 * requireUser() in the (app) layout and in every action / route handler.
 */

const SESSION_COOKIE = "__session"; // keep in sync with src/lib/auth.ts
const APP_PREFIXES = ["/dashboard", "/transactions", "/add", "/accounts", "/plan", "/categories", "/settings", "/reports"];

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  const authDomain = FIREBASE_CONFIG.authDomain ? `https://${FIREBASE_CONFIG.authDomain}` : "";
  const emulator = AUTH_EMULATOR_HOST ? `http://${AUTH_EMULATOR_HOST}` : "";
  return [
    `default-src 'self'`,
    // strict-dynamic lets Firebase's nonce'd bundle load Google's sign-in helper.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used by React/Recharts; script injection stays nonce-locked.
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    // Firebase Auth REST endpoints.
    `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com ${emulator}${isDev ? " ws:" : ""}`,
    // Google sign-in popup / Firebase auth helper iframe.
    `frame-src ${authDomain} https://accounts.google.com https://apis.google.com`,
    // pdf.js parses statement PDFs in a same-origin Web Worker.
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    isDev ? "" : "upgrade-insecure-requests",
  ]
    .filter(Boolean)
    .join("; ")
    .replace(/\s+/g, " ");
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const path = request.nextUrl.pathname;

  if (!request.cookies.has(SESSION_COOKIE) && APP_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    const redirect = NextResponse.redirect(url);
    redirect.headers.set("Content-Security-Policy", csp);
    return redirect;
  }

  // Next.js reads the nonce from the request CSP header and applies it to its scripts.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

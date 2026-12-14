"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { FirebaseError } from "firebase/app";
import {
  getMultiFactorResolver,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  TotpMultiFactorGenerator,
  type MultiFactorError,
  type MultiFactorResolver,
  type User,
  type UserCredential,
} from "firebase/auth";
import { Alert } from "@/components/ui";
import { clientAuth } from "@/lib/firebase/client";
import { isFirebaseConfigured } from "@/lib/env";
import type { Dict } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";

/** Map Firebase Auth error codes to user-facing text (never leak raw codes). */
export function authErrorMessage(err: unknown, t: Dict): string {
  const code = err instanceof FirebaseError ? err.code : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return t.auth.invalidCredentials;
    case "auth/too-many-requests":
      return t.common.tooMany;
    case "auth/invalid-verification-code":
    case "auth/missing-code":
      return t.auth.invalidCode;
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return t.auth.passwordRules;
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return t.auth.linkExpired;
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return t.auth.popupClosed;
    default:
      // Dev only: surface the real cause in the console (never shown in the UI).
      if (process.env.NODE_ENV === "development") console.error("[auth]", code || err);
      return t.common.somethingWrong;
  }
}

export function PasswordInput({
  name,
  autoComplete,
  label,
  showRules,
}: {
  name: string;
  autoComplete: string;
  label: string;
  showRules?: boolean;
}) {
  const [show, setShow] = useState(false);
  const { t } = useI18n();
  return (
    <div>
      <label htmlFor={name} className="label">
        {label}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          type={show ? "text" : "password"}
          required
          minLength={autoComplete === "current-password" ? 1 : 8}
          maxLength={128}
          autoComplete={autoComplete}
          className="input pe-11"
          dir="ltr"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute inset-y-0 end-0 grid w-11 place-items-center text-muted"
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {showRules && <p className="mt-1 text-xs text-muted">{t.auth.passwordRules}</p>}
    </div>
  );
}

export function EmailInput({ defaultValue, readOnly }: { defaultValue?: string; readOnly?: boolean }) {
  const { t } = useI18n();
  return (
    <div>
      <label htmlFor="email" className="label">
        {t.auth.email}
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        maxLength={254}
        autoComplete="email"
        inputMode="email"
        className="input"
        dir="ltr"
        defaultValue={defaultValue}
        readOnly={readOnly}
      />
    </div>
  );
}

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.6 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
    />
  </svg>
);

function Divider() {
  const { t } = useI18n();
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-muted">
      <span className="h-px flex-1 bg-border" />
      {t.auth.orContinue}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/**
 * Email/password + Google sign-in with the TOTP second step.
 *
 * Calls `onUser` with a fully authenticated Firebase user (all factors done).
 * Used by the login page (then exchanged for a session cookie) and by the
 * settings page to re-confirm identity before changing 2FA.
 */
export function SignInPanel({
  onUser,
  fixedEmail,
  showPassword = true,
  showGoogle = true,
  footer,
  initialError,
}: {
  onUser: (user: User) => Promise<string | void>;
  /** Pre-filled, read-only email (re-authentication). */
  fixedEmail?: string;
  showPassword?: boolean;
  showGoogle?: boolean;
  footer?: React.ReactNode;
  initialError?: string;
}) {
  const { t } = useI18n();
  const [error, setError] = useState<string | undefined>(initialError);
  const [busy, setBusy] = useState(false);
  const [resolver, setResolver] = useState<MultiFactorResolver | null>(null);

  if (!isFirebaseConfigured()) return <Alert>{t.auth.notConfigured}</Alert>;

  /** Run a sign-in attempt; handles the "second factor required" branch. */
  async function attempt(run: () => Promise<UserCredential>) {
    setBusy(true);
    setError(undefined);
    try {
      const cred = await run();
      const err = await onUser(cred.user);
      if (err) setError(err);
    } catch (e) {
      if (e instanceof FirebaseError && e.code === "auth/multi-factor-auth-required") {
        setResolver(getMultiFactorResolver(clientAuth(), e as MultiFactorError));
      } else {
        setError(authErrorMessage(e, t));
      }
    } finally {
      setBusy(false);
    }
  }

  async function onPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fixedEmail ?? fd.get("email") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    await attempt(() => signInWithEmailAndPassword(clientAuth(), email, password));
  }

  function onGoogle() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters(fixedEmail ? { login_hint: fixedEmail, prompt: "select_account" } : { prompt: "select_account" });
    void attempt(() => signInWithPopup(clientAuth(), provider));
  }

  async function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!resolver) return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    const hint = resolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!hint) {
      setError(t.common.somethingWrong);
      return;
    }
    await attempt(() => resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code)));
  }

  if (resolver) {
    return (
      <form onSubmit={onCode} className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">{t.auth.mfaTitle}</h2>
          <p className="text-sm text-muted">{t.auth.mfaBody}</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <div>
          <label htmlFor="code" className="label">
            {t.auth.code}
          </label>
          <input
            id="code"
            name="code"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            className="input text-center text-2xl tracking-[0.5em]"
            dir="ltr"
            autoFocus
          />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? t.common.loading : t.auth.verify}
        </button>
        <button type="button" className="btn-ghost w-full" onClick={() => setResolver(null)}>
          {t.common.back}
        </button>
      </form>
    );
  }

  return (
    <div>
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {showGoogle && (
        <button type="button" className="btn-secondary w-full" onClick={onGoogle} disabled={busy}>
          <GoogleIcon />
          {t.auth.google}
        </button>
      )}
      {showGoogle && showPassword && <Divider />}
      {showPassword && (
        <form onSubmit={onPassword} className="space-y-4">
          <EmailInput defaultValue={fixedEmail} readOnly={Boolean(fixedEmail)} />
          <PasswordInput name="password" autoComplete="current-password" label={t.auth.password} />
          {!fixedEmail && (
            <div className="flex justify-end">
              <Link href="/forgot-password" className="text-sm text-primary hover:underline">
                {t.auth.forgot}
              </Link>
            </div>
          )}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? t.common.loading : t.auth.logIn}
          </button>
        </form>
      )}
      {footer}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MailCheck } from "lucide-react";
import { FirebaseError } from "firebase/app";
import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
  type User,
} from "firebase/auth";
import { Alert } from "@/components/ui";
import { authErrorMessage, EmailInput, PasswordInput, SignInPanel } from "@/components/sign-in-panel";
import { clientAuth, establishSession, SessionError } from "@/lib/firebase/client";
import { isFirebaseConfigured } from "@/lib/env";
import { fmt } from "@/lib/i18n/dictionaries";
import { useI18n } from "@/lib/i18n/client";

/** Where verification / reset emails send the user back to. */
const continueUrl = () => ({ url: `${window.location.origin}/login` });

/** Same rule as the server: ≥ 8 chars with letters and digits. */
const PASSWORD_OK = (p: string) => p.length >= 8 && p.length <= 128 && /\p{L}/u.test(p) && /\d/.test(p);

export function LoginForm({ next, linkError }: { next: string; linkError?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  // Signed in with an unverified email: keep the user in memory only so the
  // "resend" button can work, and show the check-email screen.
  const [unverified, setUnverified] = useState<User | null>(null);

  if (unverified) return <CheckEmail email={unverified.email ?? undefined} user={unverified} />;

  async function onUser(user: User): Promise<string | void> {
    if (!user.emailVerified) {
      setUnverified(user);
      return;
    }
    try {
      await establishSession(user);
    } catch (e) {
      if (e instanceof SessionError && e.code === "email_not_verified") return t.auth.emailNotConfirmed;
      if (e instanceof SessionError && e.code === "rate_limited") return t.common.tooMany;
      return t.common.somethingWrong;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <div className="card p-6">
      <h1 className="mb-6 text-2xl font-bold">{t.auth.logInTitle}</h1>
      <SignInPanel
        onUser={onUser}
        initialError={linkError ? t.auth.linkExpired : undefined}
        footer={
          <p className="mt-6 text-center text-sm text-muted">
            {t.auth.noAccount}{" "}
            <Link href="/signup" className="font-medium text-primary hover:underline">
              {t.auth.signUp}
            </Link>
          </p>
        }
      />
    </div>
  );
}

export function SignUpForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) return <CheckEmail email={sentTo} />;
  if (!isFirebaseConfigured()) return <Alert>{t.auth.notConfigured}</Alert>;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get("name") ?? "").trim().slice(0, 80);
    const email = String(fd.get("email") ?? "").trim().toLowerCase();
    const password = String(fd.get("password") ?? "");
    if (!PASSWORD_OK(password)) {
      setError(t.auth.passwordRules);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { user } = await createUserWithEmailAndPassword(clientAuth(), email, password);
      if (name) await updateProfile(user, { displayName: name });
      await sendEmailVerification(user, continueUrl());
      await signOut(clientAuth());
      setSentTo(email);
    } catch (err) {
      // Don't reveal that an account exists: show the same "check your email".
      if (err instanceof FirebaseError && err.code === "auth/email-already-in-use") setSentTo(email);
      else setError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onGoogleUser(user: User): Promise<string | void> {
    try {
      await establishSession(user);
    } catch {
      return t.common.somethingWrong;
    }
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <div className="card p-6">
      <h1 className="mb-6 text-2xl font-bold">{t.auth.signUpTitle}</h1>
      <SignInPanel onUser={onGoogleUser} showPassword={false} />
      <div className="my-5 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" />
        {t.auth.orContinue}
        <span className="h-px flex-1 bg-border" />
      </div>
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div>
          <label htmlFor="name" className="label">
            {t.auth.fullName} <span className="font-normal text-muted">({t.common.optional})</span>
          </label>
          <input id="name" name="name" maxLength={80} autoComplete="name" className="input" />
        </div>
        <EmailInput />
        <PasswordInput name="password" autoComplete="new-password" label={t.auth.password} showRules />
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? t.common.loading : t.auth.signUp}
        </button>
        <p className="text-xs text-muted">{t.auth.terms}</p>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        {t.auth.haveAccount}{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          {t.auth.logIn}
        </Link>
      </p>
    </div>
  );
}

/**
 * "Check your email". With `user` (signed in, unverified, in memory only)
 * the resend button works directly; otherwise it points back to log in,
 * which brings the user here again with a live session to resend from.
 */
export function CheckEmail({ email, user }: { email?: string; user?: User }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ error?: string; message?: string }>({});
  const [busy, setBusy] = useState(false);

  async function resend() {
    if (!user) return;
    setBusy(true);
    try {
      await sendEmailVerification(user, continueUrl());
      setState({ message: t.auth.resent });
    } catch (e) {
      setState({ error: authErrorMessage(e, t) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-6 text-center">
      <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">
        <MailCheck className="size-7" aria-hidden />
      </div>
      <h1 className="mb-2 text-2xl font-bold">{t.auth.checkEmailTitle}</h1>
      <p className="mb-6 text-sm text-muted">{email ? fmt(t.auth.checkEmailBody, { email }) : t.auth.verifyFirst}</p>
      <div className="space-y-3 text-start">
        {state.error && <Alert>{state.error}</Alert>}
        {state.message && <Alert kind="success">{state.message}</Alert>}
        {user && (
          <button type="button" className="btn-secondary w-full" onClick={resend} disabled={busy}>
            {t.auth.resend}
          </button>
        )}
      </div>
      <Link
        href="/login"
        onClick={() => void signOut(clientAuth())}
        className="mt-4 inline-block text-sm text-primary hover:underline"
      >
        {t.auth.logIn}
      </Link>
    </div>
  );
}

export function ForgotPasswordForm() {
  const { t } = useI18n();
  const [state, setState] = useState<{ error?: string; message?: string }>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    try {
      await sendPasswordResetEmail(clientAuth(), email, continueUrl());
      setState({ message: t.auth.resetSent });
    } catch (err) {
      // Same message whether or not the account exists (no enumeration).
      if (err instanceof FirebaseError && err.code === "auth/user-not-found") setState({ message: t.auth.resetSent });
      else setState({ error: authErrorMessage(err, t) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-6">
      <h1 className="mb-2 text-2xl font-bold">{t.auth.resetTitle}</h1>
      <p className="mb-6 text-sm text-muted">{t.auth.resetBody}</p>
      <form onSubmit={onSubmit} className="space-y-4">
        {state.error && <Alert>{state.error}</Alert>}
        {state.message && <Alert kind="success">{state.message}</Alert>}
        <EmailInput />
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? t.common.loading : t.auth.sendReset}
        </button>
      </form>
      <Link href="/login" className="mt-6 block text-center text-sm text-primary hover:underline">
        {t.common.back}
      </Link>
    </div>
  );
}

/**
 * Handles Firebase email action links (set this page as the custom action
 * URL in Firebase Console → Authentication → Templates): verify email,
 * reset password, and undo an email change.
 */
export function EmailAction({ mode, oobCode }: { mode: string; oobCode: string }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<"loading" | "form" | "done" | "error">(oobCode ? "loading" : "error");
  const [message, setMessage] = useState<string>(t.auth.linkExpired);
  const [email, setEmail] = useState("");
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!oobCode) return;
    let cancelled = false;
    (async () => {
      try {
        if (mode === "resetPassword") {
          const addr = await verifyPasswordResetCode(clientAuth(), oobCode);
          if (cancelled) return;
          setEmail(addr);
          setStatus("form");
        } else if (mode === "verifyEmail" || mode === "recoverEmail" || mode === "verifyAndChangeEmail") {
          await applyActionCode(clientAuth(), oobCode);
          if (cancelled) return;
          setMessage(mode === "verifyEmail" ? t.auth.emailVerifiedDone : t.common.saved);
          setStatus("done");
        } else {
          setStatus("error");
        }
      } catch (e) {
        if (cancelled) return;
        setMessage(authErrorMessage(e, t));
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, oobCode, t]);

  async function onReset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get("password") ?? "");
    if (password !== String(fd.get("confirm") ?? "")) {
      setFormError(t.auth.passwordMismatch);
      return;
    }
    if (!PASSWORD_OK(password)) {
      setFormError(t.auth.passwordRules);
      return;
    }
    setBusy(true);
    try {
      await confirmPasswordReset(clientAuth(), oobCode, password);
      setMessage(t.auth.passwordUpdated);
      setStatus("done");
    } catch (err) {
      setFormError(authErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") return <div className="card p-6 text-center text-sm text-muted">{t.common.loading}</div>;

  if (status === "form") {
    return (
      <div className="card p-6">
        <h1 className="mb-1 text-2xl font-bold">{t.auth.setNewPassword}</h1>
        <p className="mb-6 text-sm text-muted" dir="ltr">
          {email}
        </p>
        <form onSubmit={onReset} className="space-y-4">
          {formError && <Alert>{formError}</Alert>}
          <PasswordInput name="password" autoComplete="new-password" label={t.auth.newPassword} showRules />
          <PasswordInput name="confirm" autoComplete="new-password" label={t.auth.confirmPassword} />
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? t.common.saving : t.common.save}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="card space-y-4 p-6">
      <Alert kind={status === "done" ? "success" : "error"}>{message}</Alert>
      <Link href="/login" className="btn-primary w-full">
        {t.auth.logIn}
      </Link>
    </div>
  );
}

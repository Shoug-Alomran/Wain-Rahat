"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, ShieldCheck } from "lucide-react";
import QRCode from "qrcode";
import {
  multiFactor,
  sendPasswordResetEmail,
  signOut,
  TotpMultiFactorGenerator,
  type TotpSecret,
  type User,
} from "firebase/auth";
import { deleteAccount, disableTotp, updateProfile } from "@/app/actions/settings";
import type { ActionResult } from "@/app/actions/transactions";
import { Alert, SubmitButton } from "@/components/ui";
import { authErrorMessage, SignInPanel } from "@/components/sign-in-panel";
import { clientAuth, establishSession } from "@/lib/firebase/client";
import { useI18n } from "@/lib/i18n/client";

export function ProfileForm({
  displayName,
  storeRawSms,
  budgetAlertPct,
}: {
  displayName: string;
  storeRawSms: boolean;
  budgetAlertPct: number;
}) {
  const { t } = useI18n();
  const [state, action] = useActionState<ActionResult, FormData>(updateProfile, {});
  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert>{state.error}</Alert>}
      {state.message && <Alert kind="success">{state.message}</Alert>}
      <div>
        <label htmlFor="displayName" className="label">
          {t.settings.displayName}
        </label>
        <input id="displayName" name="displayName" maxLength={80} defaultValue={displayName} className="input" />
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="storeRawSms" defaultChecked={storeRawSms} className="mt-1 size-4 accent-[var(--primary)]" />
        <span>
          <span className="block text-sm font-medium">{t.settings.storeRaw}</span>
          <span className="block text-xs text-muted">{t.settings.storeRawHelp}</span>
        </span>
      </label>
      <div>
        <label htmlFor="budgetAlertPct" className="label">
          {t.settings.budgetAlert}
        </label>
        <select id="budgetAlertPct" name="budgetAlertPct" defaultValue={String(budgetAlertPct)} className="input w-auto">
          {[50, 60, 70, 75, 80, 85, 90, 95, 100].map((p) => (
            <option key={p} value={p}>
              {p}%
            </option>
          ))}
        </select>
      </div>
      <SubmitButton pendingText={t.common.saving}>{t.common.save}</SubmitButton>
    </form>
  );
}

type MfaStep =
  | { kind: "idle" }
  | { kind: "reauth"; intent: "enable" | "disable" }
  | { kind: "scan"; user: User; secret: TotpSecret; qr: string };

/**
 * TOTP two-factor setup, done in the browser with the Firebase client SDK
 * (requires Identity Platform with TOTP enabled on the project).
 * Both enabling and disabling start by re-confirming identity.
 */
export function MfaSection({ enabled, hasPassword, email }: { enabled: boolean; hasPassword: boolean; email: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [step, setStep] = useState<MfaStep>({ kind: "idle" });
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function afterReauth(user: User, intent: "enable" | "disable"): Promise<string | void> {
    try {
      if (intent === "disable") {
        const idToken = await user.getIdToken(true);
        await signOut(clientAuth());
        const res = await disableTotp(idToken);
        setResult(res);
        setStep({ kind: "idle" });
        router.refresh();
        return;
      }
      const session = await multiFactor(user).getSession();
      const secret = await TotpMultiFactorGenerator.generateSecret(session);
      const qr = await QRCode.toDataURL(secret.generateQrCodeUrl(email || user.email || "user", "Wain Rahat"), { margin: 1, width: 240 });
      setStep({ kind: "scan", user, secret, qr });
    } catch (e) {
      await signOut(clientAuth());
      return authErrorMessage(e, t);
    }
  }

  async function onConfirm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step.kind !== "scan") return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    setBusy(true);
    try {
      await multiFactor(step.user).enroll(TotpMultiFactorGenerator.assertionForEnrollment(step.secret, code), "Authenticator");
      // Enrolling refreshes the user's tokens; renew the session cookie too.
      await establishSession(step.user).catch(() => router.push("/login"));
      setResult({ ok: true, message: t.settings.mfaEnabled });
      setStep({ kind: "idle" });
      router.refresh();
    } catch (err) {
      setResult({ error: authErrorMessage(err, t) });
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    void signOut(clientAuth());
    setStep({ kind: "idle" });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <ShieldCheck className={`mt-0.5 size-5 shrink-0 ${enabled ? "text-primary" : "text-muted"}`} aria-hidden />
        <div className="flex-1">
          <p className="text-sm font-medium">{t.settings.mfa}</p>
          <p className="text-xs text-muted">{enabled ? t.settings.mfaOn : t.settings.mfaOff}</p>
        </div>
      </div>
      {result?.error && <Alert>{result.error}</Alert>}
      {result?.message && <Alert kind="success">{result.message}</Alert>}

      {step.kind === "reauth" && (
        <div className="space-y-3 rounded-xl bg-subtle p-4">
          <div>
            <p className="font-medium">{t.auth.confirmIdentity}</p>
            <p className="text-xs text-muted">{t.auth.confirmIdentityBody}</p>
          </div>
          <SignInPanel
            fixedEmail={email}
            showPassword={hasPassword}
            showGoogle={!hasPassword}
            onUser={async (user) => {
              if (email && user.email?.toLowerCase() !== email.toLowerCase()) {
                await signOut(clientAuth());
                return t.auth.wrongAccount;
              }
              return afterReauth(user, step.intent);
            }}
          />
          <button type="button" className="btn-ghost w-full" onClick={cancel}>
            {t.common.cancel}
          </button>
        </div>
      )}

      {step.kind === "scan" && (
        <form onSubmit={onConfirm} className="space-y-3 rounded-xl bg-subtle p-4">
          <p className="text-sm">{t.settings.mfaScan}</p>
          {/* QR is a data: URL generated locally; the secret never leaves the browser except to Firebase. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={step.qr} alt="QR code" className="mx-auto size-44 rounded-lg bg-white p-2" />
          <p className="break-all text-center font-mono text-xs" dir="ltr">
            {t.settings.mfaSecret}: {step.secret.secretKey}
          </p>
          <input
            name="code"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="123456"
            aria-label={t.auth.code}
            className="input text-center text-xl tracking-[0.4em]"
            dir="ltr"
          />
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? t.common.loading : t.auth.verify}
          </button>
          <button type="button" className="btn-ghost w-full" onClick={cancel}>
            {t.common.cancel}
          </button>
        </form>
      )}

      {step.kind === "idle" && (
        <button
          type="button"
          className={enabled ? "btn-secondary" : "btn-primary"}
          onClick={() => {
            setResult(null);
            setStep({ kind: "reauth", intent: enabled ? "disable" : "enable" });
          }}
        >
          {enabled ? t.settings.mfaDisable : t.settings.mfaEnable}
        </button>
      )}
    </div>
  );
}

export function PasswordChange({ email }: { email: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 border-t border-border pt-4">
      {result?.error && <Alert>{result.error}</Alert>}
      {result?.message && <Alert kind="success">{result.message}</Alert>}
      <button
        type="button"
        className="btn-secondary"
        disabled={pending || !email}
        onClick={() =>
          start(async () => {
            try {
              await sendPasswordResetEmail(clientAuth(), email, { url: `${window.location.origin}/login` });
              setResult({ message: t.auth.resetSent });
            } catch (e) {
              setResult({ error: authErrorMessage(e, t) });
            }
          })
        }
      >
        <KeyRound className="size-4" aria-hidden />
        {t.settings.changePassword}
      </button>
    </div>
  );
}

export function DeleteAccountForm() {
  const { t } = useI18n();
  const [state, action] = useActionState<ActionResult, FormData>(deleteAccount, {});
  const [typed, setTyped] = useState("");
  return (
    <form action={action} className="space-y-3">
      <p className="text-sm text-muted">{t.settings.deleteHelp}</p>
      {state.error && <Alert>{state.error}</Alert>}
      <label htmlFor="confirm" className="label">
        {t.settings.deleteType}
      </label>
      <input
        id="confirm"
        name="confirm"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
        className="input"
        dir="ltr"
      />
      <SubmitButton className="btn-danger" disabled={typed !== t.settings.deleteConfirmWord} pendingText={t.common.loading}>
        {t.settings.deleteAccount}
      </SubmitButton>
    </form>
  );
}

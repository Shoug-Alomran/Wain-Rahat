import { Download, LogOut } from "lucide-react";
import { signOutEverywhere } from "@/app/actions/auth";
import { LanguageSelect, ThemeSelect } from "@/components/preference-toggles";
import { SubmitButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { adminAuth } from "@/lib/firebase/admin";
import { getProfile } from "@/lib/data";
import { fmt } from "@/lib/i18n/dictionaries";
import { getDict, getTheme } from "@/lib/i18n/server";
import { DeleteAccountForm, MfaSection, PasswordChange, ProfileForm } from "./settings-forms";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.settings.title };
}

function Section({ title, children, danger }: { title: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <section className={`card space-y-4 p-4 sm:p-5 ${danger ? "border-danger/40" : ""}`}>
      <h2 className={`font-semibold ${danger ? "text-danger" : ""}`}>{title}</h2>
      {children}
    </section>
  );
}

export default async function SettingsPage() {
  const { t } = await getDict();
  const user = await requireUser();
  const [profile, theme, record] = await Promise.all([getProfile(), getTheme(), adminAuth().getUser(user.uid)]);
  const mfaOn = (record.multiFactor?.enrolledFactors.length ?? 0) > 0;
  const hasPassword = record.providerData.some((p) => p.providerId === "password");

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t.settings.title}</h1>
        <p className="text-sm text-muted" dir="auto">
          {fmt(t.settings.signedInAs, { email: user.email ?? "" })}
        </p>
      </div>

      <Section title={t.settings.preferences}>
        <div>
          <p className="label">{t.settings.language}</p>
          <LanguageSelect />
        </div>
        <div>
          <p className="label">{t.common.theme}</p>
          <ThemeSelect value={theme} />
        </div>
      </Section>

      <Section title={`${t.settings.profile} · ${t.settings.privacy}`}>
        <ProfileForm
          displayName={profile.display_name ?? ""}
          storeRawSms={profile.store_raw_sms}
          budgetAlertPct={profile.budget_alert_pct}
        />
      </Section>

      <Section title={t.settings.security}>
        <MfaSection enabled={mfaOn} hasPassword={hasPassword} email={user.email ?? ""} />
        {hasPassword && <PasswordChange email={user.email ?? ""} />}
        <form action={signOutEverywhere} className="border-t border-border pt-4">
          <SubmitButton className="btn-secondary">
            <LogOut className="size-4 rtl:-scale-x-100" aria-hidden />
            {t.settings.signOutAll}
          </SubmitButton>
          <p className="mt-1 text-xs text-muted">{t.settings.signOutAllHelp}</p>
        </form>
      </Section>

      <Section title={t.settings.data}>
        <a href="/api/export/csv" className="btn-secondary" download>
          <Download className="size-4" aria-hidden />
          {t.settings.exportAll}
        </a>
      </Section>

      <Section title={t.settings.danger} danger>
        <DeleteAccountForm />
      </Section>
    </div>
  );
}

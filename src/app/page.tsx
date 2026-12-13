import Link from "next/link";
import { ChartColumn, ClipboardPaste, ShieldCheck, Tags } from "lucide-react";
import { Logo } from "@/components/logo";
import { LanguageToggle, ThemeToggle } from "@/components/preference-toggles";
import { Alert } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { getDict } from "@/lib/i18n/server";
import { BANKS } from "@/lib/sms/banks";

/** Public landing page. */
export default async function LandingPage({ searchParams }: PageProps<"/">) {
  const { t, locale } = await getDict();
  const deleted = (await searchParams).deleted === "1";

  const signedIn = Boolean(await getSessionUser());

  const features = [
    { Icon: ClipboardPaste, title: t.landing.f1Title, body: t.landing.f1Body },
    { Icon: Tags, title: t.landing.f2Title, body: t.landing.f2Body },
    { Icon: ChartColumn, title: t.landing.f3Title, body: t.landing.f3Body },
    { Icon: ShieldCheck, title: t.landing.f4Title, body: t.landing.f4Body },
  ];

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
        <Logo name={t.appName} />
        <div className="flex items-center gap-1">
          <LanguageToggle />
          <ThemeToggle />
          {!signedIn && (
            <Link href="/login" className="btn-ghost hidden sm:inline-flex">
              {t.landing.logIn}
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20">
        {deleted && (
          <div className="mb-6">
            <Alert kind="success">{t.settings.deleted}</Alert>
          </div>
        )}

        <section className="grid items-center gap-10 py-10 md:grid-cols-2 md:py-16">
          <div>
            <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">{t.landing.heroTitle}</h1>
            <p className="mt-4 text-lg text-muted">{t.landing.heroBody}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              {signedIn ? (
                <Link href="/dashboard" className="btn-primary px-6 py-3 text-base">
                  {t.landing.openApp}
                </Link>
              ) : (
                <>
                  <Link href="/signup" className="btn-primary px-6 py-3 text-base">
                    {t.landing.getStarted}
                  </Link>
                  <Link href="/login" className="btn-secondary px-6 py-3 text-base">
                    {t.landing.logIn}
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Illustration: an SMS turning into a categorized transaction. */}
          <div className="relative" aria-hidden>
            <div className="card max-w-sm p-4 shadow-sm">
              <p className="mb-2 text-xs font-medium text-muted">{t.landing.sampleSms}</p>
              <pre className="whitespace-pre-wrap rounded-xl bg-subtle p-3 font-sans text-sm leading-relaxed" dir="rtl">
                {"شراء عبر نقاط البيع\nبطاقة:4567;مدى-ابل باي\nمبلغ:SAR 45.50\nلدى:HUNGERSTATION\nفي:24-12-10 21:35"}
              </pre>
            </div>
            <div className="card relative -mt-6 ms-auto max-w-xs p-4 shadow-lg md:-me-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-orange-500/15 text-orange-500">🍔</span>
                <div className="flex-1">
                  <p className="font-semibold">HUNGERSTATION</p>
                  <p className="text-xs text-muted">{t.categoryNames.food} · {locale === "ar" ? "٩:٣٥ م" : "9:35 PM"}</p>
                </div>
                <p className="font-semibold tabular">{locale === "ar" ? "٤٥٫٥٠ ر.س" : "45.50 SAR"}</p>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(({ Icon, title, body }) => (
            <div key={title} className="card p-5">
              <div className="mb-3 grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
                <Icon className="size-5" aria-hidden />
              </div>
              <h2 className="font-semibold">{title}</h2>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </div>
          ))}
        </section>

        <section className="mt-14 text-center">
          <h2 className="text-sm font-medium text-muted">{t.landing.banksTitle}</h2>
          <ul className="mt-3 flex flex-wrap justify-center gap-2">
            {BANKS.map((b) => (
              <li key={b.id} className="chip border border-border bg-card px-3 py-1 text-sm text-fg">
                {b.name[locale]}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}

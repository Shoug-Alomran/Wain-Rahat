import { BottomNav, SideNav } from "@/components/app-nav";
import { Logo } from "@/components/logo";
import { LanguageToggle, ThemeToggle } from "@/components/preference-toggles";
import { requireUser } from "@/lib/auth";
import { getDict } from "@/lib/i18n/server";

/**
 * Shell for every signed-in page. requireUser() redirects to /login or
 * /verify-email as needed before anything renders.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const { t } = await getDict();
  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 border-e border-border bg-card p-4 md:flex no-print">
        <Logo name={t.appName} href="/dashboard" />
        <SideNav />
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-border bg-bg/90 px-4 py-2 backdrop-blur md:justify-end no-print">
          <div className="md:hidden">
            <Logo name={t.appName} href="/dashboard" />
          </div>
          <div className="flex items-center gap-1">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 md:px-8 md:pb-12">{children}</main>
      </div>

      <BottomNav />
    </div>
  );
}

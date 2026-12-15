"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HandCoins, Landmark, LayoutDashboard, List, LogOut, Plus, Settings, Tags } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { useI18n } from "@/lib/i18n/client";

function useItems() {
  const { t } = useI18n();
  return [
    { href: "/dashboard", label: t.nav.dashboard, Icon: LayoutDashboard },
    { href: "/transactions", label: t.nav.transactions, Icon: List },
    { href: "/add", label: t.nav.add, Icon: Plus, primary: true },
    { href: "/accounts", label: t.nav.accounts, Icon: Landmark },
    // Seven tabs don't fit on a phone: there it opens from the dashboard card.
    { href: "/plan", label: t.nav.plan, Icon: HandCoins, desktopOnly: true },
    { href: "/categories", label: t.nav.categories, Icon: Tags },
    { href: "/settings", label: t.nav.settings, Icon: Settings },
  ];
}

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** Desktop sidebar. */
export function SideNav() {
  const path = usePathname();
  const items = useItems();
  const { t } = useI18n();
  return (
    <nav className="flex flex-1 flex-col gap-1" aria-label={t.nav.menu}>
      {items.map(({ href, label, Icon, primary }) => {
        const active = isActive(path, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
              active ? "bg-primary-soft text-primary" : primary ? "text-primary hover:bg-subtle" : "text-muted hover:bg-subtle hover:text-fg"
            }`}
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </Link>
        );
      })}
      <form action={signOut} className="mt-auto">
        <button type="submit" className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted hover:bg-subtle hover:text-fg">
          <LogOut className="size-5 rtl:-scale-x-100" aria-hidden />
          {t.nav.signOut}
        </button>
      </form>
    </nav>
  );
}

/** Mobile bottom tab bar with a raised "add" button. */
export function BottomNav() {
  const path = usePathname();
  const items = useItems().filter((i) => !i.desktopOnly);
  const { t } = useI18n();
  return (
    <nav
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur md:hidden no-print"
      aria-label={t.nav.menu}
    >
      <ul className="mx-auto grid max-w-lg grid-cols-6 px-1 pt-1.5">
        {items.map(({ href, label, Icon, primary }) => {
          const active = isActive(path, href);
          return (
            <li key={href} className="flex justify-center">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-1 text-[10.5px] font-medium ${
                  active ? "text-primary" : "text-muted"
                }`}
              >
                {primary ? (
                  <span className="-mt-5 grid size-12 place-items-center rounded-2xl bg-primary text-primary-fg shadow-lg shadow-primary/30">
                    <Icon className="size-6" aria-hidden />
                  </span>
                ) : (
                  <Icon className="size-5" aria-hidden />
                )}
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

"use client";

import { useTransition } from "react";
import { Languages, Monitor, Moon, Sun } from "lucide-react";
import { setPreference } from "@/app/actions/preferences";
import { useI18n } from "@/lib/i18n/client";

export function LanguageToggle({ className = "btn-ghost px-3" }: { className?: string }) {
  const { locale, t } = useI18n();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={() => start(() => setPreference({ language: locale === "ar" ? "en" : "ar" }))}
      aria-label={t.common.language}
    >
      <Languages className="size-4" aria-hidden />
      <span>{t.common.language}</span>
    </button>
  );
}

const NEXT_THEME = { system: "light", light: "dark", dark: "system" } as const;

/** Cycles system → light → dark. Current theme is read from <html>. */
export function ThemeToggle({ className = "btn-ghost px-3" }: { className?: string }) {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const current = (): keyof typeof NEXT_THEME => {
    const c = document.documentElement.className;
    return c.includes("theme-dark") ? "dark" : c.includes("theme-light") ? "light" : "system";
  };
  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      aria-label={t.common.theme}
      title={t.common.theme}
      onClick={() => start(() => setPreference({ theme: NEXT_THEME[current()] }))}
    >
      {/* Show the icon for the active theme with pure CSS (no hydration mismatch). */}
      <Sun className="size-4 [.theme-dark_&]:hidden [.theme-system_&]:hidden" aria-hidden />
      <Moon className="hidden size-4 [.theme-dark_&]:block" aria-hidden />
      <Monitor className="hidden size-4 [.theme-system_&]:block" aria-hidden />
    </button>
  );
}

export function ThemeSelect({ value }: { value: "system" | "light" | "dark" }) {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const options = [
    { v: "system", label: t.settings.themeSystem, Icon: Monitor },
    { v: "light", label: t.settings.themeLight, Icon: Sun },
    { v: "dark", label: t.settings.themeDark, Icon: Moon },
  ] as const;
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t.common.theme}>
      {options.map(({ v, label, Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={pending}
          onClick={() => start(() => setPreference({ theme: v }))}
          className={`btn border ${value === v ? "border-primary bg-primary-soft text-primary" : "border-border bg-card"}`}
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

export function LanguageSelect() {
  const { locale } = useI18n();
  const [pending, start] = useTransition();
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup">
      {(
        [
          ["ar", "العربية"],
          ["en", "English"],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={locale === v}
          disabled={pending}
          onClick={() => start(() => setPreference({ language: v }))}
          className={`btn border ${locale === v ? "border-primary bg-primary-soft text-primary" : "border-border bg-card"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

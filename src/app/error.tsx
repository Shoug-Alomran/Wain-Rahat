"use client";

import { useI18n } from "@/lib/i18n/client";

/** Route-level error boundary. Never shows error details to the user. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  return (
    <main className="grid min-h-[60dvh] place-items-center px-4 text-center">
      <div>
        <h1 className="text-xl font-semibold">{t.common.somethingWrong}</h1>
        <button type="button" className="btn-primary mt-6" onClick={reset}>
          {t.common.back}
        </button>
      </div>
    </main>
  );
}

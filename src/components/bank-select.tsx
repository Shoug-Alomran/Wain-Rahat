"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { BANKS, findBank } from "@/lib/sms/banks";
import { BANK_NAME_MAX } from "@/lib/validation";

const OTHER = "__other";

/**
 * Bank / wallet picker with an "Other" option for typing any name. Submits a
 * single `bank` field: a known bank id, a typed name, or "" for none.
 */
export function BankSelect({ id, initial }: { id: string; initial?: string | null }) {
  const { t, locale } = useI18n();
  const custom = initial && !findBank(initial) ? initial : null;
  const initialChoice = custom ? OTHER : (initial ?? "");
  const [choice, setChoice] = useState(initialChoice);
  const select = useRef<HTMLSelectElement>(null);

  // React resets the form after its action runs; keep the text field in step with the select.
  useEffect(() => {
    const form = select.current?.form;
    const onReset = () => setChoice(initialChoice);
    form?.addEventListener("reset", onReset);
    return () => form?.removeEventListener("reset", onReset);
  }, [initialChoice]);

  return (
    <>
      <select
        ref={select}
        id={id}
        name={choice === OTHER ? undefined : "bank"}
        defaultValue={initialChoice}
        onChange={(e) => setChoice(e.target.value)}
        className="input"
      >
        <option value="">—</option>
        {BANKS.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name[locale]}
          </option>
        ))}
        <option value={OTHER}>{t.add.bankOther}</option>
      </select>
      {choice === OTHER && (
        <input
          name="bank"
          required
          maxLength={BANK_NAME_MAX}
          defaultValue={custom ?? ""}
          autoFocus={!custom}
          placeholder={t.add.bankOtherPlaceholder}
          aria-label={t.add.bankOtherPlaceholder}
          className="input mt-2"
          dir="auto"
        />
      )}
    </>
  );
}

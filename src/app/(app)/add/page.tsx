import Link from "next/link";
import { FileSpreadsheet, MessageSquareText, PenLine } from "lucide-react";
import { TransactionForm } from "@/components/transaction-form";
import { getAccounts, getCategories, toAccountOptions, toCategoryOptions } from "@/lib/data";
import { getDict } from "@/lib/i18n/server";
import { SmsImporter } from "./sms-importer";
import { StatementImporter } from "./statement-importer";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.add.title };
}

export default async function AddPage({ searchParams }: PageProps<"/add">) {
  const { t } = await getDict();
  const requested = (await searchParams).tab;
  const tab = requested === "manual" || requested === "statement" ? requested : "sms";
  const [cats, accs] = await Promise.all([getCategories(), getAccounts()]);
  const categories = toCategoryOptions(cats, t);
  const accounts = toAccountOptions(accs);

  const tabClass = (active: boolean) =>
    `flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      active ? "bg-card text-fg shadow-sm" : "text-muted hover:text-fg"
    }`;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">{t.add.title}</h1>
      <nav className="flex gap-1 rounded-xl bg-subtle p-1" aria-label={t.add.title}>
        <Link href="/add" className={tabClass(tab === "sms")} aria-current={tab === "sms" ? "page" : undefined}>
          <MessageSquareText className="size-4" aria-hidden />
          {t.add.tabSms}
        </Link>
        <Link href="/add?tab=statement" className={tabClass(tab === "statement")} aria-current={tab === "statement" ? "page" : undefined}>
          <FileSpreadsheet className="size-4" aria-hidden />
          {t.add.tabStatement}
        </Link>
        <Link href="/add?tab=manual" className={tabClass(tab === "manual")} aria-current={tab === "manual" ? "page" : undefined}>
          <PenLine className="size-4" aria-hidden />
          {t.add.tabManual}
        </Link>
      </nav>

      {tab === "sms" ? (
        <SmsImporter categories={categories} accounts={accounts} />
      ) : tab === "statement" ? (
        <StatementImporter categories={categories} accounts={accounts} />
      ) : (
        <div className="card p-4 sm:p-6">
          <TransactionForm categories={categories} accounts={accounts} />
        </div>
      )}
    </div>
  );
}

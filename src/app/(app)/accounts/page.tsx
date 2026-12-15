import { requireUser } from "@/lib/auth";
import { getAccountsWithBalances } from "@/lib/data";
import { resolveRange } from "@/lib/dates";
import { toTransaction, transactionsCol } from "@/lib/firebase/schema";
import { getDict } from "@/lib/i18n/server";
import { AccountManager, type TransferItem } from "./account-manager";

export async function generateMetadata() {
  const { t } = await getDict();
  return { title: t.accounts.title };
}

export default async function AccountsPage() {
  const { t } = await getDict();
  const { uid } = await requireUser();
  const month = resolveRange("month", new Date());

  const [accounts, transferSnap, total, linked] = await Promise.all([
    getAccountsWithBalances(month),
    // Legs of own-account transfers; newest pairs are picked below.
    transactionsCol(uid).where("transferId", "!=", null).limit(400).get(),
    transactionsCol(uid).count().get(),
    transactionsCol(uid).where("accountId", "!=", null).count().get(),
  ]);

  // Group the two legs of each transfer: from = the expense leg, to = the income leg.
  const byTransfer = new Map<string, TransferItem>();
  for (const leg of transferSnap.docs.map(toTransaction)) {
    const id = leg.transfer_id!;
    const item = byTransfer.get(id) ?? { id, amount: leg.amount, occurredAt: leg.occurred_at, fromId: null, toId: null, note: null };
    if (leg.type === "expense") item.fromId = leg.account_id;
    else item.toId = leg.account_id;
    item.note ??= leg.note;
    byTransfer.set(id, item);
  }
  const transfers = [...byTransfer.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 20);
  const unassigned = Math.max(0, total.data().count - linked.data().count);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t.accounts.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.accounts.subtitle}</p>
      </div>
      <AccountManager accounts={accounts} transfers={transfers} unassigned={unassigned} />
    </div>
  );
}

import { requirePermission, can } from "@/lib/session";
import { listAccounts, getMainBankId, STANDS_FOR_MAIN_BANK } from "@/lib/repos/accounts";
import { MainBankPicker } from "@/components/accounts/main-bank-picker";
import { balancesOn } from "@/lib/repos/ledger-reports";
import { accountsAsOf } from "@/lib/accounts-range";
import { ChartManager } from "@/components/accounts/chart-manager";

export default async function ChartPage() {
  const user = await requirePermission(["accounts.view", "accounts.setup"]);
  const [accounts, balances, mainBank] = await Promise.all([
    listAccounts(),
    can(user, "accounts.view") ? balancesOn(accountsAsOf({}).iso) : Promise.resolve([]),
    getMainBankId(),
  ]);
  const bal = new Map(balances.map((b) => [b.account.id, b.balancePaisa]));
  // any active cash-and-bank account of the clinic's own can be the main bank
  const banks = accounts
    .filter((a) => a.grp === "cash_bank" && a.active && a.id !== "sys:cash" && !STANDS_FOR_MAIN_BANK.includes(a.id))
    .map((a) => ({ id: a.id, name: a.name }));
  return (
    <>
    <ChartManager
      canEdit={can(user, "accounts.setup")}
      showBalances={can(user, "accounts.view")}
      accounts={accounts.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        kind: a.kind,
        grp: a.grp,
        segment: a.segment,
        isBank: a.isBank,
        isSystem: a.systemKey !== null,
        isControl: a.isControl,
        inUse: a.inUse,
        note: a.note,
        active: a.active,
        balancePaisa: bal.get(a.id) ?? 0,
      }))}
    />
    {/* a setting made once, so it sits under the list rather than above it */}
    <MainBankPicker banks={banks} current={mainBank} canEdit={can(user, "accounts.setup")} />
    </>
  );
}

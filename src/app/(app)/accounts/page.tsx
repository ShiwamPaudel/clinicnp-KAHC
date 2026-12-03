import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePermission, can } from "@/lib/session";
import { balancesOn } from "@/lib/repos/ledger-reports";
import { accountsAsOf } from "@/lib/accounts-range";
import { formatPaisa } from "@/lib/money";
import { cn } from "@/lib/cn";
import { VOUCHER_LABEL } from "@/lib/accounting";

/**
 * The Summary: the cash balance and the bank balance, nothing else (owner,
 * 2083-08-17). Who owes, profit and taxes have their own tabs.
 */
export default async function AccountsOverviewPage() {
  const user = await requirePermission(["accounts.view", "accounts.post", "accounts.setup"]);
  const today = accountsAsOf({});
  const balances = await balancesOn(today.iso);
  const cash = balances.find((b) => b.account.id === "sys:cash")?.balancePaisa ?? 0;
  // Every other cash-and-bank account is the bank side: each bank, and QR /
  // wallet money when no main bank takes it in. One with nothing in it and
  // switched off, or the app's own with nothing in it, is not listed.
  const banks = balances.filter(
    (b) =>
      b.account.grp === "cash_bank" &&
      b.account.id !== "sys:cash" &&
      (b.balancePaisa !== 0 || (b.account.active && b.account.systemKey === null)),
  );
  const bankTotal = banks.reduce((s, b) => s + b.balancePaisa, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-sage-500">{today.label}</p>
        {can(user, "accounts.post") && (
          <div className="flex flex-wrap gap-2">
            {(["payment", "receipt", "contra"] as const).map((t) => (
              <Link
                key={t}
                href={`/accounts/vouchers/new?type=${t}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line bg-cream-50 px-3 text-[13px] font-medium text-sage-900 hover:bg-cream-200"
              >
                <Plus className="h-4 w-4" />
                {VOUCHER_LABEL[t]}
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Tile label="Cash balance" value={cash} href="/accounts/ledger/sys%3Acash" />
        <div className="rounded-[10px] border border-line bg-cream-50 p-4">
          <div className="text-[13px] text-sage-600">Bank balance</div>
          <div className={cn("mt-1 text-[20px] font-semibold tnum", bankTotal < 0 ? "text-danger-600" : "text-sage-900")}>
            {formatPaisa(bankTotal)}
          </div>
          {banks.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 border-t border-line pt-2">
              {banks.map((b) => (
                <li key={b.account.id}>
                  <Link
                    href={`/accounts/ledger/${encodeURIComponent(b.account.id)}`}
                    className="flex justify-between gap-3 rounded-[6px] py-1 text-[14px] hover:bg-cream-200"
                  >
                    <span className="text-sage-600">{b.account.name}</span>
                    <span className={cn("tnum whitespace-nowrap", b.balancePaisa < 0 ? "text-danger-600" : "text-sage-900")}>
                      {formatPaisa(b.balancePaisa)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {banks.length === 0 && (
            <p className="mt-2 text-[13px] text-sage-500">No bank yet. Add it under Account heads.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-[10px] border border-line bg-cream-50 p-4 hover:bg-cream-200">
      <div className="text-[13px] text-sage-600">{label}</div>
      <div className={cn("mt-1 text-[20px] font-semibold tnum", value < 0 ? "text-danger-600" : "text-sage-900")}>{formatPaisa(value)}</div>
    </Link>
  );
}

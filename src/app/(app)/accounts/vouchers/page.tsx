import Link from "next/link";
import { Plus, ReceiptText } from "lucide-react";
import { requirePermission, can } from "@/lib/session";
import { listExpenseHeads, listSupplierPayments, listVouchers } from "@/lib/repos/accounts";
import { accountsRange } from "@/lib/accounts-range";
import { isVoucherType, SUPPLIER_CATEGORY, VOUCHER_LABEL, VOUCHER_TYPES } from "@/lib/accounting";
import { formatPaisa } from "@/lib/money";
import { RangeBar } from "@/components/accounts/range-bar";
import { ExpenseCategorySelect } from "@/components/accounts/expense-category-select";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

export default async function VouchersPage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string; from?: string; to?: string; type?: string; head?: string }>;
}) {
  const user = await requirePermission(["accounts.view", "accounts.post"]);
  const sp = await searchParams;
  const range = accountsRange(sp, "fy");
  const type = isVoucherType(sp.type) ? sp.type : null;
  // Payments to suppliers are made on the supplier's page, not here, but they
  // are money spent: they are listed with the expenses (owner, 2083-09-09).
  const withPayments = type === null || type === "payment";
  // On Expense, one category at a time (owner, 2083-09-09): a head, or the
  // payments to suppliers. Another tab ignores it.
  const heads = type === "payment" ? await listExpenseHeads(range.fromIso, range.toIso) : [];
  const head =
    type === "payment" && sp.head && (sp.head === SUPPLIER_CATEGORY || heads.some((h) => h.id === sp.head)) ? sp.head : null;
  const headId = head && head !== SUPPLIER_CATEGORY ? head : null;
  const [vouchers, allPayments] = await Promise.all([
    head === SUPPLIER_CATEGORY ? Promise.resolve([]) : listVouchers(range.fromIso, range.toIso, type, headId),
    withPayments ? listSupplierPayments(range.fromIso, range.toIso) : Promise.resolve([]),
  ]);
  const payments = headId ? [] : allPayments;
  // what the category came to, cancelled entries left out
  const categoryTotal = head
    ? vouchers.reduce((s, v) => s + (v.status === "cancelled" ? 0 : (v.headPaisa ?? 0)), 0) +
      payments.reduce((s, p) => s + p.amountPaisa, 0)
    : 0;
  const categoryName = head === SUPPLIER_CATEGORY ? "Paid to supplier" : heads.find((h) => h.id === head)?.name ?? "";
  const hasSupplierPayments = type === "payment" && allPayments.length > 0;
  const rows = [
    ...vouchers.map((v) => ({ kind: "voucher" as const, dateAd: v.dateAd, v })),
    ...payments.map((p) => ({ kind: "supplier" as const, dateAd: p.dateAd, p })),
  ].sort((a, b) => (a.dateAd < b.dateAd ? 1 : a.dateAd > b.dateAd ? -1 : 0));
  const keep = (t: string | null) => {
    const q = new URLSearchParams();
    if (sp.preset) q.set("preset", sp.preset);
    if (sp.from && sp.to) {
      q.set("from", sp.from);
      q.set("to", sp.to);
    }
    if (t) q.set("type", t);
    const s = q.toString();
    return `/accounts/vouchers${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <RangeBar preset={range.preset} fromBs={range.fromBs} toBs={range.toBs} label={range.label} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[null, ...VOUCHER_TYPES].map((t) => (
            <Link
              key={t ?? "all"}
              href={keep(t)}
              className={cn(
                "rounded-[999px] border px-3 py-1.5 text-[13px]",
                type === t ? "border-sage-700 bg-sage-700 text-cream-50" : "border-line bg-cream-50 text-sage-700 hover:bg-cream-200",
              )}
            >
              {t ? VOUCHER_LABEL[t] : "All"}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
        {type === "payment" && (
          <ExpenseCategorySelect heads={heads} current={head ?? ""} withSuppliers={hasSupplierPayments} />
        )}
        {can(user, "accounts.post") && (
          <Link
            href={`/accounts/vouchers/new?type=${type && type !== "opening" ? type : "payment"}`}
            className="inline-flex h-10 items-center gap-1.5 rounded-[8px] bg-sage-700 px-4 text-[14px] font-medium text-cream-50 hover:bg-sage-600"
          >
            <Plus className="h-4 w-4" /> New entry
          </Link>
        )}
        </div>
      </div>
      {head && (
        <p className="mb-3 text-[14px] text-sage-900">
          <span className="font-semibold">{categoryName}</span>
          {" · "}
          {rows.length} entr{rows.length === 1 ? "y" : "ies"}
          {" · "}
          <span className="font-semibold tnum">{formatPaisa(categoryTotal)}</span>
          {headId && <span className="text-[13px] text-sage-500"> (the amount on this category; cancelled entries left out)</span>}
        </p>
      )}
      {rows.length === 0 ? (
        <EmptyState icon={ReceiptText} message="No entries in this period. Bills, purchases and payments go into the books by themselves." />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Number</TH>
              <TH>Date</TH>
              <TH>Type</TH>
              <TH>Accounts and people</TH>
              <TH>Description</TH>
              <TH numeric>Amount</TH>
            </TR>
          </THead>
          <tbody>
            {rows.map((row) => {
              if (row.kind === "supplier") {
                const p = row.p;
                return (
                  <TR key={`sp-${p.id}`}>
                    <TD className="whitespace-nowrap">
                      <Link href={`/suppliers/${p.supplierId}`} className="font-medium text-sage-900 hover:underline">
                        Payables
                      </Link>
                    </TD>
                    <TD className="whitespace-nowrap">{p.dateBs}</TD>
                    <TD>Paid to supplier</TD>
                    <TD className="text-[13px] text-sage-600">
                      {p.supplierName}, {p.paidFrom}
                    </TD>
                    <TD className="text-[13px] text-sage-600">
                      {[p.note, p.chargePaisa ? `Transfer charge ${formatPaisa(p.chargePaisa, false)}` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </TD>
                    <TD numeric>{formatPaisa(p.amountPaisa, false)}</TD>
                  </TR>
                );
              }
              const v = row.v;
              return (
              <TR key={v.id}>
                <TD className="whitespace-nowrap">
                  <Link href={`/accounts/vouchers/${v.id}`} className="font-medium text-sage-900 hover:underline tnum">
                    {v.voucherNo}
                  </Link>
                  {v.status === "cancelled" && (
                    <Badge tone="danger" className="ml-2">
                      Cancelled
                    </Badge>
                  )}
                </TD>
                <TD className="whitespace-nowrap">{v.dateBs}</TD>
                <TD>{VOUCHER_LABEL[v.type]}</TD>
                <TD className="text-[13px] text-sage-600">{v.summary}</TD>
                <TD className="text-[13px] text-sage-600">{v.narration}</TD>
                <TD numeric className={cn(v.status === "cancelled" && "text-sage-500 line-through")}>
                  {formatPaisa(headId ? (v.headPaisa ?? 0) : v.totalPaisa, false)}
                </TD>
              </TR>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}

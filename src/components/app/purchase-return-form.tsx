"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DatePickerBS } from "@/components/ui/date-picker-bs";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { createPurchaseReturnAction } from "@/app/(app)/purchases/actions";
import { formatPaisa, toPaisa } from "@/lib/money";
import { bsToDbText, today, adFromIso, toBS, formatBS } from "@/lib/bs";
import { toMixedDisplay, type UnitDef } from "@/lib/units";
import type { Supplier } from "@/lib/repos/suppliers";
import { strings } from "@/lib/strings";
import { RotateCcw } from "lucide-react";

export interface ReturnLine {
  batchId: string;
  brandName: string;
  batchNo: string;
  expiryDateAd: string;
  /** the unit it was bought in */
  unitLevel: number;
  remainingBaseQty: number;
  costPaisaPerBase: number;
  units: UnitDef[];
}

export interface ReturnBill {
  id: string;
  label: string;
  supplierId: string;
  totalPaisa: number;
  returnedPaisa: number;
  lines: ReturnLine[];
}

interface Entry {
  qty: string;
  unitLevel: number;
}

/**
 * A purchase return is made against one bill: it comes off what that bill
 * still owes (owner, 2083-09-11). Quantities are entered in the unit the
 * line was bought in, and the amount is what the supplier's credit note says,
 * which may round the stock cost.
 */
export function PurchaseReturnForm({
  suppliers,
  bills,
}: {
  suppliers: Supplier[];
  bills: ReturnBill[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [supplierId, setSupplierId] = useState("");
  const [billId, setBillId] = useState("");
  const [dateBs, setDateBs] = useState(bsToDbText(today()));
  const [reason, setReason] = useState("near expiry");
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  // Empty means "the stock cost": only a typed figure overrides it.
  const [creditRupees, setCreditRupees] = useState("");
  const [busy, setBusy] = useState(false);

  const supplierBills = useMemo(
    () => bills.filter((b) => b.supplierId === supplierId),
    [bills, supplierId],
  );
  const bill = supplierBills.find((b) => b.id === billId) ?? null;

  function entryOf(l: ReturnLine): Entry {
    return entries[l.batchId] ?? { qty: "", unitLevel: l.unitLevel };
  }
  function factorOf(l: ReturnLine, level: number): number {
    return l.units.find((u) => u.level === level)?.factorToBase ?? 1;
  }
  function baseQtyOf(l: ReturnLine): number {
    const e = entryOf(l);
    return (Number(e.qty) || 0) * factorOf(l, e.unitLevel);
  }
  function setEntry(l: ReturnLine, patch: Partial<Entry>) {
    setEntries((all) => ({ ...all, [l.batchId]: { ...entryOf(l), ...patch } }));
  }

  const costPaisa = (bill?.lines ?? []).reduce(
    (s, l) => s + baseQtyOf(l) * l.costPaisaPerBase,
    0,
  );
  const creditPaisa = creditRupees.trim() === "" ? costPaisa : toPaisa(Number(creditRupees) || 0);

  function chooseSupplier(id: string) {
    setSupplierId(id);
    setBillId("");
    setEntries({});
    setCreditRupees("");
  }
  function chooseBill(id: string) {
    setBillId(id);
    setEntries({});
    setCreditRupees("");
  }

  async function submit() {
    if (!supplierId) {
      toast.error("Choose a supplier.");
      return;
    }
    if (!bill) {
      toast.error("Choose the bill the goods came on.");
      return;
    }
    const lines = [];
    for (const l of bill.lines) {
      const base = baseQtyOf(l);
      if (base <= 0) continue;
      if (base > l.remainingBaseQty) {
        toast.error(`${l.brandName}: that is more than is left of batch ${l.batchNo}.`);
        return;
      }
      const e = entryOf(l);
      lines.push({ batchId: l.batchId, unitLevel: e.unitLevel, qty: Number(e.qty) });
    }
    if (lines.length === 0) {
      toast.error("Enter a quantity to return for at least one batch.");
      return;
    }
    setBusy(true);
    const res = await createPurchaseReturnAction({
      supplierId,
      purchaseId: bill.id,
      dateBs,
      reason,
      creditPaisa,
      lines,
    });
    setBusy(false);
    if (res.ok) {
      toast.success("Purchase return saved");
      router.push("/purchases");
      router.refresh();
    } else {
      toast.error(res.userMessage ?? strings.somethingWentWrong);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-[10px] border border-line bg-cream-50 p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Supplier">
            <Select value={supplierId} onChange={(e) => chooseSupplier(e.target.value)}>
              <option value="">Choose</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Bill">
            <Select
              value={billId}
              onChange={(e) => chooseBill(e.target.value)}
              disabled={!supplierId || supplierBills.length === 0}
            >
              <option value="">Choose</option>
              {supplierBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date">
            <DatePickerBS value={dateBs} onChange={setDateBs} />
          </Field>
          <Field label="Reason">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="near expiry">Near expiry</option>
              <option value="damaged">Damaged</option>
              <option value="recall">Recall</option>
            </Select>
          </Field>
        </div>
      </section>

      {!supplierId ? (
        <EmptyState icon={RotateCcw} message="Choose a supplier to see their bills." />
      ) : supplierBills.length === 0 ? (
        <EmptyState icon={RotateCcw} message="No bill from this supplier has stock left to return." />
      ) : !bill ? (
        <EmptyState icon={RotateCcw} message="Choose the bill the goods came on." />
      ) : (
        <>
          <Table>
            <THead>
              <TR>
                <TH>Item</TH>
                <TH>Batch</TH>
                <TH>Expiry</TH>
                <TH>In stock</TH>
                <TH>Return</TH>
                <TH numeric>Cost</TH>
              </TR>
            </THead>
            <tbody>
              {bill.lines.map((l) => {
                const e = entryOf(l);
                const units = [...l.units].sort((a, b) => b.level - a.level);
                const base = baseQtyOf(l);
                return (
                  <TR key={l.batchId}>
                    <TD className="font-medium text-sage-900">{l.brandName}</TD>
                    <TD className="font-mono">{l.batchNo}</TD>
                    <TD>
                      {formatBS(toBS(adFromIso(l.expiryDateAd)), {
                        form: "long",
                        monthScript: "en",
                      })}
                    </TD>
                    <TD>{toMixedDisplay(l.remainingBaseQty, l.units)}</TD>
                    <TD>
                      <div className="flex gap-2">
                        <div className="w-20 shrink-0">
                          <Input
                            numeric
                            inputMode="numeric"
                            value={e.qty}
                            placeholder="0"
                            aria-label={`Quantity of ${l.brandName} to return`}
                            invalid={base > l.remainingBaseQty}
                            onChange={(ev) => setEntry(l, { qty: ev.target.value.replace(/\D/g, "") })}
                          />
                        </div>
                        <Select
                          value={String(e.unitLevel)}
                          onChange={(ev) => setEntry(l, { unitLevel: Number(ev.target.value) })}
                          aria-label={`Unit for ${l.brandName}`}
                          className="w-28"
                        >
                          {units.map((u) => (
                            <option key={u.level} value={u.level}>
                              {u.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </TD>
                    <TD numeric className="tnum">
                      {base > 0 ? formatPaisa(base * l.costPaisaPerBase, false) : "-"}
                    </TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>

          <section className="flex flex-col items-end gap-2 rounded-[10px] border border-line bg-cream-50 p-6 text-[14px]">
            <div className="flex w-full max-w-sm justify-between">
              <span className="text-sage-600">Bill total</span>
              <span className="tnum">{formatPaisa(bill.totalPaisa)}</span>
            </div>
            {bill.returnedPaisa > 0 && (
              <div className="flex w-full max-w-sm justify-between">
                <span className="text-sage-600">Returned earlier</span>
                <span className="tnum">- {formatPaisa(bill.returnedPaisa, false)}</span>
              </div>
            )}
            <div className="flex w-full max-w-sm justify-between">
              <span className="text-sage-600">Stock cost of this return</span>
              <span className="tnum">{formatPaisa(costPaisa)}</span>
            </div>
            <div className="flex w-full max-w-sm items-center justify-between gap-4">
              <label htmlFor="credit" className="font-medium text-sage-900">
                Amount credited (रू)
              </label>
              <div className="w-36">
                <Input
                  id="credit"
                  numeric
                  inputMode="decimal"
                  value={creditRupees}
                  placeholder={(costPaisa / 100).toFixed(2)}
                  onChange={(ev) => setCreditRupees(ev.target.value)}
                />
              </div>
            </div>
            <p className="text-[12px] text-sage-500">As on the supplier&rsquo;s credit note.</p>
            <div className="flex w-full max-w-sm justify-between border-t border-line pt-2 font-medium text-sage-900">
              <span>Bill after this return</span>
              <span className="tnum">
                {formatPaisa(bill.totalPaisa - bill.returnedPaisa - creditPaisa)}
              </span>
            </div>
          </section>
        </>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => router.push("/purchases")}>
          {strings.cancel}
        </Button>
        <Button onClick={submit} disabled={busy}>
          {busy ? "…" : "Save return"}
        </Button>
      </div>
    </div>
  );
}

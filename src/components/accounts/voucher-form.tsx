"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DatePickerBS } from "@/components/ui/date-picker-bs";
import { useToast } from "@/components/ui/toast";
import { createVoucherAction } from "@/app/(app)/accounts/actions";
import { formatPaisa, toPaisa } from "@/lib/money";
import {
  creditBillHead,
  PARTY_TYPE_LABEL,
  voucherPartyTypes,
  type AccountKind,
  type PartyType,
  type VoucherType,
} from "@/lib/accounting";
import { strings } from "@/lib/strings";

export interface AccountOption {
  id: string;
  code: string;
  name: string;
  kind: AccountKind;
  grp: string;
  isControl: boolean;
  autoOnly: boolean;
}

export interface PartyOption {
  partyType: PartyType;
  partyId: string;
  name: string;
  accountId: string;
}

interface Row {
  key: number;
  /** "a:<account id>" or "p:<party type>:<party id>" */
  target: string;
  amount: string;
  debit: string;
  credit: string;
  note: string;
  refNo: string;
  refDateBs: string;
}

/** "Paid from" for a bill not paid yet: the supplier is owed it instead. */
const CREDIT = "credit";

let nextKey = 1;
const blankRow = (target = ""): Row => ({ key: nextKey++, target, amount: "", debit: "", credit: "", note: "", refNo: "", refDateBs: "" });

const rupees = (s: string) => toPaisa(Number(s.replace(/,/g, "")) || 0);

const HELP: Record<VoucherType, string> = {
  payment: "Rent, salaries, tea and snacks, bills, a doctor's payout, a loan repaid.",
  receipt: "Owner's money put in, a loan, other income.",
  contra: "Cash deposited, cash withdrawn, wallet money paid into the bank.",
  journal: "Corrections between account heads, and moving starting balances to owner's money.",
  opening: "What the clinic owned and owed on its first day here.",
};

export function VoucherForm({
  type,
  todayBs,
  accounts,
  parties,
  initialParty,
}: {
  type: VoucherType;
  todayBs: string;
  accounts: AccountOption[];
  parties: PartyOption[];
  initialParty?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const money = accounts.filter((a) => a.grp === "cash_bank");
  const allowedParties = voucherPartyTypes(type);
  const partyChoices = parties.filter((p) => allowedParties.includes(p.partyType));
  const suppliers = parties.filter((p) => p.partyType === "supplier");
  const [moneyId, setMoneyId] = useState(money[0]?.id ?? "");
  const onCredit = type === "payment" && moneyId === CREDIT;
  const accountChoices = accounts.filter((a) => {
    if (a.isControl || a.autoOnly) return false;
    if ((type === "payment" || type === "receipt") && a.grp === "cash_bank") return false;
    if (onCredit && !creditBillHead(a)) return false;
    if (type === "opening" && (a.kind === "income" || a.kind === "expense")) return false;
    return true;
  });

  const [dateBs, setDateBs] = useState(todayBs);
  const [narration, setNarration] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [billNo, setBillNo] = useState("");
  const [toId, setToId] = useState(money[1]?.id ?? "");
  const [contraAmount, setContraAmount] = useState("");
  const [charge, setCharge] = useState("");
  const [rows, setRows] = useState<Row[]>(() => [blankRow(initialParty ?? ""), ...(type === "journal" ? [blankRow()] : [])]);
  const [busy, setBusy] = useState(false);

  const setRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function choosePaidFrom(id: string) {
    setMoneyId(id);
    if (id !== CREDIT) return;
    // a bill on credit is for an expense, never a person: drop what it cannot hold
    const heads = new Set(accounts.filter(creditBillHead).map((a) => `a:${a.id}`));
    setRows((rs) => rs.map((r) => (r.target && !heads.has(r.target) ? { ...r, target: "" } : r)));
  }

  const isParty = (target: string) => target.startsWith("p:");

  // A payment sent by QR or bank often costs a fee on top: the clinic's own
  // expense, paid from the same money, never part of what the payee is owed.
  const BANK_CHARGES = "acc:bank_charges";
  const chargeable =
    type === "payment" && moneyId !== "" && moneyId !== "sys:cash" && !onCredit && accounts.some((a) => a.id === BANK_CHARGES);

  function lineFor(target: string, debitPaisa: number, creditPaisa: number, r?: Row) {
    if (target.startsWith("p:")) {
      const [, pt, ...rest] = target.split(":");
      const pid = rest.join(":");
      const party = partyChoices.find((p) => p.partyType === pt && p.partyId === pid);
      return {
        accountId: party?.accountId ?? "",
        partyType: (pt ?? null) as PartyType | null,
        partyId: pid || null,
        debitPaisa,
        creditPaisa,
        refNo: r?.refNo ?? "",
        refDateBs: r?.refDateBs || null,
        note: r?.note ?? "",
      };
    }
    return {
      accountId: target.slice(2),
      partyType: null,
      partyId: null,
      debitPaisa,
      creditPaisa,
      refNo: "",
      refDateBs: null,
      note: r?.note ?? "",
    };
  }

  const built = useMemo(() => {
    if (type === "contra") {
      const amt = rupees(contraAmount);
      return [lineFor(`a:${toId}`, amt, 0), lineFor(`a:${moneyId}`, 0, amt)];
    }
    if (type === "payment" || type === "receipt") {
      const used = rows.filter((r) => r.target && rupees(r.amount) > 0);
      const fee = chargeable && used.length > 0 ? Math.max(0, rupees(charge)) : 0;
      const total = used.reduce((s, r) => s + rupees(r.amount), 0) + fee;
      const lines = used.map((r) => (type === "payment" ? lineFor(r.target, rupees(r.amount), 0, r) : lineFor(r.target, 0, rupees(r.amount), r)));
      if (onCredit) {
        const s = suppliers.find((p) => p.partyId === supplierId);
        lines.push({
          accountId: s?.accountId ?? "",
          partyType: "supplier",
          partyId: s?.partyId ?? null,
          debitPaisa: 0,
          creditPaisa: total,
          refNo: billNo.trim(),
          refDateBs: null,
          note: "",
        });
        return lines;
      }
      if (fee > 0) lines.push({ ...lineFor(`a:${BANK_CHARGES}`, fee, 0), note: "Transfer charge" });
      lines.push(type === "payment" ? lineFor(`a:${moneyId}`, 0, total) : lineFor(`a:${moneyId}`, total, 0));
      return lines;
    }
    return rows.filter((r) => r.target && (rupees(r.debit) > 0 || rupees(r.credit) > 0)).map((r) => lineFor(r.target, rupees(r.debit), rupees(r.credit), r));
    // lineFor reads only props and the rows passed in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, rows, moneyId, toId, contraAmount, charge, chargeable, onCredit, supplierId, billNo]);

  const dr = built.reduce((s, l) => s + l.debitPaisa, 0);
  const cr = built.reduce((s, l) => s + l.creditPaisa, 0);

  async function save() {
    if (onCredit && !supplierId) {
      toast.error("Choose the supplier.");
      return;
    }
    if (onCredit && !billNo.trim()) {
      toast.error("Enter the supplier's bill number.");
      return;
    }
    // The bill's own number (and on a paid bill, whose it was) leads the description.
    const supplierName = suppliers.find((p) => p.partyId === supplierId)?.name ?? "";
    const described =
      type === "payment"
        ? [onCredit ? "" : supplierName, billNo.trim() ? `Bill ${billNo.trim()}` : "", narration.trim()].filter(Boolean).join(" · ")
        : narration;
    setBusy(true);
    const res = await createVoucherAction({ type, dateBs, narration: described, lines: built });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.userMessage ?? strings.somethingWentWrong);
      return;
    }
    toast.success(`Saved as ${res.voucherNo}`);
    router.push(`/accounts/vouchers/${res.id}`);
  }

  const targetSelect = (r: Row) => (
    <Select value={r.target} onChange={(e) => setRow(r.key, { target: e.target.value })}>
      <option value="">Choose…</option>
      {partyChoices.length > 0 && !onCredit && (
        <optgroup label="People and companies">
          {partyChoices.map((p) => (
            <option key={`${p.partyType}:${p.partyId}`} value={`p:${p.partyType}:${p.partyId}`}>
              {p.name} ({PARTY_TYPE_LABEL[p.partyType]})
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Account heads">
        {accountChoices.map((a) => (
          <option key={a.id} value={`a:${a.id}`}>
            {a.code} · {a.name}
          </option>
        ))}
      </optgroup>
    </Select>
  );

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[14px] text-sage-600">{HELP[type]}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={onCredit ? "Bill date" : "Date"}>
          <DatePickerBS value={dateBs} onChange={setDateBs} />
        </Field>
        {(type === "payment" || type === "receipt" || type === "contra") && (
          <Field label={type === "payment" ? "Paid from" : type === "receipt" ? "Received into" : "From"}>
            <Select value={moneyId} onChange={(e) => choosePaidFrom(e.target.value)}>
              {money.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
              {type === "payment" && <option value={CREDIT}>On credit (pay later)</option>}
            </Select>
          </Field>
        )}
        {type === "payment" && (
          <>
            <Field label={onCredit ? "Supplier" : "Supplier (if any)"}>
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">{onCredit ? "Choose…" : "None"}</option>
                {suppliers.map((p) => (
                  <option key={p.partyId} value={p.partyId}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={onCredit ? "Supplier's bill no." : "Bill no. (if any)"}>
              <Input value={billNo} maxLength={40} onChange={(e) => setBillNo(e.target.value)} />
            </Field>
          </>
        )}
        {type === "contra" && (
          <Field label="To">
            <Select value={toId} onChange={(e) => setToId(e.target.value)}>
              {money.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      {type === "contra" ? (
        <div className="max-w-[240px]">
          <Field label="Amount (रू)">
            <Input numeric inputMode="decimal" value={contraAmount} onChange={(e) => setContraAmount(e.target.value)} />
          </Field>
        </div>
      ) : (
        <div className="rounded-[10px] border border-line bg-cream-50 p-4">
          <div className="flex flex-col gap-3">
            {rows.map((r) => (
              <div key={r.key} className="grid items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]">
                <Field label={type === "payment" ? (onCredit ? "For" : "Paid for") : type === "receipt" ? "Received for" : "Account head or person"}>
                  {targetSelect(r)}
                </Field>
                {type === "payment" || type === "receipt" ? (
                  <>
                    <Field label="Amount (रू)">
                      <Input numeric inputMode="decimal" value={r.amount} onChange={(e) => setRow(r.key, { amount: e.target.value })} />
                    </Field>
                    <span />
                  </>
                ) : (
                  <>
                    <Field label={type === "opening" ? "Owned / owed to us" : "In (रू)"}>
                      <Input numeric inputMode="decimal" value={r.debit} onChange={(e) => setRow(r.key, { debit: e.target.value, credit: "" })} />
                    </Field>
                    <Field label={type === "opening" ? "Owed by us" : "Out (रू)"}>
                      <Input numeric inputMode="decimal" value={r.credit} onChange={(e) => setRow(r.key, { credit: e.target.value, debit: "" })} />
                    </Field>
                  </>
                )}
                {type === "opening" && isParty(r.target) ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Old bill no.">
                      <Input value={r.refNo} onChange={(e) => setRow(r.key, { refNo: e.target.value })} />
                    </Field>
                    <Field label="Bill date">
                      <DatePickerBS value={r.refDateBs} onChange={(v) => setRow(r.key, { refDateBs: v })} clearable />
                    </Field>
                  </div>
                ) : (
                  <Field label="Note">
                    <Input value={r.note} onChange={(e) => setRow(r.key, { note: e.target.value })} />
                  </Field>
                )}
                <Button
                  variant="ghost"
                  aria-label="Remove line"
                  onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          {chargeable && (
            <div className="mt-3 max-w-[240px]">
              <Field label="Transfer charge (रू)" hint="Bank or wallet fee, paid on top">
                <Input numeric inputMode="decimal" value={charge} placeholder="0" onChange={(e) => setCharge(e.target.value)} />
              </Field>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Button variant="secondary" onClick={() => setRows((rs) => [...rs, blankRow()])}>
              <Plus className="h-4 w-4" /> Add a line
            </Button>
            <div className="text-[14px] text-sage-700 tnum">
              {type === "payment" || type === "receipt" ? (
                <>Total {formatPaisa(type === "payment" ? dr : cr)}</>
              ) : (
                <>
                  {type === "opening" ? "Owned / owed to us" : "In"} {formatPaisa(dr)} · {type === "opening" ? "Owed by us" : "Out"} {formatPaisa(cr)}
                  {type === "journal" && dr !== cr && <span className="ml-2 font-semibold text-danger-600">Not equal yet</span>}
                  {type === "opening" && dr !== cr && (
                    <span className="ml-2 text-sage-500">Difference {formatPaisa(Math.abs(dr - cr))}</span>
                  )}
                </>
              )}
            </div>
          </div>
          {type === "opening" && (
            <p className="mt-2 text-[12px] text-sage-500">
              Enter each old bill on its own line with its number and date.
            </p>
          )}
        </div>
      )}

      <Field label="Description">
        <Input value={narration} maxLength={300} onChange={(e) => setNarration(e.target.value)} placeholder="What this was for" />
      </Field>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => router.back()}>
          {strings.cancel}
        </Button>
        <Button onClick={save} disabled={busy || dr + cr === 0}>
          {busy ? "Saving…" : "Save entry"}
        </Button>
      </div>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import { ItemPicker } from "@/components/app/item-picker";
import { DatePickerBS } from "@/components/ui/date-picker-bs";
import { Field } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MOST_LEDGER_ITEMS } from "@/lib/ledger-limits";
import type { Item } from "@/lib/repos/items";

/**
 * Medicines, From, To, Show: the stock ledger's choices, kept in the address.
 * Each medicine picked joins the list under the box, and the box empties for
 * the next one (owner, 2083-08-21: more than one at a time). Choosing none
 * shows every medicine that is switched on (owner, 2083-09-09).
 */
export function StockLedgerFilter({
  items,
  itemIds,
  fromBs,
  toBs,
}: {
  items: Item[];
  itemIds: string[];
  fromBs: string;
  toBs: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [ids, setIds] = useState(itemIds);
  const [from, setFrom] = useState(fromBs);
  const [to, setTo] = useState(toBs);
  const backwards = from !== "" && to !== "" && from > to;
  const full = ids.length >= MOST_LEDGER_ITEMS;

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // a medicine already chosen is not offered again
  const left = useMemo(() => items.filter((i) => !ids.includes(i.id)), [items, ids]);

  function show() {
    const sp = new URLSearchParams();
    for (const id of ids) sp.append("item", id);
    sp.set("from", from);
    sp.set("to", to);
    router.push(`${pathname}?${sp.toString()}`);
  }

  return (
    <div className="mb-5 flex flex-wrap items-end gap-3 rounded-[10px] border border-line bg-cream-50 p-4">
      <div className="min-w-[260px] flex-1">
        <Field label="Medicines (optional)" htmlFor="ledger-item">
          <ItemPicker
            id="ledger-item"
            items={left}
            value=""
            onChange={(id) => {
              if (id && !full) setIds((list) => (list.includes(id) ? list : [...list, id]));
            }}
            placeholder={ids.length ? "Add another medicine" : "All medicines, or type a name to choose"}
          />
        </Field>
      </div>
      <div className="w-[170px]">
        <Field label="From" htmlFor="ledger-from">
          <DatePickerBS id="ledger-from" value={from} onChange={setFrom} typeMonthAs="start" />
        </Field>
      </div>
      <div className="w-[170px]">
        <Field label="To" htmlFor="ledger-to">
          <DatePickerBS id="ledger-to" value={to} onChange={setTo} typeMonthAs="end" />
        </Field>
      </div>
      <Button onClick={show} disabled={!from || !to || backwards}>
        Show
      </Button>
      {ids.length > 0 && (
        <div className="flex w-full flex-wrap items-center gap-1.5">
          {ids.map((id) => {
            const name = byId.get(id)?.brandName ?? "";
            return (
              <span key={id} className="inline-flex items-center gap-1 rounded-[6px] bg-sage-75 px-2 py-0.5 text-[13px] text-sage-900">
                {name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => setIds((list) => list.filter((x) => x !== id))}>
                  <X className="h-3 w-3 text-sage-600" />
                </button>
              </span>
            );
          })}
          {ids.length > 1 && (
            <button type="button" className="px-1 text-[13px] text-sage-600 hover:underline" onClick={() => setIds([])}>
              Clear all
            </button>
          )}
        </div>
      )}
      {full && <p className="w-full text-[13px] text-sage-600">Up to {MOST_LEDGER_ITEMS} medicines can be shown at once.</p>}
      {backwards && <p className="w-full text-[13px] text-danger-600">The From date is after the To date.</p>}
    </div>
  );
}

"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DatePickerBS } from "@/components/ui/date-picker-bs";
import { Field } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export interface QuickRange {
  key: string;
  label: string;
  fromBs: string;
  toBs: string;
}

/**
 * The day close's dates: quick choices (Today, Yesterday, ...) or any From and
 * To, kept in the address as BS dates. One day is From = To.
 */
export function DayCloseFilter({
  fromBs,
  toBs,
  quick,
}: {
  fromBs: string;
  toBs: string;
  quick: QuickRange[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [from, setFrom] = useState(fromBs);
  const [to, setTo] = useState(toBs);
  const backwards = from !== "" && to !== "" && from > to;

  function go(f: string, t: string) {
    setFrom(f);
    setTo(t);
    router.push(`${pathname}?${new URLSearchParams({ from: f, to: t }).toString()}`);
  }

  return (
    <div className="mb-5 flex flex-col gap-3 rounded-[10px] border border-line bg-cream-50 p-4">
      <div className="flex flex-wrap gap-1.5">
        {quick.map((q) => {
          const on = q.fromBs === fromBs && q.toBs === toBs;
          return (
            <button
              key={q.key}
              type="button"
              aria-pressed={on}
              onClick={() => go(q.fromBs, q.toBs)}
              className={cn(
                "rounded-[999px] border px-3 py-1.5 text-[13px] transition-colors",
                on
                  ? "border-sage-700 bg-sage-700 text-cream-50"
                  : "border-line bg-cream-50 text-sage-700 hover:bg-cream-200",
              )}
            >
              {q.label}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-[170px]">
          <Field label="From" htmlFor="dayclose-from">
            <DatePickerBS id="dayclose-from" value={from} onChange={setFrom} typeMonthAs="start" />
          </Field>
        </div>
        <div className="w-[170px]">
          <Field label="To" htmlFor="dayclose-to">
            <DatePickerBS id="dayclose-to" value={to} onChange={setTo} typeMonthAs="end" />
          </Field>
        </div>
        <Button onClick={() => go(from, to)} disabled={!from || !to || backwards}>
          Show
        </Button>
      </div>
      {backwards && <p className="text-[13px] text-danger-600">The From date is after the To date.</p>}
    </div>
  );
}

"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SUPPLIER_CATEGORY } from "@/lib/accounting";

/**
 * Accounts → Entries → Expense: show one category only (owner, 2083-09-09).
 * Kept in the address as `head`, so the dates and the tab stay as they are.
 */
export function ExpenseCategorySelect({
  heads,
  current,
  withSuppliers,
}: {
  heads: { id: string; name: string }[];
  current: string;
  /** offer "Paid to supplier" too: there were supplier payments in the dates */
  withSuppliers: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function choose(head: string) {
    const sp = new URLSearchParams(params.toString());
    if (head) sp.set("head", head);
    else sp.delete("head");
    router.push(`${pathname}?${sp.toString()}`);
  }

  return (
    <label className="flex items-center gap-2 text-[13px] text-sage-700">
      Category
      <select
        aria-label="Category"
        value={current}
        onChange={(e) => choose(e.target.value)}
        className="h-9 min-w-[220px] rounded-[8px] border border-line bg-cream-50 px-2.5 text-[14px] text-sage-900"
      >
        <option value="">All categories</option>
        {heads.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}
          </option>
        ))}
        {withSuppliers && <option value={SUPPLIER_CATEGORY}>Paid to supplier</option>}
      </select>
    </label>
  );
}

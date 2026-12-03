"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { setMainBankAction } from "@/app/(app)/accounts/actions";

/**
 * The main bank (0039): money taken by QR / wallet goes into it, and a bank
 * payment made without choosing a bank comes out of it, on every day.
 */
export function MainBankPicker({
  banks,
  current,
  canEdit,
}: {
  banks: { id: string; name: string }[];
  current: string | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(current ?? "");
  const [pending, start] = useTransition();
  const changed = value !== (current ?? "");

  return (
    <div className="mt-8 rounded-[10px] border border-line bg-cream-50 p-4">
      <h2 className="text-[15px] font-semibold text-sage-900">Main bank</h2>
      <p className="mt-1 max-w-[720px] text-[13px] text-sage-600">
        Money taken by QR / wallet goes into this bank, and supplier or laboratory payments made by bank without
        choosing a bank come out of it. This applies to every entry, old and new.
      </p>
      {banks.length === 0 ? (
        <p className="mt-3 text-[13px] text-sage-500">Add the bank above first (heading Cash and bank, marked as a bank).</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="w-[280px]">
            <Select
              aria-label="Main bank"
              value={value}
              disabled={!canEdit || pending}
              onChange={(e) => setValue(e.target.value)}
            >
              <option value="">None (QR money kept apart)</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
          {canEdit && (
            <Button
              disabled={!changed || pending}
              onClick={() =>
                start(async () => {
                  const res = await setMainBankAction(value || null);
                  if (res.ok) {
                    toast.success(value ? "Main bank saved" : "Main bank cleared");
                    router.refresh();
                  } else toast.error(res.userMessage ?? "Something went wrong. Please try again.");
                })
              }
            >
              Save
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

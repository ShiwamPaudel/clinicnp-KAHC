"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { saveShowInactiveItemsAction } from "@/app/(app)/settings/actions";
import { strings } from "@/lib/strings";

/**
 * Settings → Company → Items that are switched off (0044, owner 2083-09-09):
 * whether the Items tab lists them. They are never offered at the counter, on
 * purchases or in the Stock ledger, whichever is chosen here.
 */
export function InactiveItemsSetting({ initial }: { initial: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [show, setShow] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();

  function save() {
    start(async () => {
      const res = await saveShowInactiveItemsAction(show);
      if (!res.ok) {
        toast.error(res.userMessage ?? strings.somethingWentWrong);
        return;
      }
      setSaved(show);
      toast.success(strings.saved);
      router.refresh();
    });
  }

  return (
    <section className="mt-6 rounded-[10px] border border-line bg-cream-50 p-6 lg:mr-[344px]">
      <h2 className="text-[15px] font-semibold text-sage-900">Items that are switched off</h2>
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[14px] text-sage-900">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={show}
          onChange={(e) => setShow(e.target.checked)}
        />
        <span>
          Show them on the Items tab
          <span className="block text-[12px] text-sage-500">
            They are listed marked Inactive, so one can be opened and switched on again. Left unticked, Items lists
            only the items that are switched on.
          </span>
        </span>
      </label>
      <div className="mt-4 flex justify-end">
        <Button onClick={save} disabled={pending || show === saved}>
          {pending ? "Saving…" : strings.save}
        </Button>
      </div>
    </section>
  );
}

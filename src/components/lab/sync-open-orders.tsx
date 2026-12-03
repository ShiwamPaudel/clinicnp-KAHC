"use client";

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { syncOpenOrdersAction } from "@/app/(app)/lab/actions";

/**
 * Bills already made, where results are still to be entered, take the tests
 * and profiles as they are now. Saving a test or profile does this for what
 * it touches; the button does it for every bill at once.
 */
export function SyncOpenOrders() {
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-cream-50 px-4 py-3">
      <p className="text-[13px] text-sage-600">
        Changed a test or profile? Bills already made, with results still to enter, follow it when you save. A test
        added to a profile also reaches reports already approved, waiting for its result. Results already typed or
        approved are never changed.
      </p>
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await syncOpenOrdersAction();
            if (res.ok) toast.success(res.userMessage ?? "Done");
            else toast.error(res.userMessage ?? "Something went wrong. Please try again.");
          })
        }
      >
        <RefreshCw className="h-4 w-4" />
        {pending ? "Updating..." : "Update bills waiting for results"}
      </Button>
    </div>
  );
}

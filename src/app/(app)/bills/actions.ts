"use server";

import { revalidatePath } from "next/cache";
import { assertPermission, NotAuthorizedError } from "@/lib/session";
import { cancelBill, BillCancelProblem } from "@/lib/repos/bills";

export interface ActionResult {
  ok: boolean;
  userMessage?: string;
}

function fail(userMessage: string): ActionResult {
  return { ok: false, userMessage };
}

function handle(err: unknown): ActionResult {
  if (err instanceof NotAuthorizedError) return fail(err.userMessage);
  if (err instanceof BillCancelProblem) return fail(err.userMessage);
  console.error("[bills action]", err);
  return fail("Something went wrong. Please try again.");
}

export async function cancelBillAction(id: string): Promise<ActionResult> {
  try {
    const admin = await assertPermission("bills.cancel");
    await cancelBill(id, admin.id);
    revalidatePath("/accounts");
    revalidatePath("/reports/day-close");
    revalidatePath(`/bills/${id}`);
    revalidatePath("/bills");
    // a cancelled bill owes nothing, so it leaves the dues list
    revalidatePath("/dues");
    return { ok: true };
  } catch (err) {
    return handle(err);
  }
}

// Sales returns are no longer made (owner, 2083-08-18): a bill is either
// kept or cancelled whole, as if it never happened.

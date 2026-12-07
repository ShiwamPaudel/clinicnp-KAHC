import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getModules } from "@/lib/modules";
import { can, getRequestUser } from "@/lib/session";
import { savedAddresses } from "@/lib/repos/patients";

/**
 * GET /api/patients/addresses — the addresses already saved, most used first,
 * for the Address box to offer. Addresses only: nothing says whose they are,
 * and only for those who register or book patients (Rules §2.5).
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ ok: false, userMessage: "Please sign in." }, { status: 401 });
  }
  const modules = await getModules();
  if (!modules.clinic && !modules.lab) return NextResponse.json({ ok: false }, { status: 404 });
  const user = await getRequestUser();
  if (!user || !can(user, ["counter.use", "patients.manage", "appointments.manage"])) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  return NextResponse.json({ ok: true, addresses: await savedAddresses() });
}

"use client";

import { useBillStore } from "@/stores/bill-store";
import type { PosDoctor } from "@/lib/pos-types";

/**
 * referred-by.tsx — the doctor who sent this patient, picked from
 * Settings → Doctors (never typed, so the name is spelled the same every
 * time). Printed under Date / Time as "Ref. By" and on the lab report as
 * "Referred by"; nobody picked prints "Self" (0037, owner 2083-08-14).
 */
export function ReferredBy({ doctors }: { doctors: PosDoctor[] }) {
  const doctorId = useBillStore((s) => s.referredByDoctorId);
  const setReferredBy = useBillStore((s) => s.setReferredBy);

  // a doctor switched off since the bill was parked still shows by name
  const known = doctorId == null || doctors.some((d) => d.id === doctorId);

  return (
    <label className="flex items-center gap-3 text-[13px] text-sage-700">
      <span className="shrink-0 font-medium">Ref. By</span>
      <select
        value={doctorId ?? ""}
        onChange={(e) => setReferredBy(e.target.value || null)}
        className="h-9 w-full max-w-[360px] rounded-[6px] border border-line bg-cream-50 px-2 text-[13px]"
        aria-label="Referring doctor"
      >
        <option value="">Self</option>
        {!known && <option value={doctorId!}>Doctor no longer on the list</option>}
        {doctors.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
            {d.qualification ? ` (${d.qualification})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

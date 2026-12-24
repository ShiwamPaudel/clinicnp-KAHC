import { bsTextNumeric, stampNumeric } from "@/lib/print-format";
import { toMixedDisplay } from "@/lib/units";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import type { Item } from "@/lib/repos/items";
import type { StockLedger } from "@/lib/repos/stock-ledger";
import type { UnitDef } from "@/lib/units";

/** "2 Box + 3 Strip", with a minus in front of a shortfall. */
export function qty(base: number, units: UnitDef[]): string {
  if (base === 0) return "0";
  const s = toMixedDisplay(Math.abs(base), units);
  return base < 0 ? `− ${s}` : s;
}

/** One medicine's ledger: its summary, then every movement. */
export function MedicineLedger({ item, ledger, fromBs, toBs }: { item: Item; ledger: StockLedger; fromBs: string; toBs: string }) {
  const units = item.units;
  return (
    <section id={`ledger-${item.id}`} className="flex scroll-mt-20 flex-col gap-5">
      <div>
        <h2 className="text-[17px] font-semibold text-sage-900">{item.brandName}</h2>
        {item.genericName && <p className="text-[13px] text-sage-500">{item.genericName}</p>}
      </div>

      {/* the summary: opening, each kind of movement, closing */}
      <div className="max-w-[560px] rounded-[10px] border border-line bg-cream-50 p-4 text-[14px]">
        <Row label={`Opening stock on ${bsTextNumeric(fromBs)}`} value={qty(ledger.openingBase, units)} strong />
        {ledger.groups.map((g) => (
          <div key={g.group}>
            {g.inBase > 0 && <Row label={`+ ${g.label}`} value={qty(g.inBase, units)} />}
            {g.outBase > 0 && <Row label={`− ${g.label}`} value={qty(g.outBase, units)} />}
          </div>
        ))}
        {ledger.groups.length === 0 && <Row label="No movement in these dates" value="" />}
        <div className="mt-2 border-t border-line pt-2">
          <Row label={`Closing stock on ${bsTextNumeric(toBs)}`} value={qty(ledger.closingBase, units)} strong />
        </div>
      </div>

      {ledger.lines.length > 0 && (
        <div className="overflow-x-auto rounded-[10px] border border-line bg-cream-50">
          <Table>
            <THead>
              <TR>
                <TH>Date / Time</TH>
                <TH>Particulars</TH>
                <TH>Reference</TH>
                <TH>Batch no.</TH>
                <TH numeric>In</TH>
                <TH numeric>Out</TH>
                <TH numeric>Balance</TH>
              </TR>
            </THead>
            <tbody>
              <TR>
                <TD className="font-mono text-[13px]">{bsTextNumeric(fromBs)}</TD>
                <TD className="font-medium">Opening stock</TD>
                <TD />
                <TD />
                <TD numeric />
                <TD numeric />
                <TD numeric className="font-medium">{qty(ledger.openingBase, units)}</TD>
              </TR>
              {ledger.lines.map((l, i) => (
                <TR key={i}>
                  <TD className="whitespace-nowrap font-mono text-[13px]">{stampNumeric(l.at)}</TD>
                  <TD>{l.particulars}</TD>
                  <TD className="text-sage-600">
                    {[l.docNo, l.party].filter(Boolean).join(" · ") || "-"}
                  </TD>
                  <TD className="font-mono text-[13px]">{l.batchNo}</TD>
                  <TD numeric>{l.inBase ? qty(l.inBase, units) : ""}</TD>
                  <TD numeric>{l.outBase ? qty(l.outBase, units) : ""}</TD>
                  <TD numeric>{qty(l.balanceBase, units)}</TD>
                </TR>
              ))}
              <TR>
                <TD className="font-mono text-[13px]">{bsTextNumeric(toBs)}</TD>
                <TD className="font-medium">Closing stock</TD>
                <TD />
                <TD />
                <TD numeric className="font-medium">{qty(ledger.inBase, units)}</TD>
                <TD numeric className="font-medium">{qty(ledger.outBase, units)}</TD>
                <TD numeric className="font-semibold">{qty(ledger.closingBase, units)}</TD>
              </TR>
            </tbody>
          </Table>
        </div>
      )}
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-0.5 ${strong ? "font-semibold text-sage-900" : "text-sage-700"}`}>
      <span>{label}</span>
      <span className="tnum text-right">{value}</span>
    </div>
  );
}

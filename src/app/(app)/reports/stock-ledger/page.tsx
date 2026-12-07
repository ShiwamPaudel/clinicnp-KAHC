import { requirePermission } from "@/lib/session";
import { requireModulePage } from "@/lib/modules";
import { listItems, type Item } from "@/lib/repos/items";
import { stockLedger, type StockLedger } from "@/lib/repos/stock-ledger";
import { adToIso, bsFromDbText, bsToDbText, toAD, today } from "@/lib/bs";
import { bsTextNumeric, stampNumeric } from "@/lib/print-format";
import { toMixedDisplay } from "@/lib/units";
import { ReportFrame } from "@/components/app/report-frame";
import { StockLedgerFilter } from "@/components/app/stock-ledger-filter";
import { MOST_LEDGER_ITEMS } from "@/lib/ledger-limits";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import type { UnitDef } from "@/lib/units";

export const metadata = { title: "Stock ledger" };

/** A BS date from the address, or null when it is missing or not a real day. */
function validBs(s: string | undefined): string | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  try {
    return Number.isNaN(toAD(bsFromDbText(s)).getTime()) ? null : s;
  } catch {
    return null;
  }
}

/** "2 Box + 3 Strip", with a minus in front of a shortfall. */
function qty(base: number, units: UnitDef[]): string {
  if (base === 0) return "0";
  const s = toMixedDisplay(Math.abs(base), units);
  return base < 0 ? `− ${s}` : s;
}

/** The medicines named in the address, each once, in the order they were chosen. */
function chosenItems(param: string | string[] | undefined, items: Item[]): Item[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ids = new Set(Array.isArray(param) ? param : param ? [param] : []);
  return [...ids].flatMap((id) => byId.get(id) ?? []).slice(0, MOST_LEDGER_ITEMS);
}

export default async function StockLedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string | string[]; from?: string; to?: string }>;
}) {
  await requirePermission("reports.all");
  await requireModulePage("pharmacy");
  const sp = await searchParams;

  const t = today();
  const fromBs = validBs(sp.from) ?? bsToDbText({ ...t, day: 1 });
  const toBs = validBs(sp.to) ?? bsToDbText(t);
  const items = await listItems(true);
  const chosen = chosenItems(sp.item, items);
  const fromAd = adToIso(toAD(bsFromDbText(fromBs)));
  const toAd = adToIso(toAD(bsFromDbText(toBs)));
  const ledgers =
    fromBs <= toBs
      ? await Promise.all(chosen.map(async (item) => ({ item, ledger: await stockLedger(item.id, fromAd, toAd) })))
      : [];

  return (
    <ReportFrame
      title="Stock ledger"
      rangeLabel={`${bsTextNumeric(fromBs)} to ${bsTextNumeric(toBs)}`}
      showRange={false}
      showFiscalYear={false}
    >
      <StockLedgerFilter items={items} itemIds={chosen.map((i) => i.id)} fromBs={fromBs} toBs={toBs} />

      {ledgers.length === 0 ? (
        <EmptyState message="Choose one or more medicines and the dates, then Show." />
      ) : (
        <div className="flex flex-col gap-8">
          {/* several medicines: all of them at a glance, then each in full */}
          {ledgers.length > 1 && <Overview ledgers={ledgers} />}
          {ledgers.map(({ item, ledger }) => (
            <MedicineLedger key={item.id} item={item} ledger={ledger} fromBs={fromBs} toBs={toBs} />
          ))}
        </div>
      )}
    </ReportFrame>
  );
}

/** One line per medicine: opening, in, out, closing. The name goes to its ledger below. */
function Overview({ ledgers }: { ledgers: { item: Item; ledger: StockLedger }[] }) {
  return (
    <div className="overflow-x-auto rounded-[10px] border border-line bg-cream-50">
      <Table>
        <THead>
          <TR>
            <TH>Medicine</TH>
            <TH numeric>Opening</TH>
            <TH numeric>In</TH>
            <TH numeric>Out</TH>
            <TH numeric>Closing</TH>
          </TR>
        </THead>
        <tbody>
          {ledgers.map(({ item, ledger }) => (
            <TR key={item.id}>
              <TD>
                <a href={`#ledger-${item.id}`} className="font-medium text-sage-900 hover:underline">
                  {item.brandName}
                </a>
              </TD>
              <TD numeric>{qty(ledger.openingBase, item.units)}</TD>
              <TD numeric>{qty(ledger.inBase, item.units)}</TD>
              <TD numeric>{qty(ledger.outBase, item.units)}</TD>
              <TD numeric className="font-semibold">{qty(ledger.closingBase, item.units)}</TD>
            </TR>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/** One medicine's ledger: its summary, then every movement. */
function MedicineLedger({ item, ledger, fromBs, toBs }: { item: Item; ledger: StockLedger; fromBs: string; toBs: string }) {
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

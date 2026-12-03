import { requirePermission } from "@/lib/session";
import { daySummary } from "@/lib/repos/reports";
import { cashBook, dayBefore } from "@/lib/repos/ledger";
import { rangeForPreset, rangeForFiscalYear, type PresetKey } from "@/lib/date-range";
import { adFromIso, adToIso, bsFromDbText, bsToDbText, formatBS, toAD, toBS, today } from "@/lib/bs";
import { bsTextNumeric } from "@/lib/print-format";
import { formatPaisa } from "@/lib/money";
import { ReportFrame } from "@/components/app/report-frame";
import { DayCloseFilter, type QuickRange } from "@/components/app/day-close-filter";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { getModules } from "@/lib/modules";

export const metadata = { title: "Day-close" };

/** A BS date from the address, or null when it is missing or not a real day. */
function validBs(s: string | undefined): string | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  try {
    return Number.isNaN(toAD(bsFromDbText(s)).getTime()) ? null : s;
  } catch {
    return null;
  }
}

const isoToBs = (iso: string) => bsToDbText(toBS(adFromIso(iso)));
const bsToIso = (bs: string) => adToIso(toAD(bsFromDbText(bs)));

const QUICK: { key: PresetKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "fy", label: "This fiscal year" },
];

/** A signed amount: "− Rs 120.00" for money out. */
function signed(paisa: number): string {
  return paisa < 0 ? `− ${formatPaisa(-paisa, false)}` : formatPaisa(paisa);
}

export default async function DayClosePage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string; from?: string; to?: string; fy?: string }>;
}) {
  await requirePermission("reports.view");
  const sp = await searchParams;

  const todayBs = bsToDbText(today());
  // Nothing after today: a range running into the future stops at today.
  const clamp = (bs: string) => (bs > todayBs ? todayBs : bs);
  const quick: QuickRange[] = QUICK.map((q) => {
    const r = rangeForPreset(q.key);
    return { key: q.key, label: q.label, fromBs: isoToBs(r.fromIso), toBs: clamp(isoToBs(r.toIso)) };
  });

  // The dates: From / To in the address; else an old ?preset= or ?fy= link;
  // else today.
  let fromBs = validBs(sp.from);
  let toBs = validBs(sp.to);
  if (!fromBs || !toBs) {
    const q = quick.find((x) => x.key === sp.preset);
    let fy: { fromBs: string; toBs: string } | null = null;
    if (!q && sp.fy) {
      try {
        const r = rangeForFiscalYear(sp.fy);
        fy = { fromBs: isoToBs(r.fromIso), toBs: isoToBs(r.toIso) };
      } catch {
        // an unreadable year falls through to today
      }
    }
    fromBs = q?.fromBs ?? fy?.fromBs ?? todayBs;
    toBs = q?.toBs ?? fy?.toBs ?? todayBs;
  }
  toBs = clamp(toBs);
  const usable = fromBs <= toBs;
  const oneDay = fromBs === toBs;

  const fromIso = bsToIso(fromBs);
  const toIso = bsToIso(toBs);
  const [summary, cash, modules] = await Promise.all([
    usable ? daySummary(fromIso, toIso) : null,
    usable ? cashBook(fromIso, toIso) : null,
    getModules(),
  ]);
  const previousDayBs = isoToBs(dayBefore(fromIso));

  const rangeLabel = oneDay
    ? formatBS(bsFromDbText(fromBs), { form: "long", monthScript: "en" })
    : `${bsTextNumeric(fromBs)} to ${bsTextNumeric(toBs)}`;

  return (
    <ReportFrame title="Day-close" rangeLabel={rangeLabel} showRange={false} showFiscalYear={false}>
      <DayCloseFilter fromBs={fromBs} toBs={toBs} quick={quick} />

      {!usable || !summary || !cash ? (
        <EmptyState message="The From date is after the To date (or after today). Choose the dates again." />
      ) : (
        <div className="flex flex-col gap-4">
          {/* Cash in hand: each day opens on the day before's closing. */}
          <div className="rounded-[10px] border border-line bg-cream-50 p-5">
            <h2 className="mb-3 text-[15px] font-semibold text-sage-900">Cash in hand</h2>
            <div className="max-w-[620px]">
              <Line
                label={`Opening balance on ${bsTextNumeric(fromBs)} (closing of ${bsTextNumeric(previousDayBs)})`}
                value={signed(cash.openingPaisa)}
                bold
              />
              {cash.groups.map((g) => (
                <div key={g.key}>
                  {g.inPaisa > 0 && <Line label={`+ ${g.label}`} value={formatPaisa(g.inPaisa)} />}
                  {g.outPaisa > 0 && <Line label={`− ${g.label}`} value={formatPaisa(g.outPaisa)} />}
                </div>
              ))}
              {cash.groups.length === 0 && <Line label="No cash came in or went out" value="" />}
              <div className="mt-3 rounded-[8px] bg-sage-75 p-3">
                <Line
                  label={`Closing balance on ${bsTextNumeric(toBs)} (cash that should be in the drawer)`}
                  value={signed(cash.closingPaisa)}
                  bold
                />
              </div>
              <p className="mt-2 text-[12px] text-sage-500">
                Read from the books (Accounts, Cash). The closing balance of each day is the opening balance of the next.
              </p>
            </div>
          </div>

          {!oneDay && (
            <div className="overflow-x-auto rounded-[10px] border border-line bg-cream-50">
              <Table>
                <THead>
                  <TR>
                    <TH>Date</TH>
                    <TH numeric>Opening balance</TH>
                    <TH numeric>Cash in</TH>
                    <TH numeric>Cash out</TH>
                    <TH numeric>Closing balance</TH>
                  </TR>
                </THead>
                <tbody>
                  {cash.days.map((d) => (
                    <TR key={d.dateAd}>
                      <TD className="font-mono text-[13px]">{bsTextNumeric(isoToBs(d.dateAd))}</TD>
                      <TD numeric>{signed(d.openingPaisa)}</TD>
                      <TD numeric>{d.inPaisa ? formatPaisa(d.inPaisa) : "-"}</TD>
                      <TD numeric>{d.outPaisa ? formatPaisa(d.outPaisa) : "-"}</TD>
                      <TD numeric className="font-medium">{signed(d.closingPaisa)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-[10px] border border-line bg-cream-50 p-5">
              <h2 className="mb-3 text-[15px] font-semibold text-sage-900">Sales</h2>
              <Line label="Bills issued" value={String(summary.billCount)} />
              <Line label="Gross sales" value={formatPaisa(summary.grossSalesPaisa)} />
              <Line label="Discounts" value={formatPaisa(summary.billDiscountPaisa)} />
              <Line label="Returns" value={`− ${formatPaisa(summary.returnsPaisa, false)}`} />
              <div className="mt-2 border-t border-line pt-2 text-[16px] font-semibold">
                <Line label="Net sales" value={formatPaisa(summary.netSalesPaisa)} />
              </div>
            </div>

            <div className="rounded-[10px] border border-line bg-cream-50 p-5">
              <h2 className="mb-3 text-[15px] font-semibold text-sage-900">
                By payment method
              </h2>
              <Line label="Cash" value={formatPaisa(summary.byMethod.cash)} />
              <Line label="Bank" value={formatPaisa(summary.byMethod.qr)} />
              <Line label="Left on dues" value={formatPaisa(summary.byMethod.credit)} />
              {summary.byMethod.advance > 0 && (
                <Line label="Paid from advances" value={formatPaisa(summary.byMethod.advance)} />
              )}
              {(summary.duesReceived.cash > 0 || summary.duesReceived.qr > 0) && (
                <div className="mt-2 border-t border-line pt-2">
                  <Line
                    label="Dues paid back in cash"
                    value={formatPaisa(summary.duesReceived.cash)}
                  />
                  <Line
                    label="Dues paid back to the bank"
                    value={formatPaisa(summary.duesReceived.qr)}
                  />
                </div>
              )}
              {(summary.advances.inCash + summary.advances.inQr + summary.advances.backCash + summary.advances.backQr > 0) && (
                <div className="mt-2 border-t border-line pt-2">
                  {summary.advances.inCash > 0 && <Line label="Advances taken in cash" value={formatPaisa(summary.advances.inCash)} />}
                  {summary.advances.inQr > 0 && <Line label="Advances taken into the bank" value={formatPaisa(summary.advances.inQr)} />}
                  {summary.advances.backCash > 0 && (
                    <Line label="Advances handed back in cash" value={`− ${formatPaisa(summary.advances.backCash, false)}`} />
                  )}
                  {summary.advances.backQr > 0 && (
                    <Line label="Advances handed back from the bank" value={`− ${formatPaisa(summary.advances.backQr, false)}`} />
                  )}
                </div>
              )}
              {summary.returnsPaisa > 0 && (
                <div className="mt-2 border-t border-line pt-2">
                  <Line
                    label="Handed back for returns"
                    value={`− ${formatPaisa(summary.returnsPaisa - summary.returnsAgainstDuePaisa, false)}`}
                  />
                  {summary.returnsAgainstDuePaisa > 0 && (
                    <Line
                      label="Returns taken off dues"
                      value={formatPaisa(summary.returnsAgainstDuePaisa)}
                    />
                  )}
                </div>
              )}
              <div className="mt-3 rounded-[8px] bg-sage-75 p-3">
                <Line
                  label="Net cash from the counter"
                  value={formatPaisa(summary.expectedCashPaisa)}
                  bold
                />
              </div>
            </div>

            {modules.clinic && (
              <div className="rounded-[10px] border border-line bg-cream-50 p-5">
                <h2 className="mb-3 text-[15px] font-semibold text-sage-900">
                  Where it came from
                </h2>
                {modules.pharmacy && (
                  <Line
                    label="Medicines"
                    value={formatPaisa(summary.split.medicinesPaisa)}
                  />
                )}
                <Line
                  label="Consultations"
                  value={formatPaisa(summary.split.consultationPaisa)}
                />
                <Line
                  label="Diagnostics"
                  value={formatPaisa(summary.split.diagnosticsPaisa)}
                />
                <Line
                  label="Laboratory"
                  value={formatPaisa(summary.split.laboratoryPaisa)}
                />
                <div className="mt-2 border-t border-line pt-2 text-[16px] font-semibold">
                  <Line
                    label="Together"
                    value={formatPaisa(
                      summary.split.medicinesPaisa +
                        summary.split.consultationPaisa +
                        summary.split.diagnosticsPaisa +
                        summary.split.laboratoryPaisa,
                    )}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </ReportFrame>
  );
}

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    // gap-3 so a long label and its figure never touch on a narrow screen
    <div className="flex justify-between gap-3 py-1 text-[14px]">
      <span className={bold ? "font-semibold text-sage-900" : "text-sage-600"}>
        {label}
      </span>
      <span
        className={`tnum whitespace-nowrap ${bold ? "font-semibold text-sage-900" : "text-sage-900"}`}
      >
        {value}
      </span>
    </div>
  );
}

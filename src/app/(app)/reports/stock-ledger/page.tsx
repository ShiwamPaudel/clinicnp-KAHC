import { Download, FileText } from "lucide-react";
import { requirePermission } from "@/lib/session";
import { requireModulePage } from "@/lib/modules";
import { loadStockStatement, statementQuery } from "@/lib/stock-statement-view";
import { bsTextNumeric } from "@/lib/print-format";
import { ReportFrame } from "@/components/app/report-frame";
import { StockLedgerFilter } from "@/components/app/stock-ledger-filter";
import { StockStatementTable } from "@/components/app/stock-statement-table";
import { MedicineLedger } from "@/components/app/medicine-ledger";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata = { title: "Stock ledger" };

/**
 * The Stock ledger (owner, 2083-09-09): for the dates chosen, a statement of
 * every medicine that is switched on, or only the ones chosen, then each
 * chosen medicine's movements in full (D-254). As a PDF file or an Excel file too,
 * both made on the server (`/api/export/stock-ledger`, `format=pdf` for the PDF).
 */
export default async function StockLedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string | string[]; from?: string; to?: string }>;
}) {
  await requirePermission("reports.all");
  await requireModulePage("pharmacy");
  const sp = await searchParams;
  const view = await loadStockStatement(sp);
  const { fromBs, toBs, chosen, rows, totals, ledgers } = view;
  const address = statementQuery(view);
  // all medicines: a name opens its own ledger; chosen ones: it is further down
  const hrefFor = (id: string) =>
    chosen.length > 0 ? `#ledger-${id}` : `?${new URLSearchParams({ item: id, from: fromBs, to: toBs }).toString()}`;
  const button =
    "inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-line bg-cream-50 px-4 text-[14px] font-medium text-sage-900 hover:bg-cream-200";

  return (
    <ReportFrame
      title="Stock ledger"
      rangeLabel={`${bsTextNumeric(fromBs)} to ${bsTextNumeric(toBs)}`}
      showRange={false}
      showFiscalYear={false}
    >
      {/* keyed by the address: a medicine's name opens it, and the boxes follow */}
      <StockLedgerFilter key={address} items={view.items} itemIds={chosen.map((i) => i.id)} fromBs={fromBs} toBs={toBs} />

      {rows.length === 0 ? (
        <EmptyState
          message={
            view.backwards
              ? "The From date is after the To date."
              : "No medicines are switched on. Switch one on under Items to see its stock here."
          }
        />
      ) : (
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="flex items-center gap-2">
                <a href={`/api/export/stock-ledger?${address}&format=pdf`} className={button}>
                  <FileText className="h-4 w-4" />
                  PDF
                </a>
                <a href={`/api/export/stock-ledger?${address}`} className={button}>
                  <Download className="h-4 w-4" />
                  Excel
                </a>
              </div>
            </div>
            <StockStatementTable rows={rows} totals={totals} hrefFor={hrefFor} />
            <p className="text-[12px] text-sage-500">
              Sales return includes cancelled bills. Adjust is opening stock entered and count corrections. Stock value is
              the closing stock at today&apos;s selling rate, or at each batch&apos;s purchase cost. Sales value is what was billed, before a discount on the whole
              bill, less cancelled bills.
            </p>
          </div>
          {ledgers.map(({ item, ledger }) => (
            <MedicineLedger key={item.id} item={item} ledger={ledger} fromBs={fromBs} toBs={toBs} />
          ))}
        </div>
      )}
    </ReportFrame>
  );
}

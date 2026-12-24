import { requirePermission } from "@/lib/session";
import { requireModulePage } from "@/lib/modules";
import { getCompany } from "@/lib/repos/company";
import { loadStockStatement } from "@/lib/stock-statement-view";
import { packQtyText } from "@/lib/stock-statement";
import { bsTextNumeric, stampNumeric } from "@/lib/print-format";
import { formatPaisa } from "@/lib/money";
import { qty } from "@/components/app/medicine-ledger";
import { PrintNow } from "@/components/lab/print-now";

export const metadata = { title: "Stock ledger" };

/**
 * The Stock ledger on A4 across, for printing or saving as a PDF (owner,
 * 2083-09-09): the same statement as the screen, then each chosen medicine's
 * movements.
 */
export default async function StockLedgerPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string | string[]; from?: string; to?: string }>;
}) {
  await requirePermission("reports.all");
  await requireModulePage("pharmacy");
  const sp = await searchParams;
  const [view, company] = await Promise.all([loadStockStatement(sp), getCompany()]);
  const { fromBs, toBs, rows, totals, ledgers, chosen } = view;

  const cell: React.CSSProperties = { padding: "3px 5px", borderBottom: "1px solid #ddd", textAlign: "right", whiteSpace: "nowrap" };
  const left: React.CSSProperties = { ...cell, textAlign: "left", whiteSpace: "normal" };
  const th: React.CSSProperties = { ...cell, borderBottom: "1.5px solid #222", fontWeight: 700 };
  const thLeft: React.CSSProperties = { ...th, textAlign: "left" };
  const money = (p: number) => formatPaisa(p, false);

  return (
    <div className="flex min-h-screen flex-col items-center gap-4 bg-[#eef1ee] py-8">
      <style>{`@page { size: A4 landscape; margin: 10mm; } @media print { body { background:#fff !important; } .no-print { display:none !important; } .sheet { box-shadow:none !important; width:auto !important; padding:0 !important; } } .sheet table { page-break-inside:auto; } .sheet tr { page-break-inside:avoid; } .sheet thead { display:table-header-group; }`}</style>
      <div className="no-print flex items-center gap-3">
        <PrintNow label="Print or save as PDF" />
        <span className="text-[13px] text-sage-600">To save a PDF, choose &ldquo;Save as PDF&rdquo; as the printer.</span>
      </div>
      <div className="sheet bg-white shadow" style={{ width: "277mm", padding: "8mm", color: "#111", fontFamily: "Arial, sans-serif", fontSize: "8.5pt" }}>
        <div style={{ textAlign: "center", marginBottom: 6 }}>
          <div style={{ fontSize: "13pt", fontWeight: 800 }}>{company.name}</div>
          {company.address && <div style={{ fontSize: "9pt" }}>{company.address}</div>}
          <div style={{ fontSize: "11pt", fontWeight: 700, marginTop: 4 }}>Stock ledger</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "8.5pt", marginBottom: 6 }}>
          <span>
            From {bsTextNumeric(fromBs)} to {bsTextNumeric(toBs)} ·{" "}
            {chosen.length > 0 ? `${chosen.length} medicine${chosen.length === 1 ? "" : "s"} chosen` : "All medicines that are switched on"} · in each medicine&apos;s pack
          </span>
          <span>{company.panNo ? `PAN ${company.panNo} · ` : ""}Printed {stampNumeric(new Date().toISOString())}</span>
        </div>

        {view.backwards ? (
          <p>The From date is after the To date.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={thLeft}>Medicine</th>
                <th style={thLeft}>Pack</th>
                <th style={th}>Opening</th>
                <th style={th}>Purchase</th>
                <th style={th}>Sales ret.</th>
                <th style={th}>Total</th>
                <th style={th}>Sales</th>
                <th style={th}>Pur. ret.</th>
                <th style={th}>Stock out</th>
                <th style={th}>Adjust</th>
                <th style={th}>Closing</th>
                <th style={th}>Rate</th>
                <th style={th}>Stock value</th>
                <th style={th}>Sales value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ item, pack, line, stockValuePaisa, salesValuePaisa }) => {
                const q = (b: number) => packQtyText(b, pack.factorToBase);
                return (
                  <tr key={item.id}>
                    <td style={left}>{item.brandName}</td>
                    <td style={left}>{pack.label}</td>
                    <td style={cell}>{q(line.openingBase)}</td>
                    <td style={cell}>{q(line.purchaseBase)}</td>
                    <td style={cell}>{q(line.salesReturnBase)}</td>
                    <td style={cell}>{q(line.totalBase)}</td>
                    <td style={cell}>{q(line.salesBase)}</td>
                    <td style={cell}>{q(line.purchaseReturnBase)}</td>
                    <td style={cell}>{q(line.stockOutBase)}</td>
                    <td style={cell}>{q(line.adjustBase)}</td>
                    <td style={{ ...cell, fontWeight: 700 }}>{q(line.closingBase)}</td>
                    <td style={cell}>{pack.ratePaisa ? money(pack.ratePaisa) : "-"}</td>
                    <td style={cell}>{money(stockValuePaisa)}</td>
                    <td style={cell}>{money(salesValuePaisa)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ ...left, fontWeight: 700, borderTop: "1.5px solid #222" }} colSpan={12}>
                  Total stock value and sales value ({rows.length} medicine{rows.length === 1 ? "" : "s"})
                </td>
                <td style={{ ...cell, fontWeight: 700, borderTop: "1.5px solid #222" }}>{money(totals.stockValuePaisa)}</td>
                <td style={{ ...cell, fontWeight: 700, borderTop: "1.5px solid #222" }}>{money(totals.salesValuePaisa)}</td>
              </tr>
            </tfoot>
          </table>
        )}
        <p style={{ marginTop: 6, fontSize: "7.5pt", color: "#444" }}>
          Sales return includes cancelled bills. Adjust is opening stock entered and count corrections. Stock value is the
          closing stock at today&apos;s selling rate. Sales value is what was billed, before a discount on the whole bill,
          less cancelled bills.
        </p>

        {ledgers.map(({ item, ledger }) => (
          <div key={item.id} style={{ marginTop: 14, pageBreakInside: "auto" }}>
            <div style={{ fontWeight: 700, fontSize: "10pt" }}>
              {item.brandName}
              {item.genericName && <span style={{ fontWeight: 400, color: "#555" }}> · {item.genericName}</span>}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 4 }}>
              <thead>
                <tr>
                  <th style={thLeft}>Date / Time</th>
                  <th style={thLeft}>Particulars</th>
                  <th style={thLeft}>Reference</th>
                  <th style={thLeft}>Batch no.</th>
                  <th style={th}>In</th>
                  <th style={th}>Out</th>
                  <th style={th}>Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={left}>{bsTextNumeric(fromBs)}</td>
                  <td style={{ ...left, fontWeight: 700 }}>Opening stock</td>
                  <td style={left} />
                  <td style={left} />
                  <td style={cell} />
                  <td style={cell} />
                  <td style={{ ...cell, fontWeight: 700 }}>{qty(ledger.openingBase, item.units)}</td>
                </tr>
                {ledger.lines.map((l, i) => (
                  <tr key={i}>
                    <td style={left}>{stampNumeric(l.at)}</td>
                    <td style={left}>{l.particulars}</td>
                    <td style={left}>{[l.docNo, l.party].filter(Boolean).join(" · ") || "-"}</td>
                    <td style={left}>{l.batchNo}</td>
                    <td style={cell}>{l.inBase ? qty(l.inBase, item.units) : ""}</td>
                    <td style={cell}>{l.outBase ? qty(l.outBase, item.units) : ""}</td>
                    <td style={cell}>{qty(l.balanceBase, item.units)}</td>
                  </tr>
                ))}
                <tr>
                  <td style={left}>{bsTextNumeric(toBs)}</td>
                  <td style={{ ...left, fontWeight: 700 }}>Closing stock</td>
                  <td style={left} />
                  <td style={left} />
                  <td style={{ ...cell, fontWeight: 700 }}>{qty(ledger.inBase, item.units)}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>{qty(ledger.outBase, item.units)}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>{qty(ledger.closingBase, item.units)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}

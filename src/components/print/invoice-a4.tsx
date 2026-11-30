import { formatPaisa } from "@/lib/money";
import { amountInWords } from "@/lib/print-format";
import type { PrintBill } from "@/lib/print-types";

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  qr: "QR / digital wallet",
  credit: "Dues",
};

/**
 * invoice-a4.tsx — the bill. One format, on the paper the shop actually has.
 *
 * The clinic prints on a normal A4 sheet from a normal office printer, so that is
 * what this is: a full sheet, the shop's own letterhead image across the top,
 * and the invoice underneath it. There is no second format to choose between —
 * a print-format setting is a thing that gets set wrong once and then prints
 * wrong for a year.
 *
 * The header falls back to typed company details when no image is set, so a
 * shop that has not uploaded one yet still gets a complete, legal-looking
 * invoice rather than a blank band.
 */
export function InvoiceA4({ bill }: { bill: PrintBill }) {
  const c = bill.company;
  const hasServices = (bill.serviceLines?.length ?? 0) > 0;
  const hasMedicines = bill.lines.length > 0;

  return (
    <div className="invoice-a4">
      {/* ---- letterhead ---- */}
      {c.logoUrl ? (
        <div className="a4-letterhead">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={c.logoUrl} alt="" className="a4-letterhead-img" />
        </div>
      ) : (
        <div className="a4-letterhead a4-letterhead-text">
          <div className="shop-name">{c.name || "Pharmacy"}</div>
          <div>
            {[c.address, c.phone ? `Ph: ${c.phone}` : ""]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
      )}

      <div className="a4-title">
        {c.vatRegistered ? "TAX INVOICE" : "INVOICE"}
      </div>

      {/* ---- who and when ---- */}
      <div className="a4-meta">
        <div>
          {bill.patient ? (
            <>
              <div>
                <span className="a4-k">Name</span>
                {bill.patient.patientNo != null
                  ? `P-${String(bill.patient.patientNo).padStart(6, "0")} · `
                  : ""}
                {bill.patient.name}
              </div>
              <div>
                <span className="a4-k">Age / Gender</span>
                {bill.patient.ageSex || "-"}
              </div>
            </>
          ) : (
            <div>
              <span className="a4-k">Name</span>
              {bill.patientName || "-"}
            </div>
          )}
          <div>
            <span className="a4-k">Payment</span>
            {METHOD_LABEL[bill.paymentMethod] ?? bill.paymentMethod}
          </div>
        </div>
        <div>
          <div>
            <span className="a4-k">Bill no.</span>
            <b>{bill.invoiceLabel}</b>
          </div>
          <div>
            <span className="a4-k">Date / Time</span>
            {bill.dateTime}
          </div>
          {/* the doctor who referred the patient; nobody chosen is Self (0037) */}
          <div>
            <span className="a4-k">Ref. By</span>
            {bill.referredBy || "Self"}
          </div>
        </div>
      </div>

      {/* ---- services above medicines (Design.md §6) ---- */}
      {hasServices && (
        <table className="a4-table">
          <thead>
            <tr>
              <th className="a4-num">#</th>
              <th>Service</th>
              <th className="a4-r">Qty</th>
              <th className="a4-r">Rate</th>
              <th className="a4-r">Amount</th>
            </tr>
          </thead>
          <tbody>
            {bill.serviceLines!.map((l, i) => (
              <tr key={`s-${i}`}>
                <td className="a4-num">{i + 1}</td>
                <td>
                  {l.name}
                  {l.followupNote && (
                    <div className="a4-sub">{l.followupNote}</div>
                  )}
                  {/* a package: what it holds, one per line (owner, 2083-08-08) */}
                  {l.includes && l.includes.length > 0 && (
                    <div className="a4-includes">
                      {l.includes.map((t, j) => (
                        <div key={j}>{t}</div>
                      ))}
                    </div>
                  )}
                </td>
                <td className="a4-r">{l.qty}</td>
                <td className="a4-r">{formatPaisa(l.ratePaisa)}</td>
                <td className="a4-r">{formatPaisa(l.amountPaisa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {hasMedicines && (
        <table className="a4-table">
          <thead>
            <tr>
              <th className="a4-num">#</th>
              <th>Medicine</th>
              <th>Batch no.</th>
              <th>Expiry</th>
              <th className="a4-r">Qty</th>
              <th className="a4-r">Rate</th>
              <th className="a4-r">Amount</th>
            </tr>
          </thead>
          <tbody>
            {bill.lines.map((l, i) => (
              <tr key={`m-${i}`}>
                <td className="a4-num">{(hasServices ? bill.serviceLines!.length : 0) + i + 1}</td>
                <td>
                  {l.name}
                  {l.controlled && <span className="a4-rx"> Rx</span>}
                  {l.genericName && <div className="a4-sub">{l.genericName}</div>}
                </td>
                {/* Mandatory on a medicine bill (D-141). One batch per line
                    in both cells, so a medicine taken from two batches prints
                    each batch number level with its own expiry. Expiry is the
                    English month and year, as on the pack (D-142). */}
                <td className="a4-batch">
                  {l.batches.map((b, j) => (
                    <div key={j}>{b.batchNo}</div>
                  ))}
                </td>
                <td className="a4-batch">
                  {l.batches.map((b, j) => (
                    <div key={j}>{b.expiry}</div>
                  ))}
                </td>
                <td className="a4-r">
                  {l.qty} {l.unitName}
                </td>
                <td className="a4-r">{formatPaisa(l.ratePaisa)}</td>
                <td className="a4-r">{formatPaisa(l.amountPaisa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* ---- totals ---- */}
      <div className="a4-totals">
        <table>
          <tbody>
            <tr>
              <td>Sub Total</td>
              <td className="a4-r">{formatPaisa(bill.subtotalPaisa)}</td>
            </tr>
            {/* always shown; "-" when the bill has no discount (owner, 2083-08-08) */}
            <tr>
              <td>Discount</td>
              <td className="a4-r">{bill.billDiscountPaisa > 0 ? `− ${formatPaisa(bill.billDiscountPaisa)}` : "-"}</td>
            </tr>
            {c.vatRegistered && bill.vatPaisa > 0 && (
              <tr>
                <td>VAT 13%</td>
                <td className="a4-r">{formatPaisa(bill.vatPaisa)}</td>
              </tr>
            )}
            <tr className="a4-grand">
              <td>Net Payable</td>
              <td className="a4-r">{formatPaisa(bill.totalPaisa)}</td>
            </tr>
            <tr>
              <td colSpan={2} className="a4-words">{amountInWords(bill.totalPaisa)}</td>
            </tr>
            {bill.advance && bill.advance.usedPaisa > 0 && (
              <>
                <tr>
                  <td>Advance paid{bill.advance.labels ? ` (${bill.advance.labels})` : ""}</td>
                  <td className="a4-r">− {formatPaisa(bill.advance.usedPaisa, false)}</td>
                </tr>
                {bill.advance.handBackPaisa > 0 && (
                  <tr>
                    <td>Advance handed back</td>
                    <td className="a4-r">{formatPaisa(bill.advance.handBackPaisa)}</td>
                  </tr>
                )}
                {bill.paymentMethod !== "credit" && (
                  <tr>
                    <td>Paid ({bill.paymentMethod === "qr" ? "QR" : "Cash"})</td>
                    <td className="a4-r">{formatPaisa(Math.max(0, bill.totalPaisa - bill.advance.usedPaisa))}</td>
                  </tr>
                )}
              </>
            )}
            {bill.paymentMethod === "cash" && bill.tenderedPaisa > 0 && (
              <>
                <tr>
                  <td>Tendered</td>
                  <td className="a4-r">{formatPaisa(bill.tenderedPaisa)}</td>
                </tr>
                <tr>
                  <td>Change</td>
                  <td className="a4-r">{formatPaisa(bill.changePaisa)}</td>
                </tr>
              </>
            )}
            {/* A bill on dues says what was paid and what is still owed, so
                the patient's copy is the record of their debt. As at the
                bill's own date: later payments are not printed back onto it. */}
            {bill.paymentMethod === "credit" && bill.duePaisa != null && !(bill.advance && bill.duePaisa === 0 && (bill.paidNowPaisa ?? 0) === 0) && (
              <>
                <tr>
                  <td>
                    Paid
                    {bill.paidNowMethod && (bill.paidNowPaisa ?? 0) > 0
                      ? ` (${bill.paidNowMethod === "qr" ? "QR" : "Cash"})`
                      : ""}
                  </td>
                  <td className="a4-r">{formatPaisa(bill.paidNowPaisa ?? 0)}</td>
                </tr>
                <tr className="a4-grand">
                  <td>Balance due</td>
                  <td className="a4-r">{formatPaisa(bill.duePaisa)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* No signature blocks: nobody signs a counter bill. Who issued it is
          printed instead (owner, 2083-08-08). */}
      {bill.userName && (
        <div className="a4-issuer">
          <span className="a4-k">Invoice Issued by</span>
          {bill.userName}
        </div>
      )}

      {/* Lab tests on the bill: where the patient opens the report (Lab.md).
          Only on a bill that carries one. */}
      {bill.labReport && (
        <div className="a4-labqr">
          {bill.labReport.qrDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bill.labReport.qrDataUrl} alt="" />
          )}
          <div>
            <div className="a4-labqr-title">Your lab report</div>
            <div>Scan this code, or open the address below, once your report is ready and the bill is paid.</div>
            <div className="a4-labqr-url">{bill.labReport.url}</div>
          </div>
        </div>
      )}

      {c.invoiceFooter && <div className="a4-thanks">{c.invoiceFooter}</div>}
    </div>
  );
}

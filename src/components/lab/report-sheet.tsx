import { Fragment } from "react";
import { flagSymbol, tidyNumberText } from "@/lib/lab-flags";
import { shownCalculated } from "@/lib/lab-formula";
import { printsBold } from "@/lib/lab-bold";
import { LastPagePlacer } from "@/components/lab/report-last-page";
import type { OrderResult, ResultValueView } from "@/lib/repos/lab-orders";

/**
 * report-sheet.tsx — the laboratory report on A4.
 *
 * Plain markup, no hooks, so the in-lab print page, the patient's page and the
 * paginated print view all render exactly the same content. Colours are fixed
 * (not theme tokens) because this is paper.
 */

export interface ReportViewData {
  company: { name: string; address: string; phone: string };
  headerImage: string;
  footerImage: string;
  margins: { topMm: number; bottomMm: number; xMm: number };
  /** Settings → Lab report (0034): at the foot of every page, and once at the end */
  pageNote: string;
  endNote: string;
  /** Settings → Lab report (0038): under the signatures, on the last page only */
  lastPageNote?: string;
  /** Settings → Lab report (0040): the signatures on the last page only, not on every page */
  signaturesLastPageOnly?: boolean;
  patient: { name: string; patientNo: string; age: string; gender: string; phone: string; address: string };
  /** dates as printed, "08-08-2083 / 4:00 PM"; empty prints "-" */
  order: { orderNo: string; invoiceLabel: string; referredBy: string; collectedOn: string; receivedOn: string; releasedOn: string };
  sections: { departmentName: string; showUnit: boolean; showRange: boolean; results: OrderResult[] }[];
  signatories: { id: string; name: string; description: string; image: string }[];
  qrDataUrl: string;
  publicUrl: string;
  barcodeDataUrl: string;
  /** shown on the patient's page when some tests are still in the lab */
  pendingNote?: string;
}

// black throughout (owner, 2083-08-09: the grey looked faint on paper)
const INK = "#000000";
const MUTED = "#000000";

export function ReportHeader({ d, show = true }: { d: ReportViewData; show?: boolean }) {
  if (!show) return null;
  if (d.headerImage) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={d.headerImage} alt="" style={{ display: "block", width: "100%" }} />;
  }
  return (
    <div style={{ textAlign: "center", padding: "6mm 0 2mm", borderBottom: `1px solid ${INK}` }}>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{d.company.name}</div>
      <div style={{ fontSize: 12, color: MUTED }}>{[d.company.address, d.company.phone && `Ph: ${d.company.phone}`].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

export function ReportFooter({ d, show = true }: { d: ReportViewData; show?: boolean }) {
  if (!show || !d.footerImage) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={d.footerImage} alt="" style={{ display: "block", width: "100%" }} />;
}

/** The lab's note at the foot of every page (Settings → Lab report). */
export function ReportPageNote({ d }: { d: ReportViewData }) {
  if (!d.pageNote) return null;
  return (
    <div style={{ padding: `1mm ${d.margins.xMm + 4}mm 0`, textAlign: "center", fontSize: 10.5, color: INK, whiteSpace: "pre-line" }}>
      {d.pageNote}
    </div>
  );
}

/** The lab's note under the signatures on the last page only (0038). */
export function ReportLastPageNote({ d }: { d: ReportViewData }) {
  if (!d.lastPageNote) return null;
  return (
    <div
      // "extra": in the last page's foot but not in every page's (report-last-page.tsx)
      className="report-last-note report-last-extra"
      style={{ padding: `1mm ${d.margins.xMm + 4}mm 0`, fontSize: 10.5, color: INK, whiteSpace: "pre-line" }}
    >
      {d.lastPageNote}
    </div>
  );
}

/** The signature row: at the foot of every page, or of the last page only (0040). */
export function ReportSignatures({ d, className }: { d: ReportViewData; className?: string }) {
  if (d.signatories.length === 0) return null;
  return (
    <div
      className={className}
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: d.signatories.length <= 2 ? "space-between" : "space-around",
        gap: 24,
        padding: `4mm ${d.margins.xMm + 4}mm 1mm`,
        breakInside: "avoid",
      }}
    >
      {d.signatories.map((s) => (
        <div key={s.id} style={{ textAlign: "center", fontSize: 12 }}>
          {s.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.image} alt="" style={{ height: 66, margin: "0 auto 2px", objectFit: "contain" }} />
          ) : (
            <div style={{ height: 66 }} />
          )}
          <div style={{ borderTop: `1px solid ${INK}`, padding: "2px 18px 0" }}>
            <div style={{ fontWeight: 600 }}>{s.name}</div>
            {s.description && <div style={{ fontSize: 11, color: MUTED, whiteSpace: "pre-line" }}>{s.description}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span style={{ color: MUTED }}>{label}: </span>
      <span style={{ fontWeight: 600 }}>{value || "-"}</span>
    </div>
  );
}

/**
 * The columns of a results box, as grid tracks. Method is a column of its own
 * (owner, 2083-08-09), shown when any test of the department has one.
 */
/**
 * The grid tracks of a department's rows. Every row is its own grid, so the
 * Method track gets one floor for the whole department, wide enough for its
 * longest method on one line (11 px is about 0.5 em of the 12.5 px box text
 * per letter, kept generous). Without it a row with a long method widened
 * only its own last column and pushed its Result, Unit and Range out of line
 * with the heading. `methodChars` is null when there is no Method column.
 */
function columns(showUnit: boolean, showRange: boolean, methodChars: number | null): string {
  const tracks = ["34fr", "17fr"];
  if (showUnit) tracks.push("13fr");
  if (showRange) tracks.push("21fr");
  if (methodChars != null) tracks.push(`minmax(calc(${methodChars * 0.5}em + 8px), 17fr)`);
  return tracks.join(" ");
}

/*
 * The results are blocks, not tables (2083-08-09): they split cleanly between
 * rows when a box runs onto the next page, and a box split over two pages is
 * drawn as two boxes. The browser lays the pages out now (report-print-view).
 */
function ValueRow({
  v,
  r,
  label,
  indent,
  showUnit,
  showRange,
  method,
  cols,
}: {
  v: ResultValueView;
  /** the test it belongs to: a worked-out value prints without trailing zeros */
  r: OrderResult;
  label: string;
  indent: number;
  showUnit: boolean;
  showRange: boolean;
  /** null when the department has no Method column */
  method: string | null;
  /** the department's tracks, the same for every row (columns()) */
  cols: string;
}) {
  const flagged = v.flag !== "normal";
  // an answer the lab ticked to print bold: "Seen", "++" (0042)
  const bold = flagged || printsBold(v.valueText, r.fields, v.parameterId);
  return (
    <div style={{ display: "grid", gridTemplateColumns: cols, breakInside: "avoid" }}>
      <div style={{ padding: `1px 6px 1px calc(${indent * 4}mm + 6px)` }}>{label}</div>
      {/* weight, not colour, marks a low or high value: the report is often printed in black and white */}
      <div style={{ padding: "1px 0", fontWeight: bold ? 800 : 400 }}>
        {shownCalculated(tidyNumberText(v.valueText), r.fields, v.parameterId) || "-"}
        {flagged && <span style={{ marginLeft: 4, fontWeight: 800 }}>{flagSymbol(v.flag)}</span>}
      </div>
      {showUnit && <div style={{ padding: "1px 6px 1px 0", color: MUTED, overflowWrap: "anywhere" }}>{v.unit}</div>}
      {showRange && <div style={{ padding: "1px 6px 1px 0", color: MUTED, whiteSpace: "pre-line" }}>{v.refText}</div>}
      {/* one line, 1.5 px smaller than the box (owner, 2083-08-17): the column widens to fit it */}
      {method != null && <div style={{ padding: "1px 6px 1px 0", color: MUTED, fontSize: 11, whiteSpace: "nowrap" }}>{method}</div>}
    </div>
  );
}

/** Everything between the letterhead header and footer. */
export function ReportBody({ d }: { d: ReportViewData }) {
  const all = d.sections.flatMap((s) => s.results);
  const notes = all.filter((r) => r.interpretation.trim());
  // A test's note (Lab → Tests, "Note on the report") prints right after the
  // box its test is in has closed: a profile's notes after the profile's
  // table, billed in a package or not (owner, 2083-08-17; until then a
  // package's notes all went to the end of the report). A test billed on its
  // own keeps its note right under it, inside its box.
  return (
    // tighter lines than the app's 1.5, so more tests fit on a page at the same font size
    <div style={{ color: INK, fontSize: 13, lineHeight: 1.3 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 6 }}>
        <div style={{ width: "45mm" }} />
        <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", border: `1px solid ${INK}`, padding: "2px 14px" }}>
          Laboratory report
        </div>
        <div style={{ width: "45mm" }}>
          {d.barcodeDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.barcodeDataUrl} alt={d.patient.patientNo} style={{ display: "block", marginLeft: "auto", height: "12mm", maxWidth: "100%" }} />
          )}
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 8,
          marginTop: 8,
          padding: "6px 0",
          borderTop: `1px solid ${INK}33`,
          borderBottom: `1px solid ${INK}33`,
          fontSize: 13,
        }}
      >
        {/* owner, 2083-08-08/09: five lines a side; Age / Gender on one line, as on the bill */}
        <div>
          <Line label="Name" value={d.patient.name} />
          <Line label="Age / Gender" value={[d.patient.age, d.patient.gender].filter(Boolean).join(" / ")} />
          {/* the doctor picked on the bill; nobody chosen is Self (0037) */}
          <Line label="Referred by" value={d.order.referredBy || "Self"} />
          <Line label="Cust. No." value={d.patient.patientNo} />
          <Line label="Address" value={d.patient.address} />
        </div>
        {/* the right half, its lines starting together at the middle of the page (owner, 2083-08-21) */}
        <div>
          <Line label="Lab ID No." value={d.order.orderNo} />
          <Line label="Invoice No." value={d.order.invoiceLabel} />
          <Line label="Sample Collected On" value={d.order.collectedOn} />
          <Line label="Results Entered On" value={d.order.receivedOn} />
          <Line label="Report Released On" value={d.order.releasedOn} />
        </div>
      </div>

      {d.sections.map((s) => {
        const showMethod = s.results.some((r) => r.method.trim() !== "");
        const cols = columns(s.showUnit, s.showRange, showMethod ? Math.max(...s.results.map((r) => r.method.trim().length)) : null);
        const methodOf = (r: OrderResult) => (showMethod ? r.method.trim() : null);
        // One bordered box per profile, its name as the heading (owner,
        // 2083-08-08). The department's tests billed on their own share one
        // box, where the first of them stands.
        const boxes: { key: string; name: string; items: OrderResult[] }[] = [];
        for (const r of s.results) {
          const key = r.groupName ? `group:${r.groupName}` : "solo";
          let b = boxes.find((x) => x.key === key);
          if (!b) boxes.push((b = { key, name: r.groupName, items: [] }));
          b.items.push(r);
        }
        const line = { padding: "0 6px", fontSize: 10.5, fontStyle: "italic" as const, color: MUTED };
        return (
          <div key={s.departmentName} style={{ marginTop: 8 }}>
            <div style={{ background: "#eef2ee", padding: "2px 6px", fontWeight: 800, fontSize: 13.5, textTransform: "uppercase", letterSpacing: 0.5, textAlign: "center", breakAfter: "avoid" }}>
              {s.departmentName}
            </div>
            {boxes.map((b) => {
              const inGroup = Boolean(b.name);
              // a note keeps the lines it was typed in (a guideline table, a list)
              const noteUnder = (r: OrderResult) => (
                <div key={`note-${r.id}`} style={{ ...line, padding: "3px 6px 1px 6px", whiteSpace: "pre-line", breakInside: "avoid" }}>
                  {r.description}
                </div>
              );
              // the notes that print once this box has closed: the profile's own
              // (0041) first, then its tests'
              const afterBox = b.items.filter((r) => r.description.trim() && (inGroup || r.packageName));
              const profileNote = inGroup ? (b.items.find((r) => r.groupNote?.trim())?.groupNote ?? "").trim() : "";
              return (
                <Fragment key={b.key}>
                <div
                  data-box={b.name || "tests"}
                  // a box that does not fit on what is left of the page starts on the
                  // next one (owner, 2083-08-09); only one longer than a whole page
                  // is split, and then each part is drawn as a closed box
                  style={{ fontSize: 12.5, marginTop: 4, border: `1px solid ${INK}`, paddingBottom: 3, breakInside: "avoid", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}
                >
                  {b.name && (
                    <div style={{ padding: "3px 6px", fontWeight: 700, fontSize: 13.5, borderBottom: `1px solid ${INK}40`, breakAfter: "avoid" }}>
                      {b.name}
                    </div>
                  )}
                  <div
                    style={{ display: "grid", gridTemplateColumns: cols, color: MUTED, fontWeight: 600, borderBottom: `1px solid ${INK}40`, breakAfter: "avoid" }}
                  >
                    <div style={{ padding: "2px 6px" }}>Investigation</div>
                    <div style={{ padding: "2px 0" }}>Result</div>
                    {s.showUnit && <div style={{ padding: "2px 0" }}>Unit</div>}
                    {s.showRange && <div style={{ padding: "2px 6px 2px 0" }}>Reference range</div>}
                    {showMethod && <div style={{ padding: "2px 6px 2px 0" }}>Method</div>}
                  </div>
                  {b.items.map((r) => {
                    const only = r.values.length === 1 ? r.values[0]! : null;
                    const oneLine = only != null && (only.parameterId == null || only.label.trim().toLowerCase() === r.testName.trim().toLowerCase());
                    return (
                      <Fragment key={r.id}>
                        {oneLine ? (
                          <ValueRow v={only!} r={r} label={r.testName} indent={0} showUnit={s.showUnit} showRange={s.showRange} method={methodOf(r)} cols={cols} />
                        ) : (
                          <>
                            <div style={{ padding: "2px 6px 0", fontWeight: 600, textDecoration: "underline" }}>{r.testName}</div>
                            {r.values.map((v) => (
                              <ValueRow key={v.id} v={v} r={r} label={v.label} indent={1} showUnit={s.showUnit} showRange={s.showRange} method={methodOf(r)} cols={cols} />
                            ))}
                          </>
                        )}
                        {/* a test on its own: its note right under it */}
                        {!inGroup && !r.packageName && r.description.trim() && noteUnder(r)}
                      </Fragment>
                    );
                  })}
                  {/* the lab's note on this box (Result entry keeps one per profile
                      or department), after its last test row (owner, 2083-08-09) */}
                  {b.items
                    .filter((r) => r.technicianRemarks.trim())
                    .map((r) => (
                      <div key={`remark-${r.id}`} style={{ padding: "3px 6px 1px", fontSize: 11.5, whiteSpace: "pre-line", breakInside: "avoid" }}>
                        <span style={{ fontWeight: 700 }}>Note: </span>
                        {r.technicianRemarks.trim()}
                      </div>
                    ))}
                </div>
                {(afterBox.length > 0 || profileNote) && (
                  // under the closed box, each named, kept with the box where it fits
                  <div data-notes-after={b.name || "tests"} style={{ breakBefore: "avoid", paddingTop: 2 }}>
                    {profileNote && (
                      <div data-profile-note style={{ ...line, padding: "1px 6px", whiteSpace: "pre-line", breakInside: "avoid" }}>
                        <span style={{ fontStyle: "normal", fontWeight: 600, color: INK }}>{b.name}: </span>
                        {profileNote}
                      </div>
                    )}
                    {afterBox.map((r) => (
                      <div key={`note-${r.id}`} style={{ ...line, padding: "1px 6px", whiteSpace: "pre-line", breakInside: "avoid" }}>
                        <span style={{ fontStyle: "normal", fontWeight: 600, color: INK }}>{r.testName}: </span>
                        {r.description}
                      </div>
                    ))}
                  </div>
                )}
                </Fragment>
              );
            })}
          </div>
        );
      })}

      {notes.length > 0 && (
        <div style={{ marginTop: 12, border: "1px solid #d9dfda", background: "#f7f9f7", padding: 6, fontSize: 12, breakInside: "avoid" }}>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>Comments</div>
          {notes.map((r) => (
            <div key={r.id}>
              <span style={{ fontWeight: 600 }}>{r.testName}: </span>
              {r.interpretation}
            </div>
          ))}
        </div>
      )}

      {d.pendingNote && (
        <div style={{ marginTop: 12, border: "1px solid #e8c77a", background: "#fdf6e3", padding: 6, fontSize: 11.5, breakInside: "avoid" }}>
          <span style={{ fontWeight: 700 }}>Part of the report · </span>
          {d.pendingNote}
        </div>
      )}

      {d.endNote && (
        <div style={{ marginTop: 12, fontSize: 11.5, whiteSpace: "pre-line", breakInside: "avoid" }}>{d.endNote}</div>
      )}

      <p style={{ marginTop: 10, textAlign: "center", fontSize: 10, fontStyle: "italic", color: MUTED }}>
        ** End of report ** · L low · H high · LL / HH critical
      </p>

      {d.qrDataUrl && (
        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8, fontSize: 11, breakInside: "avoid" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={d.qrDataUrl} alt="" style={{ width: 60, height: 60 }} />
          <div>
            <div style={{ fontWeight: 600 }}>Scan to open this report</div>
            <div style={{ wordBreak: "break-all", color: MUTED }}>{d.publicUrl}</div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The whole sheet as one table, so the browser repeats the header (thead) and
 * the signatures + footer (tfoot) on every printed page. With a band switched
 * off, the configured margin is kept blank instead, for pre-printed pads.
 */
export function ReportSheet({ d, showHeader = true, showFooter = true }: { d: ReportViewData; showHeader?: boolean; showFooter?: boolean }) {
  // Signatures on the last page only (0040): every page's foot goes without
  // them, and the last page's foot, placed like the last-page note's, has them.
  const sigLastOnly = Boolean(d.signaturesLastPageOnly) && d.signatories.length > 0;
  const foot = (
    <>
      {!sigLastOnly && <ReportSignatures d={d} />}
      <ReportPageNote d={d} />
      <div style={{ minHeight: `${d.margins.bottomMm}mm` }}>
        <ReportFooter d={d} show={showFooter} />
      </div>
    </>
  );
  const lastFoot = Boolean(d.lastPageNote) || sigLastOnly;
  return (
    <div className={lastFoot ? "lab-a4 has-last-foot" : "lab-a4"} style={{ background: "#fff", color: INK, width: "210mm", margin: "0 auto" }}>
      {/*
        The footer sits at the foot of every printed page, the last one too
        (owner, 2083-08-09). Printed, a fixed copy is drawn at the bottom of
        each page; the table's own footer stays as an invisible spacer of the
        same height, so results never run under it. On screen only the
        table's footer shows, right after the results.
      */}
      <style>{`
        .lab-a4 .report-foot-fixed { display: none; }
        @media print {
          .lab-a4 .report-foot-fixed { display: block; position: fixed; left: 0; right: 0; bottom: 0; background: #fff; }
          .lab-a4 .report-foot-flow, .lab-a4 .report-foot-flow * { visibility: hidden !important; }
        }
        /* With a last-page note (0038) or the signatures on the last page only
           (0040): on screen the last page's foot replaces the ordinary one;
           printed, it is pushed to the bottom of the last page
           (report-last-page.tsx) and painted over the ordinary foot. */
        .lab-a4 .report-last-wrap { position: relative; z-index: 1; background: #fff; }
        @media screen { .lab-a4.has-last-foot .report-foot-flow { display: none; } }
        @media print {
          .lab-a4 .report-last-wrap { margin-top: calc(-1 * var(--report-foot-mm, 0mm)); break-inside: avoid; }
          .lab-a4 .report-last-spacer { height: var(--report-last-spacer, 0mm); }
          .lab-a4.report-last-own-page .report-last-wrap { margin-top: 0; break-before: page; }
        }
      `}</style>
      <div className="report-foot-fixed" aria-hidden="true">
        {foot}
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead style={{ display: "table-header-group" }}>
          <tr>
            <td style={{ padding: 0 }}>
              <div style={{ minHeight: `${d.margins.topMm}mm` }}>
                <ReportHeader d={d} show={showHeader} />
              </div>
            </td>
          </tr>
        </thead>
        <tfoot style={{ display: "table-footer-group" }}>
          <tr>
            <td style={{ padding: 0 }}>
              <div className="report-foot-flow">{foot}</div>
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td className="report-body-cell" style={{ padding: `3mm ${d.margins.xMm}mm` }}>
              <ReportBody d={d} />
            </td>
          </tr>
        </tbody>
      </table>
      {lastFoot && (
        <div className="report-last-wrap">
          <div className="report-last-spacer" />
          <div className="report-last-foot">
            <ReportSignatures d={d} className={sigLastOnly ? "report-last-extra" : undefined} />
            <ReportPageNote d={d} />
            <ReportLastPageNote d={d} />
            <div style={{ minHeight: `${d.margins.bottomMm}mm` }}>
              <ReportFooter d={d} show={showFooter} />
            </div>
          </div>
          <LastPagePlacer />
        </div>
      )}
    </div>
  );
}

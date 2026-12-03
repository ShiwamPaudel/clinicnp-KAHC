/**
 * The printed report's pages (owner, 2083-08-17): each A4 page drawn whole by
 * report-pages.tsx, "Page X of Y" right under the signatures, nothing in the
 * page margin, so the print dialog's margin choice changes nothing. The real
 * print (page count, positions on paper) was checked in Chromium to PDF.
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportPrintView } from "@/components/lab/report-print-view";
import { ReportPage, ReportPageFoot, ReportPages, totalPages, type ReportLayout } from "@/components/lab/report-pages";
import type { ReportViewData } from "@/components/lab/report-sheet";
import { PAGE_HEIGHT_MM, PAGE_WIDTH_MM } from "@/lib/report-page";

const d = (o: Partial<ReportViewData> = {}): ReportViewData => ({
  company: { name: "Sample Health Clinic", address: "", phone: "" },
  headerImage: "", footerImage: "", margins: { topMm: 10, bottomMm: 10, xMm: 10 },
  pageNote: "Every page note.", endNote: "", lastPageNote: "",
  patient: { name: "Ram Thapa", patientNo: "P-000001", age: "52 Y", gender: "Male", phone: "", address: "" },
  order: { orderNo: "LAB-000001", invoiceLabel: "000001", referredBy: "", collectedOn: "", receivedOn: "", releasedOn: "" },
  sections: [],
  signatories: [{ id: "s1", name: "Sample Signer", description: "Lab in-charge", image: "" }],
  qrDataUrl: "", publicUrl: "", barcodeDataUrl: "",
  ...o,
});
const at = (html: string, text: string) => {
  const i = html.indexOf(text);
  if (i < 0) throw new Error(`not on the page: ${text}`);
  return i;
};
const count = (html: string, text: string) => html.split(text).length - 1;

describe("the page", () => {
  it("has no margin of its own, so Margins: None or Default print the same", () => {
    const html = renderToStaticMarkup(<ReportPrintView d={d()} />);
    expect(html).toContain("@page { size: A4; margin: 0; }");
    expect(html).not.toContain("@bottom-center");
    // the measuring copy never prints
    expect(renderToStaticMarkup(<ReportPages d={d()} />)).toContain(".report-probe { display: none !important; }");
    expect([PAGE_WIDTH_MM, PAGE_HEIGHT_MM]).toEqual([210, 297]);
  });

  it("counts a page of its own for a last foot that did not fit", () => {
    const base: ReportLayout = { bodyPages: 3, bodyMm: 200, lastBodyMm: 180, ownLastPage: false };
    expect(totalPages(base)).toBe(3);
    expect(totalPages({ ...base, ownLastPage: true })).toBe(4);
  });
});

describe("a page's foot", () => {
  it("prints the signatures, then Page X of Y right under them, then the page note", () => {
    const html = renderToStaticMarkup(<ReportPageFoot d={d()} page={2} total={5} last={false} showFooter />);
    expect(at(html, "Page 2 of 5")).toBeGreaterThan(at(html, "Lab in-charge"));
    expect(at(html, "Every page note.")).toBeGreaterThan(at(html, "Page 2 of 5"));
  });

  it("with signatures on the last page only, leaves them off the other pages", () => {
    const every = renderToStaticMarkup(<ReportPageFoot d={d({ signaturesLastPageOnly: true })} page={1} total={2} last={false} showFooter />);
    expect(every).not.toContain("Sample Signer");
    expect(every).toContain("Page 1 of 2");
    const last = renderToStaticMarkup(<ReportPageFoot d={d({ signaturesLastPageOnly: true })} page={2} total={2} last showFooter />);
    expect(count(last, "Sample Signer")).toBe(1);
  });

  it("puts the last-page note under the page note, on the last page only", () => {
    const note = { lastPageNote: "DISCLAIMER: sample." };
    expect(renderToStaticMarkup(<ReportPageFoot d={d(note)} page={1} total={2} last={false} showFooter />)).not.toContain("DISCLAIMER");
    const last = renderToStaticMarkup(<ReportPageFoot d={d(note)} page={2} total={2} last showFooter />);
    expect(at(last, "DISCLAIMER: sample.")).toBeGreaterThan(at(last, "Every page note."));
  });
});

describe("a page", () => {
  const layout: ReportLayout = { bodyPages: 2, bodyMm: 200, lastBodyMm: 170, ownLastPage: false };

  it("shows its own column of results and its own number, exactly A4", () => {
    const html = renderToStaticMarkup(<ReportPage d={d()} layout={layout} index={1} showHeader showFooter />);
    expect(html).toContain("width:210mm;height:297mm");
    expect(html).toContain("Page 2 of 2");
    // page 2 looks at column 2: the results shifted one page width to the left
    expect(html).toMatch(/left:-200mm/);
    // the last page's room is what its taller foot leaves
    expect(html).toContain("height:170mm");
    expect(count(html, "Sample Signer")).toBe(1);
  });

  it("breaks after every page but the last", () => {
    const first = renderToStaticMarkup(<ReportPage d={d()} layout={layout} index={0} showHeader showFooter />);
    const last = renderToStaticMarkup(<ReportPage d={d()} layout={layout} index={1} showHeader showFooter />);
    expect(first).toContain("break-after:page");
    expect(last).toContain("break-after:auto");
  });

  it("as a page of its own for the last foot, carries no results", () => {
    const own: ReportLayout = { ...layout, ownLastPage: true };
    const html = renderToStaticMarkup(<ReportPage d={d()} layout={own} index={2} showHeader showFooter />);
    expect(html).toContain("Page 3 of 3");
    expect(html).not.toContain("report-columns");
  });
});

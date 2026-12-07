/**
 * Answers that print bold on the report (0042, owner 2083-08-21): ticked per
 * test or value in Lab → Tests; and the report's header lines.
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { keptBold, printsBold } from "@/lib/lab-bold";
import { ReportBody, type ReportViewData } from "@/components/lab/report-sheet";
import type { FieldSpec, OrderResult, ResultValueView } from "@/lib/repos/lab-orders";

const list = ["Not Seen", "Few Seen", "+", "++", "+++", "Others"];
const field = (boldOptions: string[], o: Partial<FieldSpec> = {}): FieldSpec => ({
  parameterId: "p1", label: "Undigested Food Particles", unit: "", resultType: "select", options: list, refText: "",
  refLow: null, refHigh: null, criticalLow: null, criticalHigh: null, defaultRemarks: "", formula: "", decimals: null,
  defaultValue: "Not Seen", boldOptions, ...o,
});

describe("which answers print bold", () => {
  it("only the ticked ones, whole answers, however they are cased", () => {
    const f = [field(["Few Seen", "++"])];
    expect(printsBold("Few Seen", f, "p1")).toBe(true);
    expect(printsBold(" few seen ", f, "p1")).toBe(true);
    expect(printsBold("++", f, "p1")).toBe(true);
    for (const v of ["Not Seen", "+", "+++", "Seen", ""]) expect(printsBold(v, f, "p1")).toBe(false);
  });

  it("several at once", () => {
    const f = [field(["+", "++", "+++"])];
    for (const v of ["+", "++", "+++"]) expect(printsBold(v, f, "p1")).toBe(true);
    expect(printsBold("Few Seen", f, "p1")).toBe(false);
  });

  it("anything typed under Others, when Others is ticked", () => {
    const f = [field(["Others"], { options: ["Not Seen", "Others"] })];
    expect(printsBold("Seen", f, "p1")).toBe(true);
    expect(printsBold("Not Seen", f, "p1")).toBe(false);
    expect(printsBold("", f, "p1")).toBe(false);
    expect(printsBold("Seen", [field([], { options: ["Not Seen", "Others"] })], "p1")).toBe(false);
  });

  it("Positive / Negative too; never a number, words, or another value's box", () => {
    expect(printsBold("Positive", [field(["Positive"], { resultType: "pos_neg", options: ["Positive", "Negative"] })], "p1")).toBe(true);
    expect(printsBold("++", [field(["++"], { resultType: "numeric" })], "p1")).toBe(false);
    expect(printsBold("++", [field(["++"], { resultType: "text" })], "p1")).toBe(false);
    expect(printsBold("++", [field(["++"])], "p2")).toBe(false);
  });

  it("drops a ticked answer that is no longer in the list", () => {
    expect(keptBold("select", ["Nil", "+"], ["++", "+"])).toEqual(["+"]);
    expect(keptBold("numeric", ["Nil", "+"], ["+"])).toEqual([]);
  });
});

const value = (id: string, label: string, valueText: string): ResultValueView => ({
  id, parameterId: id, label, valueText, unit: "", refText: "", flag: "normal", remarks: "",
});
function view(): ReportViewData {
  const r: OrderResult = {
    id: "r1", orderTestId: "", testId: "", testName: "Microscopic Examination", shortCode: "", groupName: "Stool RE", packageName: "",
    departmentId: null, departmentName: "Lab", departmentOrder: 1, showUnit: true, showRange: true, method: "", description: "",
    status: "approved", sampleStatus: null, technicianRemarks: "", interpretation: "", correctionNote: "", enteredByName: "",
    submittedAt: null, approvedByName: "", approvedAt: null, hasAbnormal: false, hasCritical: false, version: 1,
    fields: [field(["Few Seen"]), field([], { parameterId: "p2", label: "RBC" })],
    values: [value("p1", "Undigested Food Particles", "Few Seen"), value("p2", "RBC", "Few Seen")],
  };
  return {
    company: { name: "Sample Health Clinic", address: "", phone: "" },
    headerImage: "", footerImage: "", margins: { topMm: 10, bottomMm: 10, xMm: 10 }, pageNote: "", endNote: "",
    patient: { name: "Ram Thapa", patientNo: "P-000001", age: "52 Y", gender: "Male", phone: "", address: "" },
    order: { orderNo: "LAB-000001", invoiceLabel: "000001", referredBy: "", collectedOn: "", receivedOn: "", releasedOn: "" },
    sections: [{ departmentName: "Parasitology", showUnit: true, showRange: true, results: [r] }],
    signatories: [], qrDataUrl: "", publicUrl: "", barcodeDataUrl: "",
  };
}

describe("on the report", () => {
  it("prints the ticked answer bold, and the same words on a box without the tick plain", () => {
    const html = renderToStaticMarkup(<ReportBody d={view()} />);
    expect(html.match(/font-weight:800[^>]*>Few Seen</g)).toHaveLength(1);
    expect(html.match(/font-weight:400[^>]*>Few Seen</g)).toHaveLength(1);
  });

  it("starts the right-hand header lines at the middle, none pushed to the right edge", () => {
    const html = renderToStaticMarkup(<ReportBody d={view()} />);
    expect(html).not.toContain("text-align:right");
    expect(html).toContain("Sample Collected On: ");
    expect(html).toContain("Report Released On: ");
  });
});

/**
 * The printed lab report (owner, 2083-08-06):
 * - a low or high value is bold, so it shows on a black-and-white print;
 * - a test's note prints after the last test of its group;
 * - for tests billed in a package, the notes print together at the end, just
 *   above the signatures.
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportBody, ReportSheet, type ReportViewData } from "@/components/lab/report-sheet";
import type { OrderResult, ResultValueView } from "@/lib/repos/lab-orders";
import type { ResultFlag } from "@/lib/lab-flags";

let n = 0;
function value(valueText: string, flag: ResultFlag = "normal"): ResultValueView {
  return { id: `v${++n}`, parameterId: null, label: "", valueText, unit: "", refText: "", flag, remarks: "" };
}
function result(testName: string, o: Partial<OrderResult> & { v?: ResultValueView } = {}): OrderResult {
  const { v, ...rest } = o;
  return {
    id: `r${++n}`, orderTestId: "", testId: "", testName, shortCode: "", groupName: "", packageName: "",
    departmentId: null, departmentName: "Lab", departmentOrder: 1, showUnit: true, showRange: true,
    method: "", description: "", status: "approved", sampleStatus: null, technicianRemarks: "",
    interpretation: "", correctionNote: "", enteredByName: "", submittedAt: null, approvedByName: "",
    approvedAt: null, hasAbnormal: false, hasCritical: false, version: 1, fields: [],
    values: [{ ...(v ?? value("1")), label: testName }],
    ...rest,
  };
}
function view(results: OrderResult[]): ReportViewData {
  return {
    company: { name: "Sample Health Clinic", address: "", phone: "" },
    headerImage: "", footerImage: "", margins: { topMm: 10, bottomMm: 10, xMm: 10 }, pageNote: "", endNote: "",
    patient: { name: "Ram Thapa", patientNo: "P-000001", age: "52 Y", gender: "Male", phone: "", address: "" },
    order: { orderNo: "LAB-000001", invoiceLabel: "000001", referredBy: "", collectedOn: "", receivedOn: "", releasedOn: "" },
    sections: [{ departmentName: "Immunology", showUnit: true, showRange: true, results }],
    signatories: [], qrDataUrl: "", publicUrl: "", barcodeDataUrl: "",
  };
}
const at = (html: string, text: string) => {
  const i = html.indexOf(text);
  if (i < 0) throw new Error(`not on the report: ${text}`);
  return i;
};

describe("a low or high value", () => {
  it("is bold, and a normal value is not", () => {
    const html = renderToStaticMarkup(
      <ReportBody d={view([result("TSH", { v: value("9.8", "high") }), result("FT3", { v: value("3.1") })])} />,
    );
    expect(html).toMatch(/font-weight:800[^>]*>9\.8<span[^>]*font-weight:800[^>]*>H<\/span>/);
    expect(html).toMatch(/font-weight:400[^>]*>3\.1</);
  });
});

describe("a test's note", () => {
  it("prints after the last test of its group, named, before the next group", () => {
    const html = renderToStaticMarkup(
      <ReportBody
        d={view([
          result("Free T3", { groupName: "TFT", description: "T3 note." }),
          result("Free T4", { groupName: "TFT", description: "T4 note." }),
          result("TSH", { groupName: "TFT" }),
          result("Vitamin D", { description: "Vitamin D note." }),
        ])}
      />,
    );
    const lastTft = at(html, ">TSH<");
    expect(at(html, "T3 note.")).toBeGreaterThan(lastTft);
    expect(at(html, "T4 note.")).toBeGreaterThan(at(html, "T3 note."));
    expect(at(html, "T4 note.")).toBeLessThan(at(html, ">Vitamin D<"));
    expect(html).toMatch(/>Free T3: <\/span>T3 note\./);
    // a test on its own: its note sits right under it, after its row
    expect(at(html, "Vitamin D note.")).toBeGreaterThan(at(html, ">Vitamin D<"));
    expect(html).not.toContain(">Notes<");
  });

  it("for a profile billed in a package, prints after the profile's table, not at the end (owner, 2083-08-17)", () => {
    const html = renderToStaticMarkup(
      <ReportBody
        d={view([
          result("Free T3", { groupName: "TFT", packageName: "Whole Body Check-up" }),
          result("Free T4", { groupName: "TFT", packageName: "Whole Body Check-up" }),
          result("TSH", { groupName: "TFT", packageName: "Whole Body Check-up", description: "TSH note." }),
          result("Lipid A", { groupName: "Lipid", packageName: "Whole Body Check-up" }),
          result("HbA1c", { packageName: "Whole Body Check-up", description: "HbA1c note." }),
          result("Vitamin D", { description: "Vitamin D note." }),
        ])}
      />,
    );
    // the TFT box closes, then its notes, then the next box
    const tftBox = at(html, 'data-box="TFT"');
    const tftNotes = at(html, 'data-notes-after="TFT"');
    expect(tftNotes).toBeGreaterThan(at(html, ">TSH<"));
    expect(at(html, "TSH note.")).toBeGreaterThan(tftNotes);
    expect(at(html, "TSH note.")).toBeLessThan(at(html, 'data-box="Lipid"'));
    // outside the box: the box's own markup has ended before the notes start
    expect(html.slice(tftBox, tftNotes)).not.toContain("TSH note.");
    expect(html).toMatch(/>TSH: <\/span>TSH note\./);
    // a test billed in a package on its own: after its box, named
    const soloNotes = at(html, 'data-notes-after="tests"');
    expect(soloNotes).toBeGreaterThan(at(html, ">Vitamin D<"));
    expect(at(html, "HbA1c note.")).toBeGreaterThan(soloNotes);
    expect(html).toMatch(/>HbA1c: <\/span>HbA1c note\./);
    // a test billed on its own keeps its note right under it, inside its box
    expect(at(html, "Vitamin D note.")).toBeLessThan(soloNotes);
    // nothing gathered at the end any more, and each note printed once
    expect(html).not.toContain(">Notes<");
    expect(at(html, "End of report")).toBeGreaterThan(at(html, "HbA1c note."));
    expect(html.match(/TSH note\./g)).toHaveLength(1);
  });

  it("for a profile billed on its own, also prints after its closed box", () => {
    const html = renderToStaticMarkup(
      <ReportBody d={view([result("FT3", { groupName: "TFT" }), result("TSH", { groupName: "TFT", description: "TSH note." })])} />,
    );
    expect(at(html, "TSH note.")).toBeGreaterThan(at(html, 'data-notes-after="TFT"'));
    expect(html.slice(at(html, 'data-box="TFT"'), at(html, 'data-notes-after="TFT"'))).not.toContain("TSH note.");
  });

  it("keeps the lines it was typed in, under its test, after its group and in a package", () => {
    const lines = "As per ADA Guidelines\nBelow 5.7% :Normal\n>=6.5% : Diabetic";
    // the element holding the note text keeps its line breaks when printed
    const kept = (html: string) => {
      const start = html.indexOf(lines.replaceAll(">", "&gt;"));
      expect(start).toBeGreaterThan(-1);
      const open = html.lastIndexOf("<div", start);
      expect(html.slice(open, html.indexOf(">", open))).toContain("white-space:pre-line");
    };
    kept(renderToStaticMarkup(<ReportBody d={view([result("HbA1c", { description: lines })])} />));
    kept(renderToStaticMarkup(<ReportBody d={view([result("Total Iron", { groupName: "Iron Profile", description: lines })])} />));
    kept(renderToStaticMarkup(<ReportBody d={view([result("Triglyceride", { groupName: "Lipid", packageName: "Whole Body Checkup", description: lines })])} />));
  });
});

describe("the lab's note on a box (owner, 2083-08-09)", () => {
  it("prints once, after the box's last test row, before the next box", () => {
    const html = renderToStaticMarkup(
      <ReportBody
        d={view([
          result("Triglyceride", { groupName: "Lipid Profile" }),
          // Result entry keeps the box's note on one of its tests
          result("HDL", { groupName: "Lipid Profile", technicianRemarks: "Sample slightly lipaemic." }),
          result("LDL", { groupName: "Lipid Profile" }),
          result("Calcium", { technicianRemarks: "Repeated twice." }),
        ])}
      />,
    );
    expect(at(html, "Sample slightly lipaemic.")).toBeGreaterThan(at(html, ">LDL<"));
    expect(at(html, "Sample slightly lipaemic.")).toBeLessThan(at(html, ">Calcium<"));
    expect(at(html, "Repeated twice.")).toBeGreaterThan(at(html, ">Calcium<"));
    expect(html.match(/Sample slightly lipaemic\./g)).toHaveLength(1);
    expect(html).toMatch(/>Note: <\/span>Sample slightly lipaemic\./);
  });
});

describe("the method (owner, 2083-08-09)", () => {
  it("is a column of its own on the test's row, not a line under it", () => {
    const html = renderToStaticMarkup(
      <ReportBody d={view([result("TLC", { groupName: "CBC", method: "Cell Counter" }), result("Hb", { groupName: "CBC", method: "Cell Counter" })])} />,
    );
    expect(html).toContain(">Method<");
    expect(html).not.toContain("Method: ");
    // the method sits after the TLC value and before the next test's name
    expect(at(html, ">Cell Counter<")).toBeGreaterThan(at(html, ">TLC<"));
    expect(at(html, ">Cell Counter<")).toBeLessThan(at(html, ">Hb<"));
  });

  it("leaves the column out when no test of the department has a method", () => {
    const html = renderToStaticMarkup(<ReportBody d={view([result("Volume"), result("Colour")])} />);
    expect(html).not.toContain(">Method<");
  });

  it("keeps a box on one page when it fits, so no test is cut from its profile", () => {
    const html = renderToStaticMarkup(<ReportBody d={view([result("TLC", { groupName: "CBC", method: "Cell Counter" })])} />);
    expect(html).toMatch(/data-box="CBC" style="[^"]*break-inside:avoid/);
  });
});

describe("the note on the last page, under the signatures (0038)", () => {
  const signed = (o: Partial<ReportViewData>): ReportViewData => ({
    ...view([result("TSH")]),
    pageNote: "Every page note.",
    signatories: [{ id: "s1", name: "Sample Signer", description: "Lab in-charge", image: "" }],
    ...o,
  });

  it("follows the signatures and the every-page note in the last page's foot, once", () => {
    const html = renderToStaticMarkup(<ReportSheet d={signed({ lastPageNote: "DISCLAIMER: sample text." })} />);
    expect(html.split("DISCLAIMER: sample text.").length - 1).toBe(1);
    const foot = at(html, 'class="report-last-foot"');
    expect(at(html, "DISCLAIMER: sample text.")).toBeGreaterThan(foot);
    // inside that foot: signatures, then the every-page note, then the disclaimer
    const sigInFoot = html.indexOf("Sample Signer", foot);
    const noteInFoot = html.indexOf("Every page note.", foot);
    expect(sigInFoot).toBeGreaterThan(foot);
    expect(noteInFoot).toBeGreaterThan(sigInFoot);
    expect(at(html, "DISCLAIMER: sample text.")).toBeGreaterThan(noteInFoot);
    // the repeated foot on every page does not carry it
    expect(html.indexOf("DISCLAIMER", at(html, "report-foot-fixed"))).toBeGreaterThan(foot);
  });

  it("leaves the report exactly as it was when empty", () => {
    const html = renderToStaticMarkup(<ReportSheet d={signed({ lastPageNote: "" })} />);
    expect(html).not.toContain("report-last-foot");
    expect(html).toContain('class="lab-a4" style=');
  });
});

describe("where the signatures print (0040)", () => {
  const signed = (o: Partial<ReportViewData>): ReportViewData => ({
    ...view([result("TSH")]),
    pageNote: "Every page note.",
    signatories: [{ id: "s1", name: "Sample Signer", description: "Lab in-charge", image: "" }],
    ...o,
  });
  const count = (html: string, text: string) => html.split(text).length - 1;

  it("on every page by default: in the repeated foot, with no last-page foot", () => {
    const html = renderToStaticMarkup(<ReportSheet d={signed({})} />);
    expect(html).not.toContain("report-last-foot");
    // the fixed copy for print and the table's own foot
    expect(count(html, "Sample Signer")).toBe(2);
    expect(html.indexOf("Sample Signer", at(html, "report-foot-fixed"))).toBeGreaterThan(-1);
  });

  it("on the last page only: out of the repeated foot, once in the last page's foot", () => {
    const html = renderToStaticMarkup(<ReportSheet d={signed({ signaturesLastPageOnly: true })} />);
    expect(count(html, "Sample Signer")).toBe(1);
    const foot = at(html, 'class="report-last-foot"');
    expect(at(html, "Sample Signer")).toBeGreaterThan(foot);
    expect(html).toMatch(/class="report-last-extra"[^>]*>[\s\S]*Sample Signer/);
    // every page still carries its note
    expect(count(html, "Every page note.")).toBe(3);
    expect(html).toContain("lab-a4 has-last-foot");
  });

  it("on the last page only, with a last-page note: signatures, every-page note, then the note", () => {
    const html = renderToStaticMarkup(
      <ReportSheet d={signed({ signaturesLastPageOnly: true, lastPageNote: "DISCLAIMER: sample text." })} />,
    );
    const foot = at(html, 'class="report-last-foot"');
    const sig = html.indexOf("Sample Signer", foot);
    const note = html.indexOf("Every page note.", foot);
    expect(sig).toBeGreaterThan(foot);
    expect(note).toBeGreaterThan(sig);
    expect(at(html, "DISCLAIMER: sample text.")).toBeGreaterThan(note);
    expect(count(html, "Sample Signer")).toBe(1);
  });

  it("with nobody signing, changes nothing", () => {
    const html = renderToStaticMarkup(<ReportSheet d={signed({ signaturesLastPageOnly: true, signatories: [] })} />);
    expect(html).not.toContain("report-last-foot");
  });
});

describe("the report's wording and layout (owner, 2083-08-17)", () => {
  it("centres the department name, says Cust. No., and keeps the method on one smaller line", () => {
    const html = renderToStaticMarkup(
      <ReportBody d={view([result("TSH", { method: "Chemiluminescence immunoassay" })])} />,
    );
    expect(html).toMatch(/text-align:center[^>]*>Immunology</);
    expect(html).toContain("Cust. No.");
    expect(html).not.toContain("Patient No.");
    expect(html).toMatch(/font-size:11px;white-space:nowrap[^>]*>Chemiluminescence immunoassay</);
  });

  it("gives every row of a department the heading's columns, so a long method does not push a row out of line", () => {
    const html = renderToStaticMarkup(
      <ReportBody
        d={view([
          result("TSH", { method: "Chemiluminescence immunoassay" }),
          result("T3", { method: "ELISA" }),
          result("T4", { method: "" }),
        ])}
      />,
    );
    const tracks = [...html.matchAll(/grid-template-columns:([^;"]+)/g)].map((m) => m[1] ?? "").filter((t) => t.includes("34fr"));
    // the heading and three rows
    expect(tracks).toHaveLength(4);
    expect(new Set(tracks).size).toBe(1);
    // floored for the longest method, 29 letters
    expect(tracks[0]).toContain("minmax(calc(14.5em + 8px), 17fr)");
  });
});

describe("a profile's note (0041, owner 2083-08-17)", () => {
  it("prints once after the profile's closed table, named, before its tests' notes", () => {
    const html = renderToStaticMarkup(
      <ReportBody
        d={view([
          result("FT3", { groupName: "TFT", groupNote: "Thyroid note." }),
          result("TSH", { groupName: "TFT", groupNote: "Thyroid note.", description: "TSH note." }),
          result("Vitamin D", { groupName: "Vitamins" }),
        ])}
      />,
    );
    const after = at(html, 'data-notes-after="TFT"');
    expect(html.slice(at(html, 'data-box="TFT"'), after)).not.toContain("Thyroid note.");
    expect(at(html, "Thyroid note.")).toBeGreaterThan(after);
    expect(at(html, "TSH note.")).toBeGreaterThan(at(html, "Thyroid note."));
    expect(at(html, "TSH note.")).toBeLessThan(at(html, 'data-box="Vitamins"'));
    expect(html).toMatch(/>TFT: <\/span>Thyroid note\./);
    expect(html.match(/Thyroid note\./g)).toHaveLength(1);
  });

  it("prints with no test notes at all, and not at all when empty", () => {
    const only = renderToStaticMarkup(<ReportBody d={view([result("FT3", { groupName: "TFT", groupNote: "Thyroid note." })])} />);
    expect(at(only, "Thyroid note.")).toBeGreaterThan(at(only, 'data-notes-after="TFT"'));
    const none = renderToStaticMarkup(<ReportBody d={view([result("FT3", { groupName: "TFT", groupNote: "" })])} />);
    expect(none).not.toContain("data-notes-after");
  });
});

describe("a worked-out value on the report (owner, 2083-08-17)", () => {
  it("prints without trailing zeros, even when saved as 0.80; a typed value prints as typed", () => {
    const calc = result("A/G Ratio", { v: value("0.80") });
    calc.fields = [{ ...calc.fields[0], parameterId: null, label: "A/G Ratio", unit: "", resultType: "numeric", options: [], refText: "", refLow: null, refHigh: null, criticalLow: null, criticalHigh: null, defaultRemarks: "", formula: "{alb} / {glob}", decimals: 2, defaultValue: "" }];
    const typed = result("pH", { v: value("7.0") });
    const html = renderToStaticMarkup(<ReportBody d={view([calc, typed])} />);
    expect(html).toMatch(/>0\.8</);
    expect(html).not.toContain("0.80");
    expect(html).toMatch(/>7\.0</);
  });
});

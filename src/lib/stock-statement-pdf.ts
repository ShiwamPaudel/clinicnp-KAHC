/**
 * stock-statement-pdf.ts — the Stock ledger as a PDF file (owner, 2083-09-10:
 * "I needed the exact pdf directly", not a page to print). A4 across: the
 * company, the dates, the statement with its headings on every page, the
 * totals under it, then each chosen medicine's movements; "Page X of Y".
 *
 * Drawn with pdf-lib's built-in Helvetica, which has Latin letters only:
 * anything else in a name is left out rather than failing the file.
 */
import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatPaisa } from "@/lib/money";
import { packQtyText } from "@/lib/stock-statement";
import { totalLines, type StockStatementView } from "@/lib/stock-statement-view";
import { bsTextNumeric, stampNumeric } from "@/lib/print-format";
import { toMixedDisplay, type UnitDef } from "@/lib/units";

const W = 841.89;
const H = 595.28;
const M = 28;
const ROW = 12.5;
const SIZE = 7.5;
const INK = rgb(0.07, 0.07, 0.07);
const GREY = rgb(0.45, 0.45, 0.45);
const RULE = rgb(0.8, 0.8, 0.8);

interface Col {
  label: string;
  width: number;
  right?: boolean;
}

const STATEMENT: Col[] = [
  { label: "Medicine", width: 146 },
  { label: "Pack", width: 88 },
  { label: "Opening", width: 44, right: true },
  { label: "Purchase", width: 46, right: true },
  { label: "Sales ret.", width: 46, right: true },
  { label: "Total", width: 42, right: true },
  { label: "Sales", width: 42, right: true },
  { label: "Pur. ret.", width: 42, right: true },
  { label: "Stock out", width: 44, right: true },
  { label: "Adjust", width: 40, right: true },
  { label: "Closing", width: 44, right: true },
  { label: "Rate", width: 48, right: true },
  { label: "Stock value", width: 56, right: true },
  { label: "Sales value", width: 56, right: true },
];

const MOVEMENTS: Col[] = [
  { label: "Date / Time", width: 110 },
  { label: "Particulars", width: 150 },
  { label: "Reference", width: 200 },
  { label: "Batch no.", width: 90 },
  { label: "In", width: 75, right: true },
  { label: "Out", width: 75, right: true },
  { label: "Balance", width: 84, right: true },
];

/** "2 Box + 3 Strip", with a minus in front of a shortfall: as the ledger shows it. */
function mixed(base: number, units: UnitDef[]): string {
  if (base === 0) return "0";
  const s = toMixedDisplay(Math.abs(base), units);
  return base < 0 ? `-${s}` : s;
}

export interface PdfCompany {
  name: string;
  address: string;
  panNo: string;
}

export async function stockStatementPdf(view: StockStatementView, company: PdfCompany): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Stock ledger");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // characters the font has; others are dropped (the minus sign becomes a hyphen)
  const known = new Map<string, boolean>();
  const safe = (text: string): string =>
    [...text.replace(/\u2212/g, "-")]
      .filter((ch) => {
        if (!known.has(ch)) {
          try {
            font.encodeText(ch);
            known.set(ch, true);
          } catch {
            known.set(ch, false);
          }
        }
        return known.get(ch);
      })
      .join("");
  const widthOf = (text: string, f: PDFFont, size: number) => f.widthOfTextAtSize(text, size);
  /** cut to fit, with "..." */
  const fit = (text: string, width: number, f: PDFFont, size: number): string => {
    let t = safe(text);
    if (widthOf(t, f, size) <= width) return t;
    while (t.length > 1 && widthOf(`${t}...`, f, size) > width) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };

  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, at: number, f: PDFFont = font, size = SIZE, color = INK) =>
    page.drawText(safe(s), { x, y: at, size, font: f, color });
  const centred = (s: string, at: number, f: PDFFont, size: number) => text(s, (W - widthOf(safe(s), f, size)) / 2, at, f, size);
  const rule = (at: number, thickness = 0.4, color = RULE) =>
    page.drawLine({ start: { x: M, y: at }, end: { x: W - M, y: at }, thickness, color });

  const period = `From ${bsTextNumeric(view.fromBs)} to ${bsTextNumeric(view.toBs)}`;
  const right = `${company.panNo ? `PAN ${company.panNo} · ` : ""}Printed ${stampNumeric(new Date().toISOString())}`;

  // the company and the dates, at the top of the first page
  y -= 12;
  centred(company.name, y, bold, 13);
  if (company.address) {
    y -= 12;
    centred(company.address, y, font, 8.5);
  }
  y -= 15;
  centred("Stock ledger", y, bold, 11);
  y -= 14;
  text(period, M, y, font, 8);
  text(right, W - M - widthOf(safe(right), font, 8), y, font, 8);
  y -= 8;

  function cells(cols: Col[], values: string[], at: number, f: PDFFont = font) {
    let x = M;
    cols.forEach((c, i) => {
      const v = fit(values[i] ?? "", c.width - 6, f, SIZE);
      text(v, c.right ? x + c.width - 3 - widthOf(v, f, SIZE) : x + 3, at, f);
      x += c.width;
    });
  }
  function heading(cols: Col[]) {
    rule(y, 0.9, INK);
    y -= ROW - 3;
    cells(cols, cols.map((c) => c.label), y, bold);
    y -= 4;
    rule(y, 0.9, INK);
  }
  /** room for `need` more points, or a new page with the headings again */
  function room(need: number, cols: Col[] | null) {
    if (y - need >= M + 14) return;
    page = doc.addPage([W, H]);
    y = H - M - 4;
    text(`Stock ledger · ${period}`, M, y, font, 7.5, GREY);
    y -= 8;
    if (cols) heading(cols);
  }

  if (view.backwards) {
    y -= 14;
    text("The From date is after the To date.", M, y, font, 9);
  } else {
    heading(STATEMENT);
    for (const { item, pack, line, stockValuePaisa, salesValuePaisa } of view.rows) {
      room(ROW, STATEMENT);
      y -= ROW - 3;
      const q = (b: number) => packQtyText(b, pack.factorToBase);
      cells(STATEMENT, [
        item.brandName,
        pack.label,
        q(line.openingBase),
        q(line.purchaseBase),
        q(line.salesReturnBase),
        q(line.totalBase),
        q(line.salesBase),
        q(line.purchaseReturnBase),
        q(line.stockOutBase),
        q(line.adjustBase),
        q(line.closingBase),
        pack.ratePaisa ? formatPaisa(pack.ratePaisa, false) : "-",
        formatPaisa(stockValuePaisa, false),
        formatPaisa(salesValuePaisa, false),
      ], y);
      y -= 3;
      rule(y);
    }

    // the totals, under the statement
    const totals = totalLines(view.totals);
    room(totals.length * 12 + 10, null);
    y -= 3;
    rule(y, 0.9, INK);
    for (const t of totals) {
      y -= 12;
      text(t.label, M + 3, y, bold, 8.5);
      const v = formatPaisa(t.paisa, false);
      text(v, M + 330 - widthOf(v, bold, 8.5), y, bold, 8.5);
    }
    y -= 10;
    const note =
      "Sales return includes cancelled bills. Adjust is opening stock entered and count corrections. Stock value at selling rate is the closing stock at today's selling rate; at cost, at each batch's purchase cost. Sales value is what was billed, before a discount on the whole bill, less cancelled bills.";
    // wrapped to the page's width
    let lineText = "";
    for (const word of safe(note).split(" ")) {
      const next = lineText ? `${lineText} ${word}` : word;
      if (widthOf(next, font, 6.5) > W - 2 * M - 6) {
        text(lineText, M + 3, y, font, 6.5, GREY);
        y -= 8.5;
        lineText = word;
      } else lineText = next;
    }
    if (lineText) text(lineText, M + 3, y, font, 6.5, GREY);

    // each chosen medicine's movements
    for (const { item, ledger } of view.ledgers) {
      room(ROW * 5 + 18, null);
      y -= 18;
      text(`${item.brandName}${item.genericName ? ` · ${item.genericName}` : ""}`, M, y, bold, 9.5);
      y -= 5;
      heading(MOVEMENTS);
      const rows: string[][] = [
        [bsTextNumeric(view.fromBs), "Opening stock", "", "", "", "", mixed(ledger.openingBase, item.units)],
        ...ledger.lines.map((l) => [
          stampNumeric(l.at),
          l.particulars,
          [l.docNo, l.party].filter(Boolean).join(" · ") || "-",
          l.batchNo,
          l.inBase ? mixed(l.inBase, item.units) : "",
          l.outBase ? mixed(l.outBase, item.units) : "",
          mixed(l.balanceBase, item.units),
        ]),
        [
          bsTextNumeric(view.toBs),
          "Closing stock",
          "",
          "",
          mixed(ledger.inBase, item.units),
          mixed(ledger.outBase, item.units),
          mixed(ledger.closingBase, item.units),
        ],
      ];
      rows.forEach((r, i) => {
        room(ROW, MOVEMENTS);
        y -= ROW - 3;
        cells(MOVEMENTS, r, y, i === 0 || i === rows.length - 1 ? bold : font);
        y -= 3;
        rule(y);
      });
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: W - M - font.widthOfTextAtSize(label, 7.5), y: M - 10, size: 7.5, font, color: GREY });
  });
  return doc.save();
}

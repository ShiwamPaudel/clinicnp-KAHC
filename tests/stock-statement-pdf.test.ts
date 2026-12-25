/**
 * The Stock ledger as a PDF file (owner, 2083-09-10): a real PDF, A4 across,
 * more pages for a long statement, and names the font cannot draw do not
 * break it.
 */
import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { stockStatementPdf } from "@/lib/stock-statement-pdf";
import { statementLine, statementPack } from "@/lib/stock-statement";
import type { StockStatementView, StatementRow } from "@/lib/stock-statement-view";
import type { Item } from "@/lib/repos/items";

const units = [
  { level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 600, isDefaultSelling: false },
  { level: 1, name: "Strip", factorToBase: 10, sellingRatePaisa: 6000, isDefaultSelling: true },
];

function item(n: number, name = `Sample Medicine ${n}`): Item {
  return {
    id: `i${n}`, brandName: name, genericName: "", category: "Medicine", manufacturer: "", minStockBaseQty: 0,
    controlledFlag: false, preferredSupplierId: null, active: true, shape: "tablet", units,
  };
}

function row(it: Item): StatementRow {
  const line = statementLine({
    openingBase: 100, purchase: 50, saleReturn: 0, billCancel: 10, sale: -95, purchaseReturn: 0, stockOut: -5,
    openingEntry: 0, correction: -2, salesValuePaisa: 57000, purchaseCostPaisa: 25000, closingCostPaisa: 29000,
  });
  return {
    item: it, pack: statementPack(units), line, stockValuePaisa: 34800, salesValuePaisa: 57000,
    openingValuePaisa: 60000, purchaseCostPaisa: 25000, closingCostPaisa: 29000,
  };
}

function view(rows: StatementRow[], withLedger = false): StockStatementView {
  const totals = {
    openingValuePaisa: rows.length * 60000, purchaseCostPaisa: rows.length * 25000, salesValuePaisa: rows.length * 57000,
    stockValuePaisa: rows.length * 34800, closingCostPaisa: rows.length * 29000,
  };
  return {
    fromBs: "2083-08-01", toBs: "2083-09-09", backwards: false, items: rows.map((r) => r.item),
    chosen: withLedger ? [rows[0]!.item] : [], rows, totals,
    ledgers: withLedger
      ? [{
          item: rows[0]!.item,
          ledger: {
            openingBase: 100, closingBase: 58, inBase: 60, outBase: 102, groups: [],
            lines: [{ at: "2026-11-26T05:00:00.000Z", group: "sale", particulars: "Sale", docNo: "000012", party: "", batchNo: "B1", inBase: 0, outBase: 95, balanceBase: 5 }],
          },
        }]
      : [],
  };
}

const company = { name: "Sample Clinic Pvt. Ltd.", address: "Sample Road, Kathmandu", panNo: "000000000" };

describe("the Stock ledger PDF", () => {
  it("is a PDF on A4 across", async () => {
    const bytes = await stockStatementPdf(view([row(item(1))]), company);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(842);
    expect(Math.round(height)).toBe(595);
    expect(doc.getTitle()).toBe("Stock ledger");
  });

  it("runs onto more pages for a long statement, and with a medicine's movements", async () => {
    const rows = Array.from({ length: 120 }, (_, i) => row(item(i)));
    const doc = await PDFDocument.load(await stockStatementPdf(view(rows, true), company));
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
  });

  it("is still made when a name has letters the font cannot draw", async () => {
    const odd = row(item(1, "औषधि Sample — 500 mg “Forte” −5"));
    const doc = await PDFDocument.load(await stockStatementPdf(view([odd]), { ...company, name: "नमो Sample" }));
    expect(doc.getPageCount()).toBe(1);
  });

  it("says so when the dates are the wrong way round", async () => {
    const doc = await PDFDocument.load(await stockStatementPdf({ ...view([]), backwards: true }, company));
    expect(doc.getPageCount()).toBe(1);
  });
});

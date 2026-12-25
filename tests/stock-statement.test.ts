/**
 * The Stock ledger's statement (owner, 2083-09-09): columns from the moves,
 * the pack a medicine is counted in, and its stock value.
 */
import { describe, it, expect } from "vitest";
import {
  statementLine,
  statementPack,
  packQty,
  packQtyText,
  stockValuePaisa,
  type StatementMoves,
} from "@/lib/stock-statement";

const none: StatementMoves = {
  openingBase: 0, purchase: 0, saleReturn: 0, billCancel: 0, sale: 0,
  purchaseReturn: 0, stockOut: 0, openingEntry: 0, correction: 0, salesValuePaisa: 0,
  purchaseCostPaisa: 0, closingCostPaisa: 0,
};

describe("statementLine", () => {
  it("lays the moves out as the distributors' statements do", () => {
    const l = statementLine({
      ...none,
      openingBase: 17,
      purchase: 33,
      saleReturn: 2,
      billCancel: 3,
      sale: -16,
      purchaseReturn: -4,
      stockOut: -1,
      openingEntry: 6,
      correction: -2,
    });
    expect(l).toEqual({
      openingBase: 17,
      purchaseBase: 33,
      salesReturnBase: 5,
      totalBase: 55,
      salesBase: 16,
      purchaseReturnBase: 4,
      stockOutBase: 1,
      adjustBase: 4,
      closingBase: 38,
    });
  });

  it("always closes at the opening plus every move", () => {
    const m = { ...none, openingBase: 9, purchase: 7, billCancel: 1, sale: -12, stockOut: -3, correction: -1 };
    const sum = m.openingBase + m.purchase + m.billCancel + m.sale + m.stockOut + m.correction;
    expect(statementLine(m).closingBase).toBe(sum);
  });

  it("is all zeros for a medicine that never moved", () => {
    // and never "−0" in a spreadsheet
    expect(Object.values(statementLine(none)).every((v) => Object.is(v, 0))).toBe(true);
  });
});

describe("statementPack", () => {
  const tablet = { level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 600, isDefaultSelling: false };
  const strip = { level: 1, name: "Strip", factorToBase: 10, sellingRatePaisa: 6000, isDefaultSelling: true };

  it("counts in the unit the medicine is sold in", () => {
    expect(statementPack([strip, tablet])).toEqual({ name: "Strip", label: "Strip of 10 Tablet", factorToBase: 10, ratePaisa: 6000 });
  });

  it("prices a pack from the tablet when the pack has no price", () => {
    expect(statementPack([tablet, { ...strip, sellingRatePaisa: 0 }]).ratePaisa).toBe(6000);
  });

  it("falls back to the smallest unit, named on its own", () => {
    const bottle = { level: 0, name: "Bottle", factorToBase: 1, sellingRatePaisa: 9000, isDefaultSelling: false };
    expect(statementPack([bottle])).toEqual({ name: "Bottle", label: "Bottle", factorToBase: 1, ratePaisa: 9000 });
  });

  it("has no price and no name with no units", () => {
    expect(statementPack([])).toEqual({ name: "", label: "", factorToBase: 1, ratePaisa: 0 });
  });
});

describe("quantities and values", () => {
  it("shows loose tablets as part of a pack", () => {
    expect(packQty(95, 10)).toBe(9.5);
    expect(packQty(1, 15)).toBe(0.07);
    expect(packQtyText(120, 10)).toBe("12");
    expect(packQtyText(-30, 10)).toBe("−3");
    expect(packQtyText(12500, 1)).toBe("12,500");
  });

  it("values stock from the tablets, not the rounded packs", () => {
    const pack = { name: "Strip", label: "Strip of 15 Tablet", factorToBase: 15, ratePaisa: 23643 };
    // 1 tablet of a Rs 236.43 strip of 15
    expect(stockValuePaisa(1, pack)).toBe(1576);
    expect(stockValuePaisa(150, pack)).toBe(236430);
    expect(stockValuePaisa(0, pack)).toBe(0);
  });
});

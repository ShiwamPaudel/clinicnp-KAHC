/**
 * stock-statement.ts — the Stock ledger's statement (owner, 2083-09-09): one
 * line per medicine for a period, laid out like the distributors' stock and
 * sales statements the owner sent: opening, what came in, what went out,
 * closing, and the stock and sales in rupees.
 *
 * Pure: the repo hands over base-unit totals per kind of movement and the
 * billed amounts; this turns them into the columns. Every quantity column is
 * worked out from the same moves the medicine's own ledger reads, so the
 * closing here is always that ledger's closing.
 */
/** A medicine's unit as the items list carries it. */
export interface PricedUnit {
  level: number;
  name: string;
  factorToBase: number;
  sellingRatePaisa: number;
  isDefaultSelling: boolean;
}

/** Base-unit movement of one medicine in the period, by kind, signed (+ in, − out). */
export interface StatementMoves {
  openingBase: number;
  /** net of each kind of move in the period */
  purchase: number;
  saleReturn: number;
  billCancel: number;
  sale: number;
  purchaseReturn: number;
  stockOut: number;
  openingEntry: number;
  correction: number;
  /** billed for this medicine in the period, cancelled bills taken off (paisa) */
  salesValuePaisa: number;
  /** what came in by purchase in the period, at each batch's purchase cost (paisa) */
  purchaseCostPaisa: number;
  /** the stock left at the end of the period, at each batch's purchase cost (paisa) */
  closingCostPaisa: number;
}

/** One line of the statement, quantities in base units. */
export interface StatementLine {
  openingBase: number;
  purchaseBase: number;
  /** sales returns and cancelled bills: stock that came back from patients */
  salesReturnBase: number;
  /** opening + purchase + sales return */
  totalBase: number;
  salesBase: number;
  purchaseReturnBase: number;
  stockOutBase: number;
  /** opening stock entered in the period and count corrections; a minus takes stock away */
  adjustBase: number;
  closingBase: number;
}

export function statementLine(m: StatementMoves): StatementLine {
  const purchaseBase = m.purchase;
  const salesReturnBase = m.saleReturn + m.billCancel;
  const totalBase = m.openingBase + purchaseBase + salesReturnBase;
  // 0 - x, not -x: a medicine with no sales reads 0, never -0
  const salesBase = 0 - m.sale;
  const purchaseReturnBase = 0 - m.purchaseReturn;
  const stockOutBase = 0 - m.stockOut;
  const adjustBase = m.openingEntry + m.correction;
  return {
    openingBase: m.openingBase,
    purchaseBase,
    salesReturnBase,
    totalBase,
    salesBase,
    purchaseReturnBase,
    stockOutBase,
    adjustBase,
    closingBase: totalBase - salesBase - purchaseReturnBase - stockOutBase + adjustBase,
  };
}

/** The pack a medicine is counted in on the statement: the unit it is sold in. */
export interface StatementPack {
  /** "Strip", "Bottle" */
  name: string;
  /** "Strip of 10 Tablet", or just "Bottle" when the pack is the smallest unit */
  label: string;
  factorToBase: number;
  /** selling rate of one pack, paisa (0 = no price yet) */
  ratePaisa: number;
}

/**
 * The default selling unit, else the smallest. Its rate, else the smallest
 * unit's rate times the pack: a medicine priced only by the tablet still has a
 * strip price.
 */
export function statementPack(units: PricedUnit[]): StatementPack {
  const sorted = [...units].sort((a, b) => a.level - b.level);
  const base = sorted[0];
  const pack = sorted.find((u) => u.isDefaultSelling) ?? base;
  if (!pack) return { name: "", label: "", factorToBase: 1, ratePaisa: 0 };
  const factor = Math.max(1, pack.factorToBase);
  const ratePaisa = pack.sellingRatePaisa > 0 ? pack.sellingRatePaisa : (base?.sellingRatePaisa ?? 0) * factor;
  const label = factor > 1 && base ? `${pack.name} of ${factor} ${base.name}` : pack.name;
  return { name: pack.name, label, factorToBase: factor, ratePaisa };
}

/** A base quantity in packs, to two decimals at most: 95 tablets in strips of 10 is 9.5. */
export function packQty(base: number, factorToBase: number): number {
  return Math.round((base / Math.max(1, factorToBase)) * 100) / 100;
}

/** "9.5", "12", "−3": a pack quantity as the statement prints it. */
export function packQtyText(base: number, factorToBase: number): string {
  const q = packQty(base, factorToBase);
  const s = Math.abs(q).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return q < 0 ? `−${s}` : s;
}

/** Closing stock at the pack's selling rate, worked from base units so nothing is lost to rounding. */
export function stockValuePaisa(closingBase: number, pack: StatementPack): number {
  return Math.round((closingBase * pack.ratePaisa) / Math.max(1, pack.factorToBase));
}

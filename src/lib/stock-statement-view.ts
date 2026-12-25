/**
 * stock-statement-view.ts — what the Stock ledger shows for an address, read
 * once and shared by the page, its Excel file and its PDF, so the three always
 * agree (owner, 2083-09-09).
 *
 * The dates are BS in the address (`from`, `to`), the first of the month to
 * today when missing. The medicines (`item`, repeated) are optional: none
 * chosen means every medicine that is switched on. A switched-off medicine is
 * never offered or shown here, even when its id is in an old address.
 */
import "server-only";
import { listItems, type Item } from "@/lib/repos/items";
import { stockLedger, stockStatement, type StockLedger } from "@/lib/repos/stock-ledger";
import { adToIso, bsFromDbText, bsToDbText, toAD, today } from "@/lib/bs";
import { MOST_LEDGER_ITEMS } from "@/lib/ledger-limits";
import {
  statementLine,
  statementPack,
  stockValuePaisa,
  type StatementLine,
  type StatementPack,
} from "@/lib/stock-statement";

export interface StatementRow {
  item: Item;
  pack: StatementPack;
  line: StatementLine;
  stockValuePaisa: number;
  salesValuePaisa: number;
  /** the opening stock at the same selling rate */
  openingValuePaisa: number;
  purchaseCostPaisa: number;
  closingCostPaisa: number;
}

/** The statement's totals, under it (owner, 2083-09-10, after the distributors' sheets). */
export interface StatementTotals {
  openingValuePaisa: number;
  purchaseCostPaisa: number;
  salesValuePaisa: number;
  stockValuePaisa: number;
  closingCostPaisa: number;
}

/** The totals as they are printed under the statement, in this order. */
export function totalLines(t: StatementTotals): { label: string; paisa: number }[] {
  return [
    { label: "Total opening stock value in rupees (at selling rate)", paisa: t.openingValuePaisa },
    { label: "Total purchase value in rupees (at cost)", paisa: t.purchaseCostPaisa },
    { label: "Total sales value in rupees", paisa: t.salesValuePaisa },
    { label: "Total stock value in rupees (at selling rate)", paisa: t.stockValuePaisa },
    { label: "Total stock value in rupees (at cost)", paisa: t.closingCostPaisa },
  ];
}

export interface StockStatementView {
  fromBs: string;
  toBs: string;
  /** From is after To: nothing is read */
  backwards: boolean;
  /** every medicine that is switched on, for the picker */
  items: Item[];
  /** the medicines chosen in the address; empty = all of them */
  chosen: Item[];
  rows: StatementRow[];
  totals: StatementTotals;
  /** each chosen medicine's movements in full; none when all are shown */
  ledgers: { item: Item; ledger: StockLedger }[];
}

export interface StatementParams {
  item?: string | string[] | null;
  from?: string | null;
  to?: string | null;
}

/** A BS date from the address, or null when it is missing or not a real day. */
export function validBs(s: string | null | undefined): string | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  try {
    return Number.isNaN(toAD(bsFromDbText(s)).getTime()) ? null : s;
  } catch {
    return null;
  }
}

/** The medicines named in the address, each once, in the order they were chosen. */
function chosenItems(param: string | string[] | null | undefined, items: Item[]): Item[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ids = new Set(Array.isArray(param) ? param : param ? [param] : []);
  return [...ids].flatMap((id) => byId.get(id) ?? []).slice(0, MOST_LEDGER_ITEMS);
}

export async function loadStockStatement(sp: StatementParams): Promise<StockStatementView> {
  const t = today();
  const fromBs = validBs(sp.from) ?? bsToDbText({ ...t, day: 1 });
  const toBs = validBs(sp.to) ?? bsToDbText(t);
  // switched on only: a medicine switched off is off here too
  const items = await listItems();
  const chosen = chosenItems(sp.item, items);
  const backwards = fromBs > toBs;
  const empty: StatementTotals = {
    openingValuePaisa: 0, purchaseCostPaisa: 0, salesValuePaisa: 0, stockValuePaisa: 0, closingCostPaisa: 0,
  };
  if (backwards) return { fromBs, toBs, backwards, items, chosen, rows: [], totals: empty, ledgers: [] };

  const fromAd = adToIso(toAD(bsFromDbText(fromBs)));
  const toAd = adToIso(toAD(bsFromDbText(toBs)));
  const shown = chosen.length > 0 ? chosen : items;
  const [moves, ledgers] = await Promise.all([
    stockStatement(shown.map((i) => i.id), fromAd, toAd),
    Promise.all(chosen.map(async (item) => ({ item, ledger: await stockLedger(item.id, fromAd, toAd) }))),
  ]);
  const rows: StatementRow[] = shown.map((item) => {
    const m = moves.get(item.id)!;
    const pack = statementPack(item.units);
    const line = statementLine(m);
    return {
      item,
      pack,
      line,
      stockValuePaisa: stockValuePaisa(line.closingBase, pack),
      salesValuePaisa: m.salesValuePaisa,
      openingValuePaisa: stockValuePaisa(line.openingBase, pack),
      purchaseCostPaisa: m.purchaseCostPaisa,
      closingCostPaisa: m.closingCostPaisa,
    };
  });
  const totals = rows.reduce<StatementTotals>(
    (s, r) => ({
      openingValuePaisa: s.openingValuePaisa + r.openingValuePaisa,
      purchaseCostPaisa: s.purchaseCostPaisa + r.purchaseCostPaisa,
      salesValuePaisa: s.salesValuePaisa + r.salesValuePaisa,
      stockValuePaisa: s.stockValuePaisa + r.stockValuePaisa,
      closingCostPaisa: s.closingCostPaisa + r.closingCostPaisa,
    }),
    empty,
  );
  return { fromBs, toBs, backwards, items, chosen, rows, totals, ledgers };
}

/** The address of this statement, for the PDF and Excel buttons. */
export function statementQuery(v: Pick<StockStatementView, "fromBs" | "toBs" | "chosen">): string {
  const q = new URLSearchParams();
  for (const i of v.chosen) q.append("item", i.id);
  q.set("from", v.fromBs);
  q.set("to", v.toBs);
  return q.toString();
}

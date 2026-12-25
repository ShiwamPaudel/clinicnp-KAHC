/**
 * The stock ledger (owner, 2083-08-09): one medicine's opening stock on the
 * first day, each movement, and the closing stock, against an isolated file DB.
 * Days are Nepal days.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@libsql/client";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, `stock-ledger.${process.pid}-${Date.now()}.db`);
process.env.TURSO_DATABASE_URL = `file:${DB_FILE}`;
process.env.TURSO_AUTH_TOKEN = "";

function splitStatements(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

let itemId = "";

afterAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      rmSync(`${DB_FILE}${suffix}`, { force: true });
    } catch {
      // a lingering handle on Windows
    }
  }
});

beforeAll(async () => {
  const { __resetDbForTests } = await import("@/lib/db");
  __resetDbForTests();
  const raw = createClient({ url: `file:${DB_FILE}` });
  const migDir = join(__dirname, "..", "db", "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of splitStatements(readFileSync(join(migDir, f), "utf8"))) await raw.execute(stmt);
  }
  await raw.execute("INSERT INTO users (id, name, username, password_hash, role_id, created_at) VALUES ('u1','Sarita','admin','x','admin','t')");
  await raw.execute("INSERT INTO fiscal_years (bs_label, start_ad, end_ad, active, status) VALUES ('2083/84','2026-07-17','2027-07-16',1,'open')");
  await raw.execute("INSERT INTO suppliers (id, name, created_at) VALUES ('s1','Sample Distributors','t')");
  await raw.execute("INSERT INTO purchases (id, purchase_no, supplier_id, date_ad, date_bs, created_at) VALUES ('p1','PI-2083/84-000001','s1','2026-11-21','2083-08-05','t')");
  raw.close();

  const { createItem } = await import("@/lib/repos/items");
  const { createBatchWithStock, applyStockMove } = await import("@/lib/repos/batches");
  itemId = await createItem({
    brandName: "Sample Paracetamol 500", genericName: "Paracetamol", category: "Medicine", manufacturer: "",
    minStockBaseQty: 0, controlledFlag: false, preferredSupplierId: null, active: true, shape: "tablet",
    units: [
      { level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 200, isDefaultSelling: true },
      { level: 1, name: "Strip", factorToBase: 10, sellingRatePaisa: 2000, isDefaultSelling: false },
    ],
  });
  const opening = await createBatchWithStock({
    itemId, batchNo: "OP-1", mfgDateAd: null, expiryDateAd: "2028-01-01", costPaisaPerBase: 100,
    baseQty: 100, supplierId: null, purchaseId: null, userId: "u1", reason: "opening",
  });
  const bought = await createBatchWithStock({
    itemId, batchNo: "PU-2", mfgDateAd: null, expiryDateAd: "2028-06-01", costPaisaPerBase: 100,
    baseQty: 50, supplierId: "s1", purchaseId: "p1", userId: "u1", reason: "purchase",
  });
  await applyStockMove({ batchId: opening, itemId, baseQtyDelta: -30, reason: "sale", refTable: null, refId: null, userId: "u1" });
  await applyStockMove({ batchId: bought, itemId, baseQtyDelta: -5, reason: "damaged", refTable: null, refId: null, userId: "u1" });

  // date the moves (test only): opening 2083-08-01, purchase 2083-08-05 at 11:50 PM
  // Nepal time (18:05 UTC, still the 5th in Nepal), sale and damage on 2083-08-09
  const { db } = await import("@/lib/db");
  const moves = (await db().execute("SELECT id, reason FROM stock_moves ORDER BY rowid")).rows;
  const at: Record<string, string> = {
    opening: "2026-11-17T04:00:00.000Z",
    purchase: "2026-11-21T18:05:00.000Z",
    sale: "2026-11-25T05:00:00.000Z",
    damaged: "2026-11-25T06:00:00.000Z",
  };
  for (const m of moves) await db().execute({ sql: "UPDATE stock_moves SET at = ? WHERE id = ?", args: [at[m.reason as string]!, m.id as string] });
});

describe("the stock ledger", () => {
  it("starts from what was there before the first day and adds up to the closing stock", async () => {
    const { stockLedger } = await import("@/lib/repos/stock-ledger");
    // 2083-08-05 .. 2083-08-09 = 2026-11-21 .. 2026-11-25
    const l = await stockLedger(itemId, "2026-11-21", "2026-11-25");
    expect(l.openingBase).toBe(100);
    expect(l.groups.map((g) => [g.group, g.inBase, g.outBase])).toEqual([
      ["purchase", 50, 0],
      ["sale", 0, 30],
      ["stock_out", 0, 5],
    ]);
    expect(l.closingBase).toBe(115);
    expect(l.lines.map((x) => x.balanceBase)).toEqual([150, 120, 115]);
    expect(l.lines[0]!.docNo).toBe("PI-2083/84-000001");
    expect(l.lines[0]!.party).toBe("Sample Distributors");
    expect(l.lines[2]!.particulars).toBe("Stock out: Damaged or broken");
  });

  it("counts a move at 11:50 PM on the day it happened in Nepal", async () => {
    const { stockLedger } = await import("@/lib/repos/stock-ledger");
    const fifth = await stockLedger(itemId, "2026-11-21", "2026-11-21");
    expect(fifth.inBase).toBe(50);
    const sixth = await stockLedger(itemId, "2026-11-22", "2026-11-22");
    expect(sixth.lines).toHaveLength(0);
    expect(sixth.openingBase).toBe(150);
    expect(sixth.closingBase).toBe(150);
  });

  it("agrees with the stock on the shelf at the end", async () => {
    const { stockLedger } = await import("@/lib/repos/stock-ledger");
    const { db } = await import("@/lib/db");
    const l = await stockLedger(itemId, "2026-11-01", "2026-12-31");
    const shelf = Number((await db().execute({ sql: "SELECT SUM(remaining_base_qty) q FROM batches WHERE item_id = ?", args: [itemId] })).rows[0]!.q);
    expect(l.openingBase).toBe(0);
    expect(l.closingBase).toBe(shelf);
  });
});

describe("the statement (owner, 2083-09-09)", () => {
  // 2083-08-10 = 2026-11-26, 2083-08-11 = 2026-11-27
  let quietId = "";
  beforeAll(async () => {
    const { db } = await import("@/lib/db");
    const { createItem } = await import("@/lib/repos/items");
    const { applyStockMove } = await import("@/lib/repos/batches");
    quietId = await createItem({
      brandName: "Sample Cetirizine 10", genericName: "", category: "Medicine", manufacturer: "",
      minStockBaseQty: 0, controlledFlag: false, preferredSupplierId: null, active: true, shape: "tablet",
      units: [{ level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 100, isDefaultSelling: true }],
    });
    const batch = (await db().execute({ sql: "SELECT id FROM batches WHERE item_id = ? AND batch_no = 'OP-1'", args: [itemId] })).rows[0]!.id as string;
    // two bills: one kept (4 tablets, Rs 8 after its own Rs 1 discount), one cancelled the next day (10 tablets, Rs 20)
    for (const [id, no] of [["b-kept", 1], ["b-cancelled", 2]] as const) {
      await db().execute({
        sql: "INSERT INTO bills (id, invoice_no, date_ad, date_bs, client_created_at) VALUES (?, ?, '2026-11-26', '2083-08-10', 't')",
        args: [id, no],
      });
    }
    await db().execute("INSERT INTO bill_lines (id, bill_id, item_id, unit_level, qty, rate_paisa, discount_paisa, amount_paisa) VALUES ('l1','b-kept',?,0,4,225,100,800)".replace("?", `'${itemId}'`));
    await db().execute("INSERT INTO bill_lines (id, bill_id, item_id, unit_level, qty, rate_paisa, discount_paisa, amount_paisa) VALUES ('l2','b-cancelled',?,0,10,200,0,2000)".replace("?", `'${itemId}'`));
    const move = (delta: number, reason: string, refTable: string | null, refId: string | null) =>
      applyStockMove({ batchId: batch, itemId, baseQtyDelta: delta, reason: reason as never, refTable, refId, userId: "u1" });
    await move(-4, "sale", "bills", "b-kept");
    await move(-10, "sale", "bills", "b-cancelled");
    await move(10, "adjustment", "bill_cancel", "b-cancelled");
    await move(2, "count_correction", null, null);
    // date the four moves just made: the sales and the correction on the 26th, the cancel on the 27th
    const latest = (await db().execute("SELECT id, ref_table FROM stock_moves ORDER BY rowid DESC LIMIT 4")).rows;
    for (const m of latest) {
      const at = m.ref_table === "bill_cancel" ? "2026-11-27T05:00:00.000Z" : "2026-11-26T05:00:00.000Z";
      await db().execute({ sql: "UPDATE stock_moves SET at = ? WHERE id = ?", args: [at, m.id as string] });
    }
  });

  it("puts each kind of move in its column and closes where the medicine's own ledger closes", async () => {
    const { stockStatement, stockLedger } = await import("@/lib/repos/stock-ledger");
    const { statementLine } = await import("@/lib/stock-statement");
    for (const [from, to] of [["2026-11-21", "2026-11-27"], ["2026-11-26", "2026-11-26"], ["2026-11-01", "2026-12-31"], ["2026-11-27", "2026-11-27"]]) {
      const m = (await stockStatement([itemId], from!, to!)).get(itemId)!;
      const line = statementLine(m);
      const ledger = await stockLedger(itemId, from!, to!);
      expect(line.openingBase).toBe(ledger.openingBase);
      expect(line.closingBase).toBe(ledger.closingBase);
    }
    const week = statementLine((await stockStatement([itemId], "2026-11-21", "2026-11-27")).get(itemId)!);
    expect(week).toEqual({
      openingBase: 100,
      purchaseBase: 50,
      salesReturnBase: 10, // the cancelled bill's tablets came back
      totalBase: 160,
      salesBase: 44, // 30 + 4 + 10
      purchaseReturnBase: 0,
      stockOutBase: 5,
      adjustBase: 2,
      closingBase: 113,
    });
  });

  it("counts what was billed, less a bill cancelled in the dates", async () => {
    const { stockStatement } = await import("@/lib/repos/stock-ledger");
    // both bills sold on the 26th, one cancelled on the 27th
    expect((await stockStatement([itemId], "2026-11-26", "2026-11-26")).get(itemId)!.salesValuePaisa).toBe(2800);
    expect((await stockStatement([itemId], "2026-11-26", "2026-11-27")).get(itemId)!.salesValuePaisa).toBe(800);
    expect((await stockStatement([itemId], "2026-11-27", "2026-11-27")).get(itemId)!.salesValuePaisa).toBe(-2000);
  });

  it("values purchases and the stock left at each batch's purchase cost", async () => {
    const { stockStatement } = await import("@/lib/repos/stock-ledger");
    const { db } = await import("@/lib/db");
    // every batch here cost Rs 1 a tablet: 50 bought on the 5th; 113 left on the 27th
    const week = (await stockStatement([itemId], "2026-11-21", "2026-11-27")).get(itemId)!;
    expect(week.purchaseCostPaisa).toBe(5000);
    expect(week.closingCostPaisa).toBe(11300);
    // the stock left today, at cost, is what the batches hold now
    const now = (await stockStatement([itemId], "2026-11-01", "2030-12-31")).get(itemId)!;
    const shelf = Number((await db().execute({ sql: "SELECT SUM(remaining_base_qty * purchase_cost_paisa_per_base) v FROM batches WHERE item_id = ?", args: [itemId] })).rows[0]!.v);
    expect(now.closingCostPaisa).toBe(shelf);
    // no purchase in a window after it
    expect((await stockStatement([itemId], "2026-11-26", "2026-11-27")).get(itemId)!.purchaseCostPaisa).toBe(0);
  });

  it("gives a medicine that never moved a line of zeros, and reads many at once", async () => {
    const { stockStatement } = await import("@/lib/repos/stock-ledger");
    const all = await stockStatement([itemId, quietId, "no-such-item"], "2026-11-21", "2026-11-27");
    expect(all.size).toBe(3);
    expect(all.get(quietId)).toEqual({
      openingBase: 0, purchase: 0, saleReturn: 0, billCancel: 0, sale: 0,
      purchaseReturn: 0, stockOut: 0, openingEntry: 0, correction: 0, salesValuePaisa: 0,
      purchaseCostPaisa: 0, closingCostPaisa: 0,
    });
    expect(all.get(itemId)!.sale).toBe(-44);
    expect((await stockStatement([], "2026-11-21", "2026-11-27")).size).toBe(0);
  });
});

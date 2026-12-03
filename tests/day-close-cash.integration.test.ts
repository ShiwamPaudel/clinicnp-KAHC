/**
 * Day close, cash in hand: the closing balance of one day is the opening
 * balance of the next, and a past day's closing does not move when a bill
 * from that day is cancelled later (the cancellation comes out on the day
 * it happened, as the books have it).
 *
 * 1 tablet = Rs 10 (1,000 paisa). Hand calculation:
 *   yesterday  opening 0      + Y1 cash 5,000                 = closing 5,000
 *   today      opening 5,000  + T1 cash 3,000 − Y1 cancelled 5,000 = closing 3,000
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@libsql/client";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, `day-close-cash.${process.pid}-${Date.now()}.db`);
process.env.TURSO_DATABASE_URL = `file:${DB_FILE}`;
process.env.TURSO_AUTH_TOKEN = "";

const MIG_DIR = join(__dirname, "..", "db", "migrations");

function split(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

let TODAY_AD = "";
let TODAY_BS = "";
let YDAY_AD = "";
let YDAY_BS = "";
let itemId = "";

async function sell(id: string, qty: number, dateAd: string, dateBs: string) {
  const { ingestBill } = await import("@/lib/repos/bills");
  return ingestBill({
    id,
    dateBs,
    dateAd,
    patientName: "",
    patientId: null,
    paymentMethod: "cash",
    tenderedPaisa: 0,
    billDiscountPaisa: 0,
    userId: "u1",
    clientCreatedAt: new Date().toISOString(),
    lines: [
      { id: `${id}-L1`, itemId, unitLevel: 0, qty, ratePaisa: 1_000, rateOverridden: false, discountPaisa: 0 },
    ],
  });
}

afterAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      rmSync(`${DB_FILE}${suffix}`, { force: true });
    } catch {
      // a lingering handle on Windows; the unique name makes it harmless
    }
  }
});

beforeAll(async () => {
  process.env.TURSO_DATABASE_URL = `file:${DB_FILE}`;
  const { __resetDbForTests } = await import("@/lib/db");
  __resetDbForTests();

  const raw = createClient({ url: `file:${DB_FILE}` });
  for (const f of readdirSync(MIG_DIR).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of split(readFileSync(join(MIG_DIR, f), "utf8"))) await raw.execute(stmt);
  }
  const now = new Date().toISOString();
  await raw.execute({
    sql: `INSERT INTO users (id, name, username, password_hash, role_id, created_at)
          VALUES ('u1','Bikash','bikash','x','front_desk',?), ('u2','Owner','owner','x','admin',?)`,
    args: [now, now],
  });
  raw.close();

  const { today, toAD, toBS, adToIso, bsToDbText } = await import("@/lib/bs");
  const t = today();
  TODAY_BS = bsToDbText(t);
  TODAY_AD = adToIso(toAD(t));
  const y = toAD(t);
  y.setDate(y.getDate() - 1);
  YDAY_AD = adToIso(y);
  YDAY_BS = bsToDbText(toBS(y));

  const { createItem } = await import("@/lib/repos/items");
  const { createBatchWithStock } = await import("@/lib/repos/batches");
  itemId = await createItem({
    brandName: "Cash Tab", genericName: "", category: "Medicine", manufacturer: "",
    minStockBaseQty: 0, controlledFlag: false, preferredSupplierId: null, active: true, shape: "tablet",
    units: [{ level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 1_000, isDefaultSelling: true }],
  });
  await createBatchWithStock({
    itemId, batchNo: "C1", mfgDateAd: null, expiryDateAd: adToIso(new Date(Date.now() + 400 * 86400000)),
    costPaisaPerBase: 500, baseQty: 1_000, supplierId: null, purchaseId: null, userId: "u1", reason: "purchase",
  });

  await sell("Y1", 5, YDAY_AD, YDAY_BS);
  await sell("T1", 3, TODAY_AD, TODAY_BS);
});

describe("cash in hand on the day close", () => {
  it("opens each day on the day before's closing", async () => {
    const { cashBook } = await import("@/lib/repos/ledger");
    const yday = await cashBook(YDAY_AD, YDAY_AD);
    const today = await cashBook(TODAY_AD, TODAY_AD);
    expect(yday.openingPaisa).toBe(0);
    expect(yday.closingPaisa).toBe(5_000);
    expect(today.openingPaisa).toBe(yday.closingPaisa);
    expect(today.closingPaisa).toBe(8_000);
  });

  it("keeps yesterday's closing when one of its bills is cancelled today", async () => {
    const { cancelBill } = await import("@/lib/repos/bills");
    await cancelBill("Y1", "u2");

    const { cashBook } = await import("@/lib/repos/ledger");
    const yday = await cashBook(YDAY_AD, YDAY_AD);
    const today = await cashBook(TODAY_AD, TODAY_AD);
    expect(yday.closingPaisa).toBe(5_000);
    expect(today.openingPaisa).toBe(5_000);
    expect(today.groups).toEqual([
      { key: "bill", label: "Cash sales at the counter", inPaisa: 3_000, outPaisa: 0 },
      { key: "bill_cancel", label: "Bills cancelled", inPaisa: 0, outPaisa: 5_000 },
    ]);
    expect(today.closingPaisa).toBe(3_000);
  });

  it("chains every day of a range, and agrees with the Cash account", async () => {
    const { cashBook, accountTotals, DAWN } = await import("@/lib/repos/ledger");
    const both = await cashBook(YDAY_AD, TODAY_AD);
    expect(both.days).toEqual([
      { dateAd: YDAY_AD, openingPaisa: 0, inPaisa: 5_000, outPaisa: 0, closingPaisa: 5_000 },
      { dateAd: TODAY_AD, openingPaisa: 5_000, inPaisa: 3_000, outPaisa: 5_000, closingPaisa: 3_000 },
    ]);
    expect(both.openingPaisa).toBe(0);
    expect(both.closingPaisa).toBe(3_000);

    const cash = (await accountTotals(DAWN, TODAY_AD)).get("sys:cash")!;
    expect(cash.drPaisa - cash.crPaisa).toBe(both.closingPaisa);
  });

  it("adds the range's sales together on the summary", async () => {
    const { daySummary } = await import("@/lib/repos/reports");
    // Y1 is cancelled, so only T1 counts as sold
    const d = await daySummary(YDAY_AD, TODAY_AD);
    expect(d.billCount).toBe(1);
    expect(d.grossSalesPaisa).toBe(3_000);
    expect((await daySummary(TODAY_AD)).grossSalesPaisa).toBe(3_000);
  });
});

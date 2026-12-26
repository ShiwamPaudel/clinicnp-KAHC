/**
 * A purchase return is made against the bill its goods came on (0045), and
 * comes off the supplier's balance by what they credit, which their credit
 * note may round: 20 strips at a stock cost of 3,232.80, credited 3,233.00.
 * The stock leaves at cost; the books put the difference on Rounding.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@libsql/client";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, `purchase-return-bill.${process.pid}-${Date.now()}.db`);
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

const USER = "verify-user";
const DAY = "2026-12-26";

beforeAll(async () => {
  const { __resetDbForTests } = await import("@/lib/db");
  __resetDbForTests();
  const raw = createClient({ url: `file:${DB_FILE}` });
  const migDir = join(__dirname, "..", "db", "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of splitStatements(readFileSync(join(migDir, f), "utf8"))) await raw.execute(stmt);
  }
  await raw.execute({
    sql: `INSERT INTO users (id, name, username, password_hash, role_id, created_at)
          VALUES (?, 'Verifier', 'verify', 'x', 'admin', ?)`,
    args: [USER, new Date().toISOString()],
  });
  await raw.execute(
    "INSERT INTO fiscal_years (bs_label, start_ad, end_ad, active, status) VALUES ('2083/84','2026-07-17','2027-07-16',1,'open')",
  );
  raw.close();
});

afterAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      rmSync(`${DB_FILE}${suffix}`, { force: true });
    } catch {
      // a lingering handle on Windows: the unique name makes it harmless
    }
  }
});

describe("a purchase return against its bill", () => {
  let supplierId: string;
  let itemId: string;
  let purchaseId: string;

  it("buys 10 strips at 323.28 with 10 free", async () => {
    const { createSupplier } = await import("@/lib/repos/suppliers");
    const { createItem } = await import("@/lib/repos/items");
    const { createPurchase } = await import("@/lib/repos/purchases");
    supplierId = await createSupplier({
      name: "Sample Medical Suppliers",
      panNo: "",
      phone: "",
      address: "",
      contactPerson: "",
      terms: "",
      active: true,
    });
    itemId = await createItem({
      brandName: "Sample 625 Tab",
      genericName: "",
      category: "Medicine",
      manufacturer: "",
      minStockBaseQty: 0,
      controlledFlag: false,
      shape: "tablet",
      preferredSupplierId: supplierId,
      active: true,
      units: [
        { level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 0, isDefaultSelling: false },
        { level: 1, name: "Strip", factorToBase: 10, sellingRatePaisa: 0, isDefaultSelling: true },
        { level: 2, name: "Box", factorToBase: 100, sellingRatePaisa: 0, isDefaultSelling: false },
      ],
    });
    const res = await createPurchase({
      supplierId,
      supplierInvoiceNo: "INV-517",
      dateAd: DAY,
      dateBs: "2083-09-11",
      vatPaisa: 0,
      userId: USER,
      lines: [
        {
          itemId,
          batchNo: "1933",
          mfgDateAd: null,
          expiryDateAd: "2028-09-30",
          unitLevel: 1,
          factorToBase: 10,
          qty: 10,
          freeQty: 10,
          unitCostPaisa: 32328,
          discountPaisa: 0,
        },
      ],
    });
    purchaseId = res.id;
  });

  it("returns all 20 strips, credited at 3,233.00, against that bill", async () => {
    const { createPurchaseReturn, listPurchases, returnableBills } = await import("@/lib/repos/purchases");
    const { batchesForItem } = await import("@/lib/repos/batches");
    const { supplierLedger } = await import("@/lib/repos/suppliers");

    const [batch] = await batchesForItem(itemId);
    expect(batch!.remainingBaseQty).toBe(200);
    expect(batch!.costPaisaPerBase).toBe(1616); // 3,232.80 over 200 tablets

    const bills = await returnableBills();
    expect(bills.find((b) => b.id === purchaseId)!.lines[0]!.unitLevel).toBe(1);

    await createPurchaseReturn({
      supplierId,
      purchaseId,
      dateAd: DAY,
      dateBs: "2083-09-11",
      reason: "recall",
      lines: [{ batchId: batch!.id, itemId, baseQty: 200, costPaisa: 200 * 1616 }],
      creditPaisa: 323300,
      userId: USER,
    });

    const [after] = await batchesForItem(itemId);
    expect(after!.remainingBaseQty).toBe(0);

    const ledger = await supplierLedger(supplierId);
    expect(ledger.balancePaisa).toBe(323280 - 323300);
    expect(ledger.entries.at(-1)!.description).toBe("Return on bill #INV-517 (recall)");

    const row = (await listPurchases()).find((p) => p.id === purchaseId)!;
    expect(row.returnedPaisa).toBe(323300);
    expect((await returnableBills()).some((b) => b.id === purchaseId)).toBe(false);
  });

  it("books stock out at cost and the rounding apart, and still balances", async () => {
    const { accountTotals } = await import("@/lib/repos/ledger");
    const t = await accountTotals("2026-07-17", "2027-07-16");
    const stock = t.get("sys:stock")!;
    expect(stock.drPaisa - stock.crPaisa).toBe(323280 - 323200);
    const round = t.get("sys:round_off")!;
    expect(round.crPaisa - round.drPaisa).toBe(100);
    let dr = 0;
    let cr = 0;
    for (const a of t.values()) {
      dr += a.drPaisa;
      cr += a.crPaisa;
    }
    expect(dr).toBe(cr);
  });

  it("refuses to return more than is left, and changes nothing", async () => {
    const { createPurchaseReturn, PurchaseReturnShortError } = await import("@/lib/repos/purchases");
    const { batchesForItem } = await import("@/lib/repos/batches");
    const { db } = await import("@/lib/db");
    const [batch] = await batchesForItem(itemId);
    const before = Number((await db().execute("SELECT COUNT(*) n FROM purchase_returns")).rows[0]!.n);
    await expect(
      createPurchaseReturn({
        supplierId,
        purchaseId,
        dateAd: DAY,
        dateBs: "2083-09-11",
        reason: "recall",
        lines: [{ batchId: batch!.id, itemId, baseQty: 10, costPaisa: 16160 }],
        userId: USER,
      }),
    ).rejects.toBeInstanceOf(PurchaseReturnShortError);
    const after = Number((await db().execute("SELECT COUNT(*) n FROM purchase_returns")).rows[0]!.n);
    expect(after).toBe(before);
  });
});

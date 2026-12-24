/**
 * Items that are switched off (owner, 2083-09-09; 0044): the Items tab lists
 * them only when Settings → Company says so, off until ticked, and a database
 * without 0044 reads as off instead of failing.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, `inactive-items.${process.pid}-${Date.now()}.db`);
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

let raw: Client;
const migDir = join(__dirname, "..", "db", "migrations");
const files = readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort();

async function migrate(upTo: (name: string) => boolean) {
  for (const f of files.filter(upTo)) {
    for (const stmt of splitStatements(readFileSync(join(migDir, f), "utf8"))) await raw.execute(stmt);
  }
}

afterAll(() => {
  raw?.close();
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
  raw = createClient({ url: `file:${DB_FILE}` });
  // everything before 0044 first
  await migrate((f) => f < "0044");
  await raw.execute("INSERT INTO company (id, name, updated_at) VALUES (1, 'Sample Clinic', 't')");
});

describe("Items that are switched off", () => {
  it("are not listed before 0044 is on the database, and nothing fails", async () => {
    const { getShowInactiveItems } = await import("@/lib/repos/company");
    expect(await getShowInactiveItems()).toBe(false);
  });

  it("are not listed until ticked, and the choice is kept", async () => {
    await migrate((f) => f >= "0044");
    const { getShowInactiveItems, setShowInactiveItems, getPercentDiscountMethod } = await import("@/lib/repos/company");
    expect(await getShowInactiveItems()).toBe(false);
    await setShowInactiveItems(true);
    expect(await getShowInactiveItems()).toBe(true);
    await setShowInactiveItems(false);
    expect(await getShowInactiveItems()).toBe(false);
    // the other settings on the same row are untouched
    expect(await getPercentDiscountMethod()).toBe("of_subtotal");
  });

  it("decide what the Items list holds; the counter's list is never affected", async () => {
    const { createItem, listItems } = await import("@/lib/repos/items");
    const base = {
      genericName: "", category: "Medicine" as const, manufacturer: "", minStockBaseQty: 0, controlledFlag: false,
      preferredSupplierId: null, shape: "tablet" as const,
      units: [{ level: 0, name: "Tablet", factorToBase: 1, sellingRatePaisa: 100, isDefaultSelling: true }],
    };
    await createItem({ ...base, brandName: "Sample On", active: true });
    await createItem({ ...base, brandName: "Sample Off", active: false });
    const { getShowInactiveItems, setShowInactiveItems } = await import("@/lib/repos/company");
    const names = async () => (await listItems(await getShowInactiveItems())).map((i) => i.brandName);
    expect(await names()).toEqual(["Sample On"]);
    await setShowInactiveItems(true);
    expect(await names()).toEqual(["Sample Off", "Sample On"]);
    expect((await listItems()).map((i) => i.brandName)).toEqual(["Sample On"]);
  });
});

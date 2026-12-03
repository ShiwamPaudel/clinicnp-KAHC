/**
 * Bills already made follow the lab catalogue while results are still to be
 * entered (owner, 2083-08-16): a test added to a profile goes onto the order,
 * a test taken out comes off unless a result was typed, a rename follows,
 * and approved work is never touched.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@libsql/client";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ulid } from "ulid";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, `lab-follow.${process.pid}-${Date.now()}.db`);
process.env.TURSO_DATABASE_URL = `file:${DB_FILE}`;
process.env.TURSO_AUTH_TOKEN = "";

const TODAY_AD = "2026-11-22";
const TODAY_BS = "2083-08-06";
const TECH = { id: "u1", name: "Anita" };

function splitStatements(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

afterAll(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      rmSync(`${DB_FILE}${suffix}`, { force: true });
    } catch {
      /* a lingering handle on Windows */
    }
  }
});

const ids: Record<string, string> = {};
let patientId = "";
let blood = "";
let urine = "";
const range = { refText: "", refLow: null, refHigh: null, criticalLow: null, criticalHigh: null, overrides: [] };

async function test(name: string, sampleTypeId: string) {
  const { saveTest } = await import("@/lib/repos/lab-catalog");
  return (
    await saveTest({
      name, shortCode: "", departmentId: null, sampleTypeId, method: "", description: "",
      resultType: "numeric", unit: "", selectOptions: [], defaultRemarks: "", tatHours: null, sortOrder: 0,
      active: true, billable: true, ratePaisa: 10000, vatApplicable: false, parameters: [], ...range,
    })
  ).id;
}

async function profile(testIds: string[], name = "Panel", id?: string) {
  const { saveProfile } = await import("@/lib/repos/lab-catalog");
  return (await saveProfile({ id, name, shortCode: "", departmentId: null, active: true, ratePaisa: 30000, vatApplicable: false, testIds })).id;
}

async function billProfile(): Promise<string> {
  const { listProfiles } = await import("@/lib/repos/lab-catalog");
  const serviceId = (await listProfiles("profile")).find((p) => p.id === ids.panel)!.serviceId;
  const { ingestBill } = await import("@/lib/repos/bills");
  const billId = ulid();
  await ingestBill({
    id: billId, dateBs: TODAY_BS, dateAd: TODAY_AD, patientName: "", paymentMethod: "cash", tenderedPaisa: 0,
    paidNowPaisa: undefined, paidNowMethod: "cash", billDiscountPaisa: 0, lines: [],
    serviceLines: [{
      id: ulid(), serviceId, qty: 1, ratePaisa: 30000, rateOverridden: false, discountPaisa: 0,
      doctorId: null, labPartnerId: null, followupApplied: false,
    }],
    patientId, labReportToken: undefined, userId: "u1", clientCreatedAt: new Date().toISOString(),
  });
  const { orderIdForBill } = await import("@/lib/repos/lab-orders");
  return (await orderIdForBill(billId))!;
}

beforeAll(async () => {
  const { __resetDbForTests } = await import("@/lib/db");
  __resetDbForTests();
  const raw = createClient({ url: `file:${DB_FILE}` });
  const migDir = join(__dirname, "..", "db", "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of splitStatements(readFileSync(join(migDir, f), "utf8"))) await raw.execute(stmt);
  }
  await raw.execute("INSERT INTO users (id, name, username, password_hash, role_id, created_at) VALUES ('u1','Anita','u1','x','front_desk','t')");
  await raw.execute("INSERT INTO company (id, name, module_clinic, module_lab, updated_at) VALUES (1, 'Follow Check', 1, 1, 't')");
  await raw.execute(
    "INSERT INTO fiscal_years (bs_label, start_ad, end_ad, active, status) VALUES ('2083/84','2026-07-17','2027-07-16',1,'open')",
  );
  raw.close();

  const { createPatient } = await import("@/lib/repos/patients");
  const { saveSampleType } = await import("@/lib/repos/lab-catalog");
  patientId = (
    await createPatient({
      name: "Ram Thapa", sex: "m", ageValue: 50, ageUnit: "y", ageAsOfAd: TODAY_AD, dobAd: null,
      phone: "9842000001", address: "Itahari", userId: "u1",
    })
  ).id;
  blood = await saveSampleType({ name: "Blood", colorHex: "#7c3aed", sortOrder: 0, active: true });
  urine = await saveSampleType({ name: "Urine", colorHex: "#eab308", sortOrder: 1, active: true });
  ids.a = await test("Test A", blood);
  ids.b = await test("Test B", blood);
  ids.c = await test("Test C", blood);
  ids.u = await test("Urine D", urine);
  ids.panel = await profile([ids.a, ids.b, ids.c]);
});

describe("a bill waiting for results follows the catalogue", () => {
  it("takes a test added to the profile, drops one taken out, and follows a rename", async () => {
    const orderId = await billProfile();
    const { getOrder, syncOpenOrdersToCatalogue, saveResults, collectSample } = await import("@/lib/repos/lab-orders");
    const before = (await getOrder(orderId))!;
    expect(before.results.map((r) => r.testName)).toEqual(["Test A", "Test B", "Test C"]);

    // blood drawn; B gets a result typed (a draft); C has nothing yet
    await collectSample(before.samples[0]!.id, TECH);
    const b = before.results.find((r) => r.testName === "Test B")!;
    await saveResults(orderId, [{ resultId: b.id, technicianRemarks: "", values: [{ parameterId: null, value: "5", remarks: "" }] }], "draft", TECH);

    // the profile now: A renamed, B and C out, Urine D in
    const { db } = await import("@/lib/db");
    await db().execute({ sql: "UPDATE lab_tests SET name = 'Test A (new name)' WHERE id = ?", args: [ids.a!] });
    await profile([ids.a!, ids.u!], "Panel renamed", ids.panel);

    const sync = await syncOpenOrdersToCatalogue({ groupId: ids.panel });
    expect(sync).toEqual({ orders: 1, added: 1, removed: 1, updated: 1, keptWithResults: 1 });

    const after = (await getOrder(orderId))!;
    expect(after.results.map((r) => [r.testName, r.groupName, r.status]).sort()).toEqual([
      ["Test A (new name)", "Panel renamed", "pending"],
      ["Test B", "Panel", "draft"],
      ["Urine D", "Panel renamed", "pending"],
    ]);
    // Urine D needs a urine sample, which the order did not have
    expect(after.samples.map((s) => [s.sampleTypeName, s.status]).sort()).toEqual([
      ["Blood", "collected"],
      ["Urine", "waiting"],
    ]);

    // nothing more to do the second time
    expect((await syncOpenOrdersToCatalogue()).orders).toBe(0);
  });

  it("puts a new test on a sample already collected, and leaves approved results alone", async () => {
    await profile([ids.a!], "Panel", ids.panel);
    const orderId = await billProfile();
    const { getOrder, collectSample, syncOpenOrdersToCatalogue, refreshOrderStatus } = await import("@/lib/repos/lab-orders");
    const o = (await getOrder(orderId))!;
    await collectSample(o.samples[0]!.id, TECH);

    await profile([ids.a!, ids.b!], "Panel", ids.panel);
    expect((await syncOpenOrdersToCatalogue({ groupId: ids.panel })).added).toBe(1);
    const grown = (await getOrder(orderId))!;
    expect(grown.samples).toHaveLength(1);
    expect(grown.results.map((r) => [r.testName, r.sampleStatus])).toEqual([
      ["Test A (new name)", "collected"],
      ["Test B", "collected"],
    ]);
    const { db } = await import("@/lib/db");
    const ot = await db().execute({ sql: "SELECT status FROM lab_order_tests WHERE order_id = ? AND status <> 'cancelled'", args: [orderId] });
    expect(ot.rows.map((r) => r.status)).toEqual(["sample_collected", "sample_collected"]);

    // both approved (as Approval would leave them): nothing open, nothing touched
    await db().execute({ sql: "UPDATE lab_results SET status = 'approved' WHERE order_id = ? AND status <> 'cancelled'", args: [orderId] });
    await refreshOrderStatus(orderId);
    await db().execute({ sql: "UPDATE lab_tests SET name = 'Test A again' WHERE id = ?", args: [ids.a!] });
    await profile([ids.a!], "Panel", ids.panel);
    // only the first bill (still open) follows; this one has nothing open
    expect((await syncOpenOrdersToCatalogue()).orders).toBe(1);
    expect((await getOrder(orderId))!.results.map((r) => r.testName)).toEqual(["Test A (new name)", "Test B"]);
  });

  it("adds a new test to an approved report, however old, and never takes an approved one off (owner, 2083-08-17)", async () => {
    const { db } = await import("@/lib/db");
    const { getOrder, syncOpenOrdersToCatalogue } = await import("@/lib/repos/lab-orders");
    // the approved order from the test before: A and B approved, billed weeks ago
    const row = (await db().execute("SELECT id FROM lab_orders ORDER BY order_no DESC LIMIT 1")).rows[0]!;
    const orderId = row.id as string;
    expect((await getOrder(orderId))!.status).toBe("approved");
    await db().execute({ sql: "UPDATE lab_orders SET date_ad = '2026-01-05' WHERE id = ?", args: [orderId] });

    await profile([ids.a!, ids.b!, ids.c!], "Panel", ids.panel);
    const sync = await syncOpenOrdersToCatalogue({ groupId: ids.panel });
    expect(sync.added).toBeGreaterThanOrEqual(1);
    const after = (await getOrder(orderId))!;
    expect(after.results.map((r) => [r.testName, r.status])).toEqual([
      ["Test A (new name)", "approved"],
      ["Test B", "approved"],
      ["Test C", "pending"],
    ]);
    expect(after.status).toBe("result_pending");
    // its sample was already collected, so the new test can be entered straight away
    expect(after.results.find((r) => r.testName === "Test C")!.sampleStatus).toBe("collected");
    // the approved results keep the name they were approved with
    const { db: d2 } = await import("@/lib/db");
    await d2().execute({ sql: "UPDATE lab_tests SET name = 'Test B renamed' WHERE id = ?", args: [ids.b!] });
    await syncOpenOrdersToCatalogue({ groupId: ids.panel });
    expect((await getOrder(orderId))!.results.map((r) => r.testName)).toContain("Test B");

    // taking a test out never touches an approved result
    await profile([ids.a!], "Panel", ids.panel);
    await syncOpenOrdersToCatalogue({ groupId: ids.panel });
    expect((await getOrder(orderId))!.results.map((r) => [r.testName, r.status])).toEqual([
      ["Test A (new name)", "approved"],
      ["Test B", "approved"],
    ]);
    expect((await getOrder(orderId))!.status).toBe("approved");
  });

  it("moves an approved test into the profile it now belongs to, keeping its result (owner 2083-08-17)", async () => {
    const { saveProfile, listProfiles } = await import("@/lib/repos/lab-catalog");
    const { db } = await import("@/lib/db");
    const { getOrder, syncOpenOrdersToCatalogue, refreshOrderStatus, orderIdForBill } = await import("@/lib/repos/lab-orders");
    // a package: a "Bones" profile with Test A, and Test D billed in it on its own
    const bones = await profile([ids.a!], "Bones");
    const pkgFields = { kind: "package" as const, name: "Whole Body", shortCode: "", departmentId: null, active: true, ratePaisa: 90000, vatApplicable: false };
    const pkg = (await saveProfile({ ...pkgFields, profileIds: [bones, ids.panel!], testIds: [ids.d ?? (ids.d = await test("Test D", blood))] })).id;
    const serviceId = (await listProfiles("package")).find((p) => p.id === pkg)!.serviceId;
    const { ingestBill } = await import("@/lib/repos/bills");
    const billId = ulid();
    await ingestBill({
      id: billId, dateBs: TODAY_BS, dateAd: TODAY_AD, patientName: "", paymentMethod: "cash", tenderedPaisa: 0,
      paidNowPaisa: undefined, paidNowMethod: "cash", billDiscountPaisa: 0, lines: [],
      serviceLines: [{ id: ulid(), serviceId, qty: 1, ratePaisa: 90000, rateOverridden: false, discountPaisa: 0, doctorId: null, labPartnerId: null, followupApplied: false }],
      patientId, labReportToken: undefined, userId: "u1", clientCreatedAt: new Date().toISOString(),
    });
    const orderId = (await orderIdForBill(billId))!;
    const before = (await getOrder(orderId))!;
    expect(before.results.find((r) => r.testName === "Test D")!.groupName).toBe("");
    // every result entered and approved
    await db().execute({ sql: "UPDATE lab_results SET status = 'approved' WHERE order_id = ? AND status <> 'cancelled'", args: [orderId] });
    await refreshOrderStatus(orderId);

    // the catalogue now: Test D inside "Bones", no longer on its own in the package
    await profile([ids.a!, ids.d!], "Bones", bones);
    await saveProfile({ ...pkgFields, id: pkg, profileIds: [bones, ids.panel!], testIds: [] });
    const sync = await syncOpenOrdersToCatalogue({ groupId: pkg });
    expect(sync.updated).toBeGreaterThanOrEqual(1);

    const after = (await getOrder(orderId))!;
    const d = after.results.filter((r) => r.testName === "Test D");
    // once, approved as it was, now printing in the Bones table right after Test A
    expect(d.map((r) => [r.groupName, r.status])).toEqual([["Bones", "approved"]]);
    const bonesRows = after.results.filter((r) => r.groupName === "Bones").map((r) => r.testName);
    expect(bonesRows).toEqual(["Test A again", "Test D"]);
    expect(after.status).toBe("approved");
  });

  it("carries a profile's note to reports already made, and a package save leaves it alone (0041)", async () => {
    const { saveProfile, listProfiles } = await import("@/lib/repos/lab-catalog");
    const { getOrder } = await import("@/lib/repos/lab-orders");
    const { db } = await import("@/lib/db");
    // the approved order billed with "Bones" in the test before
    const orderId = (await db().execute("SELECT id FROM lab_orders ORDER BY order_no DESC LIMIT 1")).rows[0]!.id as string;
    const bones = (await listProfiles("profile")).find((p) => p.name === "Bones")!;
    expect(bones.description).toBe("");
    await saveProfile({ id: bones.id, name: "Bones", shortCode: "", departmentId: null, active: true, ratePaisa: 30000, vatApplicable: false, testIds: bones.testIds, description: "  Fasting sample preferred.  " });
    expect((await listProfiles("profile")).find((p) => p.id === bones.id)!.description).toBe("Fasting sample preferred.");
    // the report already made reads it, with nothing else changed
    const after = (await getOrder(orderId))!;
    expect(after.results.filter((r) => r.groupName === "Bones").every((r) => r.groupNote === "Fasting sample preferred.")).toBe(true);
    expect(after.status).toBe("approved");
    // a save without a note (as the package screen sends) keeps it
    await saveProfile({ id: bones.id, name: "Bones", shortCode: "", departmentId: null, active: true, ratePaisa: 30000, vatApplicable: false, testIds: bones.testIds });
    expect((await listProfiles("profile")).find((p) => p.id === bones.id)!.description).toBe("Fasting sample preferred.");
  });
});

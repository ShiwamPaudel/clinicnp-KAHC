/**
 * db/import-lab-catalogue.ts: this install's lab catalogue made exactly
 * another install's (KAHC from NOA, owner 2083-08-18). The "other install"
 * here is a copy of this scratch catalogue, changed the ways NOA's differs.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type Client } from "@libsql/client";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ulid } from "ulid";
import {
  planCatalogueImport,
  compareCatalogue,
  readCatalogueFile,
  ImportStop,
  CATALOGUE_TABLES,
  type CatalogueFile,
  type Row,
} from "../db/import-lab-catalogue";

const __dirname = dirname(fileURLToPath(import.meta.url));
const STAMP = `${process.pid}-${Date.now()}`;
const DB_FILE = join(__dirname, `lab-import.${STAMP}.db`);
const SRC_FILE = join(__dirname, `lab-import-source.${STAMP}.json`);
process.env.TURSO_DATABASE_URL = `file:${DB_FILE}`;
process.env.TURSO_AUTH_TOKEN = "";

const TODAY_AD = "2026-11-22";
const TODAY_BS = "2083-08-06";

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
  raw?.close();
  for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, SRC_FILE, `${SRC_FILE}.sha256`]) {
    try {
      rmSync(f, { force: true });
    } catch {
      /* a lingering handle on Windows */
    }
  }
});

let raw: Client;
const ids: Record<string, string> = {};
const range = { refText: "", refLow: null, refHigh: null, criticalLow: null, criticalHigh: null, overrides: [] };

async function test(name: string, sampleTypeId: string, ratePaisa = 10000) {
  const { saveTest } = await import("@/lib/repos/lab-catalog");
  return (
    await saveTest({
      name, shortCode: "", departmentId: null, sampleTypeId, method: "", description: "",
      resultType: "numeric", unit: "", selectOptions: [], defaultRemarks: "", tatHours: null, sortOrder: 0,
      active: true, billable: true, ratePaisa, vatApplicable: false, parameters: [], ...range,
    })
  ).id;
}

async function rows(sql: string, args: (string | number)[] = []): Promise<Row[]> {
  const rs = await raw.execute({ sql, args });
  return rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i] as unknown])));
}

/** This install's catalogue, as an export of it would be. */
async function exportHere(): Promise<CatalogueFile> {
  const tables: Record<string, Row[]> = {};
  const columns: Record<string, string[]> = {};
  for (const t of CATALOGUE_TABLES) {
    tables[t] = await rows(`SELECT * FROM "${t}" ORDER BY rowid`);
    columns[t] = (await rows(`PRAGMA table_info("${t}")`)).map((r) => String(r.name));
  }
  // like the real export: the letterhead stays each clinic's own
  columns.lab_settings = columns.lab_settings!.filter((c) => c !== "header_image" && c !== "footer_image");
  tables.lab_settings = tables.lab_settings!.map(({ header_image: _h, footer_image: _f, ...r }) => r);
  return { what: "test catalogue", source: "scratch", exportedAt: new Date().toISOString(), columns, tables };
}

function writeSource(src: CatalogueFile): string {
  const text = JSON.stringify(src);
  writeFileSync(SRC_FILE, text);
  writeFileSync(`${SRC_FILE}.sha256`, `${createHash("sha256").update(text).digest("hex")}  lab-import-source.json\n`);
  return SRC_FILE;
}

let source: CatalogueFile;
const NEW_B = ulid();
const NEW_B_SERVICE = ulid();
const NEW_T = ulid();
const NEW_T_SERVICE = ulid();

beforeAll(async () => {
  const { __resetDbForTests } = await import("@/lib/db");
  __resetDbForTests();
  raw = createClient({ url: `file:${DB_FILE}` });
  const migDir = join(__dirname, "..", "db", "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of splitStatements(readFileSync(join(migDir, f), "utf8"))) await raw.execute(stmt);
  }
  await raw.execute("INSERT INTO users (id, name, username, password_hash, role_id, created_at) VALUES ('u1','Anita','u1','x','front_desk','t')");
  await raw.execute("INSERT INTO company (id, name, module_clinic, module_lab, updated_at) VALUES (1, 'Import Check', 1, 1, 't')");
  await raw.execute("INSERT INTO fiscal_years (bs_label, start_ad, end_ad, active, status) VALUES ('2083/84','2026-07-17','2027-07-16',1,'open')");

  const { saveSampleType, saveProfile, listProfiles } = await import("@/lib/repos/lab-catalog");
  const blood = await saveSampleType({ name: "Blood", colorHex: "#7c3aed", sortOrder: 0, active: true });
  for (const n of ["A", "B", "C", "X", "Y", "Unused", "Old"]) ids[n] = await test(`Test ${n}`, blood);
  ids.panel = (await saveProfile({ name: "Panel", shortCode: "", departmentId: null, active: true, ratePaisa: 30000, vatApplicable: false, testIds: [ids.A!, ids.B!, ids.C!] })).id;
  ids.pkg = (
    await saveProfile({
      name: "Checkup", shortCode: "", departmentId: null, active: true, ratePaisa: 90000, vatApplicable: false, kind: "package",
      testIds: [ids.X!], profileIds: [ids.panel!],
    })
  ).id;
  await raw.execute({
    sql: "INSERT INTO lab_signatories (id, name, description, image, sort_order, active, created_at, updated_at) VALUES (?, 'Dr Sign', 'Pathologist', 'data:image/png;base64,OLD', 0, 1, 't', 't')",
    args: [(ids.sign = ulid())],
  });
  await raw.execute("UPDATE lab_settings SET header_image = 'data:image/png;base64,HEAD', footer_image = 'data:image/png;base64,FOOT', margin_top_mm = 40 WHERE id = 1");

  // Test Old is billed: it has past results, so it cannot be deleted
  const { createPatient } = await import("@/lib/repos/patients");
  const patientId = (
    await createPatient({ name: "Ram Thapa", sex: "m", ageValue: 50, ageUnit: "y", ageAsOfAd: TODAY_AD, dobAd: null, phone: "9842000001", address: "Itahari", userId: "u1" })
  ).id;
  const oldService = String((await rows("SELECT service_id FROM lab_tests WHERE id = ?", [ids.Old!]))[0]!.service_id);
  const { ingestBill } = await import("@/lib/repos/bills");
  await ingestBill({
    id: ulid(), dateBs: TODAY_BS, dateAd: TODAY_AD, patientName: "", paymentMethod: "cash", tenderedPaisa: 0,
    paidNowPaisa: undefined, paidNowMethod: "cash", billDiscountPaisa: 0, lines: [],
    serviceLines: [{ id: ulid(), serviceId: oldService, qty: 1, ratePaisa: 10000, rateOverridden: false, discountPaisa: 0, doctorId: null, labPartnerId: null, followupApplied: false }],
    patientId, labReportToken: undefined, userId: "u1", clientCreatedAt: new Date().toISOString(),
  });
  expect((await rows("SELECT COUNT(*) n FROM lab_results WHERE test_id = ?", [ids.Old!]))[0]!.n).toBe(1);
  expect((await listProfiles("package")).length).toBe(1);

  // The other install's catalogue: this one, changed
  const s = await exportHere();
  const T = s.tables;
  const svcOf = (testId: string) => String(T.lab_tests!.find((t) => t.id === testId)!.service_id);
  // Unused and Old are not there
  for (const n of ["Unused", "Old"]) {
    const sid = svcOf(ids[n]!);
    T.lab_tests = T.lab_tests!.filter((t) => t.id !== ids[n]);
    T.services = T.services!.filter((x) => x.id !== sid);
  }
  T.lab_test_group_items = T.lab_test_group_items!.filter((r) => r.test_id !== ids.Unused && r.test_id !== ids.Old);
  // Test B has another id there (matched by name), and a new service id
  const b = T.lab_tests!.find((t) => t.id === ids.B)!;
  T.services!.find((x) => x.id === b.service_id)!.id = NEW_B_SERVICE;
  b.id = NEW_B;
  b.service_id = NEW_B_SERVICE;
  b.description = "Fasting is not needed.";
  b.ref_text = "4-10";
  b.ref_low = 4;
  b.ref_high = 10;
  // a price change on Test A
  T.services!.find((x) => x.id === svcOf(ids.A!))!.rate_paisa = 55500;
  // Panel holds C then A (B taken out), with a note
  T.lab_test_group_items = T.lab_test_group_items!.filter((r) => r.group_id !== ids.panel);
  T.lab_test_group_items!.push({ id: ulid(), group_id: ids.panel, test_id: ids.C, sort_order: 0 }, { id: ulid(), group_id: ids.panel, test_id: ids.A, sort_order: 1 });
  T.lab_test_groups!.find((g) => g.id === ids.panel)!.description = "Panel note.";
  // a new test, and the package: Test Y 0, Panel 1, Test X 2, New Test 3
  const groupSvc = T.services!.find((x) => x.id === T.lab_tests!.find((t) => t.id === ids.A)!.service_id)!;
  T.services!.push({ ...groupSvc, id: NEW_T_SERVICE, name: "New Test", code: "nt", rate_paisa: 20000 });
  T.lab_tests!.push({ ...T.lab_tests!.find((t) => t.id === ids.A)!, id: NEW_T, service_id: NEW_T_SERVICE, name: "New Test", short_code: "nt" });
  T.lab_test_group_items = T.lab_test_group_items!.filter((r) => r.group_id !== ids.pkg);
  T.lab_test_group_profiles = [{ id: ulid(), group_id: ids.pkg, profile_id: ids.panel, sort_order: 1 }];
  T.lab_test_group_items!.push(
    { id: ulid(), group_id: ids.pkg, test_id: ids.Y, sort_order: 0 },
    { id: ulid(), group_id: ids.pkg, test_id: ids.X, sort_order: 2 },
    { id: ulid(), group_id: ids.pkg, test_id: NEW_T, sort_order: 3 },
  );
  // signatures: Dr Sign by name with a new image; a second signer
  const sign = T.lab_signatories![0]!;
  sign.id = ulid();
  sign.image = "data:image/png;base64,NEW";
  T.lab_signatories!.push({ ...sign, id: ulid(), name: "Second Signer", sort_order: 1 });
  // the report's settings
  Object.assign(T.lab_settings![0]!, { margin_top_mm: 30, margin_bottom_mm: 20, margin_x_mm: 15, page_note: "P", end_note: "E", last_page_note: "L", signatures_last_page_only: 1 });
  source = s;
});

describe("making the lab catalogue another install's", () => {
  it("refuses a file whose checksum does not match", () => {
    const path = writeSource(source);
    expect(readCatalogueFile(path).tables.lab_tests!.length).toBe(source.tables.lab_tests!.length);
    expect(() => readCatalogueFile(path, "0".repeat(64))).toThrow(ImportStop);
  });

  it("refuses a file with a column this install lacks, and writes nothing", async () => {
    const extra: CatalogueFile = { ...source, columns: { ...source.columns, lab_tests: [...source.columns.lab_tests!, "colour_code"] } };
    await expect(planCatalogueImport(raw, extra)).rejects.toThrow(/lab_tests here lacks colour_code/);
  });

  it("plans it: matched by id and name, the price, the KAHC-only rows", async () => {
    const plan = await planCatalogueImport(raw, source);
    const text = plan.lines.join("\n");
    expect(plan.counts.lab_tests).toMatchObject({ "matched by id": 4, "matched by name": 1, inserted: 1, deleted: 1, "switched off": 1 });
    expect(text).toContain("Test A: Rs 100.00 → Rs 555.00");
    expect(text).toContain("New Test: new at Rs 200.00");
    expect(text).toMatch(/Test Unused \(Rs 100\.00\): deleted, nothing points at it/);
    expect(text).toMatch(/Test Old: switched off and kept \(1 bill lines, 1 lab order tests, 1 past results\)/);
    expect(text).toContain("Test B: note on the report (empty) → \"Fasting is not needed.\"");
  });

  it("writes it all at once, and then it is the file's catalogue", async () => {
    const plan = await planCatalogueImport(raw, source);
    await raw.execute("PRAGMA foreign_keys = ON");
    await raw.batch(plan.statements, "write");
    expect((await raw.execute("PRAGMA foreign_key_check")).rows).toHaveLength(0);
    expect(await compareCatalogue(raw, source)).toEqual([]);
    // a second plan has nothing left to change
    const again = await planCatalogueImport(raw, source);
    expect(again.lines.join("\n")).toMatch(/2\. Price changes \(0\)[\s\S]*3\. Other changes.*\(0\)[\s\S]*4\. Only on this install \(\d+\)/);
  });

  it("kept this install's ids, matched Test B by name, and updated the price", async () => {
    const b = (await rows("SELECT * FROM lab_tests WHERE name = 'Test B'"))[0]!;
    expect(b.id).toBe(ids.B);
    expect(b.ref_text).toBe("4-10");
    const a = (await rows("SELECT s.rate_paisa FROM lab_tests t JOIN services s ON s.id = t.service_id WHERE t.id = ?", [ids.A!]))[0]!;
    expect(a.rate_paisa).toBe(55500);
    // the new test took the file's id, and a service in this install's lab group
    const n = (await rows("SELECT t.id, s.group_id, s.rate_paisa FROM lab_tests t JOIN services s ON s.id = t.service_id WHERE t.name = 'New Test'"))[0]!;
    expect(n.id).toBe(NEW_T);
    expect(n.group_id).toBe((await rows("SELECT service_group_id FROM lab_settings"))[0]!.service_group_id);
  });

  it("replaced the profile's tests and the package's order", async () => {
    const panel = await rows("SELECT test_id, sort_order FROM lab_test_group_items WHERE group_id = ? ORDER BY sort_order", [ids.panel!]);
    expect(panel.map((r) => r.test_id)).toEqual([ids.C, ids.A]);
    expect((await rows("SELECT description FROM lab_test_groups WHERE id = ?", [ids.panel!]))[0]!.description).toBe("Panel note.");
    const { packageContentsByService } = await import("@/lib/repos/services");
    const pkgService = String((await rows("SELECT service_id FROM lab_test_groups WHERE id = ?", [ids.pkg!]))[0]!.service_id);
    const contents = (await packageContentsByService()).get(pkgService) ?? [];
    expect(contents.map((c) => c.name)).toEqual(["Test Y", "Panel", "Test X", "New Test"]);
  });

  it("deleted the unused KAHC-only test and kept the one with past results, switched off", async () => {
    expect(await rows("SELECT id FROM lab_tests WHERE id = ?", [ids.Unused!])).toHaveLength(0);
    const old = (await rows("SELECT t.active, s.active AS service_active FROM lab_tests t JOIN services s ON s.id = t.service_id WHERE t.id = ?", [ids.Old!]))[0]!;
    expect(old).toEqual({ active: 0, service_active: 0 });
    expect(await rows("SELECT id FROM lab_test_group_items WHERE test_id = ?", [ids.Old!])).toHaveLength(0);
    expect((await rows("SELECT COUNT(*) n FROM lab_results WHERE test_id = ?", [ids.Old!]))[0]!.n).toBe(1);
  });

  it("copied the signatures and report settings, leaving the letterhead", async () => {
    const signs = await rows("SELECT id, name, image FROM lab_signatories ORDER BY sort_order");
    expect(signs.map((s) => s.name)).toEqual(["Dr Sign", "Second Signer"]);
    expect(signs[0]).toMatchObject({ id: ids.sign, image: "data:image/png;base64,NEW" });
    const st = (await rows("SELECT * FROM lab_settings"))[0]!;
    expect(st).toMatchObject({
      header_image: "data:image/png;base64,HEAD", footer_image: "data:image/png;base64,FOOT",
      margin_top_mm: 30, margin_bottom_mm: 20, margin_x_mm: 15, page_note: "P", end_note: "E", last_page_note: "L", signatures_last_page_only: 1,
    });
  });
});

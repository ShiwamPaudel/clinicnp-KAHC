/**
 * The referring doctor on a bill (0037, owner 2083-08-14), through the real
 * ingestBill on a file DB: picked from Settings → Doctors, kept on the bill
 * as the name it had that day, handed to the lab order's "Referred by", and
 * "Self" (stored empty) when nobody is picked. Idempotency still holds.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@libsql/client";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ulid } from "ulid";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_FILE = join(__dirname, `referred-by.${process.pid}-${Date.now()}.db`);
process.env.TURSO_DATABASE_URL = `file:${DB_FILE}`;
process.env.TURSO_AUTH_TOKEN = "";

const TODAY_AD = "2026-11-30";
const TODAY_BS = "2083-08-14";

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

let patientId = "";
let testServiceId = "";

beforeAll(async () => {
  const { __resetDbForTests } = await import("@/lib/db");
  __resetDbForTests();
  const raw = createClient({ url: `file:${DB_FILE}` });
  const migDir = join(__dirname, "..", "db", "migrations");
  for (const f of readdirSync(migDir).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of splitStatements(readFileSync(join(migDir, f), "utf8"))) await raw.execute(stmt);
  }
  await raw.execute(
    "INSERT INTO users (id, name, username, password_hash, role_id, created_at) VALUES ('u1', 'Anita', 'u1', 'x', 'front_desk', 't')",
  );
  await raw.execute("INSERT INTO company (id, name, module_clinic, module_lab, updated_at) VALUES (1, 'Ref Check', 1, 1, 't')");
  await raw.execute(
    "INSERT INTO fiscal_years (bs_label, start_ad, end_ad, active, status) VALUES ('2083/84','2026-07-17','2027-07-16',1,'open')",
  );
  await raw.execute(
    `INSERT INTO doctors (id, name, qualification, specialty, nmc_no, phone, share_basis, share_value, active, created_at, updated_at)
     VALUES ('docA', 'Dr. Sample Karki', 'MBBS', '', '', '', 'none', 0, 1, 't', 't')`,
  );
  raw.close();

  const { createPatient } = await import("@/lib/repos/patients");
  const { saveSampleType, saveTest } = await import("@/lib/repos/lab-catalog");
  const p = await createPatient({
    name: "Sample Patient", sex: "f", ageValue: 30, ageUnit: "y", ageAsOfAd: TODAY_AD, dobAd: null,
    phone: "9840000001", address: "Sample Tole", userId: "u1",
  });
  patientId = p.id;
  const serum = await saveSampleType({ name: "Serum", colorHex: "#dc2626", sortOrder: 0, active: true });
  const t = await saveTest({
    name: "Uric Acid", shortCode: "UA", departmentId: null, sampleTypeId: serum, method: "", description: "",
    resultType: "numeric", unit: "mg/dL", selectOptions: [], defaultRemarks: "", tatHours: null, sortOrder: 0,
    active: true, billable: true, ratePaisa: 30000, vatApplicable: false, parameters: [],
    refText: "", refLow: null, refHigh: null, criticalLow: null, criticalHigh: null, overrides: [],
  });
  const { db } = await import("@/lib/db");
  testServiceId = (await db().execute({ sql: "SELECT service_id FROM lab_tests WHERE id = ?", args: [t.id] })).rows[0]!
    .service_id as string;
});

async function billLab(id: string, referredByDoctorId?: string) {
  const { ingestBill } = await import("@/lib/repos/bills");
  return ingestBill({
    id, dateBs: TODAY_BS, dateAd: TODAY_AD, patientName: "", paymentMethod: "cash", tenderedPaisa: 0,
    billDiscountPaisa: 0, lines: [],
    serviceLines: [{
      id: ulid(), serviceId: testServiceId, qty: 1, ratePaisa: 30000, rateOverridden: false, discountPaisa: 0,
      doctorId: null, labPartnerId: null, followupApplied: false,
    }],
    patientId, referredByDoctorId, userId: "u1", clientCreatedAt: new Date().toISOString(),
  });
}

async function stored(billId: string) {
  const { db } = await import("@/lib/db");
  const b = (await db().execute({ sql: "SELECT referred_by_doctor_id, referred_by FROM bills WHERE id = ?", args: [billId] })).rows[0]!;
  const o = (await db().execute({ sql: "SELECT referred_by FROM lab_orders WHERE bill_id = ?", args: [billId] })).rows[0]!;
  return { doctorId: b.referred_by_doctor_id as string | null, bill: b.referred_by as string, order: o.referred_by as string };
}

describe("the referring doctor on a bill", () => {
  it("keeps the doctor picked, on the bill and on the lab order", async () => {
    const id = ulid();
    await billLab(id, "docA");
    expect(await stored(id)).toEqual({ doctorId: "docA", bill: "Dr. Sample Karki", order: "Dr. Sample Karki" });
    const { getBillDetail } = await import("@/lib/repos/bills");
    expect((await getBillDetail(id))!.referredBy).toBe("Dr. Sample Karki");
  });

  it("is Self (empty) when nobody was picked", async () => {
    const id = ulid();
    await billLab(id);
    expect(await stored(id)).toEqual({ doctorId: null, bill: "", order: "" });
  });

  it("reads a doctor the server does not know as Self, rather than refusing the bill", async () => {
    const id = ulid();
    await billLab(id, "no-such-doctor");
    expect(await stored(id)).toEqual({ doctorId: null, bill: "", order: "" });
  });

  it("keeps the name it had that day when the doctor is renamed later", async () => {
    const id = ulid();
    await billLab(id, "docA");
    const { db } = await import("@/lib/db");
    await db().execute("UPDATE doctors SET name = 'Dr. Sample Karki Sharma' WHERE id = 'docA'");
    expect((await stored(id)).bill).toBe("Dr. Sample Karki");
    await db().execute("UPDATE doctors SET name = 'Dr. Sample Karki' WHERE id = 'docA'");
  });

  it("is still saved once when the same bill is sent twice (Rules §1.8)", async () => {
    const id = ulid();
    const first = await billLab(id, "docA");
    const again = await billLab(id, "docA");
    expect(again.alreadyExisted).toBe(true);
    expect(again.invoiceNo).toBe(first.invoiceNo);
    const { db } = await import("@/lib/db");
    expect(Number((await db().execute({ sql: "SELECT COUNT(*) AS n FROM bills WHERE id = ?", args: [id] })).rows[0]!.n)).toBe(1);
  });
});

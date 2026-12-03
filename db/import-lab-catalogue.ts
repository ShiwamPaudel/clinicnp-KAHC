/**
 * import-lab-catalogue.ts — make this install's laboratory catalogue exactly
 * another install's (KAHC from NOA, owner 2083-08-18).
 *
 * Reads a read-only export of the other install's catalogue (`tables`,
 * `columns`, …, as `noa-lab-catalogue.json`) and makes this database's lab
 * catalogue the same: departments, sample types, tests and their values,
 * profiles and packages with their notes and order, the services that bill
 * them (prices, VAT), signatures, and the report's margins, notes and where
 * the signatures print. This install's report letterhead (header / footer
 * images), its lab service group, outside laboratories and every non-lab
 * service are left as they are.
 *
 * Matching: by id first, then, among rows not yet matched, by name (trimmed,
 * case-insensitive; a group also by kind; a test value within its matched
 * test). A matched row keeps its id and created_at; a new row takes the
 * source's id when that id is free here.
 *
 * Rows only this install has are deleted, unless a bill, booking, order,
 * result or report still points at them: those are switched off (with their
 * service, so they cannot be billed), taken out of every profile and package,
 * and listed with what points at them. A signature an old report names is
 * switched off, never deleted.
 *
 * Safety, because this runs against the live clinic:
 *   - the file's SHA-256 must match `<file>.sha256` (or --sha256 <hex>);
 *   - every column in the file must exist here, two unmatched rows here with
 *     one name stop it (both listed), and nothing is written after a stop;
 *   - dry run unless --yes; the dry run is also saved under .backups/;
 *   - --yes writes everything in one write batch: all of it or none of it;
 *   - afterwards it reads the catalogue back and compares it with the file
 *     (--check does only that).
 *
 *   pnpm db:import-lab-catalogue --from <noa-lab-catalogue.json>          (dry run)
 *   pnpm db:import-lab-catalogue --from <noa-lab-catalogue.json> --yes    (writes)
 *   pnpm db:import-lab-catalogue --from <noa-lab-catalogue.json> --check  (compare only)
 */
import { createClient, type Client, type InStatement, type InValue } from "@libsql/client";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { ulid } from "ulid";

export type Row = Record<string, unknown>;

export interface CatalogueFile {
  what?: string;
  source?: string;
  exportedAt?: string;
  columns: Record<string, string[]>;
  tables: Record<string, Row[]>;
}

/** A reason the import cannot go ahead; nothing has been written. */
export class ImportStop extends Error {
  constructor(public problems: string[]) {
    super(`The import stopped:\n  - ${problems.join("\n  - ")}`);
  }
}

export const CATALOGUE_TABLES = [
  "lab_departments",
  "lab_sample_types",
  "service_groups",
  "services",
  "lab_tests",
  "lab_test_parameters",
  "lab_test_groups",
  "lab_test_group_items",
  "lab_test_group_profiles",
  "lab_signatories",
  "lab_settings",
] as const;

/** Copied as they are from the file (after ids are mapped); see compareCatalogue. */
const TEST_FIELDS = [
  "name", "short_code", "department_id", "sample_type_id", "method", "description", "result_type", "unit",
  "select_options", "ref_text", "ref_low", "ref_high", "critical_low", "critical_high", "ref_overrides",
  "default_remarks", "tat_hours", "sort_order", "active", "formula", "decimals", "default_value",
];
const PARAM_FIELDS = [
  "test_id", "name", "unit", "result_type", "select_options", "ref_text", "ref_low", "ref_high", "critical_low",
  "critical_high", "ref_overrides", "default_remarks", "sort_order", "active", "formula", "decimals", "default_value",
];
const GROUP_FIELDS = ["name", "short_code", "department_id", "active", "kind", "description"];
const SERVICE_FIELDS = [
  "name", "code", "group_id", "rate_paisa", "doctor_required", "default_doctor_id", "outsourced",
  "default_lab_partner_id", "partner_cost_paisa", "keeps_file", "followup_days", "followup_rate_paisa",
  "vat_applicable", "sample_rate", "active", "sample_type",
];
const DEPT_FIELDS = ["name", "sort_order", "show_unit", "show_range", "active"];
const SAMPLE_FIELDS = ["name", "color_hex", "sort_order", "active"];
const SIGN_FIELDS = ["name", "description", "image", "sort_order", "active"];
const SETTINGS_FIELDS = [
  "margin_top_mm", "margin_bottom_mm", "margin_x_mm", "page_note", "end_note", "last_page_note",
  "signatures_last_page_only",
];

// ---------------------------------------------------------------------------
// the file
// ---------------------------------------------------------------------------

/** Reads the file and checks its SHA-256 (from `<file>.sha256` unless given). */
export function readCatalogueFile(path: string, expectedSha?: string): CatalogueFile {
  const bytes = readFileSync(path);
  const actual = createHash("sha256").update(bytes).digest("hex");
  let expected = (expectedSha ?? "").trim().toLowerCase();
  if (!expected && existsSync(`${path}.sha256`)) {
    expected = readFileSync(`${path}.sha256`, "utf8").trim().split(/\s+/)[0]!.toLowerCase();
  }
  if (!expected) throw new ImportStop([`no checksum to check ${path} against (put it in ${path}.sha256 or pass --sha256)`]);
  if (actual !== expected) throw new ImportStop([`the file's SHA-256 is ${actual}, expected ${expected}: not the file that was exported`]);
  const parsed = JSON.parse(bytes.toString("utf8")) as CatalogueFile;
  if (!parsed.tables || !parsed.columns) throw new ImportStop(["the file has no tables or columns"]);
  return parsed;
}

// ---------------------------------------------------------------------------
// matching
// ---------------------------------------------------------------------------

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

interface Match {
  /** source id → this install's id (matched rows only) */
  map: Map<string, string>;
  byId: number;
  byName: number;
  problems: string[];
}

/**
 * By id first; then, among rows not yet matched, by key. `scope` keeps a
 * match inside one parent (a test value within its test).
 */
function matchRows(
  table: string,
  src: Row[],
  here: Row[],
  key: (r: Row) => string,
  scope: (srcRow: Row) => ((hereRow: Row) => boolean) = () => () => true,
): Match {
  const out: Match = { map: new Map(), byId: 0, byName: 0, problems: [] };
  const hereById = new Map(here.map((r) => [String(r.id), r]));
  const taken = new Set<string>();
  for (const s of src) {
    const h = hereById.get(String(s.id));
    if (h && scope(s)(h)) {
      out.map.set(String(s.id), String(h.id));
      taken.add(String(h.id));
      out.byId++;
    }
  }
  const seeking = new Map<string, Row[]>();
  for (const s of src) {
    if (out.map.has(String(s.id))) continue;
    for (const h of here) {
      if (taken.has(String(h.id)) || key(h) !== key(s) || !scope(s)(h)) continue;
      const list = seeking.get(String(s.id)) ?? [];
      list.push(h);
      seeking.set(String(s.id), list);
    }
  }
  const claimedBy = new Map<string, string>();
  for (const s of src) {
    const cands = seeking.get(String(s.id));
    if (!cands?.length) continue;
    if (cands.length > 1) {
      out.problems.push(
        `${table}: this install has ${cands.length} unmatched rows named "${String(s.name ?? "").trim()}" (${cands.map((c) => c.id).join(", ")}); say which one is "${String(s.name ?? "").trim()}"`,
      );
      continue;
    }
    const h = cands[0]!;
    const other = claimedBy.get(String(h.id));
    if (other) {
      out.problems.push(`${table}: the file has two rows (${other}, ${s.id}) that only "${String(h.name ?? "").trim()}" (${h.id}) here could match`);
      continue;
    }
    claimedBy.set(String(h.id), String(s.id));
    out.map.set(String(s.id), String(h.id));
    taken.add(String(h.id));
    out.byName++;
  }
  return out;
}

export interface Here {
  tables: Record<string, Row[]>;
  labGroupId: string;
}

async function all(db: Client, sql: string, args: InValue[] = []): Promise<Row[]> {
  const rs = await db.execute({ sql, args });
  return rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i] as unknown])));
}

export async function readHere(db: Client): Promise<Here> {
  const tables: Record<string, Row[]> = {};
  for (const t of CATALOGUE_TABLES) {
    if (t === "services") continue;
    tables[t] = await all(db, `SELECT * FROM "${t}" ORDER BY rowid`);
  }
  // only the services that bill a lab test or group
  tables.services = await all(
    db,
    `SELECT * FROM services WHERE id IN (SELECT service_id FROM lab_tests UNION SELECT service_id FROM lab_test_groups) ORDER BY rowid`,
  );
  const settings = tables.lab_settings![0];
  let labGroupId = settings?.service_group_id ? String(settings.service_group_id) : "";
  if (!labGroupId || !tables.service_groups!.some((g) => g.id === labGroupId)) {
    labGroupId = String(tables.service_groups!.find((g) => norm(g.name) === "laboratory")?.id ?? "");
  }
  return { tables, labGroupId };
}

export interface Maps {
  dept: Map<string, string>;
  sample: Map<string, string>;
  test: Map<string, string>;
  param: Map<string, string>;
  group: Map<string, string>;
  sign: Map<string, string>;
  /** source service id → this install's service id */
  service: Map<string, string>;
  stats: Record<string, { byId: number; byName: number }>;
  problems: string[];
}

export function matchAll(src: CatalogueFile, here: Here): Maps {
  const S = src.tables;
  const H = here.tables;
  const dept = matchRows("lab_departments", S.lab_departments ?? [], H.lab_departments!, (r) => norm(r.name));
  const sample = matchRows("lab_sample_types", S.lab_sample_types ?? [], H.lab_sample_types!, (r) => norm(r.name));
  const test = matchRows("lab_tests", S.lab_tests ?? [], H.lab_tests!, (r) => norm(r.name));
  const param = matchRows(
    "lab_test_parameters",
    S.lab_test_parameters ?? [],
    H.lab_test_parameters!,
    (r) => norm(r.name),
    (s) => (h) => test.map.get(String(s.test_id)) === String(h.test_id),
  );
  const group = matchRows(
    "lab_test_groups",
    S.lab_test_groups ?? [],
    H.lab_test_groups!,
    (r) => `${norm(r.kind)}|${norm(r.name)}`,
  );
  const sign = matchRows("lab_signatories", S.lab_signatories ?? [], H.lab_signatories!, (r) => norm(r.name));
  const service = new Map<string, string>();
  const hereTest = new Map(H.lab_tests!.map((r) => [String(r.id), r]));
  const hereGroup = new Map(H.lab_test_groups!.map((r) => [String(r.id), r]));
  for (const t of S.lab_tests ?? []) {
    const k = test.map.get(String(t.id));
    if (k) service.set(String(t.service_id), String(hereTest.get(k)!.service_id));
  }
  for (const g of S.lab_test_groups ?? []) {
    const k = group.map.get(String(g.id));
    if (k) service.set(String(g.service_id), String(hereGroup.get(k)!.service_id));
  }
  const parts = { lab_departments: dept, lab_sample_types: sample, lab_tests: test, lab_test_parameters: param, lab_test_groups: group, lab_signatories: sign };
  return {
    dept: dept.map, sample: sample.map, test: test.map, param: param.map, group: group.map, sign: sign.map, service,
    stats: Object.fromEntries(Object.entries(parts).map(([k, m]) => [k, { byId: m.byId, byName: m.byName }])),
    problems: Object.values(parts).flatMap((m) => m.problems),
  };
}

// ---------------------------------------------------------------------------
// the plan
// ---------------------------------------------------------------------------

export interface Plan {
  statements: InStatement[];
  /** the dry run, in plain words */
  lines: string[];
  counts: Record<string, Record<string, number>>;
}

const rs = (paisa: unknown) => {
  const n = Number(paisa ?? 0);
  const [r, p] = (Math.abs(n) / 100).toFixed(2).split(".");
  return `Rs ${n < 0 ? "-" : ""}${r!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${p}`;
};
const shown = (v: unknown) => (v === null || v === undefined || v === "" ? "(empty)" : JSON.stringify(v));
/** As shown in the dry run: a long text cut short (the write itself is exact). */
const brief = (v: unknown) => {
  const t = shown(v);
  return t.length > 140 ? `${t.slice(0, 110)}…" (${String(v).length} characters)` : t;
};
/** Field names in plain words for the dry run. */
const FIELD_WORDS: Record<string, string> = {
  department_id: "department", sample_type_id: "sample type", select_options: "choices", ref_text: "reference",
  ref_low: "reference low", ref_high: "reference high", critical_low: "critical low", critical_high: "critical high",
  ref_overrides: "age / gender ranges", description: "note on the report", default_value: "default result",
  default_remarks: "default remarks", short_code: "short code", result_type: "result type", tat_hours: "hours to report",
  sort_order: "order", vat_applicable: "VAT", sample_type: "sample", page_note: "every-page note", end_note: "end note",
  last_page_note: "last page note", signatures_last_page_only: "signatures on the last page only",
  margin_top_mm: "top margin (mm)", margin_bottom_mm: "bottom margin (mm)", margin_x_mm: "side margins (mm)",
};
const same = (a: unknown, b: unknown) => {
  const x = a === undefined ? null : a;
  const y = b === undefined ? null : b;
  if (typeof x === "number" || typeof y === "number") return x !== null && y !== null ? Number(x) === Number(y) : x === y;
  return x === y;
};

function update(table: string, id: string, values: Row): InStatement {
  const cols = Object.keys(values);
  return {
    sql: `UPDATE "${table}" SET ${cols.map((c) => `"${c}" = ?`).join(", ")} WHERE id = ?`,
    args: [...cols.map((c) => values[c] as InValue), id],
  };
}
function insert(table: string, values: Row): InStatement {
  const cols = Object.keys(values);
  return {
    sql: `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    args: cols.map((c) => values[c] as InValue),
  };
}
const pick = (row: Row, fields: string[]) => Object.fromEntries(fields.map((f) => [f, row[f] ?? null]));

async function count(db: Client, sql: string, args: InValue[]): Promise<number> {
  return Number((await db.execute({ sql, args })).rows[0]![0] ?? 0);
}

/** What still points at a row only this install has. Empty = free to delete. */
async function referencesTo(db: Client, kind: string, id: string, serviceId?: string): Promise<string[]> {
  const out: string[] = [];
  const add = async (label: string, sql: string, args: InValue[]) => {
    const n = await count(db, sql, args);
    if (n) out.push(`${n} ${label}`);
  };
  if (serviceId) {
    await add("bill lines", "SELECT COUNT(*) FROM bill_service_lines WHERE service_id = ?", [serviceId]);
    await add("pre-booking lines", "SELECT COUNT(*) FROM prebooking_items WHERE service_id = ?", [serviceId]);
  }
  if (kind === "test") {
    await add("lab order tests", "SELECT COUNT(*) FROM lab_order_tests WHERE test_id = ?", [id]);
    await add("past results", "SELECT COUNT(*) FROM lab_results WHERE test_id = ?", [id]);
    await add("send-outs", "SELECT COUNT(*) FROM lab_sendouts WHERE test_id = ?", [id]);
  }
  if (kind === "group") await add("lab order tests", "SELECT COUNT(*) FROM lab_order_tests WHERE group_id = ?", [id]);
  if (kind === "param") await add("result values", "SELECT COUNT(*) FROM lab_result_values WHERE parameter_id = ?", [id]);
  if (kind === "dept") await add("lab order tests", "SELECT COUNT(*) FROM lab_order_tests WHERE department_id = ?", [id]);
  if (kind === "sample") {
    await add("lab order tests", "SELECT COUNT(*) FROM lab_order_tests WHERE sample_type_id = ?", [id]);
    await add("samples", "SELECT COUNT(*) FROM lab_samples WHERE sample_type_id = ?", [id]);
  }
  if (kind === "sign") {
    await add("lab orders", "SELECT COUNT(*) FROM lab_orders WHERE signatory_ids LIKE ?", [`%${id}%`]);
    await add("approvals", "SELECT COUNT(*) FROM lab_result_approvals WHERE signatory_ids LIKE ?", [`%${id}%`]);
  }
  return out;
}

export async function planCatalogueImport(db: Client, src: CatalogueFile, now = new Date().toISOString()): Promise<Plan> {
  const problems: string[] = [];
  // every column the file has must exist here
  for (const [t, cols] of Object.entries(src.columns)) {
    const have = new Set((await all(db, `PRAGMA table_info("${t}")`)).map((r) => String(r.name)));
    if (!have.size) {
      problems.push(`this install has no table ${t}`);
      continue;
    }
    const missing = cols.filter((c) => !have.has(c));
    if (missing.length) problems.push(`${t} here lacks ${missing.join(", ")} (the file has them): run this install's migrations first`);
  }
  if (problems.length) throw new ImportStop(problems);

  const here = await readHere(db);
  if (!here.labGroupId) throw new ImportStop(["this install has no lab service group (Settings → Laboratory, or a group named Laboratory)"]);
  const m = matchAll(src, here);
  if (m.problems.length) throw new ImportStop(m.problems);

  const S = src.tables;
  const H = here.tables;
  const lines: string[] = [];
  const counts: Record<string, Record<string, number>> = {};
  const bump = (t: string, k: string, n = 1) => {
    counts[t] ??= {};
    counts[t]![k] = (counts[t]![k] ?? 0) + n;
  };
  for (const [t, s] of Object.entries(m.stats)) {
    bump(t, "matched by id", s.byId);
    bump(t, "matched by name", s.byName);
  }

  // new ids: the source's when free here
  const used: Record<string, Set<string>> = {};
  const usedIn = (t: string) => (used[t] ??= new Set((t === "services" ? [] : H[t] ?? []).map((r) => String(r.id))));
  const serviceIdsHere = new Set((await all(db, "SELECT id FROM services")).map((r) => String(r.id)));
  for (const id of serviceIdsHere) usedIn("services").add(id);
  const newId = (t: string, srcId: string) => {
    const set = usedIn(t);
    const id = set.has(srcId) ? ulid() : srcId;
    set.add(id);
    return id;
  };
  const mapOrNew = (map: Map<string, string>, t: string, rows: Row[]) => {
    for (const r of rows) if (!map.has(String(r.id))) map.set(String(r.id), newId(t, String(r.id)));
  };
  const matchedDept = new Set(m.dept.values());
  const matchedSample = new Set(m.sample.values());
  const matchedTest = new Set(m.test.values());
  const matchedParam = new Set(m.param.values());
  const matchedGroup = new Set(m.group.values());
  const matchedSign = new Set(m.sign.values());
  mapOrNew(m.dept, "lab_departments", S.lab_departments ?? []);
  mapOrNew(m.sample, "lab_sample_types", S.lab_sample_types ?? []);
  mapOrNew(m.test, "lab_tests", S.lab_tests ?? []);
  mapOrNew(m.param, "lab_test_parameters", S.lab_test_parameters ?? []);
  mapOrNew(m.group, "lab_test_groups", S.lab_test_groups ?? []);
  mapOrNew(m.sign, "lab_signatories", S.lab_signatories ?? []);
  for (const r of [...(S.lab_tests ?? []), ...(S.lab_test_groups ?? [])]) {
    if (!m.service.has(String(r.service_id))) m.service.set(String(r.service_id), newId("services", String(r.service_id)));
  }
  const mapped = (map: Map<string, string>, v: unknown) => (v == null ? null : (map.get(String(v)) ?? null));

  const hereServices = new Map(H.services!.map((r) => [String(r.id), r]));
  const srcServices = new Map((S.services ?? []).map((r) => [String(r.id), r]));
  const deptName = new Map([...(S.lab_departments ?? [])].map((r) => [m.dept.get(String(r.id))!, String(r.name)]));
  for (const r of H.lab_departments!) if (!deptName.has(String(r.id))) deptName.set(String(r.id), String(r.name));
  const sampleName = new Map([...(S.lab_sample_types ?? [])].map((r) => [m.sample.get(String(r.id))!, String(r.name)]));
  for (const r of H.lab_sample_types!) if (!sampleName.has(String(r.id))) sampleName.set(String(r.id), String(r.name));

  // statements, in an order the foreign keys accept
  const del: InStatement[] = []; // memberships, values, tests, groups, services
  const upsertTop: InStatement[] = []; // departments, sample types, services
  const upsertMid: InStatement[] = []; // tests, values, groups
  const members: InStatement[] = [];
  const offs: InStatement[] = [];
  const delLast: InStatement[] = []; // departments, sample types, signatures
  const tail: InStatement[] = []; // signatures, settings

  const priceLines: string[] = [];
  const changeLines: string[] = [];
  const onlyHere: string[] = [];

  const describe = (label: string, before: Row, after: Row, fields: string[], names: Record<string, (v: unknown) => string> = {}) => {
    const diffs: string[] = [];
    for (const f of fields) {
      if (same(before[f], after[f])) continue;
      const fmt = names[f] ?? brief;
      if (f === "active") diffs.push(Number(after[f]) ? "switched on" : "switched off");
      else if (f === "image") diffs.push("image changed");
      else diffs.push(`${FIELD_WORDS[f] ?? f.replace(/_/g, " ")} ${fmt(before[f])} → ${fmt(after[f])}`);
    }
    return diffs.length ? `${label}: ${diffs.join("; ")}` : "";
  };
  const deptOf = (v: unknown) => (v == null ? "(none)" : (deptName.get(String(v)) ?? String(v)));
  const sampleOf = (v: unknown) => (v == null ? "(none)" : (sampleName.get(String(v)) ?? String(v)));

  // --- departments and sample types
  for (const [t, fields, rows, map, matched, hereRows] of [
    ["lab_departments", DEPT_FIELDS, S.lab_departments ?? [], m.dept, matchedDept, H.lab_departments!],
    ["lab_sample_types", SAMPLE_FIELDS, S.lab_sample_types ?? [], m.sample, matchedSample, H.lab_sample_types!],
  ] as const) {
    const hereById = new Map(hereRows.map((r) => [String(r.id), r]));
    for (const r of rows) {
      const id = map.get(String(r.id))!;
      const values = pick(r, [...fields]);
      if (matched.has(id)) {
        const d = describe(`${t === "lab_departments" ? "Department" : "Sample type"} ${r.name}`, hereById.get(id)!, values, [...fields]);
        if (d) {
          bump(t, "updated");
          changeLines.push(d);
        }
        upsertTop.push(update(t, id, { ...values, updated_at: now }));
      } else {
        bump(t, "inserted");
        changeLines.push(`${t === "lab_departments" ? "Department" : "Sample type"} ${r.name}: new`);
        upsertTop.push(insert(t, { id, ...values, created_at: now, updated_at: now }));
      }
    }
  }

  // --- services of tests and groups, then tests, values, groups
  const serviceRow = (srcServiceId: unknown): Row => {
    const s = srcServices.get(String(srcServiceId));
    if (!s) throw new ImportStop([`the file's service ${srcServiceId} is missing from its services table`]);
    return { ...pick(s, SERVICE_FIELDS), group_id: here.labGroupId };
  };
  const writeService = (label: string, srcServiceId: unknown) => {
    const id = m.service.get(String(srcServiceId))!;
    const values = serviceRow(srcServiceId);
    const before = hereServices.get(id);
    if (before) {
      if (!same(before.rate_paisa, values.rate_paisa)) priceLines.push(`${label}: ${rs(before.rate_paisa)} → ${rs(values.rate_paisa)}`);
      const d = describe(`${label} (its service)`, before, values, SERVICE_FIELDS.filter((f) => f !== "rate_paisa" && f !== "name"));
      if (d) changeLines.push(d);
      if (!same(before.rate_paisa, values.rate_paisa) || d) bump("services", "updated");
      upsertTop.push(update("services", id, { ...values, updated_at: now }));
    } else {
      bump("services", "inserted");
      priceLines.push(`${label}: new at ${rs(values.rate_paisa)}`);
      upsertTop.push(insert("services", { id, ...values, created_at: now, updated_at: now }));
    }
  };

  const hereTests = new Map(H.lab_tests!.map((r) => [String(r.id), r]));
  for (const t of S.lab_tests ?? []) {
    const id = m.test.get(String(t.id))!;
    writeService(String(t.name), t.service_id);
    const values = { ...pick(t, TEST_FIELDS), department_id: mapped(m.dept, t.department_id), sample_type_id: mapped(m.sample, t.sample_type_id) };
    if (matchedTest.has(id)) {
      const before = hereTests.get(id)!;
      const d = describe(`Test ${before.name}`, before, values, TEST_FIELDS, { department_id: deptOf, sample_type_id: sampleOf });
      if (d) {
        bump("lab_tests", "updated");
        changeLines.push(d);
      }
      upsertMid.push(update("lab_tests", id, { ...values, updated_at: now }));
    } else {
      bump("lab_tests", "inserted");
      changeLines.push(`Test ${t.name}: new`);
      upsertMid.push(insert("lab_tests", { id, service_id: m.service.get(String(t.service_id))!, ...values, created_at: now, updated_at: now }));
    }
  }
  const hereParams = new Map(H.lab_test_parameters!.map((r) => [String(r.id), r]));
  const srcTestName = new Map((S.lab_tests ?? []).map((t) => [String(t.id), String(t.name)]));
  for (const p of S.lab_test_parameters ?? []) {
    const id = m.param.get(String(p.id))!;
    const values = { ...pick(p, PARAM_FIELDS), test_id: mapped(m.test, p.test_id) };
    const label = `Value ${srcTestName.get(String(p.test_id))} / ${p.name}`;
    if (matchedParam.has(id)) {
      const d = describe(label, hereParams.get(id)!, values, PARAM_FIELDS.filter((f) => f !== "test_id"));
      if (d) {
        bump("lab_test_parameters", "updated");
        changeLines.push(d);
      }
      upsertMid.push(update("lab_test_parameters", id, { ...values, updated_at: now }));
    } else {
      bump("lab_test_parameters", "inserted");
      changeLines.push(`${label}: new`);
      upsertMid.push(insert("lab_test_parameters", { id, ...values, created_at: now, updated_at: now }));
    }
  }
  const hereGroups = new Map(H.lab_test_groups!.map((r) => [String(r.id), r]));
  for (const g of S.lab_test_groups ?? []) {
    const id = m.group.get(String(g.id))!;
    const kindWord = g.kind === "package" ? "Package" : "Profile";
    writeService(`${g.name} (${kindWord.toLowerCase()})`, g.service_id);
    const values = { ...pick(g, GROUP_FIELDS), department_id: mapped(m.dept, g.department_id) };
    if (matchedGroup.has(id)) {
      const d = describe(`${kindWord} ${hereGroups.get(id)!.name}`, hereGroups.get(id)!, values, GROUP_FIELDS, { department_id: deptOf });
      if (d) {
        bump("lab_test_groups", "updated");
        changeLines.push(d);
      }
      upsertMid.push(update("lab_test_groups", id, { ...values, updated_at: now }));
    } else {
      bump("lab_test_groups", "inserted");
      changeLines.push(`${kindWord} ${g.name}: new`);
      upsertMid.push(insert("lab_test_groups", { id, service_id: m.service.get(String(g.service_id))!, ...values, created_at: now, updated_at: now }));
    }
  }

  // --- memberships: each source group's rows replace this install's
  const nameOfTest = (id: string) => String(H.lab_tests!.find((r) => r.id === id)?.name ?? srcTestName.get([...m.test].find(([, v]) => v === id)?.[0] ?? "") ?? id);
  const srcGroupName = new Map((S.lab_test_groups ?? []).map((g) => [String(g.id), String(g.name)]));
  for (const g of S.lab_test_groups ?? []) {
    const gid = m.group.get(String(g.id))!;
    const items = (S.lab_test_group_items ?? []).filter((r) => r.group_id === g.id);
    const profs = (S.lab_test_group_profiles ?? []).filter((r) => r.group_id === g.id);
    const order = (rows: Row[], name: (r: Row) => string) =>
      [...rows].sort((a, b) => Number(a.sort_order) - Number(b.sort_order)).map((r) => `${Number(r.sort_order)}:${name(r)}`);
    const beforeOrder = [
      ...order(H.lab_test_group_items!.filter((r) => r.group_id === gid), (r) => nameOfTest(String(r.test_id))),
      ...order(H.lab_test_group_profiles!.filter((r) => r.group_id === gid), (r) => String(H.lab_test_groups!.find((x) => x.id === r.profile_id)?.name ?? r.profile_id)),
    ];
    const afterOrder = [
      ...order(items, (r) => srcTestName.get(String(r.test_id)) ?? String(r.test_id)),
      ...order(profs, (r) => srcGroupName.get(String(r.profile_id)) ?? String(r.profile_id)),
    ];
    if (beforeOrder.join("|") !== afterOrder.join("|")) {
      bump("lab_test_group_items / profiles", "groups whose contents or order change");
      const sorted = (xs: string[]) => [...xs].sort((a, b) => Number(a.split(":")[0]) - Number(b.split(":")[0])).map((x) => x.slice(x.indexOf(":") + 1));
      changeLines.push(`${g.kind === "package" ? "Package" : "Profile"} ${g.name} contents: [${sorted(beforeOrder).join(", ")}] → [${sorted(afterOrder).join(", ")}]`);
    }
    del.push({ sql: "DELETE FROM lab_test_group_items WHERE group_id = ?", args: [gid] });
    del.push({ sql: "DELETE FROM lab_test_group_profiles WHERE group_id = ?", args: [gid] });
    for (const r of items) members.push(insert("lab_test_group_items", { id: ulid(), group_id: gid, test_id: mapped(m.test, r.test_id), sort_order: r.sort_order }));
    for (const r of profs) members.push(insert("lab_test_group_profiles", { id: ulid(), group_id: gid, profile_id: mapped(m.group, r.profile_id), sort_order: r.sort_order }));
    bump("lab_test_group_items", "written", items.length);
    bump("lab_test_group_profiles", "written", profs.length);
  }

  // --- rows only this install has
  const keptTests = new Set<string>();
  const keptGroups = new Set<string>();
  for (const t of H.lab_tests!) {
    const id = String(t.id);
    if (matchedTest.has(id)) continue;
    const refs = await referencesTo(db, "test", id, String(t.service_id));
    del.push({ sql: "DELETE FROM lab_test_group_items WHERE test_id = ?", args: [id] });
    if (refs.length) {
      keptTests.add(id);
      bump("lab_tests", "switched off");
      onlyHere.push(`Test ${t.name}: switched off and kept (${refs.join(", ")}); taken out of every profile and package`);
      offs.push({ sql: "UPDATE lab_tests SET active = 0, updated_at = ? WHERE id = ?", args: [now, id] });
      offs.push({ sql: "UPDATE services SET active = 0, updated_at = ? WHERE id = ?", args: [now, String(t.service_id)] });
    } else {
      bump("lab_tests", "deleted");
      onlyHere.push(`Test ${t.name}${Number(t.active) ? "" : " (off)"} (${rs(hereServices.get(String(t.service_id))?.rate_paisa)}): deleted, nothing points at it`);
      del.push({ sql: "DELETE FROM lab_test_parameters WHERE test_id = ?", args: [id] });
      del.push({ sql: "DELETE FROM lab_partner_prices WHERE test_id = ?", args: [id] });
      del.push({ sql: "DELETE FROM lab_tests WHERE id = ?", args: [id] });
      del.push({ sql: "DELETE FROM services WHERE id = ?", args: [String(t.service_id)] });
      bump("services", "deleted");
    }
  }
  for (const p of H.lab_test_parameters!) {
    const id = String(p.id);
    if (matchedParam.has(id) || !matchedTest.has(String(p.test_id))) continue;
    const refs = await referencesTo(db, "param", id);
    const label = `Value ${hereTests.get(String(p.test_id))?.name} / ${p.name}`;
    if (refs.length) {
      bump("lab_test_parameters", "switched off");
      onlyHere.push(`${label}: switched off and kept (${refs.join(", ")})`);
      offs.push({ sql: "UPDATE lab_test_parameters SET active = 0, updated_at = ? WHERE id = ?", args: [now, id] });
    } else {
      bump("lab_test_parameters", "deleted");
      onlyHere.push(`${label}: deleted, nothing points at it`);
      del.push({ sql: "DELETE FROM lab_test_parameters WHERE id = ?", args: [id] });
    }
  }
  for (const g of H.lab_test_groups!) {
    const id = String(g.id);
    if (matchedGroup.has(id)) continue;
    const refs = await referencesTo(db, "group", id, String(g.service_id));
    const kindWord = g.kind === "package" ? "Package" : "Profile";
    del.push({ sql: "DELETE FROM lab_test_group_profiles WHERE profile_id = ?", args: [id] });
    if (refs.length) {
      keptGroups.add(id);
      bump("lab_test_groups", "switched off");
      onlyHere.push(`${kindWord} ${g.name}: switched off and kept (${refs.join(", ")}); taken out of every package`);
      offs.push({ sql: "UPDATE lab_test_groups SET active = 0, updated_at = ? WHERE id = ?", args: [now, id] });
      offs.push({ sql: "UPDATE services SET active = 0, updated_at = ? WHERE id = ?", args: [now, String(g.service_id)] });
    } else {
      bump("lab_test_groups", "deleted");
      onlyHere.push(`${kindWord} ${g.name} (${rs(hereServices.get(String(g.service_id))?.rate_paisa)}): deleted, nothing points at it`);
      del.push({ sql: "DELETE FROM lab_test_group_items WHERE group_id = ?", args: [id] });
      del.push({ sql: "DELETE FROM lab_test_group_profiles WHERE group_id = ?", args: [id] });
      del.push({ sql: "DELETE FROM lab_test_groups WHERE id = ?", args: [id] });
      del.push({ sql: "DELETE FROM services WHERE id = ?", args: [String(g.service_id)] });
      bump("services", "deleted");
    }
  }
  // departments and sample types: also kept while a kept test or group uses them
  for (const [t, kind, rows, matched, word] of [
    ["lab_departments", "dept", H.lab_departments!, matchedDept, "Department"],
    ["lab_sample_types", "sample", H.lab_sample_types!, matchedSample, "Sample type"],
  ] as const) {
    for (const r of rows) {
      const id = String(r.id);
      if (matched.has(id)) continue;
      const refs = await referencesTo(db, kind, id);
      const col = kind === "dept" ? "department_id" : "sample_type_id";
      const keptUsers = [
        ...H.lab_tests!.filter((x) => keptTests.has(String(x.id)) && x[col] === id).map((x) => `test ${x.name}`),
        ...(kind === "dept" ? H.lab_test_groups!.filter((x) => keptGroups.has(String(x.id)) && x.department_id === id).map((x) => `group ${x.name}`) : []),
      ];
      if (keptUsers.length) refs.push(`used by the kept ${keptUsers.join(", ")}`);
      if (refs.length) {
        bump(t, "switched off");
        onlyHere.push(`${word} ${r.name}: switched off and kept (${refs.join(", ")})`);
        offs.push({ sql: `UPDATE "${t}" SET active = 0, updated_at = ? WHERE id = ?`, args: [now, id] });
      } else {
        bump(t, "deleted");
        onlyHere.push(`${word} ${r.name}: deleted, nothing points at it`);
        delLast.push({ sql: `DELETE FROM "${t}" WHERE id = ?`, args: [id] });
      }
    }
  }

  // --- signatures
  const hereSign = new Map(H.lab_signatories!.map((r) => [String(r.id), r]));
  for (const s of S.lab_signatories ?? []) {
    const id = m.sign.get(String(s.id))!;
    const values = pick(s, SIGN_FIELDS);
    if (matchedSign.has(id)) {
      const d = describe(`Signature ${hereSign.get(id)!.name}`, hereSign.get(id)!, values, SIGN_FIELDS);
      if (d) {
        bump("lab_signatories", "updated");
        changeLines.push(d);
      }
      tail.push(update("lab_signatories", id, { ...values, updated_at: now }));
    } else {
      bump("lab_signatories", "inserted");
      changeLines.push(`Signature ${s.name}: new`);
      tail.push(insert("lab_signatories", { id, ...values, created_at: now, updated_at: now }));
    }
  }
  for (const r of H.lab_signatories!) {
    const id = String(r.id);
    if (matchedSign.has(id)) continue;
    const refs = await referencesTo(db, "sign", id);
    if (refs.length) {
      bump("lab_signatories", "switched off");
      onlyHere.push(`Signature ${r.name}: switched off and kept (${refs.join(", ")})`);
      offs.push({ sql: "UPDATE lab_signatories SET active = 0, updated_at = ? WHERE id = ?", args: [now, id] });
    } else {
      bump("lab_signatories", "deleted");
      onlyHere.push(`Signature ${r.name}: deleted, no report names it`);
      delLast.push({ sql: "DELETE FROM lab_signatories WHERE id = ?", args: [id] });
    }
  }

  // --- report settings (this install's letterhead and lab group stay)
  const srcSettings = (S.lab_settings ?? [])[0];
  if (srcSettings) {
    const values = pick(srcSettings, SETTINGS_FIELDS);
    const before = H.lab_settings![0] ?? {};
    const d = describe("Lab report settings", before, values, SETTINGS_FIELDS);
    if (d) {
      bump("lab_settings", "updated");
      changeLines.push(d);
    }
    tail.push(
      H.lab_settings!.length
        ? { sql: `UPDATE lab_settings SET ${SETTINGS_FIELDS.map((f) => `"${f}" = ?`).join(", ")}, updated_at = ? WHERE id = 1`, args: [...SETTINGS_FIELDS.map((f) => values[f] as InValue), now] }
        : insert("lab_settings", { id: 1, service_group_id: here.labGroupId, ...values, updated_at: now }),
    );
  }

  // lab services billed by nothing (neither a test nor a group) are left alone
  const loose = await all(
    db,
    `SELECT name FROM services WHERE group_id = ? AND id NOT IN (SELECT service_id FROM lab_tests UNION SELECT service_id FROM lab_test_groups)`,
    [here.labGroupId],
  );

  lines.push(`Source: ${src.what ?? "catalogue"} (${src.source ?? "?"}), exported ${src.exportedAt ?? "?"}`);
  lines.push("");
  lines.push("1. Per table");
  for (const [t, c] of Object.entries(counts)) lines.push(`   ${t}: ${Object.entries(c).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ") || "nothing"}`);
  lines.push("");
  lines.push(`2. Price changes (${priceLines.length})`);
  for (const l of priceLines) lines.push(`   ${l}`);
  lines.push("");
  lines.push(`3. Other changes: names, ranges, formulas, notes, methods, on / off, order (${changeLines.length})`);
  for (const l of changeLines) lines.push(`   ${l}`);
  lines.push("");
  lines.push(`4. Only on this install (${onlyHere.length})`);
  for (const l of onlyHere) lines.push(`   ${l}`);
  if (loose.length) {
    lines.push("");
    lines.push(`Left alone: ${loose.length} service(s) in the lab group that bill no test or profile: ${loose.map((r) => r.name).join(", ")}`);
  }

  const statements = [...del, ...upsertTop, ...upsertMid, ...members, ...offs, ...tail, ...delLast];
  return { statements, lines, counts };
}

// ---------------------------------------------------------------------------
// the comparison: this install's catalogue against the file, through the ids
// ---------------------------------------------------------------------------

export async function compareCatalogue(db: Client, src: CatalogueFile): Promise<string[]> {
  const here = await readHere(db);
  const m = matchAll(src, here);
  const diffs: string[] = [...m.problems];
  const S = src.tables;
  const H = here.tables;
  const byId = (t: string) => new Map(H[t]!.map((r) => [String(r.id), r]));
  const check = (label: string, srcRow: Row, hereRow: Row | undefined, fields: string[], expected: Row = {}) => {
    if (!hereRow) {
      diffs.push(`${label}: missing here`);
      return;
    }
    for (const f of fields) {
      const want = f in expected ? expected[f] : srcRow[f];
      if (!same(want, hereRow[f])) diffs.push(`${label}.${f}: file ${shown(want)}, here ${shown(hereRow[f])}`);
    }
  };
  const mp = (map: Map<string, string>, v: unknown) => (v == null ? null : (map.get(String(v)) ?? `unmapped:${v}`));
  const dep = byId("lab_departments");
  for (const r of S.lab_departments ?? []) check(`department ${r.name}`, r, dep.get(m.dept.get(String(r.id)) ?? ""), DEPT_FIELDS);
  const smp = byId("lab_sample_types");
  for (const r of S.lab_sample_types ?? []) check(`sample type ${r.name}`, r, smp.get(m.sample.get(String(r.id)) ?? ""), SAMPLE_FIELDS);
  const tst = byId("lab_tests");
  const svc = byId("services");
  for (const r of S.lab_tests ?? []) {
    const h = tst.get(m.test.get(String(r.id)) ?? "");
    check(`test ${r.name}`, r, h, TEST_FIELDS, { department_id: mp(m.dept, r.department_id), sample_type_id: mp(m.sample, r.sample_type_id) });
    const s = (S.services ?? []).find((x) => x.id === r.service_id)!;
    check(`test ${r.name} service`, s, h ? svc.get(String(h.service_id)) : undefined, SERVICE_FIELDS, { group_id: here.labGroupId });
  }
  const prm = byId("lab_test_parameters");
  for (const r of S.lab_test_parameters ?? []) check(`value ${r.name}`, r, prm.get(m.param.get(String(r.id)) ?? ""), PARAM_FIELDS, { test_id: mp(m.test, r.test_id) });
  const grp = byId("lab_test_groups");
  for (const r of S.lab_test_groups ?? []) {
    const h = grp.get(m.group.get(String(r.id)) ?? "");
    check(`group ${r.name}`, r, h, GROUP_FIELDS, { department_id: mp(m.dept, r.department_id) });
    const s = (S.services ?? []).find((x) => x.id === r.service_id)!;
    check(`group ${r.name} service`, s, h ? svc.get(String(h.service_id)) : undefined, SERVICE_FIELDS, { group_id: here.labGroupId });
    const gid = m.group.get(String(r.id));
    const want = (rows: Row[], col: string, map: Map<string, string>) =>
      rows.filter((x) => x.group_id === r.id).map((x) => `${mp(map, x[col])}@${Number(x.sort_order)}`).sort().join(",");
    const have = (rows: Row[], col: string) => rows.filter((x) => x.group_id === gid).map((x) => `${x[col]}@${Number(x.sort_order)}`).sort().join(",");
    if (want(S.lab_test_group_items ?? [], "test_id", m.test) !== have(H.lab_test_group_items!, "test_id")) diffs.push(`group ${r.name}: its tests or their order differ`);
    if (want(S.lab_test_group_profiles ?? [], "profile_id", m.group) !== have(H.lab_test_group_profiles!, "profile_id")) diffs.push(`group ${r.name}: its profiles or their order differ`);
  }
  // nothing extra still switched on here
  const live = (rows: Row[], matched: Set<string>, label: string) => {
    for (const r of rows) if (!matched.has(String(r.id)) && Number(r.active)) diffs.push(`${label} ${r.name}: only here, and switched on`);
  };
  live(H.lab_tests!, new Set(m.test.values()), "test");
  live(H.lab_test_groups!, new Set(m.group.values()), "group");
  live(H.lab_test_parameters!.filter((p) => new Set(m.test.values()).has(String(p.test_id))), new Set(m.param.values()), "value");
  live(H.lab_departments!, new Set(m.dept.values()), "department");
  live(H.lab_sample_types!, new Set(m.sample.values()), "sample type");
  live(H.lab_signatories!, new Set(m.sign.values()), "signature");
  const sig = byId("lab_signatories");
  for (const r of S.lab_signatories ?? []) check(`signature ${r.name}`, r, sig.get(m.sign.get(String(r.id)) ?? ""), SIGN_FIELDS);
  const st = (S.lab_settings ?? [])[0];
  if (st) check("lab settings", st, H.lab_settings![0], SETTINGS_FIELDS);
  return diffs;
}

// ---------------------------------------------------------------------------
// command line
// ---------------------------------------------------------------------------

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : "";
}

async function main() {
  for (const f of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(f);
    } catch {
      /* absent — fine */
    }
  }
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const from = arg("from");
  if (!from) {
    console.error("\nUsage: pnpm db:import-lab-catalogue --from <noa-lab-catalogue.json> [--yes | --check] [--sha256 <hex>]\n");
    process.exit(1);
  }
  const write = process.argv.includes("--yes");
  const onlyCheck = process.argv.includes("--check");
  const where = url.startsWith("file:") ? url : (url.replace(/^libsql:\/\//, "").split(".")[0] ?? url);
  console.log(`\nTarget: ${where}\nSource: ${from}\n`);

  const src = readCatalogueFile(from, arg("sha256") || undefined);
  const db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
  try {
    if (onlyCheck) {
      const diffs = await compareCatalogue(db, src);
      console.log(diffs.length ? `${diffs.length} difference(s):\n  ${diffs.join("\n  ")}` : "0 differences: the catalogue here is the file's.");
      process.exitCode = diffs.length ? 1 : 0;
      return;
    }
    const plan = await planCatalogueImport(db, src);
    const text = plan.lines.join("\n");
    console.log(text);
    mkdirSync(".backups", { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = `.backups/lab-catalogue-${write ? "import" : "dry-run"}-${where.replace(/[^a-z0-9-]+/gi, "_").slice(-40)}-${stamp}.txt`;
    writeFileSync(out, `Target: ${where}\nSource: ${from}\n\n${text}\n`);
    console.log(`\n${plan.statements.length} statements. Saved to ${out}`);
    if (!write) {
      console.log("\nDry run: nothing was written. Run again with --yes to write it, all or nothing.\n");
      return;
    }
    await db.execute("PRAGMA foreign_keys = ON");
    await db.batch(plan.statements, "write");
    const fk = await db.execute("PRAGMA foreign_key_check");
    const diffs = await compareCatalogue(db, src);
    console.log(`\nWritten. Foreign key check: ${fk.rows.length ? `${fk.rows.length} problem(s)` : "clean"}.`);
    console.log(diffs.length ? `${diffs.length} difference(s) after writing:\n  ${diffs.join("\n  ")}` : "Compared with the file: 0 differences.");
    process.exitCode = fk.rows.length || diffs.length ? 1 : 0;
  } finally {
    db.close();
  }
}

if (process.argv[1] && /import-lab-catalogue\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().catch((e: unknown) => {
    console.error(e instanceof ImportStop ? `\n${e.message}\n\nNothing was written.\n` : e);
    process.exit(1);
  });
}

/**
 * lab-catalog.ts — all SQL for what the laboratory can test (0024).
 *
 * Every test and every profile owns one row in `services`, created and kept
 * in step here, so the counter bills it like any other service and its price
 * lives where every other price lives. The lab catalogue itself holds no money.
 *
 * Reference ranges are the lab in-charge's own; nothing here supplies one.
 */
import "server-only";
import { ulid } from "ulid";
import { db } from "@/lib/db";
import type { Row, InStatement } from "@/lib/db";
import { keptBold } from "@/lib/lab-bold";
import { parseOverrides, type RangeOverride } from "@/lib/lab-flags";
import { formulaProblem, formulaRefs } from "@/lib/lab-formula";

// "none" (owner, 2083-08-09): billed like any test, but nothing to enter or
// report: Ultrasound, ECG. It never opens on a lab order (openLabOrderForBill).
export type LabResultType = "numeric" | "text" | "select" | "pos_neg" | "multi" | "none";
export type LabParamType = Exclude<LabResultType, "multi" | "none">;

export class LabCatalogProblem extends Error {
  readonly userMessage: string;
  constructor(userMessage: string) {
    super(userMessage);
    this.name = "LabCatalogProblem";
    this.userMessage = userMessage;
  }
}

// ---------------------------------------------------------------------------
// departments and sample types
// ---------------------------------------------------------------------------

export interface LabDepartment {
  id: string;
  name: string;
  sortOrder: number;
  showUnit: boolean;
  showRange: boolean;
  active: boolean;
}

export interface LabSampleType {
  id: string;
  name: string;
  colorHex: string;
  sortOrder: number;
  active: boolean;
}

export async function listDepartments(includeInactive = true): Promise<LabDepartment[]> {
  const res = await db().execute(
    `SELECT * FROM lab_departments ${includeInactive ? "" : "WHERE active = 1"} ORDER BY sort_order, name`,
  );
  return res.rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    sortOrder: Number(r.sort_order),
    showUnit: Number(r.show_unit) === 1,
    showRange: Number(r.show_range) === 1,
    active: Number(r.active) === 1,
  }));
}

export async function saveDepartment(input: Omit<LabDepartment, "id"> & { id?: string }): Promise<string> {
  const now = new Date().toISOString();
  if (input.id) {
    await db().execute({
      sql: `UPDATE lab_departments SET name = ?, sort_order = ?, show_unit = ?, show_range = ?, active = ?, updated_at = ?
             WHERE id = ?`,
      args: [input.name, input.sortOrder, input.showUnit ? 1 : 0, input.showRange ? 1 : 0, input.active ? 1 : 0, now, input.id],
    });
    return input.id;
  }
  const id = ulid();
  await db().execute({
    sql: `INSERT INTO lab_departments (id, name, sort_order, show_unit, show_range, active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, input.name, input.sortOrder, input.showUnit ? 1 : 0, input.showRange ? 1 : 0, input.active ? 1 : 0, now, now],
  });
  return id;
}

export async function listSampleTypes(includeInactive = true): Promise<LabSampleType[]> {
  const res = await db().execute(
    `SELECT * FROM lab_sample_types ${includeInactive ? "" : "WHERE active = 1"} ORDER BY sort_order, name`,
  );
  return res.rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    colorHex: (r.color_hex as string) ?? "",
    sortOrder: Number(r.sort_order),
    active: Number(r.active) === 1,
  }));
}

export async function saveSampleType(input: Omit<LabSampleType, "id"> & { id?: string }): Promise<string> {
  const now = new Date().toISOString();
  if (input.id) {
    await db().execute({
      sql: `UPDATE lab_sample_types SET name = ?, color_hex = ?, sort_order = ?, active = ?, updated_at = ? WHERE id = ?`,
      args: [input.name, input.colorHex, input.sortOrder, input.active ? 1 : 0, now, input.id],
    });
    return input.id;
  }
  const id = ulid();
  await db().execute({
    sql: `INSERT INTO lab_sample_types (id, name, color_hex, sort_order, active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [id, input.name, input.colorHex, input.sortOrder, input.active ? 1 : 0, now, now],
  });
  return id;
}

// ---------------------------------------------------------------------------
// the counter group lab services are billed under
// ---------------------------------------------------------------------------

/**
 * The service group lab tests and profiles are billed under, made the first
 * time a test is saved and remembered in lab_settings. Renaming it under
 * Settings → Services is fine; the link is by id.
 */
async function labServiceGroupId(): Promise<string> {
  const res = await db().execute("SELECT service_group_id FROM lab_settings WHERE id = 1");
  const existing = res.rows[0]?.service_group_id as string | null | undefined;
  if (existing) {
    const g = await db().execute({ sql: "SELECT id FROM service_groups WHERE id = ?", args: [existing] });
    if (g.rows[0]) return existing;
  }
  const now = new Date().toISOString();
  // The seeded "Laboratory" group (grp_lab, 0009) is the one to use when it is
  // still there; making a second group of the same name splits the counter.
  const seeded = await db().execute("SELECT id FROM service_groups WHERE id = 'grp_lab'");
  if (seeded.rows[0]) {
    await db().execute({
      sql: "UPDATE lab_settings SET service_group_id = 'grp_lab', updated_at = ? WHERE id = 1",
      args: [now],
    });
    return "grp_lab";
  }
  const id = ulid();
  await db().batch(
    [
      {
        sql: `INSERT INTO service_groups (id, name, sort_order, is_consultation, active, created_at)
              VALUES (?, 'Laboratory', 50, 0, 1, ?)`,
        args: [id, now],
      },
      {
        sql: "UPDATE lab_settings SET service_group_id = ?, updated_at = ? WHERE id = 1",
        args: [id, now],
      },
    ],
    "write",
  );
  return id;
}

/** The statements that create or update a lab item's service row. */
function serviceStatements(
  serviceId: string,
  isNew: boolean,
  groupId: string,
  p: { name: string; code: string; ratePaisa: number; sampleType: string; vatApplicable: boolean; active: boolean },
  now: string,
): InStatement {
  if (isNew) {
    return {
      sql: `INSERT INTO services
              (id, name, code, group_id, rate_paisa, doctor_required, default_doctor_id,
               outsourced, default_lab_partner_id, partner_cost_paisa, sample_type,
               followup_days, followup_rate_paisa, vat_applicable, sample_rate,
               active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, NULL, 0, NULL, 0, ?, 0, 0, ?, 0, ?, ?, ?)`,
      args: [serviceId, p.name, p.code || null, groupId, p.ratePaisa, p.sampleType, p.vatApplicable ? 1 : 0, p.active ? 1 : 0, now, now],
    };
  }
  return {
    sql: `UPDATE services SET name = ?, code = ?, rate_paisa = ?, sample_type = ?, vat_applicable = ?, active = ?, updated_at = ?
           WHERE id = ?`,
    args: [p.name, p.code || null, p.ratePaisa, p.sampleType, p.vatApplicable ? 1 : 0, p.active ? 1 : 0, now, serviceId],
  };
}

// ---------------------------------------------------------------------------
// tests and their parameters
// ---------------------------------------------------------------------------

/** A calculated value (0035): formula, rounding, and the result the box starts with. */
export interface CalcSettings {
  /** "" = typed in; otherwise e.g. "{chol} / {hdl}" (lib/lab-formula.ts) */
  formula: string;
  /** decimals a worked-out value is rounded to; null = 2 */
  decimals: number | null;
  /** already in the box when result entry starts; "" = empty */
  defaultValue: string;
  /** 0043: zeros added up to the decimals, typed or worked out ("2" → "2.0") */
  fixedDecimals: boolean;
}

export interface RangeFields {
  refText: string;
  refLow: number | null;
  refHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  overrides: RangeOverride[];
}

/** Which answers of a pick list print bold on the report (0042, lib/lab-bold.ts). */
export interface BoldSettings {
  boldOptions: string[];
}

export interface LabParameter extends RangeFields, CalcSettings, BoldSettings {
  id: string;
  name: string;
  unit: string;
  resultType: LabParamType;
  selectOptions: string[];
  defaultRemarks: string;
  sortOrder: number;
}

export interface LabTest extends RangeFields, CalcSettings, BoldSettings {
  id: string;
  serviceId: string;
  name: string;
  shortCode: string;
  departmentId: string | null;
  departmentName: string;
  sampleTypeId: string | null;
  sampleTypeName: string;
  method: string;
  description: string;
  resultType: LabResultType;
  unit: string;
  selectOptions: string[];
  defaultRemarks: string;
  tatHours: number | null;
  sortOrder: number;
  active: boolean;
  /** billed on its own at the counter (the service is active) */
  billable: boolean;
  ratePaisa: number;
  vatApplicable: boolean;
  parameters: LabParameter[];
}

function parseList(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const num = (v: unknown): number | null => (v == null ? null : Number(v));

function rangeOf(r: Row): RangeFields {
  return {
    refText: (r.ref_text as string) ?? "",
    refLow: num(r.ref_low),
    refHigh: num(r.ref_high),
    criticalLow: num(r.critical_low),
    criticalHigh: num(r.critical_high),
    overrides: parseOverrides(r.ref_overrides),
  };
}

function calcOf(r: Row): CalcSettings {
  return {
    formula: (r.formula as string) ?? "",
    decimals: r.decimals == null ? null : Number(r.decimals),
    defaultValue: (r.default_value as string) ?? "",
    fixedDecimals: Number(r.fixed_decimals ?? 0) === 1,
  };
}

function mapParam(r: Row): LabParameter {
  return {
    id: r.id as string,
    name: r.name as string,
    unit: (r.unit as string) ?? "",
    resultType: (r.result_type as LabParamType) ?? "numeric",
    selectOptions: parseList(r.select_options),
    boldOptions: parseList(r.bold_options),
    defaultRemarks: (r.default_remarks as string) ?? "",
    sortOrder: Number(r.sort_order),
    ...rangeOf(r),
    ...calcOf(r),
  };
}

const TEST_SELECT = `
  SELECT t.*, s.rate_paisa, s.active AS service_active, s.vat_applicable,
         d.name AS department_name, st.name AS sample_type_name
    FROM lab_tests t
    JOIN services s ON s.id = t.service_id
    LEFT JOIN lab_departments d ON d.id = t.department_id
    LEFT JOIN lab_sample_types st ON st.id = t.sample_type_id`;

function mapTest(r: Row, params: LabParameter[]): LabTest {
  return {
    id: r.id as string,
    serviceId: r.service_id as string,
    name: r.name as string,
    shortCode: (r.short_code as string) ?? "",
    departmentId: (r.department_id as string | null) ?? null,
    departmentName: (r.department_name as string | null) ?? "",
    sampleTypeId: (r.sample_type_id as string | null) ?? null,
    sampleTypeName: (r.sample_type_name as string | null) ?? "",
    method: (r.method as string) ?? "",
    description: (r.description as string) ?? "",
    resultType: (r.result_type as LabResultType) ?? "numeric",
    unit: (r.unit as string) ?? "",
    selectOptions: parseList(r.select_options),
    boldOptions: parseList(r.bold_options),
    defaultRemarks: (r.default_remarks as string) ?? "",
    tatHours: r.tat_hours == null ? null : Number(r.tat_hours),
    sortOrder: Number(r.sort_order),
    active: Number(r.active) === 1,
    billable: Number(r.service_active) === 1,
    ratePaisa: Number(r.rate_paisa),
    vatApplicable: Number(r.vat_applicable) === 1,
    parameters: params,
    ...rangeOf(r),
    ...calcOf(r),
  };
}

/** Every test with its parameters, in report order. */
export async function listTests(): Promise<LabTest[]> {
  const [tests, params] = await Promise.all([
    db().execute(`${TEST_SELECT} ORDER BY d.sort_order, t.sort_order, t.name`),
    db().execute("SELECT * FROM lab_test_parameters WHERE active = 1 ORDER BY sort_order, name"),
  ]);
  const byTest = new Map<string, LabParameter[]>();
  for (const p of params.rows) {
    const list = byTest.get(p.test_id as string) ?? [];
    list.push(mapParam(p));
    byTest.set(p.test_id as string, list);
  }
  return tests.rows.map((r) => mapTest(r, byTest.get(r.id as string) ?? []));
}

export async function getTest(id: string): Promise<LabTest | null> {
  const res = await db().execute({ sql: `${TEST_SELECT} WHERE t.id = ?`, args: [id] });
  const r = res.rows[0];
  if (!r) return null;
  const params = await db().execute({
    sql: "SELECT * FROM lab_test_parameters WHERE test_id = ? AND active = 1 ORDER BY sort_order, name",
    args: [id],
  });
  return mapTest(r, params.rows.map(mapParam));
}

export interface ParameterInput extends RangeFields, Partial<CalcSettings>, Partial<BoldSettings> {
  /** present for a parameter that already exists */
  id?: string;
  name: string;
  unit: string;
  resultType: LabParamType;
  selectOptions: string[];
  defaultRemarks: string;
}

export interface TestInput extends RangeFields, Partial<CalcSettings>, Partial<BoldSettings> {
  id?: string;
  name: string;
  shortCode: string;
  departmentId: string | null;
  sampleTypeId: string | null;
  method: string;
  description: string;
  resultType: LabResultType;
  unit: string;
  selectOptions: string[];
  defaultRemarks: string;
  tatHours: number | null;
  sortOrder: number;
  active: boolean;
  billable: boolean;
  ratePaisa: number;
  vatApplicable: boolean;
  parameters: ParameterInput[];
}

const json = (v: unknown) => JSON.stringify(v);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A formula may read only names that exist: another test's short code, a
 * value of this test by name, or `code.Value` of another test; never itself,
 * and never in a ring (A reads B, B reads A). Throws a LabCatalogProblem.
 */
async function checkFormulas(input: TestInput, id: string | null): Promise<void> {
  const own = input.resultType === "numeric" ? (input.formula ?? "").trim() : "";
  const params = input.resultType === "multi" ? input.parameters : [];
  if (!own && !params.some((p) => p.resultType === "numeric" && (p.formula ?? "").trim())) return;

  const others = (
    await db().execute({
      sql: `SELECT t.id, t.short_code, t.formula, t.result_type,
                   (SELECT json_group_array(json_object('name', pm.name, 'formula', pm.formula))
                      FROM lab_test_parameters pm WHERE pm.test_id = t.id AND pm.active = 1) AS params
              FROM lab_tests t WHERE t.active = 1 AND t.short_code <> ''${id ? " AND t.id <> ?" : ""}`,
      args: id ? [id] : [],
    })
  ).rows.map((r) => ({
    code: r.short_code as string,
    formula: (r.formula as string) ?? "",
    multi: (r.result_type as string) === "multi",
    params: (JSON.parse((r.params as string) ?? "[]") as { name: string; formula: string }[]).filter((p) => p.name),
  }));
  const code = input.shortCode.trim();

  const where = (name: string, inParams: boolean): string | null => {
    if (inParams && params.some((p) => sameName(p.name, name))) return code ? `${code}.${params.find((p) => sameName(p.name, name))!.name}` : "(self)";
    const matches = others.filter((o) => !o.multi && sameName(o.code, name));
    if (matches.length === 1) return matches[0]!.code.toLowerCase();
    if (matches.length > 1) throw new LabCatalogProblem(`More than one test has the short code "${name}". Give each test its own short code.`);
    if (code && sameName(code, name)) throw new LabCatalogProblem("A test's formula cannot use the test itself.");
    const dot = name.indexOf(".");
    if (dot > 0) {
      const o = others.find((x) => x.multi && sameName(x.code, name.slice(0, dot)));
      const p = o?.params.find((x) => sameName(x.name, name.slice(dot + 1)));
      if (o && p) return `${o.code}.${p.name}`.toLowerCase();
    }
    throw new LabCatalogProblem(`The formula uses {${name}}, but no test has that short code.`);
  };

  const check = (formula: string, label: string, inParams: boolean, selfName: string | null) => {
    const problem = formulaProblem(formula);
    if (problem) throw new LabCatalogProblem(`${label}: ${problem}`);
    for (const ref of formulaRefs(formula)) {
      if (selfName && sameName(ref, selfName)) throw new LabCatalogProblem(`${label}: a value cannot be worked out from itself.`);
      where(ref, inParams);
    }
  };
  if (own) check(own, "Formula", false, null);
  for (const p of params) if (p.resultType === "numeric" && (p.formula ?? "").trim()) check(p.formula!, `Formula of ${p.name}`, true, p.name);

  // a ring between tests: follow test-level formulas by short code
  if (own && code) {
    const graph = new Map<string, string[]>();
    for (const o of others) {
      if (!o.formula.trim() || formulaProblem(o.formula)) continue;
      graph.set(o.code.toLowerCase(), formulaRefs(o.formula).map((r) => r.toLowerCase()));
    }
    graph.set(code.toLowerCase(), formulaRefs(own).map((r) => r.toLowerCase()));
    const seen = new Set<string>();
    const walk = (c: string): boolean => {
      if (c === code.toLowerCase() && seen.size > 0) return true;
      if (seen.has(c)) return false;
      seen.add(c);
      return (graph.get(c) ?? []).some(walk);
    };
    if ((graph.get(code.toLowerCase()) ?? []).some(walk)) {
      throw new LabCatalogProblem("This formula goes round in a circle: a test it reads is worked out from this test.");
    }
  }
}

/**
 * Save a test, its service row and its parameters in one transaction.
 * Parameters no longer in the list are switched off rather than deleted — a
 * past result still points at them.
 * Returns the test id and, for an existing test, the price it had before.
 */
export async function saveTest(input: TestInput): Promise<{ id: string; previousRatePaisa: number | null }> {
  if (input.resultType === "multi" && input.parameters.length === 0) {
    throw new LabCatalogProblem("A test with several values needs at least one of them listed.");
  }
  const groupId = await labServiceGroupId();
  const now = new Date().toISOString();
  const existing = input.id ? await getTest(input.id) : null;
  if (input.id && !existing) throw new LabCatalogProblem("That test no longer exists. Reload and try again.");
  if (input.decimals != null && (!Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 6)) {
    throw new LabCatalogProblem("Decimals must be a whole number from 0 to 6.");
  }
  await checkFormulas(input, existing?.id ?? null);

  const id = existing?.id ?? ulid();
  const serviceId = existing?.serviceId ?? ulid();
  const sampleTypeName = input.sampleTypeId
    ? (((await db().execute({ sql: "SELECT name FROM lab_sample_types WHERE id = ?", args: [input.sampleTypeId] })).rows[0]?.name as string | undefined) ?? "")
    : "";

  const stmts: InStatement[] = [
    serviceStatements(
      serviceId,
      !existing,
      groupId,
      {
        name: input.name,
        code: input.shortCode,
        ratePaisa: input.ratePaisa,
        sampleType: sampleTypeName,
        vatApplicable: input.vatApplicable,
        active: input.active && input.billable,
      },
      now,
    ),
  ];

  const testArgs = [
    input.name,
    input.shortCode,
    input.departmentId,
    input.sampleTypeId,
    input.method,
    input.description,
    input.resultType,
    input.unit,
    json(input.selectOptions),
    input.refText,
    input.refLow,
    input.refHigh,
    input.criticalLow,
    input.criticalHigh,
    json(input.overrides),
    input.defaultRemarks,
    input.tatHours,
    input.sortOrder,
    input.active ? 1 : 0,
    // a formula only means something on a numeric test
    input.resultType === "numeric" ? (input.formula ?? "").trim() : "",
    input.decimals ?? null,
    input.resultType === "multi" || input.resultType === "none" ? "" : (input.defaultValue ?? "").trim(),
    // none sent (a page opened before 0042) keeps what is ticked
    json(keptBold(input.resultType, input.selectOptions, input.boldOptions ?? existing?.boldOptions ?? [])),
    // 0043, a number only; none sent (a page opened before it) keeps what is saved
    input.resultType === "numeric" && (input.fixedDecimals ?? existing?.fixedDecimals ?? false) ? 1 : 0,
    now,
  ];
  if (existing) {
    stmts.push({
      sql: `UPDATE lab_tests SET name = ?, short_code = ?, department_id = ?, sample_type_id = ?, method = ?,
               description = ?, result_type = ?, unit = ?, select_options = ?, ref_text = ?, ref_low = ?,
               ref_high = ?, critical_low = ?, critical_high = ?, ref_overrides = ?, default_remarks = ?,
               tat_hours = ?, sort_order = ?, active = ?, formula = ?, decimals = ?, default_value = ?,
               bold_options = ?, fixed_decimals = ?, updated_at = ?
             WHERE id = ?`,
      args: [...testArgs, id],
    });
  } else {
    stmts.push({
      sql: `INSERT INTO lab_tests
              (name, short_code, department_id, sample_type_id, method, description, result_type, unit,
               select_options, ref_text, ref_low, ref_high, critical_low, critical_high, ref_overrides,
               default_remarks, tat_hours, sort_order, active, formula, decimals, default_value, bold_options, fixed_decimals, updated_at, id, service_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [...testArgs, id, serviceId, now],
    });
  }

  // parameters: update the ones kept, add the new, switch off the dropped
  const params = input.resultType === "multi" ? input.parameters : [];
  const keep = new Set(params.filter((p) => p.id).map((p) => p.id as string));
  for (const old of existing?.parameters ?? []) {
    if (!keep.has(old.id)) {
      stmts.push({ sql: "UPDATE lab_test_parameters SET active = 0, updated_at = ? WHERE id = ?", args: [now, old.id] });
    }
  }
  params.forEach((p, i) => {
    const args = [
      p.name,
      p.unit,
      p.resultType,
      json(p.selectOptions),
      p.refText,
      p.refLow,
      p.refHigh,
      p.criticalLow,
      p.criticalHigh,
      json(p.overrides),
      p.defaultRemarks,
      i,
      p.resultType === "numeric" ? (p.formula ?? "").trim() : "",
      p.decimals ?? null,
      (p.defaultValue ?? "").trim(),
      json(keptBold(p.resultType, p.selectOptions, p.boldOptions ?? existing?.parameters.find((x) => x.id === p.id)?.boldOptions ?? [])),
      p.resultType === "numeric" && (p.fixedDecimals ?? existing?.parameters.find((x) => x.id === p.id)?.fixedDecimals ?? false) ? 1 : 0,
      now,
    ];
    if (p.id && existing?.parameters.some((x) => x.id === p.id)) {
      stmts.push({
        sql: `UPDATE lab_test_parameters SET name = ?, unit = ?, result_type = ?, select_options = ?, ref_text = ?,
                 ref_low = ?, ref_high = ?, critical_low = ?, critical_high = ?, ref_overrides = ?,
                 default_remarks = ?, sort_order = ?, formula = ?, decimals = ?, default_value = ?, bold_options = ?, fixed_decimals = ?, updated_at = ?, active = 1
               WHERE id = ? AND test_id = ?`,
        args: [...args, p.id, id],
      });
    } else {
      stmts.push({
        sql: `INSERT INTO lab_test_parameters
                (name, unit, result_type, select_options, ref_text, ref_low, ref_high, critical_low,
                 critical_high, ref_overrides, default_remarks, sort_order, formula, decimals, default_value, bold_options, fixed_decimals, updated_at, id, test_id, created_at, active)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        args: [...args, ulid(), id, now],
      });
    }
  });

  await db().batch(stmts, "write");
  return { id, previousRatePaisa: existing ? existing.ratePaisa : null };
}

// ---------------------------------------------------------------------------
// profiles
// ---------------------------------------------------------------------------

export type GroupKind = "profile" | "package";

export interface LabProfile {
  id: string;
  serviceId: string;
  /** a profile holds tests; a package holds profiles and tests (0029) */
  kind: GroupKind;
  name: string;
  shortCode: string;
  departmentId: string | null;
  departmentName: string;
  /** the profile's note on the report, after its table (0041); "" for none */
  description: string;
  active: boolean;
  ratePaisa: number;
  vatApplicable: boolean;
  testIds: string[];
  testNames: string[];
  /** a package's profiles; always empty for a profile */
  profileIds: string[];
  profileNames: string[];
  /**
   * Everything in it, profiles and tests together, in the order the bill
   * lists them (a package's order is set in Lab → Packages).
   */
  contents: PackageEntry[];
}

/** One line of a package: a profile or a single test. */
export interface PackageEntry {
  kind: "profile" | "test";
  id: string;
  name: string;
}

/** Profiles and packages; pass a kind for only one of them. */
export async function listProfiles(kind?: GroupKind): Promise<LabProfile[]> {
  const [groups, items, inner] = await Promise.all([
    db().execute(
      `SELECT g.*, s.rate_paisa, s.vat_applicable, d.name AS department_name
         FROM lab_test_groups g
         JOIN services s ON s.id = g.service_id
         LEFT JOIN lab_departments d ON d.id = g.department_id
        ORDER BY g.name`,
    ),
    db().execute(
      `SELECT i.group_id, i.test_id, t.name, i.sort_order
         FROM lab_test_group_items i JOIN lab_tests t ON t.id = i.test_id
        ORDER BY i.sort_order`,
    ),
    db().execute(
      `SELECT gp.group_id, gp.profile_id, g.name, gp.sort_order
         FROM lab_test_group_profiles gp JOIN lab_test_groups g ON g.id = gp.profile_id
        ORDER BY gp.sort_order`,
    ),
  ]);
  // profiles and tests share one numbering; a tie puts the profile first
  const contents = new Map<string, (PackageEntry & { sort: number; rank: number })[]>();
  const addEntry = (groupId: string, e: PackageEntry & { sort: number; rank: number }) => {
    const list = contents.get(groupId) ?? [];
    list.push(e);
    contents.set(groupId, list);
  };
  for (const i of inner.rows) {
    addEntry(i.group_id as string, { kind: "profile", id: i.profile_id as string, name: i.name as string, sort: Number(i.sort_order), rank: 0 });
  }
  for (const i of items.rows) {
    addEntry(i.group_id as string, { kind: "test", id: i.test_id as string, name: i.name as string, sort: Number(i.sort_order), rank: 1 });
  }
  const orderedContents = (groupId: string): PackageEntry[] =>
    (contents.get(groupId) ?? [])
      .sort((a, b) => a.sort - b.sort || a.rank - b.rank)
      .map(({ kind, id, name }) => ({ kind, id, name }));
  const held = new Map<string, { ids: string[]; names: string[] }>();
  for (const i of inner.rows) {
    const m = held.get(i.group_id as string) ?? { ids: [], names: [] };
    m.ids.push(i.profile_id as string);
    m.names.push(i.name as string);
    held.set(i.group_id as string, m);
  }
  const members = new Map<string, { ids: string[]; names: string[] }>();
  for (const i of items.rows) {
    const m = members.get(i.group_id as string) ?? { ids: [], names: [] };
    m.ids.push(i.test_id as string);
    m.names.push(i.name as string);
    members.set(i.group_id as string, m);
  }
  return groups.rows
    .filter((r) => !kind || ((r.kind as string) ?? "profile") === kind)
    .map((r) => ({
    id: r.id as string,
    serviceId: r.service_id as string,
    kind: ((r.kind as string) === "package" ? "package" : "profile") as GroupKind,
    name: r.name as string,
    shortCode: (r.short_code as string) ?? "",
    departmentId: (r.department_id as string | null) ?? null,
    departmentName: (r.department_name as string | null) ?? "",
    description: (r.description as string | null) ?? "",
    active: Number(r.active) === 1,
    ratePaisa: Number(r.rate_paisa),
    vatApplicable: Number(r.vat_applicable) === 1,
    testIds: members.get(r.id as string)?.ids ?? [],
    testNames: members.get(r.id as string)?.names ?? [],
    profileIds: held.get(r.id as string)?.ids ?? [],
    profileNames: held.get(r.id as string)?.names ?? [],
    contents: orderedContents(r.id as string),
  }));
}

export interface ProfileInput {
  id?: string;
  name: string;
  shortCode: string;
  departmentId: string | null;
  active: boolean;
  ratePaisa: number;
  vatApplicable: boolean;
  testIds: string[];
  /** the note on the report, after the profile's table (0041); left as it is when not given */
  description?: string;
  /** packages only: the profiles it holds */
  profileIds?: string[];
  /**
   * Packages only: profiles and tests together, in the order the bill lists
   * them. Anything chosen but missing from it goes after, profiles first.
   */
  order?: { kind: "profile" | "test"; id: string }[];
  /** default "profile" */
  kind?: GroupKind;
}

/**
 * Number a package's contents in one sequence: the given order first (only
 * what is actually chosen, each once), then anything left, profiles first.
 * Without an order this is profiles then tests, as packages always were.
 */
export function packageSortOrder(
  profileIds: string[],
  testIds: string[],
  order: { kind: "profile" | "test"; id: string }[] = [],
): { profiles: Map<string, number>; tests: Map<string, number> } {
  const profiles = new Map<string, number>();
  const tests = new Map<string, number>();
  const chosenP = new Set(profileIds);
  const chosenT = new Set(testIds);
  let n = 0;
  for (const o of order) {
    if (o.kind === "profile" && chosenP.has(o.id) && !profiles.has(o.id)) profiles.set(o.id, n++);
    if (o.kind === "test" && chosenT.has(o.id) && !tests.has(o.id)) tests.set(o.id, n++);
  }
  for (const id of profileIds) if (!profiles.has(id)) profiles.set(id, n++);
  for (const id of testIds) if (!tests.has(id)) tests.set(id, n++);
  return { profiles, tests };
}

export async function saveProfile(input: ProfileInput): Promise<{ id: string; previousRatePaisa: number | null }> {
  const kind: GroupKind = input.kind ?? "profile";
  const what = kind === "package" ? "package" : "profile";
  const testIds = [...new Set(input.testIds)];
  const profileIds = kind === "package" ? [...new Set(input.profileIds ?? [])] : [];
  if (kind === "profile" && testIds.length === 0) throw new LabCatalogProblem("Put at least one test in the profile.");
  if (kind === "package" && testIds.length + profileIds.length < 2) {
    throw new LabCatalogProblem("Put at least two profiles or tests in the package.");
  }
  if (testIds.length > 0) {
    const known = await db().execute({
      sql: `SELECT id FROM lab_tests WHERE id IN (${testIds.map(() => "?").join(",")})`,
      args: testIds,
    });
    if (known.rows.length !== testIds.length) {
      throw new LabCatalogProblem(`One of the tests in this ${what} no longer exists. Reload and try again.`);
    }
  }
  if (profileIds.length > 0) {
    // only profiles go in a package — never another package, never itself
    const known = await db().execute({
      sql: `SELECT id FROM lab_test_groups WHERE kind = 'profile' AND id IN (${profileIds.map(() => "?").join(",")})`,
      args: profileIds,
    });
    if (known.rows.length !== profileIds.length) {
      throw new LabCatalogProblem("One of the profiles in this package no longer exists. Reload and try again.");
    }
  }
  const groupId = await labServiceGroupId();
  const now = new Date().toISOString();
  const existing = input.id ? (await listProfiles()).find((p) => p.id === input.id) ?? null : null;
  if (input.id && !existing) throw new LabCatalogProblem(`That ${what} no longer exists. Reload and try again.`);
  if (existing && existing.kind !== kind) throw new LabCatalogProblem(`That is not a ${what}. Reload and try again.`);
  const id = existing?.id ?? ulid();
  const serviceId = existing?.serviceId ?? ulid();
  const sorted = packageSortOrder(profileIds, testIds, kind === "package" ? input.order : []);

  const stmts: InStatement[] = [
    serviceStatements(
      serviceId,
      !existing,
      groupId,
      { name: input.name, code: input.shortCode, ratePaisa: input.ratePaisa, sampleType: "", vatApplicable: input.vatApplicable, active: input.active },
      now,
    ),
    existing
      ? {
          sql: `UPDATE lab_test_groups SET name = ?, short_code = ?, department_id = ?, active = ?,
                  description = COALESCE(?, description), updated_at = ? WHERE id = ?`,
          args: [input.name, input.shortCode, input.departmentId, input.active ? 1 : 0,
            input.description === undefined ? null : input.description.trim(), now, id],
        }
      : {
          sql: `INSERT INTO lab_test_groups (id, service_id, name, short_code, department_id, active, kind, description, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [id, serviceId, input.name, input.shortCode, input.departmentId, input.active ? 1 : 0, kind,
            (input.description ?? "").trim(), now, now],
        },
    { sql: "DELETE FROM lab_test_group_items WHERE group_id = ?", args: [id] },
    { sql: "DELETE FROM lab_test_group_profiles WHERE group_id = ?", args: [id] },
    // A package numbers its profiles and tests in one sequence: the order the
    // bill lists them, as arranged in Lab → Packages. A profile's own tests
    // keep the order they were picked in.
    ...profileIds.map((g) => ({
      sql: "INSERT INTO lab_test_group_profiles (id, group_id, profile_id, sort_order) VALUES (?, ?, ?, ?)",
      args: [ulid(), id, g, sorted.profiles.get(g)!],
    })),
    ...testIds.map((t, i) => ({
      sql: "INSERT INTO lab_test_group_items (id, group_id, test_id, sort_order) VALUES (?, ?, ?, ?)",
      args: [ulid(), id, t, kind === "package" ? sorted.tests.get(t)! : i],
    })),
  ];
  await db().batch(stmts, "write");
  return { id, previousRatePaisa: existing ? existing.ratePaisa : null };
}

// ---------------------------------------------------------------------------
// what the bill ingest needs
// ---------------------------------------------------------------------------

export interface BillableLabTest {
  testId: string;
  name: string;
  departmentId: string | null;
  sampleTypeId: string | null;
  sampleTypeName: string;
  sortOrder: number;
}

export type LabBillable =
  | { kind: "test"; test: BillableLabTest }
  | { kind: "group"; groupId: string; groupName: string; tests: BillableLabTest[] };

/** Service ids that are lab tests or profiles, for the counter's catalogue. */
export async function labServiceKinds(): Promise<Map<string, "test" | "group">> {
  const res = await db().execute(
    `SELECT service_id, 'test' AS kind FROM lab_tests
     UNION ALL SELECT service_id, 'group' AS kind FROM lab_test_groups`,
  );
  return new Map(res.rows.map((r) => [r.service_id as string, r.kind as "test" | "group"]));
}

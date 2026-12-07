/**
 * lab-bold.ts — which picked answers print bold on the report (0042, owner
 * 2083-08-21). Ticked by the lab per test or value in Lab → Tests; the
 * software never decides that an answer matters (Rules §2.6).
 *
 * Pure: shared by the test editor, the save and the report.
 */
import { isOtherOption } from "@/lib/lab-formula";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The answers a pick list offers, or null when the result is not picked from a list. */
export function pickChoices(resultType: string, options: string[]): string[] | null {
  if (resultType === "pos_neg") return ["Positive", "Negative"];
  return resultType === "select" ? options : null;
}

/** The ticked answers that are still offered, in the list's own order. */
export function keptBold(resultType: string, options: string[], bold: string[]): string[] {
  return (pickChoices(resultType, options) ?? []).filter((o) => bold.some((b) => same(b, o)));
}

/** What the report needs to know about one box. */
export interface BoldField {
  parameterId: string | null;
  resultType: string;
  options: string[];
  boldOptions?: string[];
}

/**
 * Whether a saved answer prints bold: it is a ticked choice, or it was typed
 * under "Others" and "Others" is ticked.
 */
export function printsBold(valueText: string, fields: BoldField[], parameterId: string | null): boolean {
  const f = fields.find((x) => x.parameterId === parameterId);
  if (!f || valueText.trim() === "") return false;
  const bold = keptBold(f.resultType, f.options, f.boldOptions ?? []);
  if (bold.length === 0) return false;
  if (f.options.some((o) => same(o, valueText))) return bold.some((b) => same(b, valueText));
  return bold.some(isOtherOption);
}

/**
 * purchases.ts — purchase entry (stock in) and purchase returns.
 * A purchase creates one batch per line and raises stock via stock_moves,
 * all inside a single atomic libSQL batch (Architecture §2.2).
 */
import "server-only";
import { ulid } from "ulid";
import { db } from "@/lib/db";
import type { InStatement, Row } from "@/lib/db";
import {
  getOpenFiscalYear,
  bootstrapCurrentFiscalYear,
} from "@/lib/repos/fiscal";
import { voucherNoLabel } from "@/lib/accounting";

export interface PurchaseLineInput {
  itemId: string;
  batchNo: string;
  mfgDateAd: string | null;
  expiryDateAd: string;
  unitLevel: number;
  factorToBase: number;
  qty: number; // paid quantity in the chosen unit
  freeQty: number; // bonus quantity in the chosen unit
  unitCostPaisa: number; // cost per chosen unit
  discountPaisa: number; // per-line discount
}

export interface PurchaseInput {
  supplierId: string;
  supplierInvoiceNo: string;
  dateAd: string;
  dateBs: string;
  vatPaisa: number;
  /** taken off the whole bill after the lines were added up (0021) */
  billDiscountPaisa?: number;
  /** the supplier's rounding line, up or down (0021) */
  roundingPaisa?: number;
  lines: PurchaseLineInput[];
  userId: string;
  /**
   * New selling prices set from this purchase's lines, written in the same
   * batch so a purchase never lands without the prices it was saved with.
   */
  priceUpdates?: { itemId: string; rates: { level: number; sellingRatePaisa: number }[] }[];
  /** paid to the supplier with this purchase; becomes a supplier payment */
  paidNow?: { amountPaisa: number; method: string };
}

export interface PurchaseTotals {
  subtotalPaisa: number;
  /** the per-line discounts added up */
  discountPaisa: number;
  /** taken off the whole bill afterwards */
  billDiscountPaisa: number;
  /** what VAT is charged on: subtotal less both discounts */
  taxablePaisa: number;
  vatPaisa: number;
  roundingPaisa: number;
  totalPaisa: number;
}

/** Compute a line's base quantities and per-base cost (bonus units lower per-base cost). */
function lineMath(l: PurchaseLineInput) {
  const paidBase = l.qty * l.factorToBase;
  const freeBase = l.freeQty * l.factorToBase;
  const totalBase = paidBase + freeBase;
  const lineCost = Math.max(0, l.qty * l.unitCostPaisa - l.discountPaisa);
  const costPerBase = totalBase > 0 ? Math.round(lineCost / totalBase) : 0;
  return { totalBase, lineCost, costPerBase };
}

/**
 * The bill as the paper reads it, in the supplier's own order: lines, their
 * discounts, the discount on the whole bill, VAT on what is left, then the
 * rounding line (D-143).
 */
export function purchaseTotals(
  lines: PurchaseLineInput[],
  vatPaisa: number,
  billDiscountPaisa = 0,
  roundingPaisa = 0,
): PurchaseTotals {
  let subtotal = 0;
  let discount = 0;
  for (const l of lines) {
    subtotal += l.qty * l.unitCostPaisa;
    discount += l.discountPaisa;
  }
  const afterLines = subtotal - discount;
  // Never more than there is to take off: a bigger figure is a typo, and a
  // negative payable would flow straight into the supplier's ledger.
  const billDiscount = Math.min(Math.max(0, Math.trunc(billDiscountPaisa)), Math.max(0, afterLines));
  const taxable = afterLines - billDiscount;
  return {
    subtotalPaisa: subtotal,
    discountPaisa: discount,
    billDiscountPaisa: billDiscount,
    taxablePaisa: taxable,
    vatPaisa,
    roundingPaisa: Math.trunc(roundingPaisa),
    totalPaisa: taxable + vatPaisa + Math.trunc(roundingPaisa),
  };
}

/** Create a purchase, its batches, stock moves, and lines atomically. */
export async function createPurchase(
  input: PurchaseInput,
): Promise<{ id: string; purchaseNo: string }> {
  // Purchases are booked into the open year. A database that has never had one
  // (a fresh install) bootstraps the current year rather than refusing.
  const fy = (await getOpenFiscalYear()) ?? (await bootstrapCurrentFiscalYear());
  const seq = fy.nextPurchaseNo;
  const purchaseNo = fy
    ? `PI-${fy.bsLabel}-${String(seq).padStart(6, "0")}`
    : `PI-${String(seq).padStart(6, "0")}`;

  const totals = purchaseTotals(
    input.lines,
    input.vatPaisa,
    input.billDiscountPaisa ?? 0,
    input.roundingPaisa ?? 0,
  );
  const purchaseId = ulid();
  const now = new Date().toISOString();

  const stmts: InStatement[] = [];
  stmts.push({
    sql: `INSERT INTO purchases
            (id, purchase_no, supplier_id, supplier_invoice_no, date_ad, date_bs,
             subtotal_paisa, discount_paisa, bill_discount_paisa, vat_paisa,
             rounding_paisa, total_paisa, user_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      purchaseId,
      purchaseNo,
      input.supplierId,
      input.supplierInvoiceNo,
      input.dateAd,
      input.dateBs,
      totals.subtotalPaisa,
      totals.discountPaisa,
      totals.billDiscountPaisa,
      totals.vatPaisa,
      totals.roundingPaisa,
      totals.totalPaisa,
      input.userId,
      now,
    ],
  });

  for (const l of input.lines) {
    const { totalBase, costPerBase } = lineMath(l);
    const batchId = ulid();
    stmts.push({
      sql: `INSERT INTO batches
              (id, item_id, batch_no, mfg_date_ad, expiry_date_ad,
               purchase_cost_paisa_per_base, received_base_qty, remaining_base_qty,
               supplier_id, purchase_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        batchId,
        l.itemId,
        l.batchNo,
        l.mfgDateAd,
        l.expiryDateAd,
        costPerBase,
        totalBase,
        totalBase,
        input.supplierId,
        purchaseId,
        now,
      ],
    });
    stmts.push({
      sql: `INSERT INTO stock_moves
              (id, batch_id, item_id, base_qty_delta, reason, ref_table, ref_id, user_id, at)
            VALUES (?, ?, ?, ?, 'purchase', 'purchases', ?, ?, ?)`,
      args: [ulid(), batchId, l.itemId, totalBase, purchaseId, input.userId, now],
    });
    stmts.push({
      sql: `INSERT INTO purchase_lines
              (id, purchase_id, item_id, batch_id, unit_level, qty, free_qty, cost_paisa, discount_paisa)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        ulid(),
        purchaseId,
        l.itemId,
        batchId,
        l.unitLevel,
        l.qty,
        l.freeQty,
        l.unitCostPaisa,
        l.discountPaisa,
      ],
    });
  }

  for (const p of input.priceUpdates ?? []) {
    for (const r of p.rates) {
      stmts.push({
        sql: `UPDATE item_units SET selling_rate_paisa = ?
              WHERE item_id = ? AND level = ?`,
        args: [r.sellingRatePaisa, p.itemId, r.level],
      });
    }
    // The counter's cached catalogue is keyed on this (see setUnitRates).
    stmts.push({
      sql: "UPDATE items SET updated_at = ? WHERE id = ?",
      args: [now, p.itemId],
    });
  }

  // Paid at the time of purchase, in part or in full. It is an ordinary
  // supplier payment, dated with the purchase, so the ledger needs nothing new
  // to show it; what is not paid stays owed exactly as before.
  const paid = input.paidNow?.amountPaisa ?? 0;
  if (paid > 0) {
    if (paid > totals.totalPaisa) {
      throw new Error("paid now is more than the purchase total");
    }
    stmts.push({
      sql: `INSERT INTO supplier_payments
              (id, supplier_id, date_ad, date_bs, amount_paisa, method, note, user_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        ulid(),
        input.supplierId,
        input.dateAd,
        input.dateBs,
        paid,
        input.paidNow!.method,
        `Paid with purchase ${purchaseNo}`,
        input.userId,
        now,
      ],
    });
  }

  // advance the purchase sequence (guarded against a concurrent writer)
  if (fy) {
    stmts.push({
      sql: `UPDATE fiscal_years SET next_purchase_no = next_purchase_no + 1
            WHERE id = ? AND next_purchase_no = ?`,
      args: [fy.id, seq],
    });
  }

  await db().batch(stmts);
  return { id: purchaseId, purchaseNo };
}

export interface PurchaseListRow {
  id: string;
  purchaseNo: string | null;
  supplierName: string;
  supplierInvoiceNo: string;
  dateBs: string;
  dateAd: string;
  totalPaisa: number;
  /** purchase returns made against this bill (0045) */
  returnedPaisa: number;
  /** delivery paid to a courier for this bill, each a payment voucher (0030) */
  delivery: PurchaseCharge[];
}

export interface PurchaseCharge {
  voucherId: string;
  voucherNo: string;
  amountPaisa: number;
}

export async function listPurchases(): Promise<PurchaseListRow[]> {
  const [res, charges] = await Promise.all([
    db().execute(
      `SELECT p.id, p.purchase_no, p.supplier_invoice_no, p.date_bs, p.date_ad,
              p.total_paisa, s.name AS supplier_name,
              COALESCE((SELECT SUM(r.total_paisa) FROM purchase_returns r WHERE r.purchase_id = p.id), 0) AS returned
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
       ORDER BY p.date_ad DESC, p.created_at DESC`,
    ),
    // delivery paid for a bill: payment vouchers that name it (0030), still standing
    db().execute(
      `SELECT v.purchase_id, v.id, v.voucher_no, f.bs_label,
              COALESCE(SUM(CASE WHEN vl.account_id = 'acc:misc' THEN vl.debit_paisa ELSE 0 END), 0) AS delivery
         FROM vouchers v
         JOIN fiscal_years f ON f.id = v.fiscal_year_id
         JOIN voucher_lines vl ON vl.voucher_id = v.id
        WHERE v.purchase_id IS NOT NULL AND v.status = 'posted'
        GROUP BY v.id
        ORDER BY v.date_ad, v.created_at`,
    ),
  ]);
  const byPurchase = new Map<string, PurchaseCharge[]>();
  for (const c of charges.rows) {
    const list = byPurchase.get(c.purchase_id as string) ?? [];
    list.push({
      voucherId: c.id as string,
      voucherNo: voucherNoLabel("payment", c.bs_label as string, Number(c.voucher_no)),
      amountPaisa: Number(c.delivery),
    });
    byPurchase.set(c.purchase_id as string, list);
  }
  return res.rows.map((r: Row) => ({
    id: r.id as string,
    purchaseNo: (r.purchase_no as string | null) ?? null,
    supplierName: r.supplier_name as string,
    supplierInvoiceNo: r.supplier_invoice_no as string,
    dateBs: r.date_bs as string,
    dateAd: r.date_ad as string,
    totalPaisa: Number(r.total_paisa),
    returnedPaisa: Number(r.returned),
    delivery: byPurchase.get(r.id as string) ?? [],
  }));
}

/** A purchase bill's label for a narration: their bill number, else ours. */
export async function purchaseLabel(purchaseId: string): Promise<string | null> {
  const res = await db().execute({
    sql: `SELECT p.purchase_no, p.supplier_invoice_no, s.name AS supplier_name
            FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?`,
    args: [purchaseId],
  });
  const r = res.rows[0];
  if (!r) return null;
  const no = r.supplier_invoice_no ? `bill #${r.supplier_invoice_no as string}` : ((r.purchase_no as string | null) ?? "purchase");
  return `${r.supplier_name as string} ${no}`;
}

export interface PurchaseReturnLineInput {
  batchId: string;
  itemId: string;
  baseQty: number;
  /** what leaves the stock: base quantity times the batch's cost */
  costPaisa: number;
}

export interface PurchaseReturnInput {
  supplierId: string;
  /** the bill the goods came on; it is what the return comes off (0045) */
  purchaseId?: string | null;
  dateAd: string;
  dateBs: string;
  reason: string;
  lines: PurchaseReturnLineInput[];
  /**
   * What comes off the supplier's balance, when their credit note says other
   * than the stock cost (3,232.80 rounded to 3,233.00). Defaults to the cost.
   */
  creditPaisa?: number;
  userId: string;
}

export class PurchaseReturnShortError extends Error {
  userMessage = "There is less of that batch in stock than the return. Reload and try again.";
}

/**
 * Record a purchase return in one transaction: stock down (guarded), header
 * and lines, and the supplier's balance down by what they credit.
 */
export async function createPurchaseReturn(
  input: PurchaseReturnInput,
): Promise<string> {
  const returnId = ulid();
  const now = new Date().toISOString();
  const cost = input.lines.reduce((s, l) => s + l.costPaisa, 0);
  const credit = input.creditPaisa ?? cost;

  const tx = await db().transaction("write");
  try {
    await tx.execute({
      sql: `INSERT INTO purchase_returns
              (id, return_no, supplier_id, purchase_id, date_ad, date_bs, reason, total_paisa, user_id, created_at)
            VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        returnId,
        input.supplierId,
        input.purchaseId ?? null,
        input.dateAd,
        input.dateBs,
        input.reason,
        credit,
        input.userId,
        now,
      ],
    });

    for (const l of input.lines) {
      const res = await tx.execute({
        sql: `UPDATE batches SET remaining_base_qty = remaining_base_qty - ?
               WHERE id = ? AND remaining_base_qty >= ?`,
        args: [l.baseQty, l.batchId, l.baseQty],
      });
      if (res.rowsAffected !== 1) throw new PurchaseReturnShortError();
      await tx.execute({
        sql: `INSERT INTO stock_moves
                (id, batch_id, item_id, base_qty_delta, reason, ref_table, ref_id, user_id, at)
              VALUES (?, ?, ?, ?, 'purchase_return', 'purchase_returns', ?, ?, ?)`,
        args: [ulid(), l.batchId, l.itemId, -l.baseQty, returnId, input.userId, now],
      });
      await tx.execute({
        sql: `INSERT INTO purchase_return_lines
                (id, purchase_return_id, batch_id, base_qty, cost_paisa)
              VALUES (?, ?, ?, ?, ?)`,
        args: [ulid(), returnId, l.batchId, l.baseQty, l.costPaisa],
      });
    }
    await tx.commit();
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // already unwound
    }
    throw err;
  }

  return returnId;
}

/** The unit each item was last bought in, by item id. */
export async function lastPurchaseUnitLevels(): Promise<Record<string, number>> {
  // SQLite takes the bare column from the row holding the MAX().
  const res = await db().execute(
    `SELECT pl.item_id, pl.unit_level, MAX(p.created_at || pl.id) AS latest
       FROM purchase_lines pl JOIN purchases p ON p.id = pl.purchase_id
      GROUP BY pl.item_id`,
  );
  const out: Record<string, number> = {};
  for (const r of res.rows) out[r.item_id as string] = Number(r.unit_level);
  return out;
}

/** A line of a bill that still has stock to send back. */
export interface ReturnableLine {
  batchId: string;
  itemId: string;
  brandName: string;
  batchNo: string;
  expiryDateAd: string;
  /** the unit it was bought in, which the return is entered in by default */
  unitLevel: number;
  remainingBaseQty: number;
  costPaisaPerBase: number;
}

export interface ReturnableBill {
  id: string;
  purchaseNo: string | null;
  supplierId: string;
  supplierInvoiceNo: string;
  dateBs: string;
  totalPaisa: number;
  /** already returned against this bill */
  returnedPaisa: number;
  lines: ReturnableLine[];
}

/** Bills that still hold stock, with their lines, for the purchase return form. */
export async function returnableBills(): Promise<ReturnableBill[]> {
  const [bills, lines] = await Promise.all([
    db().execute(
      `SELECT p.id, p.purchase_no, p.supplier_id, p.supplier_invoice_no, p.date_bs, p.total_paisa,
              COALESCE((SELECT SUM(r.total_paisa) FROM purchase_returns r WHERE r.purchase_id = p.id), 0) AS returned
         FROM purchases p
        WHERE EXISTS (SELECT 1 FROM batches b WHERE b.purchase_id = p.id AND b.remaining_base_qty > 0)
        ORDER BY p.date_ad DESC, p.created_at DESC`,
    ),
    db().execute(
      `SELECT b.purchase_id, b.id, b.item_id, i.brand_name, b.batch_no, b.expiry_date_ad,
              b.remaining_base_qty, b.purchase_cost_paisa_per_base, pl.unit_level
         FROM batches b
         JOIN items i ON i.id = b.item_id
         LEFT JOIN purchase_lines pl ON pl.batch_id = b.id
        WHERE b.purchase_id IS NOT NULL AND b.remaining_base_qty > 0
        ORDER BY i.brand_name, b.expiry_date_ad`,
    ),
  ]);
  const byBill = new Map<string, ReturnableLine[]>();
  for (const r of lines.rows) {
    const list = byBill.get(r.purchase_id as string) ?? [];
    list.push({
      batchId: r.id as string,
      itemId: r.item_id as string,
      brandName: r.brand_name as string,
      batchNo: r.batch_no as string,
      expiryDateAd: r.expiry_date_ad as string,
      unitLevel: Number(r.unit_level ?? 0),
      remainingBaseQty: Number(r.remaining_base_qty),
      costPaisaPerBase: Number(r.purchase_cost_paisa_per_base),
    });
    byBill.set(r.purchase_id as string, list);
  }
  return bills.rows.map((r: Row) => ({
    id: r.id as string,
    purchaseNo: (r.purchase_no as string | null) ?? null,
    supplierId: r.supplier_id as string,
    supplierInvoiceNo: r.supplier_invoice_no as string,
    dateBs: r.date_bs as string,
    totalPaisa: Number(r.total_paisa),
    returnedPaisa: Number(r.returned),
    lines: byBill.get(r.id as string) ?? [],
  }));
}

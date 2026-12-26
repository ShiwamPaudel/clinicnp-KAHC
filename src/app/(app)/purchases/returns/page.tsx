import { requirePermission } from "@/lib/session";
import { requireModulePage } from "@/lib/modules";
import { listSuppliers } from "@/lib/repos/suppliers";
import { listItems } from "@/lib/repos/items";
import { returnableBills } from "@/lib/repos/purchases";
import { formatPaisa } from "@/lib/money";
import { PageShell } from "@/components/app/page-shell";
import {
  PurchaseReturnForm,
  type ReturnBill,
} from "@/components/app/purchase-return-form";

export default async function PurchaseReturnPage() {
  await requirePermission("purchases.manage");
  await requireModulePage("pharmacy");
  const [suppliers, items, bills] = await Promise.all([
    listSuppliers(),
    listItems(true),
    returnableBills(),
  ]);

  const unitsByItem = new Map(items.map((i) => [i.id, i.units]));

  const rows: ReturnBill[] = bills.map((b) => ({
    id: b.id,
    label: [
      b.supplierInvoiceNo ? `Bill ${b.supplierInvoiceNo}` : (b.purchaseNo ?? "Purchase"),
      b.dateBs,
      formatPaisa(b.totalPaisa),
    ].join(" · "),
    supplierId: b.supplierId,
    totalPaisa: b.totalPaisa,
    returnedPaisa: b.returnedPaisa,
    lines: b.lines.map((l) => ({
      batchId: l.batchId,
      brandName: l.brandName,
      batchNo: l.batchNo,
      expiryDateAd: l.expiryDateAd,
      unitLevel: l.unitLevel,
      remainingBaseQty: l.remainingBaseQty,
      costPaisaPerBase: l.costPaisaPerBase,
      units: (unitsByItem.get(l.itemId) ?? []).map((u) => ({
        level: u.level,
        name: u.name,
        factorToBase: u.factorToBase,
      })),
    })),
  }));

  return (
    <PageShell title="Purchase return">
      <PurchaseReturnForm suppliers={suppliers} bills={rows} />
    </PageShell>
  );
}

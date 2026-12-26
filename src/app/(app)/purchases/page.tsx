import Link from "next/link";
import { Plus, ShoppingCart, RotateCcw } from "lucide-react";
import { requirePermission } from "@/lib/session";
import { requireModulePage } from "@/lib/modules";
import { listPurchases } from "@/lib/repos/purchases";
import { formatPaisa } from "@/lib/money";
import { PageShell } from "@/components/app/page-shell";
import { Table, THead, TR, TH, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PurchaseDelivery } from "@/components/app/purchase-delivery";
import { listMoneyAccounts } from "@/lib/repos/accounts";

export default async function PurchasesPage() {
  await requirePermission("purchases.manage");
  await requireModulePage("pharmacy");
  const [purchases, money] = await Promise.all([listPurchases(), listMoneyAccounts()]);
  const moneyAccounts = money.map((m) => ({ id: m.id, name: m.name }));

  return (
    <PageShell
      title="Purchases"
      actions={
        <div className="flex gap-2">
          <Link href="/purchases/returns">
            <Button variant="secondary">
              <RotateCcw className="h-4 w-4" />
              Purchase return
            </Button>
          </Link>
          <Link href="/purchases/new">
            <Button>
              <Plus className="h-4 w-4" />
              New purchase
            </Button>
          </Link>
        </div>
      }
    >
      {purchases.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          message="No purchases yet. Record stock coming in from a supplier."
          action={
            <Link href="/purchases/new">
              <Button>New purchase</Button>
            </Link>
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Purchase no.</TH>
              <TH>Supplier</TH>
              <TH>Their invoice</TH>
              <TH>Date</TH>
              <TH numeric>Total</TH>
              <TH numeric>Returned</TH>
              <TH numeric>Net</TH>
              <TH numeric>Delivery</TH>
            </TR>
          </THead>
          <tbody>
            {purchases.map((p) => (
              <TR key={p.id}>
                <TD className="font-mono">{p.purchaseNo ?? "-"}</TD>
                <TD className="font-medium text-sage-900">{p.supplierName}</TD>
                <TD>{p.supplierInvoiceNo || "-"}</TD>
                <TD>{p.dateBs}</TD>
                <TD numeric>{formatPaisa(p.totalPaisa)}</TD>
                <TD numeric className={p.returnedPaisa > 0 ? "" : "text-sage-400"}>
                  {p.returnedPaisa > 0 ? `- ${formatPaisa(p.returnedPaisa, false)}` : "-"}
                </TD>
                <TD numeric className="font-medium text-sage-900">
                  {formatPaisa(p.totalPaisa - p.returnedPaisa)}
                </TD>
                <TD numeric>
                  <PurchaseDelivery
                    purchaseId={p.id}
                    purchaseLabel={p.supplierInvoiceNo ? `${p.supplierName} bill #${p.supplierInvoiceNo}` : (p.purchaseNo ?? p.supplierName)}
                    paid={p.delivery}
                    moneyAccounts={moneyAccounts}
                  />
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      )}
    </PageShell>
  );
}

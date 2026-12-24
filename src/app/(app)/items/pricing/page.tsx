import { requirePermission } from "@/lib/session";
import { requireModulePage } from "@/lib/modules";
import { listItems } from "@/lib/repos/items";
import { getShowInactiveItems } from "@/lib/repos/company";
import { PageShell } from "@/components/app/page-shell";
import { PricingGrid } from "@/components/app/pricing-grid";

export default async function PricingPage() {
  await requirePermission("prices.manage");
  await requireModulePage("pharmacy");

  // Switched-off items only when Settings → Company says Items shows them
  // (0044): then one can still be priced before it is switched back on.
  const items = await listItems(await getShowInactiveItems());

  return (
    <PageShell title="Set prices">
      <PricingGrid
        items={items.map((i) => ({
          id: i.id,
          brandName: i.brandName,
          genericName: i.genericName,
          category: i.category,
          units: i.units.map((u) => ({
            level: u.level,
            name: u.name,
            factorToBase: u.factorToBase,
            sellingRatePaisa: u.sellingRatePaisa,
            isDefaultSelling: u.isDefaultSelling,
          })),
        }))}
      />
    </PageShell>
  );
}

import { requirePermission } from "@/lib/session";
import { getCompany, getPercentDiscountMethod, getShowInactiveItems } from "@/lib/repos/company";
import { getModules } from "@/lib/modules";
import { CompanyForm } from "@/components/app/company-form";
import { DiscountMethodSetting } from "@/components/app/discount-method-setting";
import { InactiveItemsSetting } from "@/components/app/inactive-items-setting";

export default async function CompanySettingsPage() {
  await requirePermission("settings.manage");
  const company = await getCompany();
  const percentMethod = await getPercentDiscountMethod();
  const [modules, showInactiveItems] = await Promise.all([getModules(), getShowInactiveItems()]);
  return (
    <main className="mx-auto w-full max-w-[1240px] flex-1 p-6">
      <CompanyForm initial={company} />
      <DiscountMethodSetting initial={percentMethod} />
      {/* items belong to the pharmacy */}
      {modules.pharmacy && <InactiveItemsSetting initial={showInactiveItems} />}
    </main>
  );
}

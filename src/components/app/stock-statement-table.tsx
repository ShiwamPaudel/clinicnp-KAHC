import { formatPaisa } from "@/lib/money";
import { packQtyText } from "@/lib/stock-statement";
import { totalLines, type StatementRow, type StatementTotals } from "@/lib/stock-statement-view";
import { cn } from "@/lib/cn";

/**
 * The Stock ledger's statement: one line per medicine for the dates chosen,
 * quantities in the pack it is sold in (owner, 2083-09-09, after the
 * distributors' stock and sales statements). Each name opens that medicine's
 * movements: `hrefFor` says where.
 */
export function StockStatementTable({
  rows,
  totals,
  hrefFor,
}: {
  rows: StatementRow[];
  totals: StatementTotals;
  hrefFor: (itemId: string) => string;
}) {
  const head = "whitespace-nowrap px-2.5 py-2 text-left font-semibold";
  const num = "whitespace-nowrap px-2.5 py-1.5 text-right tnum";
  return (
    <div className="overflow-x-auto rounded-[10px] border border-line bg-cream-50">
      <table className="w-full border-collapse text-[13px]">
        <thead className="bg-sage-75 text-[12px] text-sage-900">
          <tr>
            <th className={head}>Medicine</th>
            <th className={head}>Pack</th>
            <th className={cn(head, "text-right")}>Opening</th>
            <th className={cn(head, "text-right")}>Purchase</th>
            <th className={cn(head, "text-right")}>Sales return</th>
            <th className={cn(head, "text-right")}>Total</th>
            <th className={cn(head, "text-right")}>Sales</th>
            <th className={cn(head, "text-right")}>Purchase return</th>
            <th className={cn(head, "text-right")}>Stock out</th>
            <th className={cn(head, "text-right")}>Adjust</th>
            <th className={cn(head, "text-right")}>Closing</th>
            <th className={cn(head, "text-right")}>Rate</th>
            <th className={cn(head, "text-right")}>Stock value</th>
            <th className={cn(head, "text-right")}>Sales value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, pack, line, stockValuePaisa, salesValuePaisa }) => {
            const q = (base: number) => packQtyText(base, pack.factorToBase);
            return (
              <tr key={item.id} className="border-t border-line">
                <td className="px-2.5 py-1.5">
                  <a href={hrefFor(item.id)} className="font-medium text-sage-900 hover:underline">
                    {item.brandName}
                  </a>
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5 text-sage-600">{pack.label}</td>
                <td className={num}>{q(line.openingBase)}</td>
                <td className={num}>{q(line.purchaseBase)}</td>
                <td className={num}>{q(line.salesReturnBase)}</td>
                <td className={cn(num, "font-medium")}>{q(line.totalBase)}</td>
                <td className={num}>{q(line.salesBase)}</td>
                <td className={num}>{q(line.purchaseReturnBase)}</td>
                <td className={num}>{q(line.stockOutBase)}</td>
                <td className={num}>{q(line.adjustBase)}</td>
                <td className={cn(num, "font-semibold text-sage-900")}>{q(line.closingBase)}</td>
                <td className={num}>{pack.ratePaisa ? formatPaisa(pack.ratePaisa, false) : "-"}</td>
                <td className={num}>{formatPaisa(stockValuePaisa, false)}</td>
                <td className={num}>{formatPaisa(salesValuePaisa, false)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* the totals under the statement, as on the distributors' sheets */}
      <div className="border-t-2 border-line px-2.5 py-2">
        {totalLines(totals).map((t) => (
          <div key={t.label} className="flex max-w-[560px] justify-between gap-4 py-0.5 text-[13px] font-semibold text-sage-900">
            <span>{t.label}</span>
            <span className="tnum">{formatPaisa(t.paisa, false)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

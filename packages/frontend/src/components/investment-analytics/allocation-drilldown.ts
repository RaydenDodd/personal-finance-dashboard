import type { DonutNode } from '@/components/common/charts/drilldown-donut.vue';
import type { InvestmentAnalytics } from '@bt/shared/types/investment-analytics';

/** Presentation grouping of existing exposure contributions. */
export function allocationDrilldown(analytics: InvestmentAnalytics, mode: string): DonutNode[] {
  const rows = analytics.allocations[mode] ?? [];
  const toNode = (row: (typeof rows)[number]): DonutNode => ({
    id: row.key,
    name: row.label,
    amount: Number(row.value),
  });
  if (mode === 'brokerage' || mode === 'accountType') return rows.map(toNode);

  const exposureById = new Map(analytics.exposure.map((row) => [row.id, row]));
  const fundChildren = new Map<string, DonutNode[]>();
  if (mode === 'holdings') {
    const funds = new Set(analytics.holdings.filter((holding) => holding.isFund).map((holding) => holding.id));
    for (const exposure of analytics.exposure) {
      const amounts = new Map<string, number>();
      for (const source of exposure.contributions) {
        if (source.fundId && funds.has(source.fundId)) {
          amounts.set(source.fundId, (amounts.get(source.fundId) ?? 0) + Number(source.value));
        }
      }
      for (const [fundId, amount] of amounts) {
        const children = fundChildren.get(fundId) ?? [];
        children.push({ id: exposure.id, name: exposure.unknown ? exposure.name : exposure.symbol, amount });
        fundChildren.set(fundId, children);
      }
    }
  }

  return rows.map((row) => {
    const node = toNode(row);
    let children: DonutNode[];
    if (mode === 'holdings') {
      children = fundChildren.get(row.key) ?? [];
      if (!children.some((child) => !exposureById.get(child.id)?.unknown)) children = [];
    } else if (mode === 'underlying') {
      children =
        exposureById.get(row.key)?.contributions.map((source, index) => ({
          id: source.portfolioId + ':' + (source.fundId ?? 'direct') + ':' + index,
          name: (source.fundSymbol ?? 'Direct') + ' / ' + source.portfolioName,
          amount: Number(source.value),
        })) ?? [];
    } else {
      children = row.securityIds.flatMap((id) => {
        const exposure = exposureById.get(id);
        return exposure
          ? [
              {
                id,
                name: exposure.unknown ? exposure.name : exposure.symbol,
                amount: Number(exposure.totalValue),
              },
            ]
          : [];
      });
    }
    return children.length ? { ...node, children: children.sort((a, b) => b.amount - a.amount) } : node;
  });
}

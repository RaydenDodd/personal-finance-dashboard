import type { DonutNode } from '@/components/common/charts/drilldown-donut.vue';
import type { InvestmentAllocation, InvestmentAnalytics } from '@bt/shared/types/investment-analytics';
import { investmentLabel } from '@bt/shared/types/investment-plan-funds';

const sectorNames = new Map([
  ['basic materials', 'Materials'],
  ['communication', 'Communication Services'],
  ['communication services', 'Communication Services'],
  ['consumer cyclical', 'Consumer Discretionary'],
  ['consumer defensive', 'Consumer Staples'],
  ['consumer discretionary', 'Consumer Discretionary'],
  ['consumer staples', 'Consumer Staples'],
  ['energy', 'Energy'],
  ['financial services', 'Financials'],
  ['financials', 'Financials'],
  ['health care', 'Health Care'],
  ['healthcare', 'Health Care'],
  ['industrials', 'Industrials'],
  ['information technology', 'Technology'],
  ['materials', 'Materials'],
  ['real estate', 'Real Estate'],
  ['technology', 'Technology'],
  ['utilities', 'Utilities'],
]);

function sectorName(label: string) {
  const [source, sector, ...extra] = label.split(' · ');
  if (extra.length || (sector && !['iShares sector', 'Yahoo Finance', 'GICS', 'Morningstar'].includes(source!)))
    return undefined;
  return sectorNames.get((sector ?? label).trim().toLowerCase());
}

function sectorSlices(rows: InvestmentAllocation[]) {
  const slices = new Map<
    string,
    {
      key: string;
      label: string;
      amount: number;
      securityIds: Set<string>;
      sourceAmounts: NonNullable<InvestmentAllocation['sourceAmounts']>;
    }
  >();
  for (const row of rows) {
    const name = sectorName(row.label);
    const key = name ?? row.key;
    const slice = slices.get(key) ?? {
      key,
      label: name ?? row.label,
      amount: 0,
      securityIds: new Set<string>(),
      sourceAmounts: [] as NonNullable<InvestmentAllocation['sourceAmounts']>,
    };
    slice.sourceAmounts.push(...(row.sourceAmounts ?? []));
    slice.amount += Number(row.value);
    for (const id of row.securityIds) slice.securityIds.add(id);
    slices.set(key, slice);
  }
  return [...slices.values()].sort((a, b) => b.amount - a.amount);
}

/** Presentation grouping of existing exposure contributions. */
export function allocationDrilldown(analytics: InvestmentAnalytics, mode: string): DonutNode[] {
  const allocations = analytics.allocations[mode] ?? [];
  const rows =
    mode === 'sector'
      ? sectorSlices(allocations)
      : allocations.map(({ key, label, value, securityIds, sourceAmounts }) => ({
          key,
          label,
          amount: Number(value),
          securityIds,
          sourceAmounts,
        }));
  const toNode = (row: (typeof rows)[number]): DonutNode => ({
    id: row.key,
    name: investmentLabel(row.label),
    amount: row.amount,
  });
  if (mode === 'brokerage' || mode === 'accountType') return rows.map(toNode);

  const exposureById = new Map(analytics.exposure.map((row) => [row.id, row]));
  const holdingsById = mode === 'investmentType' ? new Map(analytics.holdings.map((row) => [row.id, row])) : undefined;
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
    } else if (holdingsById) {
      children = [...row.securityIds].flatMap((id) => {
        const holding = holdingsById.get(id);
        return holding ? [{ id, name: investmentLabel(holding.symbol), amount: Number(holding.marketValue) }] : [];
      });
    } else if (mode === 'underlying') {
      children =
        exposureById.get(row.key)?.contributions.map((source, index) => ({
          id: source.portfolioId + ':' + (source.fundId ?? 'direct') + ':' + index,
          name: investmentLabel(source.fundSymbol ?? 'Direct') + ' / ' + source.portfolioName,
          amount: Number(source.value),
        })) ?? [];
    } else {
      children = [...row.securityIds].flatMap((id) => {
        const sources = row.sourceAmounts?.filter((source) => source.id === id);
        if (sources?.length)
          return [{ id, name: sources[0]!.label, amount: sources.reduce((n, source) => n + Number(source.value), 0) }];
        const exposure = exposureById.get(id);
        if (!exposure) return [];
        const classification =
          mode === 'sector' ? exposure.sector : mode === 'industry' ? exposure.industry : undefined;
        const classificationSource = classification?.includes(' · ') ? classification.split(' · ')[0] : undefined;
        const name = exposure.unknown ? exposure.name : exposure.symbol;
        const source = classificationSource === 'iShares sector' ? 'iShares' : classificationSource;
        return [{ id, name: source ? `${name} · ${source}` : name, amount: Number(exposure.totalValue) }];
      });
    }
    return children.length ? { ...node, children: children.sort((a, b) => b.amount - a.amount) } : node;
  });
}

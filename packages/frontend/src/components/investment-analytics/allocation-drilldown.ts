import type { DonutNode } from '@/components/common/charts/drilldown-donut.vue';
import { sectorName } from '@bt/shared/types/investment-allocation-labels';
import type {
  InvestmentAllocation,
  InvestmentAnalytics,
  InvestmentExposure,
} from '@bt/shared/types/investment-analytics';
import { investmentLabel } from '@bt/shared/types/investment-plan-funds';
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

// Match issuer display names only. Keep share-class IDs, valuations, and source rows intact.
// Some fund exports shorten the last word to fit a fixed-width field.
function issuerDisplayKey(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/(?:-|\s+CLASS\s+)[A-Z]$/, '')
    .replace(/\.COM\b/g, '')
    .replace(/\bTECHN$/, 'TECHNOLOGIES')
    .replace(/\bMARK$/, 'MARKETS')
    .replace(/\bCRUISE LINE\b/g, 'CRUISE')
    .replace(/\b(THE|INCORPORATED|INC|COMPANIES|COMPANY|CORPORATION|CORP|COR|CO|PLC|LTD|REIT)\b/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .replace(/(?:GROUP|HOLDINGS|HOLDIN)$/, '');
}

function combineCompanySlices(nodes: DonutNode[], exposureById: Map<string, InvestmentExposure>) {
  const symbols = new Set<string>();
  const repeated = new Set<string>();
  for (const node of nodes) {
    const symbol = exposureById.get(node.id)?.symbol;
    if (!symbol) continue;
    if (symbols.has(symbol)) repeated.add(symbol);
    symbols.add(symbol);
  }
  if (!repeated.size) return nodes;
  const groups = new Map<string, DonutNode>();
  const result: DonutNode[] = [];
  for (const node of nodes) {
    const row = exposureById.get(node.id);
    const name =
      !row?.unknown &&
      row?.name &&
      repeated.has(row.symbol) &&
      (node.name === row.symbol || node.name.startsWith(row.symbol + ' · ')) &&
      issuerDisplayKey(row.name);
    if (!row || !name) {
      result.push(node);
      continue;
    }
    const key = row.symbol + ':' + name;
    const existing = groups.get(key);
    if (!existing) {
      const slice = { ...node };
      groups.set(key, slice);
      result.push(slice);
      continue;
    }
    existing.name = row.symbol;
    existing.amount += node.amount;
    if (node.children?.length) {
      existing.children = [...(existing.children ?? []), ...node.children].sort((a, b) => b.amount - a.amount);
    }
  }
  return result.sort((a, b) => b.amount - a.amount);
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
  const countries =
    mode === 'country' ? new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }) : undefined;
  const toNode = (row: (typeof rows)[number]): DonutNode => ({
    id: row.key,
    name:
      countries && /^[A-Z]{2}$/.test(row.label) ? (countries.of(row.label) ?? row.label) : investmentLabel(row.label),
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

  const nodes = rows.map((row) => {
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
          id: row.key + ':' + source.portfolioId + ':' + (source.fundId ?? 'direct') + ':' + index,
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
    if (mode !== 'underlying' && mode !== 'investmentType') children = combineCompanySlices(children, exposureById);
    return children.length ? { ...node, children: children.sort((a, b) => b.amount - a.amount) } : node;
  });
  return mode === 'underlying' ? combineCompanySlices(nodes, exposureById) : nodes;
}

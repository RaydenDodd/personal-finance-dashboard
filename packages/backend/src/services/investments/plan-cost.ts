import { PLAN_FUNDS, planFundCode } from '@bt/shared/types/investment-plan-funds';
import Big from 'big.js';

import type { BrokerData } from './broker-records/schema';

type TrackedCost = { quantity: Big; cost: Big; through: string };

/**
 * Alight's export reports signed units and transaction dollars, including fee sales
 * and reinvestment buys. Track the cost of open units, separately from tax lots.
 * Never mark the broker's earlier history complete or backfill missing quantities.
 */
export function planOpenCosts(data?: BrokerData): Map<string, TrackedCost> | undefined {
  if (data?.broker !== 'alight' || !data.fundingCoverage?.verified) return;
  const { from, through, documentSha256 } = data.fundingCoverage;
  if (!data.documents.some((d) => d.sha256 === documentSha256)) return;
  const opening = data.accountObservations?.find((o) => o.date === from && new Big(o.cash).eq(0));
  if (!opening) return;
  const trades = data.sourceEvents.filter((e) => e.symbol || e.units || e.fund);
  const ids = new Set<string>();
  let start = new Big(0);
  const costs = new Map<string, TrackedCost>();
  // The export groups rows by source, not trade order. Units acquired that day
  // participate in that day's automatic transfer at the same fund NAV.
  const ordered = trades.toSorted(
    (a, b) =>
      String(a.valuationDate).localeCompare(String(b.valuationDate)) ||
      Number(Number(a.units) < 0) - Number(Number(b.units) < 0),
  );
  for (const e of ordered) {
    const { sourceRowId, symbol, valuationDate, units, amount, nav } = e;
    if (
      typeof sourceRowId !== 'string' ||
      !sourceRowId ||
      ids.has(sourceRowId) ||
      typeof symbol !== 'string' ||
      !symbol.startsWith('PLAN:') ||
      !Object.hasOwn(PLAN_FUNDS, symbol.slice(5)) ||
      typeof valuationDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(valuationDate) ||
      valuationDate < from ||
      valuationDate > through ||
      ![units, amount, nav].every((v) => typeof v === 'string' && /^-?\d+(?:\.\d+)?(?:e-?\d{1,2})?$/i.test(v))
    )
      return;
    ids.add(sourceRowId);
    const delta = new Big(String(units)),
      paid = new Big(String(amount)),
      price = new Big(String(nav));
    if (!price.gt(0) || !delta.times(paid).gt(0) || delta.times(price).minus(paid).abs().gt('0.005')) return;
    if (valuationDate === from) start = start.plus(paid);
    const prev = costs.get(symbol) ?? { quantity: new Big(0), cost: new Big(0), through };
    const quantity = prev.quantity.plus(delta);
    if (quantity.lt(0)) return;
    const cost = delta.gt(0) ? prev.cost.plus(paid) : prev.cost.times(quantity).div(prev.quantity);
    costs.set(symbol, { quantity, cost, through });
  }
  if (start.gt(0) && start.eq(opening.totalValue)) return costs;
}

export function matchedPlanCost(costs: ReturnType<typeof planOpenCosts>, symbol: string | undefined, quantity: Big) {
  const code = planFundCode(symbol);
  const tracked = code && costs?.get('PLAN:' + code);
  return tracked && quantity.gt(0) && tracked.quantity.eq(quantity) ? tracked : undefined;
}

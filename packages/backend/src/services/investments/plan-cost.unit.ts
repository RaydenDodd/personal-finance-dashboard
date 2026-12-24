import { describe, expect, it } from '@jest/globals';
import Big from 'big.js';

import type { BrokerData } from './broker-records/schema';
import { matchedPlanCost, planOpenCosts } from './plan-cost';

const symbol = 'PLAN:RTX-ESOP';
const scoped = symbol + '-0123456789abcdef';
const data = () =>
  ({
    broker: 'alight',
    documents: [{ sha256: 'proof' }],
    fundingCoverage: { from: '2025-01-02', through: '2025-02-28', verified: true, documentSha256: 'proof' },
    accountObservations: [{ date: '2025-01-02', totalValue: '100', cash: '0' }],
    sourceEvents: [
      { symbol, sourceRowId: 'a', valuationDate: '2025-01-02', units: '10', amount: '100', nav: '10' },
      { symbol, sourceRowId: 'b', valuationDate: '2025-01-31', units: '-12', amount: '-240', nav: '20' },
      { symbol, sourceRowId: 'c', valuationDate: '2025-01-31', units: '2', amount: '40', nav: '20' },
      { symbol, sourceRowId: 'd', valuationDate: '2025-02-01', units: '3', amount: '120', nav: '40' },
      { symbol, sourceRowId: 'e', valuationDate: '2025-02-03', units: '-1', amount: '-45', nav: '45' },
      { symbol, sourceRowId: 'f', valuationDate: '2025-02-13', units: '1', amount: '50', nav: '50' },
    ],
  }) as unknown as BrokerData;
describe('RTX cost of open units', () => {
  it('handles same-day automatic sales, reinvestment purchases and fee disposals at average cost', () => {
    const costs = planOpenCosts(data());
    const matched = matchedPlanCost(costs, scoped, new Big(3));
    expect(matched?.cost.toFixed(2)).toBe('130.00');
    expect(matched?.through).toBe('2025-02-28');
    expect(matchedPlanCost(costs, scoped, new Big(4))).toBeUndefined();
    expect(matchedPlanCost(costs, 'RTX', new Big(3))).toBeUndefined();
  });
  it('refuses duplicated, incomplete or unbalanced activity instead of reporting zero', () => {
    const duplicate = data();
    duplicate.sourceEvents.push(duplicate.sourceEvents[0]!);
    expect(planOpenCosts(duplicate)).toBeUndefined();
    const missing = data();
    missing.sourceEvents.splice(2, 1);
    expect(planOpenCosts(missing)).toBeUndefined();
    const opening = data();
    opening.accountObservations![0]!.totalValue = '101';
    expect(planOpenCosts(opening)).toBeUndefined();
    const wrong = data();
    wrong.sourceEvents[0]!.nav = '9';
    expect(planOpenCosts(wrong)).toBeUndefined();
  });
});

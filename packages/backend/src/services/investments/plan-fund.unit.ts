import { INVESTMENT_TRANSACTION_CATEGORY as Category } from '@bt/shared/types/investments';
import { describe, expect, it } from '@jest/globals';

import { isPlanFund, planFundIdentity, planNavSchema } from './plan-fund';
import { resolveSettlement } from './transactions/settlement-utils';

describe('Plan NAV imports', () => {
  it('separates plan identifiers from market tickers', () => {
    expect(isPlanFund({ providerSymbol: 'PLAN:TEST-FUND' })).toBe(true);
    expect(isPlanFund({ providerSymbol: 'PLAN' })).toBe(false);
    expect(isPlanFund()).toBe(false);
  });
  it('isolates prices by portfolio and rejects unintended symbols, prices and duplicates', () => {
    const a = planFundIdentity('a', 'RTX-ESOP');
    expect(a.symbol).not.toEqual(planFundIdentity('b', 'RTX-ESOP').symbol);
    expect(isPlanFund(a)).toBe(true);
    const row = { date: '2025-01-02', nav: '12.123456' };
    const input = { code: 'RTX-ESOP', prices: [row] };
    expect(planNavSchema.parse(input)).toEqual(input);
    for (const bad of [
      { code: 'RTX' },
      { securityId: 'other' },
      { prices: [row, row] },
      { prices: [{ ...row, nav: '-1' }] },
    ])
      expect(planNavSchema.safeParse({ ...input, ...bad }).success).toBe(false);
  });
  const trade = {
    category: Category.buy,
    quantity: '1.0001',
    price: '12',
    fees: '0',
    holdingCurrencyCode: 'USD',
    settlementCurrencyCode: 'USD',
    settlementAmount: '12.00',
  };
  it('uses validated plan proceeds without inventing fees or relaxing ordinary trades', () => {
    for (const category of [Category.buy, Category.sell]) {
      const settled = resolveSettlement({ ...trade, category, planNav: true });
      expect(Number(settled.amount)).toBe(12);
      expect(Number(settled.settlementAmount)).toBe(12);
      expect(Number(settled.fees)).toBe(0);
    }
    expect(() => resolveSettlement({ ...trade, planNav: true, settlementAmount: '12.01' })).toThrow();
    expect(() => resolveSettlement(trade)).toThrow();
  });
});

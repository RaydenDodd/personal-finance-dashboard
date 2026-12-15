import {
  ASSET_CLASS,
  SECURITY_PROVIDER,
  INVESTMENT_TRANSACTION_CATEGORY as Category,
} from '@bt/shared/types/investments';
import { describe, expect, it } from '@jest/globals';

import { isPlanFund, planFundIdentity } from './plan-fund';
import { resolveSettlement } from './transactions/settlement-utils';

describe('Plan NAV imports', () => {
  it('separates plan identifiers from market tickers', () => {
    expect(isPlanFund({ providerSymbol: 'PLAN:TEST-FUND' })).toBe(true);
    expect(isPlanFund({ providerSymbol: 'PLAN' })).toBe(false);
    expect(isPlanFund()).toBe(false);
  });
  it('requires a separate symbol namespace and ignores unrelated metadata', () => {
    const fund = {
      symbol: 'PLAN:TEST',
      providerSymbol: 'PLAN:TEST',
      name: 'Test',
      currencyCode: 'USD',
      providerName: SECURITY_PROVIDER.composite,
      assetClass: ASSET_CLASS.other,
    };
    expect(planFundIdentity({ ...fund, logoUrl: 'ignored' })).toEqual(fund);
    expect(() => planFundIdentity({ ...fund, symbol: 'SPY' })).toThrow();
    expect(() => planFundIdentity({ ...fund, symbol: 'SPY', providerSymbol: 'SPY' })).toThrow();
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

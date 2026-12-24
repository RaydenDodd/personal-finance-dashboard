import { investmentLabel, planFundCode, type PlanFundCode } from '@bt/shared/types/investment-plan-funds';
import { INVESTMENT_TRANSACTION_CATEGORY as Category } from '@bt/shared/types/investments';
import { describe, expect, it } from '@jest/globals';

import { isPlanFund, planFundIdentity, planFundMandate, planNavReturns, planNavSchema } from './plan-fund';
import { resolveSettlement } from './transactions/settlement-utils';

describe('Plan NAV imports', () => {
  it.each<[PlanFundCode, string, string, string]>([
    ['RTX-SP500', 'RTX S&P 500', 'Large cap', 'US'],
    ['RTX-SMALL', 'RTX Small Cap', 'Small cap', 'US'],
    ['RTX-INTL', 'RTX Intl', 'Diversified (plan mandate)', 'Developed ex-US'],
    ['RTX-ESOP', 'RTX ESOP', 'Large cap', 'US'],
    ['RTX-STOCK', 'RTX Stock', 'Large cap', 'US'],
  ])('keeps %s scoped while classifying its mandate', (code, label, marketCap, country) => {
    const { symbol } = planFundIdentity('a', code);
    expect(planFundCode(symbol)).toBe(code);
    expect(investmentLabel(symbol)).toBe(label);
    expect(planFundMandate(symbol)).toMatchObject({ assetClass: 'Equity', country, marketCap, market: 'Developed' });
  });
  it('does not classify ordinary RTX shares, unrelated or malformed symbols as a plan', () => {
    for (const symbol of ['RTX', 'PLAN:RTX-SP500', 'PLAN:OTHER-1234567890123456', 'PLAN:RTX-STOCK-1234']) {
      expect(investmentLabel(symbol)).toBe(symbol);
      expect(planFundMandate(symbol)).toBeUndefined();
    }
  });
  it('labels only the evidenced part of a selected interval and excludes outside observations', () => {
    const prices = [
      { date: '2025-01-17', price: '11' },
      { date: '2024-12-20', price: '8' },
      { date: '2025-01-03', price: '10' },
      { date: '2025-02-04', price: '13' },
    ];
    expect(planNavReturns(prices, { custom: '2025-01-01', daily: '2025-01-31' }, '2025-02-07', '2025-01-31')).toEqual({
      custom: { from: '2025-01-03', through: '2025-01-17', percent: '10.000000', partial: true },
    });
    expect(planNavReturns(prices, { custom: '2025-01-17' }, '2025-01-17', '2025-01-17')).toEqual({});
    expect(planNavReturns(prices, { monthly: '2025-01-08' }, '2025-01-31')).toEqual({});
    expect(planNavReturns([prices[0]!, prices[0]!], { custom: '2025-01-01' }, '2025-01-31')).toEqual({});
  });
  it('requires dated prior and current session NAVs for daily returns, including a holiday weekend', () => {
    const prices = [
      { date: '2025-01-17', price: '10' },
      { date: '2025-01-21', price: '9' },
    ];
    const result = planNavReturns(prices, { daily: '2025-01-21', custom: '2025-01-21' }, '2025-01-21', '2025-01-21');
    expect(result.daily).toEqual({ from: '2025-01-17', through: '2025-01-21', percent: '-10.000000', partial: false });
    expect(result.custom).toEqual(result.daily);
    const lagged = planNavReturns(prices, { daily: '2025-01-22', custom: '2025-01-22' }, '2025-01-22', '2025-01-22');
    expect(lagged).toEqual({ priorSession: { ...result.daily, partial: true } });
    expect(planNavReturns(prices, { daily: '2025-01-23' }, '2025-01-23')).toEqual({});
  });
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

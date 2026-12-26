import { describe, expect, it } from '@jest/globals';

import { incomeType, isInterestCredit, knownCombinedGain, reinvestedIds } from './distribution-evidence';

const paid = {
  id: 'income',
  category: 'dividend',
  date: '2026-05-01',
  securityId: 'sec',
  portfolioId: 'p',
  currency: 'USD',
  amount: '10',
  settled: '10',
  name: 'Fund',
};
const buy = { ...paid, id: 'purchase', category: 'buy', name: 'Dividend Reinvestment', settled: '10.00' };
describe('distribution evidence', () => {
  it('separates recorded lending credits from charges, deposits, and internal transfers', () => {
    const credit = {
      toPortfolioId: 'p',
      fromPortfolioId: null,
      isAdjustment: true,
      description: 'broker-row:abc export.csv: Securities lending interest of $0.50 received',
    };
    expect(isInterestCredit(credit)).toBe(true);
    expect(isInterestCredit({ ...credit, description: 'broker-row:abc export.csv: Margin interest paid' })).toBe(false);
    expect(isInterestCredit({ ...credit, fromPortfolioId: 'p', toPortfolioId: null })).toBe(false);
    expect(isInterestCredit({ ...credit, fromPortfolioId: 'q' })).toBe(false);
    expect(isInterestCredit({ ...credit, isAdjustment: false })).toBe(false);
  });
  it('requires an explicit investment interest label', () => {
    expect(incomeType('Sweep Interest')).toBe('interest');
    expect(incomeType('High Interest Bond Fund')).toBe('dividend');
    expect(incomeType(null)).toBe('dividend');
  });
  it('consumes each marked buy once regardless of ordering or decimal formatting', () => {
    expect([...reinvestedIds([buy, paid, { ...paid, id: 'another' }])]).toEqual(['income']);
  });
  it.each([
    { name: 'Buy' },
    { currency: 'CAD' },
    { portfolioId: 'other' },
    { date: '2026-05-02' },
    { amount: '9' },
    { settled: '9' },
    { securityId: 'other' },
  ])('does not infer a reinvestment from %j', (change) => {
    expect(reinvestedIds([paid, { ...buy, ...change }]).size).toBe(0);
  });
  it('only adds gains where both measurements cover the same portfolio', () => {
    const partial = [
      { historyComplete: false, realizedGain: '111', unrealizedGain: '99' },
      { historyComplete: true, realizedGain: null, unrealizedGain: '10' },
    ];
    expect(knownCombinedGain(partial)).toBeUndefined();
    expect(
      knownCombinedGain([...partial, { historyComplete: true, realizedGain: '-5.1', unrealizedGain: '12.2' }]),
    ).toMatchObject({ value: '7.1', status: 'partial' });
  });
});

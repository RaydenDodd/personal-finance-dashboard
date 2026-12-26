import type { InvestmentMetric, InvestmentPortfolio } from '@bt/shared/types/investment-analytics';
import Big from 'big.js';

type IncomeLeg = {
  id: string;
  portfolioId: string;
  date: string;
  securityId: string;
  category: string;
  name: string | null;
  currency: string;
  settled: string;
  amount: string;
};

// A matching purchase alone isn't proof. Require broker reinvestment wording and
// consume each marked buy once, using the same cash legs as the return calculation.
export function reinvestedIds(legs: IncomeLeg[]) {
  const key = (leg: IncomeLeg) =>
    JSON.stringify([
      leg.portfolioId,
      leg.date,
      leg.securityId,
      leg.currency,
      new Big(leg.settled).toString(),
      new Big(leg.amount).toString(),
    ]);
  const buys = new Map<string, number>();
  const result = new Set<string>();
  for (const leg of legs) {
    if (
      leg.category !== 'buy' ||
      !leg.securityId ||
      !leg.currency ||
      !/\b(reinvestment|reinvested|reinvest|drip)\b/i.test(leg.name ?? '')
    )
      continue;
    const k = key(leg);
    buys.set(k, (buys.get(k) ?? 0) + 1);
  }
  for (const leg of legs) {
    if (leg.category !== 'dividend' || !leg.securityId || !leg.currency || !new Big(leg.settled).gt(0)) continue;
    const k = key(leg);
    const available = buys.get(k) ?? 0;
    if (!available) continue;
    buys.set(k, available - 1);
    result.add(leg.id);
  }
  return result;
}

// Only classify income explicitly identified as interest by the investment feed.
export const incomeType = (name: string | null) =>
  /^(?:cash |sweep |credit )?interest(?: income| paid| payment)?$/i.test(name?.trim() ?? '') ? 'interest' : 'dividend';

// Broker imports keep lending income in cash adjustments, separate from security distributions.
export function isInterestCredit(row: {
  isAdjustment: boolean;
  fromPortfolioId: string | null;
  toPortfolioId: string | null;
  description: string | null;
}) {
  if (!row.isAdjustment || row.fromPortfolioId || !row.toPortfolioId) return false;
  const label = row.description?.split(':').at(-1)?.trim() ?? '';
  return /^securities lending interest\b.*\breceived\b/i.test(label) || incomeType(label) === 'interest';
}

export function knownCombinedGain(
  portfolios: Pick<InvestmentPortfolio, 'historyComplete' | 'realizedGain' | 'unrealizedGain'>[],
): InvestmentMetric | undefined {
  // Tax reports can span different years. Only combine both legs for the same covered accounts.
  const covered = portfolios.filter((p) => p.historyComplete && p.realizedGain != null && p.unrealizedGain != null);
  if (!covered.length) return;
  return {
    value: covered.reduce((total, p) => total.plus(p.realizedGain!).plus(p.unrealizedGain!), new Big(0)).toString(),
    status: 'partial',
    reason: `Realized and unrealized gains for ${covered.length} of ${portfolios.length} portfolios with complete history and basis.`,
  };
}

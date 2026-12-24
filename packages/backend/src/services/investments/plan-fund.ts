import type { InvestmentClassification, InvestmentHolding } from '@bt/shared/types/investment-analytics';
import { latestUsEquitySessionDate, previousUsEquitySession } from '@bt/shared/types/investment-market';
import { PLAN_FUNDS, planFundCode, type PlanFundCode } from '@bt/shared/types/investment-plan-funds';
import { ASSET_CLASS, SECURITY_PROVIDER } from '@bt/shared/types/investments';
import Big from 'big.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';

export const isPlanFund = (security?: { providerSymbol?: string } | null) =>
  security?.providerSymbol?.startsWith('PLAN:') === true;

// RTX Savings Plan Form 11-K (2025), Note 1, and Alight's RAYSIP annual fund disclosure.
// These describe the mandate only. Never generate constituent weights or quote an index as a plan unit.
export const INTERNATIONAL_MANDATE = 'Developed ex-US';
export function planFundMandate(symbol: string): InvestmentClassification | undefined {
  const code = planFundCode(symbol);
  if (!code) return;
  const international = code === 'RTX-INTL';
  const employer = code === 'RTX-ESOP' || code === 'RTX-STOCK';
  const diversified = 'Diversified (plan mandate)';
  // Morningstar category, RTX plan profiles P01638X032, 029 and 030 (2026-09-30).
  return {
    assetClass: 'Equity',
    country: international ? INTERNATIONAL_MANDATE : 'US',
    region: international ? INTERNATIONAL_MANDATE : 'North America',
    market: 'Developed',
    sector: employer ? 'Industrials' : diversified,
    industry: employer ? 'Aerospace & Defense' : diversified,
    marketCap: international ? diversified : code === 'RTX-SMALL' ? 'Small cap' : 'Large cap',
    ...(!employer && { style: code === 'RTX-SMALL' ? 'Growth' : 'Blend' }),
  };
}

export const planNavSchema = z
  .object({
    code: z.enum(Object.keys(PLAN_FUNDS) as PlanFundCode[]),
    prices: z
      .array(
        z.object({
          date: z.iso.date(),
          nav: z
            .string()
            .regex(/^\d{1,8}(\.\d{1,10})?$/)
            .refine((n) => Number(n) > 0),
        }),
      )
      .min(1)
      .max(1000)
      .refine((rows) => new Set(rows.map((r) => r.date)).size === rows.length),
  })
  .strict();

// Plan units have no market ticker. Scope pricing to the owned mirror and
// never accept a caller-supplied security ID, provider, or account metadata.
export function planFundIdentity(portfolioId: string, code: PlanFundCode) {
  const scope = createHash('sha256').update(portfolioId).digest('hex').slice(0, 16);
  const symbol = 'PLAN:' + code + '-' + scope;
  return {
    symbol,
    providerSymbol: symbol,
    name: 'RTX Savings Plan - ' + PLAN_FUNDS[code].name,
    currencyCode: 'USD',
    assetClass: ASSET_CLASS.other,
    providerName: SECURITY_PROVIDER.composite,
  };
}

/** Sparse plan observations support a dated unit-price return, never a synthetic daily close. */
export function planNavReturns(
  prices: { date: string; price: string }[],
  dates: Record<string, string>,
  today: string,
  customThrough?: string,
) {
  const result: NonNullable<InvestmentHolding['planNavReturns']> = {};
  const sorted = prices.toSorted((a, b) => a.date.localeCompare(b.date));
  // A plan may publish after the public market closes. Keep the last completed
  // session in its own field, never in today's return or a historical selection.
  if (dates.daily === today && sorted.at(-1)?.date === previousUsEquitySession(today))
    dates = { ...dates, priorSession: previousUsEquitySession(today) };
  for (const [period, from] of Object.entries(dates)) {
    const through =
      period === 'daily' || period === 'priorSession'
        ? from
        : period === 'custom' && customThrough
          ? customThrough
          : today;
    const singleDay = from === through;
    const opening = period === 'custom' || singleDay ? previousUsEquitySession(from) : latestUsEquitySessionDate(from);
    const closing = latestUsEquitySessionDate(through);
    const first = sorted.find((p) => p.date === opening) ?? sorted.find((p) => p.date >= from);
    const last = sorted.findLast((p) => p.date <= through);
    if (!first || !last || first.date >= last.date || !new Big(first.price).gt(0) || !new Big(last.price).gt(0))
      continue;
    const partial = first.date !== opening || last.date !== closing;
    if (singleDay && (partial || closing !== through)) continue;
    result[period] = {
      from: first.date,
      through: last.date,
      percent: new Big(last.price).div(first.price).minus(1).times(100).toFixed(6),
      partial: partial || period === 'priorSession',
    };
  }
  return result;
}

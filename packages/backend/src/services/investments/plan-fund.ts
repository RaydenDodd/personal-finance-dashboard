import { ASSET_CLASS, SECURITY_PROVIDER } from '@bt/shared/types/investments';
import { createHash } from 'node:crypto';
import { z } from 'zod';

export const isPlanFund = (security?: { providerSymbol?: string } | null) =>
  security?.providerSymbol?.startsWith('PLAN:') === true;

const names = {
  'RTX-SP500': 'Equity Fund (S&P 500)',
  'RTX-SMALL': 'Small Company Stock Fund',
  'RTX-INTL': 'International Equity Fund',
  'RTX-ESOP': 'RTX ESOP Fund',
  'RTX-STOCK': 'RTX Stock Fund',
} as const;

export const planNavSchema = z
  .object({
    code: z.enum(Object.keys(names) as Array<keyof typeof names>),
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
export function planFundIdentity(portfolioId: string, code: keyof typeof names) {
  const scope = createHash('sha256').update(portfolioId).digest('hex').slice(0, 16);
  const symbol = 'PLAN:' + code + '-' + scope;
  return {
    symbol,
    providerSymbol: symbol,
    name: 'RTX Savings Plan - ' + names[code],
    currencyCode: 'USD',
    assetClass: ASSET_CLASS.other,
    providerName: SECURITY_PROVIDER.composite,
  };
}

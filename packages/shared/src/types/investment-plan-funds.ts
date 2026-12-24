/** Only the scoped plan symbols issued by the Alight import get a display alias. */
export const PLAN_FUNDS = {
  'RTX-SP500': { name: 'Equity Fund (S&P 500)', label: 'RTX S&P 500' },
  'RTX-SMALL': { name: 'Small Company Stock Fund', label: 'RTX Small Cap' },
  'RTX-INTL': { name: 'International Equity Fund', label: 'RTX Intl' },
  'RTX-ESOP': { name: 'RTX ESOP Fund', label: 'RTX ESOP' },
  'RTX-STOCK': { name: 'RTX Stock Fund', label: 'RTX Stock' },
} as const;

export type PlanFundCode = keyof typeof PLAN_FUNDS;

export function planFundCode(symbol?: string | null): PlanFundCode | undefined {
  const code = symbol?.match(/^PLAN:(RTX-[A-Z0-9]+)-[a-f0-9]{16}$/i)?.[1]?.toUpperCase();
  return code && Object.hasOwn(PLAN_FUNDS, code) ? (code as PlanFundCode) : undefined;
}

/** Keep the original symbol and security ID for filters, imports and price lookups. */
export function investmentLabel(symbol: string) {
  const code = planFundCode(symbol);
  return code ? PLAN_FUNDS[code].label : symbol;
}

import { ASSET_CLASS, SECURITY_PROVIDER, type SecuritySearchResult } from '@bt/shared/types/investments';
import { ValidationError } from '@js/errors';

/** Reserved identifiers for unitized funds with NAVs supplied only by the plan. */
export const isPlanFund = (security?: { providerSymbol?: string } | null) =>
  security?.providerSymbol?.startsWith('PLAN:') === true;

/** Admin price uploads only. Never reuse exchange tickers or untrusted provider metadata. */
export function planFundIdentity(input: SecuritySearchResult) {
  const { symbol, providerSymbol, name, currencyCode, assetClass, providerName } = input;
  if (
    !/^PLAN:[A-Z0-9-]{2,32}$/.test(providerSymbol) ||
    symbol !== providerSymbol ||
    currencyCode !== 'USD' ||
    assetClass !== ASSET_CLASS.other ||
    providerName !== SECURITY_PROVIDER.composite ||
    !name.trim() ||
    name.length > 150
  )
    throw new ValidationError({ message: 'Invalid plan fund identity.' });
  return { symbol, providerSymbol, name, currencyCode, assetClass, providerName };
}

import type {
  CreditCardIssuerBonus,
  CreditCardPointReport,
  CreditCardPointValuation,
  CreditCardRewardMerchantRules,
} from '@bt/shared/types';

import { cardProducts, identifyProduct, type CardProduct, type ProductId } from './card-catalog';
import { activeDiscoverOverrides, discoverQuarterRules } from './discover-calendar';
import type { CardPreferences } from './rewards';

interface WalletSettings {
  creditCardPreferences?: Record<string, CardPreferences>;
  creditCardPointValuations?: CreditCardPointValuation[];
  creditCardPointReports?: CreditCardPointReport[];
  creditCardRewardMerchantRules?: CreditCardRewardMerchantRules[];
  creditCardIssuerBonuses?: CreditCardIssuerBonus[];
  creditCardCapConfirmations?: Record<string, string | null>;
}

export function resolveRewardCard({
  account,
  settings,
  legacyPreferences,
  productHint,
}: {
  account: { id: string; name: string; currencyCode: string; excludeFromStats: boolean };
  settings?: WalletSettings;
  legacyPreferences?: CardPreferences;
  productHint?: ProductId;
}) {
  const { id } = account;
  const pref = settings?.creditCardPreferences?.[id] ?? legacyPreferences;
  const pointReport = settings?.creditCardPointReports?.find(({ accountId }) => accountId === id);
  const pointValuation = settings?.creditCardPointValuations?.find(({ accountId }) => accountId === id);
  const productId =
    pref?.product && Object.hasOwn(cardProducts, pref.product)
      ? (pref.product as ProductId)
      : (productHint ??
        identifyProduct({ name: account.name }) ??
        (pointReport || pointValuation ? 'altitudeGo' : undefined));
  const overrides = activeDiscoverOverrides(pref?.discoverCalendarOverrides);
  const product: CardProduct | undefined =
    productId === 'discover' && Object.keys(overrides).length
      ? { ...cardProducts.discover, rules: discoverQuarterRules({ overrides }) }
      : productId
        ? cardProducts[productId]
        : undefined;

  return {
    id,
    product,
    productId,
    pref: pref && { ...pref, discoverCalendarOverrides: overrides },
    name: product?.name ?? account.name,
    rewardsModeled: Boolean(product && account.currencyCode === 'USD' && !account.excludeFromStats),
    pointValuation,
    pointReport,
    pointRedemptionId: pref?.pointRedemptionId,
    onlineRetailCapConfirmedOn: pref?.onlineRetailCapConfirmedOn,
    capConfirmations: settings?.creditCardCapConfirmations,
    rewardMerchants: new Map(
      settings?.creditCardRewardMerchantRules
        ?.find(({ accountId }) => accountId === id)
        ?.merchants.map(({ descriptor, category }) => [descriptor, category]),
    ),
    issuerBonuses: settings?.creditCardIssuerBonuses?.filter(({ accountId }) => accountId === id),
  };
}

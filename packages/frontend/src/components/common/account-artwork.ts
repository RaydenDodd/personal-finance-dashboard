import type { UserSettingsSchema } from '@/api/user-settings';
import { resolveRewardCard } from '@bt/shared/credit-cards/wallet';
import { ACCOUNT_CATEGORIES, ACCOUNT_TYPES, type AccountModel } from '@bt/shared/types';
import type { InjectionKey, Ref } from 'vue';

export type LogoAccount = Pick<AccountModel, 'name' | 'accountCategory'> &
  Partial<Pick<AccountModel, 'id' | 'type' | 'logoDomain' | 'currencyCode' | 'excludeFromStats'>>;

// Share the app's existing settings subscription with every account cell.
export const accountArtworkSettings: InjectionKey<Readonly<Ref<UserSettingsSchema | undefined>>> =
  Symbol('account-artwork-settings');

export function getCardArtwork(
  account: LogoAccount,
  settings?: Pick<UserSettingsSchema, 'creditCardPreferences' | 'creditCardPointReports' | 'creditCardPointValuations'>,
) {
  const id = account.id ?? '';
  return resolveRewardCard({
    account: {
      id,
      name: account.name,
      currencyCode: account.currencyCode ?? '',
      excludeFromStats: account.excludeFromStats ?? false,
    },
    settings: settings && {
      creditCardPreferences: settings.creditCardPreferences,
      creditCardPointReports: settings.creditCardPointReports,
      creditCardPointValuations: settings.creditCardPointValuations,
    },
    productHint: id && id === import.meta.env.VITE_ALTITUDE_GO_ACCOUNT_ID ? 'altitudeGo' : undefined,
  }).product?.art;
}

// A linked deposit can be grouped under Cash for reports. Its badge still identifies the product.
export function getDisplayAccountCategory(account: LogoAccount) {
  const category = account.accountCategory;
  if (account.type !== ACCOUNT_TYPES.simplefin) return category;
  if (category === ACCOUNT_CATEGORIES.cash || category === ACCOUNT_CATEGORIES.general) {
    if (/\bchecking\b/i.test(account.name)) return ACCOUNT_CATEGORIES.currentAccount;
    if (/\bsavings?\b/i.test(account.name)) return ACCOUNT_CATEGORIES.saving;
    if (account.logoDomain === 'public.com') return ACCOUNT_CATEGORIES.investment;
  }
  return category;
}

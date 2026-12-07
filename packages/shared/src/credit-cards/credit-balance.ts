import { ACCOUNT_TYPES, BANK_PROVIDER_TYPE, type AccountModel } from '@bt/shared/types';

export function getCreditBalanceMode({
  account,
  includeCreditLimit,
}: {
  account: Pick<AccountModel, 'bankProviderType' | 'creditLimit'> & { type: string };
  includeCreditLimit: boolean;
}) {
  const simpleFin =
    account.type === ACCOUNT_TYPES.simplefin || account.bankProviderType === BANK_PROVIDER_TYPE.SIMPLEFIN;
  return {
    simpleFin,
    balanceIncludesCreditLimit: !simpleFin && account.type !== ACCOUNT_TYPES.system && account.creditLimit > 0,
    balanceIsAvailableCredit: !simpleFin && includeCreditLimit,
  };
}

/**
 * Credit drawn on an account, for either the native or the ref balance pair.
 * When the balance itself embeds the credit limit, used is the limit minus the
 * balance at any sign. Otherwise a negative balance is debt owed, and a positive
 * or zero one is either available credit (used = limit minus balance) or, for
 * debt-style tracking, an overpaid or untouched card with nothing drawn.
 */
export const computeCreditUsed = ({
  balance,
  creditLimit,
  balanceIncludesCreditLimit,
  balanceIsAvailableCredit,
}: {
  balance: number;
  creditLimit: number;
  balanceIncludesCreditLimit: boolean;
  balanceIsAvailableCredit: boolean;
}): number => {
  if (balanceIncludesCreditLimit) return Math.max(creditLimit - balance, 0);
  if (balance < 0) return -balance;
  return balanceIsAvailableCredit ? Math.max(creditLimit - balance, 0) : 0;
};

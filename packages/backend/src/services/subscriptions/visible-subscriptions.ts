import { getAccountVisibility } from '@services/account-visibility';
import { Op } from 'sequelize';

// A schedule without a designated account remains visible. Its payment history
// still needs filtering since it may have been paid from a hidden account.
export async function visibleSubscriptions(userId: number) {
  const { hiddenAccountIds } = await getAccountVisibility(userId);
  return {
    accounts: hiddenAccountIds.length
      ? { accountId: { [Op.or]: [{ [Op.is]: null }, { [Op.notIn]: hiddenAccountIds }] } }
      : {},
    payments: hiddenAccountIds.length ? { accountId: { [Op.notIn]: hiddenAccountIds } } : {},
  };
}

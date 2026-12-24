import { expect, it, jest } from '@jest/globals';
import { Op } from 'sequelize';

import { visibleSubscriptions } from './visible-subscriptions';
jest.mock('@services/account-visibility', () => ({
  getAccountVisibility: jest.fn(async (id: number) => ({ hiddenAccountIds: id === 1 ? ['broker'] : [] })),
}));
it('hides account-bound subscriptions without losing schedules that have no account', async () => {
  const scope = await visibleSubscriptions(1);
  expect(scope.accounts).toEqual({ accountId: { [Op.or]: [{ [Op.is]: null }, { [Op.notIn]: ['broker'] }] } });
  expect(scope.payments).toEqual({ accountId: { [Op.notIn]: ['broker'] } });
  expect(await visibleSubscriptions(2)).toEqual({ accounts: {}, payments: {} });
});

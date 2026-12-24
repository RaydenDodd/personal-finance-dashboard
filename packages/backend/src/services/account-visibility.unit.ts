import { TRANSACTION_TRANSFER_NATURE as Nature } from '@bt/shared/types';
import { requestContext } from '@common/request-context';
import { describe, expect, it, jest } from '@jest/globals';
import { connection } from '@models/connection';

import { getAccountVisibility, resolveAccountVisibility, visibleFundingRows } from './account-visibility';

jest.mock('@models/connection', () => ({ connection: { sequelize: { query: jest.fn() } } }));
const source = {
  accounts: [
    { id: 'a', name: 'Brokerage Account (1111)', institution: 'Vanguard', excludeFromStats: false },
    { id: 'b', name: 'Retirement (2222)', institution: 'Vanguard', excludeFromStats: false },
    { id: 'c', name: 'Brokerage Account (1111)', institution: 'Other', excludeFromStats: false },
  ],
  portfolios: [
    { id: 'p', name: 'Vanguard Brokerage 1111' },
    { id: 'r', name: 'Vanguard Roth IRA 2222' },
    { id: 'x', name: 'Other Brokerage 1111' },
  ],
  reporting: [{ id: 'f', name: 'Vanguard Roth IRA', nativeIds: ['b'] }],
  hidden: ['p', 'r'],
};
describe('account visibility', () => {
  it('hides the explicitly linked plan account and the unique same-institution brokerage account', () => {
    expect(resolveAccountVisibility(source)).toEqual({
      hiddenAccountIds: ['a', 'b'],
      hiddenFinanceAccountIds: ['f'],
      hiddenPortfolioIds: ['p', 'r'],
    });
  });
  it('never uses the suffix alone or hides ambiguous accounts', () => {
    const accounts = [...source.accounts, { ...source.accounts[0]!, id: 'duplicate' }];
    expect(resolveAccountVisibility({ ...source, accounts }).hiddenAccountIds).toEqual(['b']);
  });
  it('keeps a hidden native investment out of its linked reporting account and portfolio', () => {
    const accounts = source.accounts.map((a) => ({ ...a, excludeFromStats: a.id === 'b' }));
    expect(resolveAccountVisibility({ ...source, accounts, hidden: [] })).toEqual({
      hiddenAccountIds: ['b'],
      hiddenFinanceAccountIds: ['f'],
      hiddenPortfolioIds: ['r'],
    });
  });
  it('includes a visible debit only if its linked portfolio is visible', async () => {
    const tx = { id: 'linked', accountId: 'checking', transferNature: Nature.transfer_to_portfolio };
    const rows = [
      tx,
      { ...tx, id: 'other' },
      { ...tx, id: 'normal', transferNature: Nature.not_transfer },
      { ...tx, id: 'hidden', accountId: 'a' },
    ];
    connection.sequelize.query.mockResolvedValueOnce([{ transactionId: 'linked' }]);
    const result = await visibleFundingRows(1, rows, resolveAccountVisibility(source));
    expect(result.map((row) => row.id)).toEqual(['other', 'normal']);
    expect(connection.sequelize.query).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        replacements: { userId: 1, ids: ['linked', 'other'], hiddenPortfolioIds: ['p', 'r'] },
      }),
    );
  });
  it('does not retain preferences across users or requests', async () => {
    const query = connection.sequelize.query.mockClear();
    query.mockResolvedValueOnce([source]).mockResolvedValue([{ ...source, hidden: [] }]);
    await requestContext.run({ locale: 'en' }, async () => {
      const [first, again, second] = await Promise.all([
        getAccountVisibility(1),
        getAccountVisibility(1),
        getAccountVisibility(2),
      ]);
      expect(first.hiddenAccountIds).toEqual(['a', 'b']);
      expect(again).toEqual(first);
      expect(second.hiddenAccountIds).toEqual([]);
      expect(query).toHaveBeenCalledTimes(2);
    });
    const next = await requestContext.run({ locale: 'en' }, () => getAccountVisibility(1));
    expect(next.hiddenAccountIds).toEqual([]);
    expect(query).toHaveBeenCalledTimes(3);
  });
});

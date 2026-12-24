import { ACCOUNT_CATEGORIES as Category } from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import { connection } from '@models/index';
import { findTransactions } from '@models/transactions-query';
import { getAccountVisibility, visibleFundingRows } from '@services/account-visibility';
import { hasSettledStatus } from '@services/bank-data-providers/enablebanking/utils/transaction-metadata';
import { getFinanceAccounts } from '@services/personal-finance';
import type { PrincipalTransferRule } from '@services/personal-finance/principal-types';
import { Op, QueryTypes } from 'sequelize';

import { deriveFundingCalendar, type FundingAccount } from './funding-calendar-model';
import { matchReinvestments, reinvestmentFields } from './investment-reinvestments';

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const roleFor = (category: string): FundingAccount['role'] =>
  ['investment', 'investments', 'retirement', 'crypto'].includes(category)
    ? 'Investments'
    : ['saving', 'savings'].includes(category)
      ? 'Savings'
      : ['general', 'current-account', 'cash', 'spendable'].includes(category)
        ? 'spendable'
        : 'other';

export async function getFundingCalendar({ userId, from, to }: { userId: number; from: string; to: string }) {
  // Read a small padded window for linked legs posted across the month boundary.
  // Dates on the response are always restricted to the selected month.
  const start = new Date(Date.parse(from) - 8 * 86400000);
  const end = new Date(Date.parse(to) + 9 * 86400000);
  const owner = userId === Number(process.env.FINANCE_OWNER_USER_ID || '1');
  const [allNative, allReporting, rules, mappings, allRows, visibility] = await Promise.all([
    Accounts.findAll({ where: { userId, excludeFromStats: false }, attributes: ['id', 'name', 'accountCategory'] }),
    owner ? getFinanceAccounts(userId) : Promise.resolve([]),
    owner
      ? (connection.sequelize.query(
          'SELECT * FROM "PersonalFinancePrincipalTransferRules" WHERE "userId"=:userId AND "isEnabled"',
          { replacements: { userId }, type: QueryTypes.SELECT, logging: false },
        ) as Promise<PrincipalTransferRule[]>)
      : Promise.resolve([]),
    owner
      ? (connection.sequelize.query(
          'SELECT "bankHistoryMappings" FROM "PersonalFinanceSettings" WHERE "userId"=:userId',
          { replacements: { userId }, type: QueryTypes.SELECT, logging: false },
        ) as Promise<{ bankHistoryMappings: { sourceAccountIds: string[]; nativeAccountIds: string[] }[] }[]>)
      : Promise.resolve([]),
    findTransactions({
      access: { accountOwner: userId },
      planned: 'exclude',
      balanceAdjustments: 'exclude',
      transfers: 'include',
      completeness: 'all',
      where: { time: { [Op.gte]: start, [Op.lt]: end } },
      attributes: [...reinvestmentFields, 'note'],
    }),
    getAccountVisibility(userId),
  ]);
  // Filter before pairing and fallback rules. A hidden credit must not make its visible debit
  // look like a fresh contribution to a destination omitted from this calendar.
  const native = allNative.filter((a) => !visibility.hiddenAccountIds.includes(a.id));
  const reporting = allReporting.filter((a) => !visibility.hiddenFinanceAccountIds.includes(a.id));
  const ids = new Set(native.map((a) => a.id));
  const rows = await visibleFundingRows(
    userId,
    allRows.filter((r) => ids.has(r.accountId)),
    visibility,
  );
  const mapped = new Map<string, Set<FundingAccount['role']>>();
  const reportingById = new Map(reporting.map((a) => [a.id, a]));
  const add = (id: string, category: string) => {
    const roles = mapped.get(id) ?? new Set<FundingAccount['role']>();
    roles.add(roleFor(category));
    mapped.set(id, roles);
  };
  for (const a of reporting)
    if (a.balanceKind === 'asset') for (const id of a.nativeAccountIds ?? []) add(id, a.categoryId);
  for (const mapping of mappings[0]?.bankHistoryMappings ?? [])
    for (const nativeId of mapping.nativeAccountIds)
      for (const reportingId of mapping.sourceAccountIds) {
        const a = reportingById.get(reportingId);
        if (a?.balanceKind === 'asset') add(nativeId, a.categoryId);
      }
  const accounts: FundingAccount[] = native.map((a) => {
    const roles = mapped.get(a.id);
    const role =
      a.accountCategory === Category.creditCard
        ? 'other'
        : roles?.size === 1
          ? [...roles][0]!
          : roles && roles.size > 1
            ? 'other'
            : roleFor(a.accountCategory);
    return { id: a.id, name: a.name, role };
  });
  const investmentIds = new Set(accounts.filter((a) => a.role === 'Investments').map((a) => a.id));
  const entries = deriveFundingCalendar({
    accounts,
    rules,
    from,
    to,
    reinvestments: matchReinvestments(rows.filter((tx) => investmentIds.has(tx.accountId))),
    ruleDestinations: reporting
      .filter((a) => a.balanceKind === 'asset')
      .map((a) => ({ id: a.id, name: a.name, role: roleFor(a.categoryId) })),
    transactions: rows.map((tx) => ({
      id: tx.id,
      accountId: tx.accountId,
      date: localDate.format(new Date(tx.time)),
      amount: tx.amount.toNumber(),
      currency: tx.currencyCode,
      type: tx.transactionType,
      nature: tx.transferNature,
      transferId: tx.transferId || null,
      note: tx.note ?? '',
      eligible:
        !tx.excludeFromStats &&
        !tx.refundLinked &&
        !tx.paymentParentId &&
        tx.externalData?.hold !== true &&
        hasSettledStatus({ tx }),
    })),
  });
  return { entries };
}

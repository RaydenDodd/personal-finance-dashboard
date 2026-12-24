import { TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import TransactionGroups from '@models/transaction-groups.model';
import type Transactions from '@models/transactions.model';
import { getAccountVisibility } from '@services/account-visibility';
import { literal, Op } from 'sequelize';

import { INCLUDE_GROUP_TRANSACTIONS } from './constants';

interface GetTransactionGroupsPayload {
  userId: number;
  includeTransactions?: boolean;
}

export interface TransactionGroupWithTransactions extends TransactionGroups {
  transactions: Transactions[];
}

export interface TransactionGroupWithAggregates {
  id: string;
  name: string;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  userId: number;
  transactionCount: number;
  dateFrom: string | null;
  dateTo: string | null;
  netRefAmount: Money;
}

export type TransactionGroupResult = TransactionGroupWithTransactions[] | TransactionGroupWithAggregates[];

// The same account scope applies to embedded transactions, ordering, counts and totals.
const aggregate = (expression: string, hiddenAccountIds: string[]) =>
  literal(`(
  SELECT ${expression}
  FROM "TransactionGroupItems"
  INNER JOIN "Transactions" ON "Transactions"."id" = "TransactionGroupItems"."transactionId"
  WHERE "TransactionGroupItems"."groupId" = "TransactionGroups"."id"
    AND "Transactions"."deletedAt" IS NULL
    ${hiddenAccountIds.length ? `AND "Transactions"."accountId" NOT IN (${hiddenAccountIds.map((id) => TransactionGroups.sequelize!.escape(id)).join(',')})` : ''}
)`);

const NET_AMOUNT = `COALESCE(SUM(
    CASE WHEN "Transactions"."transactionType" = '${TRANSACTION_TYPES.income}'
      THEN "Transactions"."refAmount"
      ELSE -"Transactions"."refAmount"
    END
  ), 0)`;

export const getTransactionGroups = async ({
  userId,
  includeTransactions,
}: GetTransactionGroupsPayload): Promise<TransactionGroupResult> => {
  const { hiddenAccountIds } = await getAccountVisibility(userId);
  const dateTo = aggregate('MAX("Transactions"."time")', hiddenAccountIds);
  if (includeTransactions) {
    return TransactionGroups.findAll({
      where: { userId },
      include: [
        { ...INCLUDE_GROUP_TRANSACTIONS, where: { accountId: { [Op.notIn]: hiddenAccountIds } }, required: false },
      ],
      order: [[dateTo, 'DESC']],
    }) as Promise<TransactionGroupWithTransactions[]>;
  }

  // Return groups with computed aggregates. Uses correlated subqueries (COUNT, MIN, MAX, SUM)
  // which are efficient because TransactionGroupItems has a PK on (groupId, transactionId).
  // ORDER BY reuses the dateTo alias instead of repeating the MAX subquery.
  const groups = (await TransactionGroups.findAll({
    where: { userId },
    attributes: {
      include: [
        [aggregate('COUNT(*)', hiddenAccountIds), 'transactionCount'],
        [aggregate('MIN("Transactions"."time")', hiddenAccountIds), 'dateFrom'],
        [dateTo, 'dateTo'],
        [aggregate(NET_AMOUNT, hiddenAccountIds), 'netRefAmount'],
      ],
    },
    order: [[dateTo, 'DESC']],
    raw: true,
  })) as unknown as (TransactionGroups & {
    transactionCount: string;
    dateFrom: string;
    dateTo: string;
    netRefAmount: string;
  })[];

  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    note: group.note,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    userId: group.userId,
    transactionCount: Number(group.transactionCount),
    dateFrom: group.dateFrom,
    dateTo: group.dateTo,
    netRefAmount: Money.fromCents(Number(group.netRefAmount)),
  }));
};

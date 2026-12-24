import { ACCOUNT_CATEGORIES, ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import { AccessPolicy, PlannedPolicy, findTransactions } from '@models/transactions-query';
import Transactions from '@models/transactions.model';
import { getAccountVisibility } from '@services/account-visibility';
import { endOfDay } from 'date-fns';
import {
  FindAttributeOptions,
  Includeable,
  Op,
  Order,
  WhereOptions,
  col,
  fn,
  literal,
  where as sqlWhere,
} from 'sequelize';

import { CategoryRefundPair, resolveRefundPairs } from './category-allocation';
import { BROKERAGE_PAYMENT_DESCRIPTIONS, SPENDABLE_ACCOUNT_CATEGORIES } from './household-spending-policy';
import { WINDSOR_FUNDS, matchReinvestments, reinvestmentFields } from './investment-reinvestments';

export const HOUSEHOLD_SPENDING_EXCLUDED_ACCOUNT_CATEGORIES = [
  ACCOUNT_CATEGORIES.investment,
  ACCOUNT_CATEGORIES.crypto,
  ACCOUNT_CATEGORIES.saving,
];

/**
 * What counts as money movement for reporting, for the reports that aggregate transaction rows
 * over a window (cash-flow, expenses history, cumulative, pivot, savings, tracker spend). Reports
 * that read something other than those rows — earliest date, vehicle anchors, refund pair
 * resolution — go to the boundary directly.
 *
 * Baked in, not negotiable per call site: transfer legs are out (they move money between the
 * user's own accounts), accounts flagged `excludeFromStats` are out (INNER JOIN), and
 * balance-adjustment rows are out. The one transfer that stays is the cash leg of a loan
 * payment: money leaving the user's pocket to service debt is spend to them, even though the
 * paired income leg on the loan account is only a liability reduction and never counts.
 * `transfers: 'include'` lifts the transfer exclusion for reports where the user explicitly opts in.
 */
type StatsRefundsPolicy =
  | 'net' // caller nets refunds itself: rows come back with their refund pairs resolved
  | 'exclude-refund-rows' // refund-linked rows never enter the aggregation
  | 'ignore'; // refunds are counted like any other row

interface StatsWindow {
  /** `yyyy-MM-dd` (start of that day) or an exact Date bound. Omit for an open start. */
  from?: string | Date;
  /**
   * `yyyy-MM-dd` or an exact Date bound. Omit for an open end. A day string covers the whole day
   * only when it closes a range — see `windowWhere`.
   */
  to?: string | Date;
}

interface StatsTransactionsOptions {
  access: AccessPolicy;
  planned: PlannedPolicy;
  refunds: StatsRefundsPolicy;
  transfers?: 'exclude' | 'include';
  window: StatsWindow;
  where?: WhereOptions;
  attributes?: FindAttributeOptions;
  include?: Includeable[];
  /** Excludes asset-account activity when a report measures household spending. */
  excludedAccountCategories?: string[];
  /** Exclude asset account expenses and paired reinvestments, retaining cash income. */
  householdSpending?: boolean;
  order?: Order;
}

export interface StatsTransactionsResult {
  rows: Transactions[];
  /**
   * Refund pairs touching `rows`, oriented into expense/income sides. Empty unless
   * `refunds: 'net'`. Reports keyed on payee/tag (pivot) or on original/refund orientation
   * (trackers) resolve their own pairs — those shapes carry data a category pair cannot express.
   */
  refundPairs: CategoryRefundPair[];
}

export const moneyMovementWhere: WhereOptions = {
  [Op.or]: [
    { transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer },
    { transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan, transactionType: TRANSACTION_TYPES.expense },
  ],
};

/**
 * Drops a row when any live member of its refund group is flagged. Each check correlates on an
 * indexed column; a single IN/UNION form plans as an anti join over every flagged row DB-wide.
 */
export const excludeFromStatsSql = ({ alias = '"Transactions"' }: { alias?: string } = {}): string => `(
  ${alias}."excludeFromStats" = false
  AND NOT EXISTS (
    SELECT 1 FROM "RefundTransactions" r
    JOIN "Transactions" g ON g."id" = r."originalTxId"
    WHERE r."refundTxId" = ${alias}."id" AND g."excludeFromStats" AND g."deletedAt" IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RefundTransactions" r
    JOIN "Transactions" g ON g."id" = r."refundTxId"
    WHERE r."originalTxId" = ${alias}."id" AND g."excludeFromStats" AND g."deletedAt" IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RefundTransactions" own
    JOIN "RefundTransactions" sib ON sib."originalTxId" = own."originalTxId"
    JOIN "Transactions" g ON g."id" = sib."refundTxId"
    WHERE own."refundTxId" = ${alias}."id" AND g."excludeFromStats" AND g."deletedAt" IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RefundTransactions" own
    JOIN "RefundTransactions" sib ON sib."refundTxId" = own."refundTxId"
    JOIN "Transactions" g ON g."id" = sib."originalTxId"
    WHERE own."originalTxId" = ${alias}."id" AND g."excludeFromStats" AND g."deletedAt" IS NULL
  )
)`;

export const excludeFromStatsWhere: WhereOptions = literal(excludeFromStatsSql());

/**
 * A `to` day string is stretched to end-of-day only when `from` bounds the other side; an
 * open-start window stops at that day's midnight. Odd, but it is the boundary every stats report
 * was written and tested against, so widening it here would silently move report totals.
 */
const windowWhere = ({ window }: { window: StatsWindow }): WhereOptions | null => {
  if (!window.from && !window.to) return null;

  const bounds: { [Op.gte]?: Date; [Op.lte]?: Date } = {};

  if (window.from) bounds[Op.gte] = new Date(window.from);

  if (window.to) {
    const closesRange = typeof window.to === 'string' && Boolean(window.from);
    bounds[Op.lte] = closesRange ? endOfDay(new Date(window.to)) : new Date(window.to);
  }

  return { time: bounds };
};

/**
 * `refunds: 'net'` needs the projection to carry `id`, `amount`, `refAmount`, `categoryId`,
 * `transactionType`, `time` and `refundLinked` — the pair resolver reads them off the rows.
 */
export const statsTransactions = async ({
  access,
  planned,
  refunds,
  transfers = 'exclude',
  window,
  where,
  attributes,
  include = [],
  excludedAccountCategories,
  householdSpending,
  order,
}: StatsTransactionsOptions): Promise<StatsTransactionsResult> => {
  // Op.and rather than a merged object: a caller's own `time` clause or Op.or must never
  // overwrite (or be overwritten by) the window and refund fragments.
  const timeWhere = windowWhere({ window });
  const fragments: WhereOptions[] = [
    ...(timeWhere ? [timeWhere] : []),
    ...(refunds === 'exclude-refund-rows' ? [{ refundLinked: false }] : []),
    ...(where ? [where] : []),
    ...(transfers === 'exclude' ? [moneyMovementWhere] : []),
    excludeFromStatsWhere,
  ];

  const viewer =
    access === 'unscoped-internal'
      ? undefined
      : 'accessibleTo' in access
        ? access.accessibleTo
        : 'accountOwner' in access
          ? access.accountOwner
          : 'creator' in access
            ? access.creator
            : undefined;
  const hidden = viewer === undefined ? [] : (await getAccountVisibility(viewer)).hiddenAccountIds;
  const visibility = hidden.length ? { accountId: { [Op.notIn]: hidden } } : {};
  if (hidden.length) fragments.push(visibility);

  if (householdSpending) {
    // The regular household query removes brokerage expenses and may filter by category.
    // Match both legs within the caller's scope before those filters hide the purchase.
    const candidates = await findTransactions({
      access,
      planned: 'exclude',
      balanceAdjustments: 'exclude',
      transfers: 'exclude',
      completeness: 'all',
      attributes: [...reinvestmentFields],
      include: [
        {
          model: Accounts,
          attributes: [],
          where: { accountCategory: ACCOUNT_CATEGORIES.investment, excludeFromStats: false },
        },
      ],
      where: {
        ...visibility,
        accountType: ACCOUNT_TYPES.simplefin,
        [Op.and]: [
          ...(timeWhere ? [timeWhere] : []),
          sqlWhere(fn('jsonb_extract_path_text', col('Transactions.externalData'), 'syncNote'), {
            [Op.in]: WINDSOR_FUNDS,
          }),
        ],
      },
    });
    const pairs = matchReinvestments(candidates);
    if (pairs.size) fragments.push({ id: { [Op.notIn]: [...pairs.keys()] } });
  }

  const rows = await findTransactions({
    access,
    planned,
    balanceAdjustments: 'exclude',
    completeness: 'all',
    where: { [Op.and]: fragments },
    include: [
      {
        model: Accounts,
        where: {
          excludeFromStats: false,
          ...(householdSpending
            ? {
                [Op.or]: [
                  { accountCategory: { [Op.notIn]: HOUSEHOLD_SPENDING_EXCLUDED_ACCOUNT_CATEGORIES } },
                  { accountCategory: null },
                  sqlWhere(col('Transactions.transactionType'), Op.ne, TRANSACTION_TYPES.expense),
                ],
                // Match only the exact-description brokerage fallback used by the funding calendar.
                [Op.and]: [
                  {
                    [Op.or]: [
                      { accountCategory: { [Op.notIn]: SPENDABLE_ACCOUNT_CATEGORIES } },
                      { accountCategory: null },
                      sqlWhere(col('Transactions.transactionType'), Op.ne, TRANSACTION_TYPES.expense),
                      sqlWhere(col('Transactions.transferNature'), Op.ne, TRANSACTION_TRANSFER_NATURE.not_transfer),
                      // The two-argument form treats the array as an IN-list.
                      // The three-argument form emits NOT IN ARRAY[...] (invalid PostgreSQL).
                      sqlWhere(fn('lower', fn('btrim', fn('coalesce', col('Transactions.note'), ''))), {
                        [Op.notIn]: BROKERAGE_PAYMENT_DESCRIPTIONS,
                      }),
                    ],
                  },
                ],
              }
            : excludedAccountCategories?.length
              ? {
                  [Op.or]: [{ accountCategory: { [Op.notIn]: excludedAccountCategories } }, { accountCategory: null }],
                }
              : {}),
        },
        attributes: [],
      },
      ...include,
    ],
    ...(attributes ? { attributes } : {}),
    ...(order ? { order } : {}),
  });

  return {
    rows,
    refundPairs: refunds === 'net' && rows.length > 0 ? await resolveRefundPairs({ transactions: rows }) : [],
  };
};

import type { SubscriptionListCurrentPeriod, SubscriptionListItem } from '@/api/subscriptions';
import { toDayKey } from '@/common/utils/date';
import { isPlanMatchWindowExpired } from '@/common/utils/planned-transactions';
import { getCurrencyDecimals, trimAmountNoise } from '@/js/helpers/currency-decimals';
import {
  type AccountModel,
  type CardPaymentForecast,
  TRANSACTION_TRANSFER_NATURE,
  type RecordId,
  SUBSCRIPTION_PERIOD_STATUSES,
  type SubscriptionOccurrence,
  TRANSACTION_TYPES,
  type TransactionModel,
  dedupeTransferLegs,
  isInternalTransfer,
  isLowBalanceAccountCategory,
} from '@bt/shared/types';
import { type Day, eachDayOfInterval, endOfMonth, endOfWeek, startOfMonth, startOfWeek } from 'date-fns';

interface CalendarItemBase {
  key: string;
  /** `yyyy-MM-dd` of the day the item is shown on. */
  dayKey: string;
  name: string;
  /** Signed decimal in `currencyCode`; null when a recurring payment has no expected amount. */
  amount: number | null;
  currencyCode: string | null;
  /** Signed decimal in the base currency; null when unknown. */
  refAmount: number | null;
  categoryId: RecordId | null;
  accountId: RecordId | null;
  /** `yyyy-MM-dd` the item was due on when it is overdue (it is then shown on today). */
  overdueSince: string | null;
}

export type CalendarItem =
  | (CalendarItemBase & { kind: 'card'; payment: CardPaymentForecast; dueOnly: boolean })
  | (CalendarItemBase & { kind: 'posted' | 'planned'; transaction: TransactionModel })
  | (CalendarItemBase & {
      kind: 'recurring';
      subscriptionId: RecordId;
      /** The open period to pay, skip or link; null when the occurrence is a later one. */
      periodId: RecordId | null;
    });

type CalendarItemKind = CalendarItem['kind'];

export type CalendarItemAction = 'mark-paid' | 'skip' | 'link';

export type CalendarConfirmation =
  | { action: 'mark-paid'; item: Extract<CalendarItem, { transaction: TransactionModel }> }
  | { action: 'skip'; item: CalendarItem; isInstallment: boolean }
  | { action: 'link'; item: CalendarItem; transaction: TransactionModel };

const signAmount = ({ amount, transactionType }: { amount: number; transactionType: TRANSACTION_TYPES }) =>
  transactionType === TRANSACTION_TYPES.expense ? -Math.abs(amount) : Math.abs(amount);

export const buildMonthGridDays = ({ month, weekStartsOn }: { month: Date; weekStartsOn: Day }): Date[] =>
  eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn }),
  });

const isOpenPeriod = ({ period }: { period: SubscriptionListCurrentPeriod }) =>
  period.status === SUBSCRIPTION_PERIOD_STATUSES.upcoming || period.status === SUBSCRIPTION_PERIOD_STATUSES.overdue;

export const isOccurrenceActionable = ({
  occurrence,
  currentPeriod,
}: {
  occurrence: Pick<SubscriptionOccurrence, 'dueDate'>;
  currentPeriod: SubscriptionListCurrentPeriod | null | undefined;
}): boolean =>
  !!currentPeriod && isOpenPeriod({ period: currentPeriod }) && occurrence.dueDate === currentPeriod.dueDate;

const isInScope = ({
  accountId,
  scopeIds,
  includeAccountless,
}: {
  accountId: RecordId | null;
  scopeIds: Set<RecordId>;
  includeAccountless: boolean;
}) => (accountId === null ? includeAccountless : scopeIds.has(accountId));

export const buildCalendarItems = ({
  transactions,
  overduePlans,
  occurrences,
  subscriptionsById,
  todayKey,
  scopeAccountIds,
  includeAccountless,
  getTransactionName,
}: {
  transactions: TransactionModel[];
  overduePlans: TransactionModel[];
  occurrences: SubscriptionOccurrence[];
  subscriptionsById: Record<string, SubscriptionListItem>;
  todayKey: string;
  scopeAccountIds: RecordId[];
  /** Recurring payments without an account show only when no account is picked. */
  includeAccountless: boolean;
  getTransactionName: (params: { transaction: TransactionModel }) => string;
}): CalendarItem[] => {
  const scopeIds = new Set(scopeAccountIds);
  const items: CalendarItem[] = [];
  const seenTxIds = new Set<RecordId>();

  for (const transaction of dedupeTransferLegs([...transactions, ...overduePlans])) {
    if (seenTxIds.has(transaction.id)) continue;
    seenTxIds.add(transaction.id);

    const ownDayKey = toDayKey({ date: transaction.time });
    const isOverdue =
      transaction.isPlanned && ownDayKey < todayKey && !isPlanMatchWindowExpired({ time: transaction.time });

    items.push({
      kind: transaction.isPlanned ? 'planned' : 'posted',
      key: `tx-${transaction.id}`,
      dayKey: isOverdue ? todayKey : ownDayKey,
      name: getTransactionName({ transaction }),
      amount: signAmount({ amount: transaction.amount, transactionType: transaction.transactionType }),
      currencyCode: transaction.currencyCode,
      refAmount: signAmount({ amount: transaction.refAmount, transactionType: transaction.transactionType }),
      categoryId: transaction.categoryId ?? null,
      accountId: transaction.accountId,
      overdueSince: isOverdue ? ownDayKey : null,
      transaction,
    });
  }

  for (const occurrence of occurrences) {
    if (!isInScope({ accountId: occurrence.accountId, scopeIds, includeAccountless })) continue;

    const currentPeriod = subscriptionsById[occurrence.subscriptionId]?.currentPeriod;
    const isActionable = isOccurrenceActionable({ occurrence, currentPeriod });
    const isOverdue = isActionable && occurrence.dueDate < todayKey;

    items.push({
      kind: 'recurring',
      key: `recurring-${occurrence.subscriptionId}-${occurrence.dueDate}`,
      dayKey: occurrence.date,
      name: occurrence.name,
      amount: signAmount({ amount: occurrence.amount, transactionType: occurrence.transactionType }),
      currencyCode: occurrence.currencyCode,
      refAmount: signAmount({ amount: occurrence.refAmount, transactionType: occurrence.transactionType }),
      categoryId: occurrence.categoryId,
      accountId: occurrence.accountId,
      overdueSince: isOverdue ? occurrence.dueDate : null,
      subscriptionId: occurrence.subscriptionId,
      periodId: isActionable ? currentPeriod!.id : null,
    });
  }

  return items;
};

export const buildOverdueSubscriptionItems = ({
  subscriptions,
  todayOccurrences,
  todayKey,
  scopeAccountIds,
  includeAccountless,
}: {
  subscriptions: SubscriptionListItem[];
  /** Occurrences of today, which hold every overdue one a plan still in its match window doesn't cover; null while unknown. */
  todayOccurrences: SubscriptionOccurrence[] | null;
  todayKey: string;
  scopeAccountIds: RecordId[];
  includeAccountless: boolean;
}): CalendarItem[] => {
  const scopeIds = new Set(scopeAccountIds);

  return subscriptions.flatMap((subscription): CalendarItem[] => {
    const period = subscription.currentPeriod;
    if (!period || !isOpenPeriod({ period }) || period.dueDate >= todayKey) return [];
    if (!isInScope({ accountId: subscription.accountId, scopeIds, includeAccountless })) return [];
    // A period such a plan covers has no occurrence, and the plan is listed instead.
    // A subscription without an expected amount never has occurrences, so it stays.
    // Unknown occurrences leave it out rather than risk listing it next to its plan.
    const hasOccurrences = subscription.expectedAmount !== null && subscription.expectedCurrencyCode !== null;
    const isCovered =
      hasOccurrences &&
      (todayOccurrences === null ||
        !todayOccurrences.some(
          (occurrence) => occurrence.subscriptionId === subscription.id && occurrence.dueDate === period.dueDate,
        ));
    if (isCovered) return [];

    return [
      {
        kind: 'recurring',
        key: `recurring-${subscription.id}-${period.dueDate}`,
        dayKey: todayKey,
        name: subscription.name,
        amount:
          subscription.expectedAmount === null
            ? null
            : signAmount({ amount: subscription.expectedAmount, transactionType: subscription.transactionType }),
        currencyCode: subscription.expectedCurrencyCode,
        refAmount: null,
        categoryId: subscription.categoryId,
        accountId: subscription.accountId,
        overdueSince: period.dueDate,
        subscriptionId: subscription.id,
        periodId: period.id,
      },
    ];
  });
};

const KIND_ORDER: Record<CalendarItemKind, number> = { card: 0, recurring: 1, planned: 1, posted: 2 };

export const groupItemsByDay = ({ items }: { items: CalendarItem[] }): Map<string, CalendarItem[]> => {
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const dayItems = byDay.get(item.dayKey) ?? [];
    dayItems.push(item);
    byDay.set(item.dayKey, dayItems);
  }
  for (const dayItems of byDay.values()) {
    dayItems.sort(
      (a, b) =>
        Number(b.overdueSince !== null) - Number(a.overdueSince !== null) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind],
    );
  }
  return byDay;
};

export const isNegativeBalanceAlarming = ({
  accounts,
}: {
  accounts: Pick<AccountModel, 'accountCategory' | 'creditLimit'>[];
}) =>
  accounts.length > 0 &&
  accounts.every(
    (account) => isLowBalanceAccountCategory({ category: account.accountCategory }) && account.creditLimit <= 0,
  );

/** The day the item was due on; an overdue one is shown on today instead. */
export const itemDueDay = ({ item }: { item: CalendarItem }) => item.overdueSince ?? item.dayKey;

export const getItemActions = ({ item }: { item: CalendarItem }) => {
  const isOpenRecurring = item.kind === 'recurring' && item.periodId !== null;
  return {
    canMarkPaid: item.kind === 'planned' || isOpenRecurring,
    canSkip: isOpenRecurring,
    canLink: isOpenRecurring,
  };
};

/** The item's amount in `currencyCode`: its own when it matches, its base amount when `currencyCode` is the base one. */
export const amountIn = ({
  item,
  currencyCode,
  baseCurrencyCode,
}: {
  item: Pick<CalendarItem, 'amount' | 'currencyCode' | 'refAmount'>;
  currencyCode: string;
  baseCurrencyCode: string | null;
}): number | null => {
  if (item.currencyCode === currencyCode) return item.amount;
  return currencyCode === baseCurrencyCode ? item.refAmount : null;
};

/** Money moved between accounts and balance corrections are neither income nor spending. */
export const isCashDividend = (tx: TransactionModel) =>
  !tx.isPlanned &&
  !tx.isBalanceAdjustment &&
  tx.transactionType === TRANSACTION_TYPES.income &&
  tx.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer &&
  /\b(?:dividends?|div)\b/i.test(tx.note ?? '') &&
  !/\breinvest/i.test(tx.note ?? '');

export const isDividendReinvestment = (tx: TransactionModel) =>
  tx.transactionType === TRANSACTION_TYPES.expense && /\bdividend\s+reinvest(?:ment|ed)?\b/i.test(tx.note ?? '');

const isCardTransfer = (tx: TransactionModel) =>
  tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet &&
  /\b(?:transfer to credit card|amex epayment|discover cap one|wf credit card|credit card (?:payment|autopay)|capital one autopay|autopay payment|automatic payment|payment thank you|u\.s\. bank (?:credit|payment))\b/i.test(
    tx.note ?? '',
  );

export const isLeftOutOfTotals = ({ item }: { item: CalendarItem }) =>
  item.kind === 'card' ||
  (item.kind !== 'recurring' &&
    (isInternalTransfer(item.transaction.transferNature) ||
      isDividendReinvestment(item.transaction) ||
      isCardTransfer(item.transaction) ||
      item.transaction.isBalanceAdjustment === true));

export const paymentItems = ({
  payments,
  scope,
  today,
}: {
  payments: CardPaymentForecast[];
  scope: RecordId[];
  today: string;
}): CalendarItem[] =>
  payments.flatMap((payment) => {
    if (scope.length && !scope.some((id) => id === payment.cardId || id === payment.fundingAccountId)) return [];
    const { debitDate, dueDate, name, currencyCode, amount } = payment;
    const dates = !dueDate
      ? payment.basis === 'scheduled'
        ? []
        : [debitDate]
      : debitDate === dueDate || payment.basis === 'scheduled'
        ? [dueDate]
        : [debitDate, dueDate];
    return dates
      .filter((date) => date >= today)
      .map((dayKey) => {
        const dueOnly = dayKey === dueDate && (dayKey !== debitDate || payment.basis === 'scheduled');
        return {
          kind: 'card' as const,
          payment,
          dueOnly,
          dayKey,
          key: 'card-' + payment.cardId + '-' + dueDate + '-' + dayKey,
          amount: amount === null ? null : -amount,
          currencyCode,
          refAmount: null,
          categoryId: null,
          accountId: payment.fundingAccountId,
          overdueSince: null,
          name: (dueOnly ? 'Due · ' : dayKey === dueDate ? 'Est. payment due · ' : 'Est. debit · ') + name,
        };
      });
  });

export const categorySegments = ({
  items,
  colorFor,
}: {
  items: CalendarItem[];
  colorFor: (id: RecordId) => string | undefined;
}) => {
  const groups = new Map<string, number>();
  for (const item of items) {
    if (
      item.kind !== 'posted' ||
      isLeftOutOfTotals({ item }) ||
      item.transaction.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer
    )
      continue;
    const value = item.refAmount ?? item.amount;
    if (!value) continue;
    const color =
      value > 0 ? 'var(--color-app-income-color)' : (item.categoryId && colorFor(item.categoryId)) || '#94a3b8';
    groups.set(color, (groups.get(color) ?? 0) + Math.abs(value));
  }
  return [...groups].map(([color, weight]) => ({ color, weight })).sort((a, b) => b.weight - a.weight);
};

// `|| 0` turns a negative zero into 0, which would otherwise format as "-0".
const trimSum = ({ value, currencyCode }: { value: number; currencyCode: string }) =>
  trimAmountNoise({ value, decimals: getCurrencyDecimals({ code: currencyCode }) }) || 0;

export const sumItems = (params: {
  items: CalendarItem[];
  currencyCode: string;
  baseCurrencyCode: string | null;
}): number =>
  trimSum({
    value: params.items.reduce(
      (sum, item) => (isLeftOutOfTotals({ item }) ? sum : sum + (amountIn({ ...params, item }) ?? 0)),
      0,
    ),
    currencyCode: params.currencyCode,
  });

/**
 * Totals of the items from `fromKey` to `toKey`, inclusive. Pending items before today are left out because the
 * forecast doesn't expect them either.
 */
export const buildPeriodSummary = ({
  items,
  fromKey,
  toKey,
  todayKey,
  currencyCode,
  baseCurrencyCode,
}: {
  items: CalendarItem[];
  fromKey: string;
  toKey: string;
  todayKey: string;
  currencyCode: string;
  baseCurrencyCode: string | null;
}) => {
  let income = 0;
  let expense = 0;
  let planned = 0;
  for (const item of items) {
    if (item.dayKey < fromKey || item.dayKey > toKey || isLeftOutOfTotals({ item })) continue;
    if (item.kind !== 'posted' && item.dayKey < todayKey) continue;
    const amount = amountIn({ item, currencyCode, baseCurrencyCode });
    if (amount === null) continue;
    if (item.kind !== 'posted') planned += amount;
    else if (amount >= 0) income += amount;
    else expense -= amount;
  }
  return {
    income: trimSum({ value: income, currencyCode }),
    expense: trimSum({ value: expense, currencyCode }),
    net: trimSum({ value: income - expense, currencyCode }),
    planned: trimSum({ value: planned, currencyCode }),
  };
};

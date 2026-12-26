import { computeCreditUsed, getCreditBalanceMode } from '@bt/shared/credit-cards/credit-balance';
import { isFundingAccount } from '@bt/shared/credit-cards/payment-schedule';
import { ACCOUNT_CATEGORIES, ACCOUNT_STATUSES, TRANSACTION_TYPES } from '@bt/shared/types';
import { minorUnitsToApiDecimal } from '@common/types/money';
import { toZonedDateString, zonedDayStart, zonedDayEnd } from '@common/utils/date';
import Accounts from '@models/accounts.model';
import { findTransactions } from '@models/transactions-query';
import { getAccountVisibility } from '@services/account-visibility';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import { getUserSettings } from '@services/user-settings/get-user-settings';
import { Op } from 'sequelize';

import { estimatePayments } from './estimate-payments';
import type { AccountForecastInputs } from './forecast-inputs';

export async function addCardPayments({
  inputs,
  userId,
  today,
  to,
  timezone,
}: {
  inputs: AccountForecastInputs[];
  userId: number;
  today: string;
  to: string;
  timezone: string;
}) {
  if (to < today) return;
  const settings = await getUserSettings({ userId });
  const prefs = settings.creditCardPreferences ?? {};
  const ids = Object.keys(prefs).filter(
    (id) => prefs[id]?.paymentSchedule?.dueDay || prefs[id]?.paymentSchedule?.paymentDay,
  );
  if (!ids.length) return;
  const [cards, visibility] = await Promise.all([
    Accounts.findAll({
      where: {
        userId,
        id: { [Op.in]: ids },
        status: ACCOUNT_STATUSES.active,
        accountCategory: ACCOUNT_CATEGORIES.creditCard,
        excludeFromStats: false,
      },
    }),
    getAccountVisibility(userId),
  ]);
  const hidden = new Set(visibility.hiddenAccountIds);
  const pairs = cards.flatMap((card) => {
    const schedule = prefs[card.id]?.paymentSchedule;
    const input = inputs.find((i) => i.account.id === schedule?.fundingAccountId);
    if (
      !input ||
      !schedule ||
      hidden.has(card.id) ||
      hidden.has(input.account.id) ||
      input.account.userId !== userId ||
      input.account.currencyCode !== card.currencyCode ||
      !isFundingAccount(input.account)
    )
      return [];
    return [{ card, schedule, input }];
  });
  if (!pairs.length) return;
  const rows = await findTransactions({
    access: { accountOwner: userId },
    planned: 'exclude',
    balanceAdjustments: 'exclude',
    transfers: 'include',
    completeness: 'all',
    where: {
      accountId: { [Op.in]: pairs.flatMap(({ card, input }) => [card.id, input.account.id]) },
      time: {
        [Op.gte]: zonedDayStart({ day: addUtcDays({ date: today, days: -65 }), timezone }),
        [Op.lte]: zonedDayEnd({ day: today, timezone }),
      },
    },
    attributes: ['id', 'accountId', 'time', 'amount', 'transactionType', 'note'],
  });
  for (const { card, schedule, input } of pairs) {
    const { decimals } = input;
    const movements = (id: string) =>
      rows
        .filter((r) => r.accountId === id)
        .map((r) => ({
          day: toZonedDateString({ date: r.time, timezone }),
          name: r.note,
          minor: r.amount.toMinorUnits({ decimals }) * (r.transactionType === TRANSACTION_TYPES.income ? 1 : -1),
        }));
    const creditLimit = card.creditLimit.toMinorUnits({ decimals });
    const debt = computeCreditUsed({
      balance: card.currentBalance.toMinorUnits({ decimals }),
      creditLimit,
      ...getCreditBalanceMode({
        account: { type: card.type, creditLimit },
        includeCreditLimit: Boolean(settings.includeCreditLimitInStats),
      }),
    });
    const payments = estimatePayments({
      schedule,
      today,
      to,
      debt,
      decimals,
      cardName: card.name,
      activity: movements(card.id),
      bank: movements(input.account.id),
      planned: input.pending.filter((p) => p.cause.kind !== 'cardPayment').map((p) => ({ ...p, name: p.cause.name })),
    });
    for (const { minor, alreadyPlanned, credited, ...payment } of payments) {
      if (minor === 0) continue;
      (input.cardPayments ??= []).push({
        ...payment,
        dueDate: schedule.dueDay ? payment.dueDate : null,
        cardId: card.id,
        name: card.name,
        currencyCode: card.currencyCode,
        fundingAccountId: input.account.id,
        amount: minor === null ? null : minorUnitsToApiDecimal({ value: minor, decimals }),
      });
      if (minor === null || alreadyPlanned || payment.debitDate > to) continue;
      const cause = { kind: 'cardPayment' as const, accountId: card.id, name: card.name };
      input.pending.push({ day: payment.debitDate, minor: -minor, cause, scheduledDebit: true });
      if (credited) continue;
      // If the total also includes the card, the transfer reduces its liability.
      inputs
        .find((i) => i.account.id === card.id)
        ?.pending.push({ day: payment.debitDate, minor, cause, scheduledDebit: true });
    }
  }
}

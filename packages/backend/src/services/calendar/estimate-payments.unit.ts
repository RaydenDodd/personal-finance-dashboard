import { isBankDay, paymentCycles } from '@bt/shared/credit-cards/payment-schedule';
import type { CardPaymentSchedule } from '@bt/shared/credit-cards/rewards';
import { describe, expect, it } from '@jest/globals';

import { estimatePayments } from './estimate-payments';
import { forecastDailyBalances } from './forecast-engine';

const schedule: CardPaymentSchedule = {
  dueDay: 28,
  paymentDay: null,
  closeDay: 2,
  businessDay: 'next',
  paymentAmount: null,
  paymentDueDate: null,
  fundingAccountId: 'bank',
};
const input = {
  schedule,
  cardName: 'Example (1234)',
  today: '2026-11-22',
  to: '2026-12-31',
  debt: 20000,
  decimals: 2,
  activity: [],
  bank: [],
  planned: [],
};
describe('card payment dates and projections', () => {
  it('accepts a known debit without inventing a due day', () => {
    const scheduleOnly = { ...schedule, dueDay: null, paymentDay: 7 };
    expect(estimatePayments({ ...input, schedule: scheduleOnly })[0]?.debitDate).toBe('2026-12-07');
  });
  it('preserves due day while moving withdrawals over weekends and holidays', () => {
    expect(estimatePayments(input)[0]).toMatchObject({
      dueDate: '2026-11-28',
      debitDate: '2026-11-30',
      closeDate: '2026-11-02',
    });
    expect(isBankDay('2026-11-26')).toBe(false);
    expect(isBankDay('2026-07-03')).toBe(true);
    expect(isBankDay('2027-07-05')).toBe(false);
    expect(
      paymentCycles({
        schedule: { ...schedule, dueDay: 1, businessDay: 'previous' },
        from: '2026-12-31',
        to: '2026-12-31',
      }),
    ).toContainEqual({ dueDate: '2027-01-01', debitDate: '2026-12-31', closeDate: '2026-12-02' });
  });
  it('clamps short months and supports separate debit and statement days', () => {
    expect(
      paymentCycles({
        schedule: { ...schedule, dueDay: 31, paymentDay: 20, closeDay: 31, businessDay: 'none' },
        from: '2027-02-01',
        to: '2027-02-28',
      })[0],
    ).toEqual({ dueDate: '2027-02-28', debitDate: '2027-02-20', closeDate: '2027-01-31' });
  });
  it('subtracts only purchases since closing, not repayments already reflected in the balance', () => {
    const payments = estimatePayments({
      ...input,
      activity: [
        { day: '2026-11-20', name: 'Store', minor: -4500 },
        { day: '2026-11-19', name: 'Refund', minor: 1000 },
      ],
    });
    expect(payments[0]).toMatchObject({ minor: 15500, basis: 'statement' });
    expect(payments[1]).toMatchObject({ minor: null, basis: 'unknown' });
  });
  it('uses a one-time override even without a closing day, never rolls it into another statement', () => {
    const manual = { ...schedule, closeDay: null, paymentDueDate: '2026-11-28', paymentAmount: 17.21 };
    expect(estimatePayments({ ...input, schedule: manual }).map((p) => p.minor)).toEqual([1721, null]);
    expect(estimatePayments({ ...input, schedule: manual, today: '2026-12-01' })[0]).toMatchObject({
      minor: 20000,
      basis: 'balance',
    });
  });
  it('recognizes an existing plan and a posted payment without matching ordinary same-amount shopping', () => {
    const row = { day: '2026-11-30', name: 'Example payment', minor: -20000 };
    expect(estimatePayments({ ...input, planned: [row] })[0]?.basis).toBe('scheduled');
    expect(estimatePayments({ ...input, planned: [{ ...row, name: 'Groceries' }] })[0]?.basis).toBe('statement');
    expect(estimatePayments({ ...input, today: row.day, bank: [row] })[0]?.minor).toBe(0);
  });
  it('keeps an early card credit in the bank forecast until the withdrawal arrives', () => {
    const early = { day: '2026-11-27', name: 'Automatic payment', minor: 7300 };
    const pending = { ...input, today: '2026-11-28', activity: [early] };
    expect(estimatePayments(pending)[0]).toMatchObject({ minor: 7300, credited: true, alreadyPlanned: false });
    expect(
      estimatePayments({
        ...pending,
        today: '2026-11-30',
        bank: [{ day: '2026-11-30', minor: -7300, name: 'Bank debit' }],
      })[0]?.minor,
    ).toBe(0);
  });
  it('shows a projected withdrawal today once without moving ordinary plans', () => {
    expect(
      forecastDailyBalances({
        today: input.today,
        days: [input.today, '2026-11-23'],
        posted: [],
        anchor: 30000,
        pending: [
          { day: input.today, minor: -1000, scheduledDebit: true },
          { day: input.today, minor: -80 },
        ],
      }),
    ).toEqual([29000, 28920]);
  });
});

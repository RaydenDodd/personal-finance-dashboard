import { describe, expect, it } from 'vitest';

import {
  calendarRoles,
  fundingEntries,
  fundingTransactionIds,
  monthBounds,
  monthCells,
  calendarMonths,
  spendingEntries,
  summarizeDay,
  summarizeDayTotals,
  summarizeCalendarPeriod,
  calendarTransactionFilters,
} from './finance-calendar-model';

describe('monthly finance calendar', () => {
  it('counts reinvestment activity once, omits it from income and funding, and links both records', () => {
    const entries = fundingEntries({
      entries: [
        {
          id: 'distribution',
          pairedTransactionId: 'purchase',
          date: '2026-12-16',
          group: 'Investments',
          label: 'Windsor II',
          amount: 18.25,
          currency: 'USD',
          activityOnly: true,
        },
        { id: 'pay', date: '2026-12-16', group: 'Income', label: 'Pay', amount: 200, currency: 'USD' },
      ],
    });
    expect(summarizeDayTotals(summarizeDay(entries))).toMatchObject([{ activity: 218.25 }]);
    expect(summarizeCalendarPeriod(entries, false)).toMatchObject([
      { group: 'Income', amount: 200 },
      { group: 'Investments', amount: 0 },
      { group: 'Savings', amount: 0 },
    ]);
    expect(calendarTransactionFilters('2026-12-16', false, fundingTransactionIds(entries)).calendarIds).toBe(
      'distribution,purchase,pay',
    );
  });
  it('uses the exact dashboard dates and splits multi-month ranges without fetching future activity', () => {
    expect(calendarMonths({ from: '2026-10-28', through: '2026-12-04' }, '2026-11-25')).toEqual([
      { month: '2026-10', from: '2026-10-28', to: '2026-10-31', active: true },
      { month: '2026-11', from: '2026-11-01', to: '2026-11-25', active: true },
      { month: '2026-12', from: '2026-12-01', to: '2026-11-25', active: false },
    ]);
    expect(calendarMonths({ from: '2026-11-13', through: '2026-11-19' }, '2026-11-25')).toEqual([
      { month: '2026-11', from: '2026-11-13', to: '2026-11-19', active: true },
    ]);
    expect(calendarMonths({ from: '2024-02-01', through: '2024-02-29' }, '2026-11-25')[0]?.to).toBe('2024-02-29');
  });
  it('deep links to the selected date with spending filters or all real activity for contributions', () => {
    expect(calendarTransactionFilters('2026-11-16', true, ['expense-1', 'expense-1'])).toEqual({
      start: '2026-11-16',
      end: '2026-11-16',
      plannedFilter: 'exclude',
      transferFilter: 'all',
      calendarIds: 'expense-1',
      transactionType: 'expense',
    });
    expect(calendarTransactionFilters('2026-11-16', false, ['robinhood-65', 'robinhood-90', 'robinhood-65'])).toEqual({
      start: '2026-11-16',
      end: '2026-11-16',
      plannedFilter: 'exclude',
      transferFilter: 'all',
      calendarIds: 'robinhood-65,robinhood-90',
    });
  });
  it('keeps empty dates explicitly empty for both calendars', () => {
    expect(calendarTransactionFilters('2026-11-13', true, [])).toMatchObject({ calendarIds: 'none' });
    expect(calendarTransactionFilters('2026-11-13', false, [])).toMatchObject({ calendarIds: 'none' });
  });
  it('keeps tooltip totals and percentage denominators separate by currency', () => {
    const groups = summarizeDay([
      { id: '1', date: '2026-11-01', group: 'Food', label: 'Food', color: '#ff0000', amount: 80, currency: 'USD' },
      {
        id: '2',
        date: '2026-11-01',
        group: 'Transport',
        label: 'Transport',
        color: '#00ff00',
        amount: -20,
        currency: 'USD',
      },
      { id: '3', date: '2026-11-01', group: 'Other', label: 'Other', color: '#0000ff', amount: 10, currency: 'EUR' },
    ]);
    expect(summarizeDayTotals(groups)).toEqual([
      { currency: 'USD', amount: 60, activity: 100 },
      { currency: 'EUR', amount: 10, activity: 10 },
    ]);
  });
  it('shows one spending total while retaining colored monthly funding totals', () => {
    const entries = [
      {
        id: 'income',
        date: '2026-11-01',
        group: 'Income',
        label: 'Salary',
        amount: 2000,
        currency: 'USD',
        color: calendarRoles[0]!.color,
      },
      {
        id: 'income-2',
        date: '2026-11-02',
        group: 'Income',
        label: 'Other',
        amount: 100,
        currency: 'USD',
        color: calendarRoles[0]!.color,
      },
      {
        id: 'investments',
        date: '2026-11-03',
        group: 'Investments',
        label: 'Brokerage',
        amount: 200,
        currency: 'USD',
        color: calendarRoles[1]!.color,
      },
      { id: 'food', date: '2026-11-04', group: 'Food', label: 'Food', amount: 30, currency: 'USD', color: '#ff0000' },
      {
        id: 'transport',
        date: '2026-11-05',
        group: 'Transport',
        label: 'Transport',
        amount: 20,
        currency: 'USD',
        color: '#00ff00',
      },
    ];
    expect(summarizeCalendarPeriod(entries, false)).toMatchObject([
      { group: 'Income', currency: 'USD', amount: 2100, color: calendarRoles[0]!.color },
      { group: 'Investments', currency: 'USD', amount: 200, color: calendarRoles[1]!.color },
      { group: 'Savings', currency: 'USD', amount: 0, color: calendarRoles[2]!.color },
    ]);
    expect(
      summarizeCalendarPeriod(
        entries.filter((row) => ['Food', 'Transport'].includes(row.group)),
        true,
      ),
    ).toEqual([{ group: 'Spending', currency: 'USD', amount: 50, color: '' }]);
  });
  it('excludes internal investment activity from contribution totals, not daily activity', () => {
    const rows = fundingEntries({
      entries: [
        { id: 'div', date: '2026-11-01', group: 'Income', label: 'Dividend', amount: 0.85, currency: 'USD' },
        { id: 'interest', date: '2026-11-01', group: 'Income', label: 'Interest', amount: 0.12, currency: 'USD' },
        { id: 'deposit', date: '2026-11-01', group: 'Investments', label: 'Deposit', amount: 100, currency: 'USD' },
        {
          id: 'trade',
          date: '2026-11-01',
          group: 'Investments',
          label: 'Purchase',
          amount: 83,
          currency: 'USD',
          activityOnly: true,
        },
      ],
    });
    expect(summarizeCalendarPeriod(rows, false)).toMatchObject([
      { group: 'Income', amount: 0.97 },
      { group: 'Investments', amount: 100 },
      { group: 'Savings', amount: 0 },
    ]);
    expect(summarizeDay(rows).find((row) => row.group === 'Investments')?.amount).toBe(183);
  });
  it('uses calendar days and correct Sunday offsets including leap years', () => {
    expect(monthBounds('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthCells('2026-11')[0]).toEqual({ date: '2026-11-01', day: 1 });
    expect(monthCells('2024-02').slice(0, 4)).toEqual([null, null, null, null]);
    expect(monthCells('2026-11')).toHaveLength(35);
    expect(monthCells('2026-08')).toHaveLength(42);
    expect(monthCells('2026-02')).toHaveLength(28);
  });
  it('colors actual funding transactions without a separate payroll or principal source', () => {
    expect(
      fundingEntries({
        entries: [{ id: 'a', date: '2026-11-21', group: 'Investments', label: 'M1', amount: 200, currency: 'USD' }],
      }),
    ).toMatchObject([{ id: 'a', group: 'Investments', color: calendarRoles[1]!.color, amount: 200 }]);
  });
  it('sizes activity bands proportionally without treating a withdrawal as zero', () => {
    const rows = calendarRoles.map((role, i) => ({
      ...role,
      label: role.group,
      id: String(i),
      date: '2026-11-01',
      amount: [100, -50, 50][i]!,
      currency: 'USD',
    }));
    const groups = summarizeDay(rows);
    expect(groups.map((group) => group.width)).toEqual([50, 25, 25]);
    expect(groups.find((group) => group.group === 'Investments')?.amount).toBe(-50);
    expect(summarizeDay([{ ...rows[0]!, currency: 'EUR' }, rows[1]!]).map((g) => g.width)).toEqual([50, 50]);
  });
  it('uses server category totals, avoids child double counts, preserves refunds and ignores zero cells', () => {
    const entries = spendingEntries({
      columns: [{ key: '2026-11-01', periodStart: '2026-11-01', periodEnd: '2026-11-01', label: 'Nov 1' }],
      rows: [
        {
          id: 'food',
          label: 'Food',
          color: '#ef4444',
          parentId: null,
          kind: 'parent',
          values: { '2026-11-01': 25 },
          total: 25,
        },
        {
          id: 'restaurant',
          label: 'Restaurant',
          color: '#ef4444',
          parentId: 'food',
          kind: 'child',
          values: { '2026-11-01': 25 },
          total: 25,
        },
        {
          id: 'other',
          label: 'Other',
          color: '#123456',
          parentId: null,
          kind: 'flat',
          values: { '2026-11-01': -5 },
          total: -5,
        },
      ],
      currencyCode: 'USD',
      columnTotals: { '2026-11-01': 20 },
      grandTotal: 20,
    });
    expect(entries.map((r) => r.amount)).toEqual([25, -5]);
    expect(entries.map((r) => r.color)).toEqual(['#ef4444', '#123456']);
  });
});

// The compact layout must still fit every possible month (including six weeks).

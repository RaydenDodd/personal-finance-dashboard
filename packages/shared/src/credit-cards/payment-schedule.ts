import { ACCOUNT_CATEGORIES } from '../types';
import type { CardPaymentSchedule } from './rewards';

export const isFundingAccount = (account: { accountCategory: ACCOUNT_CATEGORIES; excludeFromStats?: boolean }) =>
  !account.excludeFromStats &&
  [
    ACCOUNT_CATEGORIES.cash,
    ACCOUNT_CATEGORIES.general,
    ACCOUNT_CATEGORIES.currentAccount,
    ACCOUNT_CATEGORIES.saving,
  ].includes(account.accountCategory);

const dateKey = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
const shift = (day: string, by: number) => new Date(Date.parse(day) + by * 86400000).toISOString().slice(0, 10);
const monthDay = (year: number, month: number, day: number) =>
  dateKey(year, month, Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate()));

// US Federal Reserve Banks remain open on Fridays before Saturday holidays.
export const isBankDay = (day: string) => {
  const date = new Date(day);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const month = date.getUTCMonth() + 1;
  const n = date.getUTCDate();
  const fixed = (key: string) =>
    ['01-01', '07-04', '11-11', '12-25'].includes(key.slice(5)) || (key >= '2022-06-19' && key.endsWith('-06-19'));
  if (fixed(day) || (weekday === 1 && fixed(shift(day, -1)))) return false;
  if (weekday === 1) {
    if ((month === 1 || month === 2) && n >= 15 && n <= 21) return false;
    if (month === 5 && n >= 25) return false;
    if (month === 9 && n <= 7) return false;
    if (month === 10 && n >= 8 && n <= 14) return false;
  }
  return !(month === 11 && weekday === 4 && n >= 22 && n <= 28);
};

export const paymentCycles = ({ schedule, from, to }: { schedule: CardPaymentSchedule; from: string; to: string }) => {
  const { closeDay, paymentDay, businessDay } = schedule;
  // For a known autopay with no due date, use the nominal debit as the cycle key only.
  const dueDay = schedule.dueDay ?? paymentDay;
  if (!dueDay) return [];
  const first = new Date(from);
  const year = first.getUTCFullYear();
  const cycles: { dueDate: string; debitDate: string; closeDate: string | null }[] = [];
  // A February debit can be for a January due date, or for an early March due date.
  for (let m = first.getUTCMonth() - 1; dateKey(year, m - 1, 1) <= to; m++) {
    const dueDate = monthDay(year, m, dueDay);
    let debitDate = monthDay(year, m - Number((paymentDay ?? dueDay) > dueDay), paymentDay ?? dueDay);
    if (businessDay !== 'none') {
      while (!isBankDay(debitDate)) debitDate = shift(debitDate, businessDay === 'next' ? 1 : -1);
    }
    // Statements close before the due date, even in a short February.
    const closeDate = closeDay ? monthDay(year, m - Number(monthDay(year, m, closeDay) >= dueDate), closeDay) : null;
    if ([dueDate, debitDate].some((day) => day >= from && day <= to)) cycles.push({ dueDate, debitDate, closeDate });
  }
  return cycles;
};

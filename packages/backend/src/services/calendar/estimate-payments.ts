import { paymentCycles } from '@bt/shared/credit-cards/payment-schedule';
import type { CardPaymentSchedule } from '@bt/shared/credit-cards/rewards';
import type { CardPaymentForecast } from '@bt/shared/types';
import { Money } from '@common/types/money';

type Movement = { day: string; minor: number; name: string | null };
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 4 * 86400000;

// Only the first unpaid cycle can use today's balance. Repayments and refunds have
// already reduced that balance. Remove purchases belonging to the next statement.
export function estimatePayments({
  schedule,
  today,
  to,
  debt,
  decimals,
  cardName,
  activity,
  bank,
  planned,
}: {
  schedule: CardPaymentSchedule;
  today: string;
  to: string;
  debt: number;
  decimals: number;
  cardName: string;
  activity: Movement[];
  bank: Movement[];
  planned: Movement[];
}) {
  const name = cardName
    .toLowerCase()
    .replace(/\s*\(\d+\)$/, '')
    .trim();
  let usedBalance = false;
  return paymentCycles({ schedule, from: today, to }).map((cycle) => {
    const { debitDate, closeDate, dueDate } = cycle;
    let minor: number | null = null;
    let basis: CardPaymentForecast['basis'] = 'unknown';
    const isManual = schedule.paymentDueDate === dueDate && schedule.paymentAmount !== null;
    if (debitDate >= today && isManual) {
      minor = Money.fromDecimal(schedule.paymentAmount!).toMinorUnits({ decimals });
      basis = 'manual';
    } else if (debitDate >= today && !usedBalance && (!closeDate || closeDate <= today)) {
      const laterCharges = closeDate
        ? activity.reduce((sum, row) => (row.day > closeDate && row.minor < 0 ? sum - row.minor : sum), 0)
        : 0;
      minor = Math.max(0, debt - laterCharges);
      basis = closeDate ? 'statement' : 'balance';
    }
    if (debitDate >= today) usedBalance = true;
    const matchesName = (row: Movement) => name.length >= 3 && !!row.name?.toLowerCase().includes(name);
    const credited = activity.find(
      (row) => row.minor > 0 && near(row.day, debitDate) && /\b(?:payment|autopay|pymt|pmt)\b/i.test(row.name ?? ''),
    );
    // The issuer may credit the card on Friday and collect funds the following Monday.
    // Use the actual credit until the matching bank withdrawal is present.
    if (credited && debitDate >= today) {
      minor = credited.minor;
      basis = 'processing';
    }
    const existing = planned.find(
      (row) =>
        row.minor < 0 &&
        near(row.day, debitDate) &&
        (matchesName(row) ||
          (row.minor === -Number(minor) && /\b(?:payment|autopay|card|pymt|pmt)\b/i.test(row.name ?? ''))),
    );
    if (
      (credited && debitDate < today) ||
      bank.some(
        (row) =>
          row.minor < 0 &&
          near(row.day, debitDate) &&
          (matchesName(row) ||
            (row.minor === -Number(minor) && (!!credited || /payment|autopay|pymt|pmt/i.test(row.name ?? '')))),
      )
    ) {
      minor = 0;
    } else if (existing) {
      minor = -existing.minor;
      basis = 'scheduled';
    }
    return { ...cycle, minor, basis, alreadyPlanned: !!existing, credited: !!credited };
  });
}

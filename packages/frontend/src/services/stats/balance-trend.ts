import { BalanceHistoryEntity, CombinedBalanceHistoryEntity, getCombinedBalanceHistory } from '@/api';
import { eachDayOfInterval, format, parseISO } from 'date-fns';

export function aggregateBalanceTrendData(data: BalanceHistoryEntity[]) {
  if (!data.length) return [];

  // Balance history contains calendar dates. Some responses serialize them as midnight UTC.
  const entries = data.map(({ date, ...row }) => ({ ...row, day: date.slice(0, 10) }));
  entries.sort((a, b) => a.day.localeCompare(b.day));

  const balances = new Map<string, number>();
  const dailyChanges = new Map<string, Map<string, number>>();
  for (const { accountId, day, amount } of entries) {
    // Each account starts at its first observed balance, including earlier days in the chart.
    if (!balances.has(accountId)) balances.set(accountId, amount);
    if (!dailyChanges.has(day)) dailyChanges.set(day, new Map());
    const changes = dailyChanges.get(day)!;
    if (!changes.has(accountId)) changes.set(accountId, amount);
  }

  const days = eachDayOfInterval({ start: parseISO(entries[0]!.day), end: parseISO(entries.at(-1)!.day) });
  return days.map((day) => {
    const date = format(day, 'yyyy-MM-dd');
    for (const [accountId, amount] of dailyChanges.get(date) ?? []) balances.set(accountId, amount);
    return { date, amount: [...balances.values()].reduce((sum, balance) => sum + balance, 0) };
  });
}

export const loadCombinedBalanceTrendData = async ({
  from,
  to,
}: {
  from: Date;
  to?: Date;
}): Promise<CombinedBalanceHistoryEntity[]> => {
  const result = await getCombinedBalanceHistory({ from, to });

  if (!result?.length) return [];

  return result;
};

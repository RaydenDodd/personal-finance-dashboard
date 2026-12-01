import type { PayrollRange } from '@/pages/income-management/payroll/date-range';
import { format, min, parseISO } from 'date-fns';

export function dashboardInvestmentRange(range: PayrollRange, period: unknown, today: string): PayrollRange {
  const through = format(min([parseISO(range.through), parseISO(today)]), 'yyyy-MM-dd');
  return { preset: 'custom', from: period === '1D' ? through : range.from, through };
}

import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import * as statsController from '@controllers/stats.controller';
import { authenticateSession } from '@middlewares/better-auth';
import { serializePivotReport } from '@root/serializers/stats.serializer';
import { getFundingCalendar } from '@services/stats/funding-calendar';
import { getPivotReport } from '@services/stats/get-pivot';
import { Router } from 'express';
import { z } from 'zod';

const router = Router({});

router.use(authenticateSession);

router.get('/balance-history', statsController.getBalanceHistory);
router.get('/total-balance', statsController.getTotalBalance);
router.get('/expenses-amount-for-period', statsController.getExpensesAmountForPeriod);
router.get('/spendings-by-categories', statsController.getSpendingsByCategories);
router.get('/spendings-by-categories/monthly', statsController.getMonthlySpendingsByCategories);
router.get('/combined-balance-history', statsController.getCombinedBalanceHistory);
router.get('/cash-flow', statsController.getCashFlow);
router.get('/net-worth-drivers', statsController.getNetWorthDrivers);
router.get('/net-worth-history', statsController.getNetWorthHistory);
router.get('/investment-contributions', statsController.getInvestmentContributions);
router.get('/venture-contributions', statsController.getVentureContributions);
router.get('/loan-principal-out-of-spending', statsController.getLoanPrincipalOutOfSpending);
router.get('/pivot', statsController.getPivotReport);
router.get('/cumulative', statsController.getCumulativeData);
router.get('/earliest-transaction-date', statsController.getEarliestTransactionDate);

// Calendar requests are intentionally bounded to a single month-sized window.
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((date) => Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date);
const calendarQuery = z.object({
  query: z
    .object({ from: calendarDate, to: calendarDate })
    .refine(
      ({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 30 * 86400000,
      'Select at most 31 calendar days',
    ),
});

router.get(
  '/calendar/spending',
  createController(calendarQuery, async ({ user, query, req }) => {
    const decimals = await getReportBaseCurrencyDecimals({ userId: user.id });
    const report = await getPivotReport({
      decimals,
      timezone: await requestTimezone({ req }),
      userId: user.id,
      ...query,
      granularity: 'daily',
      rowDimension: 'category',
      measure: 'expense',
      householdSpending: true,
      includeTransactionIds: true,
    });
    return {
      data: {
        ...serializePivotReport({ result: report, decimals }),
        transactionIdsByDay: report.transactionIdsByDay ?? {},
      },
    };
  }),
);

router.get(
  '/calendar/funding',
  createController(calendarQuery, async ({ user, query }) => ({
    data: await getFundingCalendar({ userId: user.id, ...query }),
  })),
);

export default router;

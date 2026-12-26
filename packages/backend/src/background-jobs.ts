import { logger } from '@js/utils/logger';
import { shutdownPostHog } from '@js/utils/posthog';
import { accountSyncWorker } from '@services/bank-data-providers/sync/account-sync-queue';

import { aiUsageMonthEndCron } from './crons/ai-usage-month-end';
import { attachmentsOrphanSweepCron } from './crons/attachments-orphan-sweep';
import { automaticBackupsCron } from './crons/automatic-backups';
import { balanceRevalueSweepCron } from './crons/balance-revalue-sweep';
import { bankAccountsSyncCron } from './crons/bank-accounts-sync';
import { budgetPlansPurgeCron } from './crons/budget-plans-purge';
import { churnFeedbackEmailsCron } from './crons/churn-feedback-emails';
import { coingeckoRatesSyncCron } from './crons/coingecko-rates-sync';
import { cryptoPricesSyncCron } from './crons/crypto-prices-sync';
import { demoCleanupCron } from './crons/demo-cleanup';
import { demoTemplateRefreshCron } from './crons/demo-template-refresh';
import { loadCurrencyRatesJob } from './crons/exchange-rates';
import { fundCompositionRefreshCron } from './crons/fund-composition-refresh';
import { giftDeliveryCron } from './crons/gift-delivery';
import { goalsReachedCheckCron } from './crons/goals-reached-check';
import { httpRatesSyncCron } from './crons/http-rates-sync';
import { investmentHistoryCron } from './crons/investment-history';
import { investmentReadModelCron } from './crons/investment-read-model';
import { managedBankSyncLifecycleCron } from './crons/managed-bank-sync-lifecycle';
import { personalFinanceMonthlyJob } from './crons/personal-finance-monthly';
import { personalFinancePrincipalJob } from './crons/personal-finance-principal';
import { personalFinanceSheetsCron } from './crons/personal-finance-sheets';
import { priceHistoryBackfillCron } from './crons/price-history-backfill';
import { publicPortfolioSyncCron } from './crons/public-portfolio-sync';
import { purgeDeletedPortfoliosCron } from './crons/purge-deleted-portfolios';
import {
  securitiesDailySyncCron,
  securitiesIntradaySyncCron,
  securitiesClosingSyncCron,
} from './crons/securities-daily-sync';
import { shareInvitationsExpireCron } from './crons/share-invitations-expire';
import { shareResourceOrphanCleanupCron } from './crons/share-resource-orphan-cleanup';
import { stuckPendingCheckCron } from './crons/stuck-pending-check';
import { subscriptionAutoRecordCron } from './crons/subscription-auto-record';
import { subscriptionCandidateDetectionCron } from './crons/subscription-candidate-detection';
import { subscriptionRemindersCron } from './crons/subscription-reminders-check';
import { tagRemindersCron } from './crons/tag-reminders-check';
import { trackerRulesSyncCron } from './crons/tracker-rules-sync';
import { trackerSmartScanCron } from './crons/tracker-smart-scan';
import { transactionsTrashPurgeCron } from './crons/transactions-trash-purge';
import { watchlistAlertEmailsCron } from './crons/watchlist-alert-emails';
import { initializeHistoricalRates } from './services/exchange-rates/initialize-historical-rates.service';

const allEnvCrons = [demoCleanupCron, demoTemplateRefreshCron];

const prodOnlyCrons = [
  securitiesDailySyncCron,
  securitiesIntradaySyncCron,
  securitiesClosingSyncCron,
  fundCompositionRefreshCron,
  investmentHistoryCron,
  investmentReadModelCron,
  publicPortfolioSyncCron,
  priceHistoryBackfillCron,
  cryptoPricesSyncCron,
  coingeckoRatesSyncCron,
  httpRatesSyncCron,
  tagRemindersCron,
  stuckPendingCheckCron,
  goalsReachedCheckCron,
  subscriptionRemindersCron,
  subscriptionAutoRecordCron,
  subscriptionCandidateDetectionCron,
  shareInvitationsExpireCron,
  shareResourceOrphanCleanupCron,
  purgeDeletedPortfoliosCron,
  budgetPlansPurgeCron,
  transactionsTrashPurgeCron,
  balanceRevalueSweepCron,
  attachmentsOrphanSweepCron,
  automaticBackupsCron,
  bankAccountsSyncCron,
  managedBankSyncLifecycleCron,
  trackerSmartScanCron,
  trackerRulesSyncCron,
  aiUsageMonthEndCron,
  watchlistAlertEmailsCron,
  giftDeliveryCron,
  churnFeedbackEmailsCron,
];

export function initializeBackgroundJobs() {
  if (process.env.NODE_ENV !== 'test') personalFinanceMonthlyJob.start();
  if (process.env.NODE_ENV !== 'test') personalFinancePrincipalJob.start();
  const isOfflineMode = process.env.OFFLINE_MODE === 'true';
  const isTestMode = process.env.NODE_ENV === 'test';

  if (isOfflineMode || isTestMode) {
    logger.info(`[${isTestMode ? 'Test' : 'Offline'} Mode] Skipping background jobs that require internet connection`);
    return;
  }

  // Initialize historical exchange rates on startup (non-blocking)
  initializeHistoricalRates();

  loadCurrencyRatesJob.start();
  personalFinanceSheetsCron.startCron();

  for (const cron of allEnvCrons) cron.startCron();

  if (process.env.NODE_ENV === 'production') {
    for (const cron of prodOnlyCrons) {
      if (
        process.env.INVESTMENT_WORKER_EXTERNAL === 'true' &&
        (cron === investmentReadModelCron || cron === investmentHistoryCron)
      )
        continue;
      cron.startCron();
    }
    // Resume due, explicitly enabled composition checks after a restart.
    const timer = setTimeout(() => {
      void fundCompositionRefreshCron.triggerManualSync().catch(() => undefined);
    }, 10000);
    timer.unref();
  }
}

export async function shutdownBackgroundJobs() {
  personalFinanceMonthlyJob.stop();
  personalFinancePrincipalJob.stop();
  personalFinanceSheetsCron.stopCron();
  for (const cron of [...allEnvCrons, ...prodOnlyCrons]) cron.stopCron();
  loadCurrencyRatesJob.stop();
  await accountSyncWorker.close();
  // Flush remaining PostHog events before exit
  await shutdownPostHog();
}

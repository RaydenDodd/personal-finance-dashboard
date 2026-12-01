import { type ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import type Accounts from '@models/accounts.model';
import { findOneTransaction, findTransactions } from '@models/transactions-query';
import { getUserDefaultCategory } from '@models/users.model';
import { createTransaction } from '@services/transactions';
import { accountHasPlannedRows } from '@services/transactions/planned-matching';
import { Op, Sequelize } from 'sequelize';

import type { SyncedTransactionRow } from '../types';
import { notifyPlannedConfirmations } from './notify-planned-confirmations';
import {
  FINGERPRINT_WINDOW_DAYS,
  getSettlementStatus,
  isPreBookingSettlementStatus,
  MS_PER_DAY,
  PENDING_UPGRADE_WINDOW_DAYS,
  wherePreBookingSettlementStatus,
} from './transaction-settlement';

async function findPendingSettlementCandidate({ account, row }: { account: Accounts; row: SyncedTransactionRow }) {
  const signedAmount = Money.fromDecimal(row.amount);
  const amount = signedAmount.abs().toNumber();
  const transactionType = signedAmount.toNumber() < 0 ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income;
  const candidates = await findTransactions({
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    completeness: 'all',
    where: {
      accountId: account.id,
      amount,
      currencyCode: account.currencyCode,
      transactionType,
      transferId: { [Op.is]: null },
      refundLinked: false,
      time: {
        [Op.between]: [
          new Date(row.time.getTime() - PENDING_UPGRADE_WINDOW_DAYS * MS_PER_DAY),
          new Date(row.time.getTime() + FINGERPRINT_WINDOW_DAYS * MS_PER_DAY),
        ],
      },
      [Op.and]: [wherePreBookingSettlementStatus()],
    },
  });

  return (
    [...candidates].sort((left, right) => {
      const distance =
        Math.abs(left.time.getTime() - row.time.getTime()) - Math.abs(right.time.getTime() - row.time.getTime());
      return distance || left.id.localeCompare(right.id);
    })[0] ?? null
  );
}

async function upgradePendingTransaction({
  existingTx,
  row,
}: {
  existingTx: Awaited<ReturnType<typeof findTransactions>>[number];
  row: SyncedTransactionRow;
}): Promise<boolean> {
  const existingMeta = (existingTx.externalData ?? {}) as Record<string, unknown>;
  const storedStatus = getSettlementStatus({ externalData: existingMeta });
  const incomingStatus = getSettlementStatus({ externalData: row.externalData });
  if (
    existingTx.deletedAt ||
    !isPreBookingSettlementStatus({ status: storedStatus }) ||
    !incomingStatus ||
    isPreBookingSettlementStatus({ status: incomingStatus }) ||
    (incomingStatus !== 'BOOK' && incomingStatus !== 'OTHR')
  ) {
    return false;
  }

  const signedAmount = Money.fromDecimal(row.amount);
  const previousSyncNote = existingMeta.syncNote;
  const mergedExternalData = { ...existingMeta, ...row.externalData };
  if (!row.externalData.mcc && existingMeta.mcc) mergedExternalData.mcc = existingMeta.mcc;
  const updates: Record<string, unknown> = {
    originalId: row.originalId,
    time: row.time,
    amount: signedAmount.abs(),
    transactionType: signedAmount.toNumber() < 0 ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income,
    externalData: {
      ...mergedExternalData,
      ...(existingTx.originalId && existingTx.originalId !== row.originalId
        ? { pendingHash: existingTx.originalId }
        : {}),
    },
  };

  // Refresh sync-generated text when the bank improves it; leave a user-edited note alone.
  if (typeof previousSyncNote === 'string' && existingTx.note === previousSyncNote && row.note !== previousSyncNote) {
    updates.note = row.note;
  }

  // Updating the existing row keeps its category, tags, splits and transaction identity/history intact.
  await existingTx.update(updates);
  return true;
}

/**
 * Persists rows in the given order, so callers must pass them oldest first. `matchPlanned`
 * is false for a backfill (must not consume plans) and is further gated on the account
 * having planned rows, probed once per call. Rows before `createFromDate` are deduped, never created.
 */
export const persistSyncedTransactions = async ({
  account,
  userId,
  accountType,
  rows,
  matchPlanned,
  createFromDate,
  checkpoint,
}: {
  account: Accounts;
  userId: number;
  accountType: ACCOUNT_TYPES;
  rows: SyncedTransactionRow[];
  matchPlanned: boolean;
  createFromDate?: Date;
  checkpoint: () => Promise<void>;
}): Promise<{ createdTransactionIds: string[]; mergedIntoPlannedCount: number; skippedPreLinkCount: number }> => {
  const defaultCategoryId = await getUserDefaultCategory({ id: userId });
  const createdTransactionIds: string[] = [];
  let mergedIntoPlannedCount = 0;
  let skippedPreLinkCount = 0;
  const canMatchPlanned = matchPlanned && (await accountHasPlannedRows({ accountId: account.id }));

  // Lookups stay per row: a provider may repeat an originalId within one batch,
  // and the repeat is dropped only because it sees the row just created.
  for (const row of rows) {
    await checkpoint();

    const existingTx = await findOneTransaction({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      where: { accountId: account.id, originalId: row.originalId },
      paranoid: false,
    });

    if (existingTx) {
      if (await upgradePendingTransaction({ existingTx, row })) continue;
      if (row.externalData?.mcc && existingTx.externalData?.mcc !== row.externalData.mcc) {
        await existingTx.update({ externalData: { ...existingTx.externalData, mcc: row.externalData.mcc } });
      }
      continue;
    }

    // Unlink clears `originalId` but keeps it under `externalData.originalSource`;
    // restoring it puts a relinked row back on the lookup above.
    const existingByOriginalSource = await findOneTransaction({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      where: Sequelize.and(
        { accountId: account.id, originalId: null },
        Sequelize.where(Sequelize.literal(`"externalData"#>>'{originalSource,originalId}'`), row.originalId),
      ),
      paranoid: false,
    });

    if (existingByOriginalSource) {
      if (await upgradePendingTransaction({ existingTx: existingByOriginalSource, row })) continue;
      await existingByOriginalSource.update({ originalId: row.originalId });
      continue;
    }

    const existingByPendingHash = await findOneTransaction({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      where: Sequelize.and(
        { accountId: account.id },
        Sequelize.where(Sequelize.literal(`"externalData"->>'pendingHash'`), row.originalId),
      ),
      paranoid: false,
    });

    if (existingByPendingHash) {
      if (await upgradePendingTransaction({ existingTx: existingByPendingHash, row })) continue;
      if (row.externalData?.mcc && existingByPendingHash.externalData?.mcc !== row.externalData.mcc) {
        await existingByPendingHash.update({
          externalData: { ...existingByPendingHash.externalData, mcc: row.externalData.mcc },
        });
      }
      continue;
    }

    const incomingStatus = getSettlementStatus({ externalData: row.externalData });
    if (incomingStatus === 'BOOK' || incomingStatus === 'OTHR') {
      const pendingCandidate = await findPendingSettlementCandidate({ account, row });
      if (pendingCandidate && (await upgradePendingTransaction({ existingTx: pendingCandidate, row }))) continue;
    }

    // Never create rows before the link date: that history is already absorbed into the opening balance.
    if (createFromDate && (row.postedAt ?? row.time) < createFromDate) {
      skippedPreLinkCount += 1;
      continue;
    }

    const signedAmount = Money.fromDecimal(row.amount);

    const createResult = await createTransaction({
      originalId: row.originalId,
      note: row.note,
      externalReference: row.externalReference,
      amount: signedAmount.abs(),
      time: row.time,
      externalData: row.externalData,
      commissionRate: Money.fromCents(0),
      cashbackAmount: Money.fromCents(0),
      accountId: account.id,
      userId,
      transactionType: signedAmount.toNumber() < 0 ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income,
      categoryId: defaultCategoryId,
      transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      accountType,
      rawMerchantName: row.rawMerchantName,
      matchPlanned: canMatchPlanned,
    });

    // A merged row is not a new row: it keeps the user's category and payee, which the
    // post-sync listeners on the emitted ids would overwrite.
    if (createResult.reconciledHistorical) {
      // An original historical record keeps its category and must not be
      // emitted to post-sync classification as a newly created purchase.
      continue;
    } else if (createResult.mergedIntoPlanned) {
      mergedIntoPlannedCount += 1;
    } else {
      createdTransactionIds.push(createResult[0].id);
    }
  }

  await notifyPlannedConfirmations({ userId, accountId: account.id, mergedCount: mergedIntoPlannedCount });

  return { createdTransactionIds, mergedIntoPlannedCount, skippedPreLinkCount };
};

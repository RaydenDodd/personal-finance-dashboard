import { type ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import type Accounts from '@models/accounts.model';
import { findOneTransaction, findTransactions } from '@models/transactions-query';
import { getUserDefaultCategory } from '@models/users.model';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { normalizePayeeName } from '@services/payees/normalize-name';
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

// Compare bank text, never a user's edited note or assigned payee. Missing evidence
// is a reason to leave two IDs separate for review, not to merge on price alone.
function bankMerchant(data: Record<string, unknown> | null | undefined) {
  const raw = [data?.payee, data?.syncNote].find((s): s is string => typeof s === 'string' && !!s.trim());
  return raw
    ? normalizePayeeName({ raw })
        .replace(/^pending\b|\bpending$/g, '')
        .trim()
    : '';
}

async function findPendingSettlementCandidate({
  account,
  row,
  batchIds,
}: {
  account: Accounts;
  row: SyncedTransactionRow;
  batchIds: ReadonlySet<string>;
}) {
  const merchant = bankMerchant(row.externalData);
  if (!merchant) return null;
  const signedAmount = Money.fromDecimal(row.amount);
  // Sequelize WHERE values bypass the MoneyField setter. Match the exact DECIMAL, including sub-cent amounts.
  const amount = signedAmount.abs().toString();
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

  // Reserve IDs still present anywhere in this batch for their own rows. A
  // posted fare must not consume another fare still pending at the same price.
  const eligible = candidates.filter((tx) => {
    if (!tx.originalId || batchIds.has(tx.originalId) || bankMerchant(tx.externalData) !== merchant) return false;
    // Two purchases with explicit, different purchase days are not evidence of settlement.
    // Only use the wider posting window when the bank omits one of those dates.
    const heldAt = tx.externalData?.transactedAt;
    const boughtAt = row.externalData.transactedAt;
    if (typeof heldAt === 'number' && heldAt > 0 && typeof boughtAt === 'number' && boughtAt > 0) {
      return Math.floor((heldAt * 1000) / MS_PER_DAY) === Math.floor((boughtAt * 1000) / MS_PER_DAY);
    }
    return true;
  });
  return (
    eligible.toSorted((left, right) => {
      const distance =
        Math.abs(left.time.getTime() - row.time.getTime()) - Math.abs(right.time.getTime() - row.time.getTime());
      return distance || left.id.localeCompare(right.id);
    })[0] ?? null
  );
}

async function upgradePendingTransaction({
  existingTx,
  row,
  settledTransactionIds,
}: {
  existingTx: Awaited<ReturnType<typeof findTransactions>>[number];
  row: SyncedTransactionRow;
  settledTransactionIds: string[];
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

  // A stable provider ID can settle for a different amount, e.g. a tipped purchase.
  if (existingTx.currencyCode === existingTx.refCurrencyCode) {
    updates.refAmount = signedAmount.abs();
  } else if (!existingTx.amount.equals(signedAmount.abs()) || +existingTx.time !== +row.time) {
    updates.refAmount = await calculateRefAmount({
      amount: signedAmount.abs(),
      baseCode: existingTx.currencyCode,
      quoteCode: existingTx.refCurrencyCode,
      definitionOwnerUserId: existingTx.userId,
      userId: existingTx.userId,
      date: row.time,
    });
  }

  // Updating the existing row keeps its category, tags, splits and transaction identity/history intact.
  await existingTx.update(updates);
  // A settlement can now link to a transfer partner. Never re-emit it as a new purchase.
  settledTransactionIds.push(existingTx.id);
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
}): Promise<{
  createdTransactionIds: string[];
  settledTransactionIds: string[];
  mergedIntoPlannedCount: number;
  skippedPreLinkCount: number;
}> => {
  const defaultCategoryId = await getUserDefaultCategory({ id: userId });
  const createdTransactionIds: string[] = [];
  const settledTransactionIds: string[] = [];
  let mergedIntoPlannedCount = 0;
  let skippedPreLinkCount = 0;
  const canMatchPlanned = matchPlanned && (await accountHasPlannedRows({ accountId: account.id }));
  const batchIds = new Set(rows.map((row) => row.originalId));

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
      if (await upgradePendingTransaction({ existingTx, row, settledTransactionIds })) continue;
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
      if (await upgradePendingTransaction({ existingTx: existingByOriginalSource, row, settledTransactionIds }))
        continue;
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
      if (await upgradePendingTransaction({ existingTx: existingByPendingHash, row, settledTransactionIds })) continue;
      if (row.externalData?.mcc && existingByPendingHash.externalData?.mcc !== row.externalData.mcc) {
        await existingByPendingHash.update({
          externalData: { ...existingByPendingHash.externalData, mcc: row.externalData.mcc },
        });
      }
      continue;
    }

    const incomingStatus = getSettlementStatus({ externalData: row.externalData });
    if (incomingStatus === 'BOOK' || incomingStatus === 'OTHR') {
      const pendingCandidate = await findPendingSettlementCandidate({ account, row, batchIds });
      if (
        pendingCandidate &&
        (await upgradePendingTransaction({ existingTx: pendingCandidate, row, settledTransactionIds }))
      )
        continue;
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
      commissionRate: Money.zero(),
      cashbackAmount: Money.zero(),
      accountId: account.id,
      userId,
      transactionType: signedAmount.isNegative() ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income,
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
    } else if (!createResult.mergedIntoManual) {
      createdTransactionIds.push(createResult[0].id);
    }
  }

  await notifyPlannedConfirmations({ userId, accountId: account.id, mergedCount: mergedIntoPlannedCount });

  return { createdTransactionIds, settledTransactionIds, mergedIntoPlannedCount, skippedPreLinkCount };
};

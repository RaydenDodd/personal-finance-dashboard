import {
  ACCOUNT_TYPES,
  AMOUNT_FILTER_CURRENCY,
  BLANK_FILTER_VALUE,
  CATEGORIZATION_SOURCE,
  FILTER_OPERATION,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import {
  bulkTargetFields,
  bulkTargetIssue,
  hasOneBulkTarget,
  toBulkTarget,
  toServiceFilters,
  transactionFiltersSchema,
} from '@controllers/transactions.controller/transaction-filters';
import { z } from 'zod';

const idOrBlank = z.union([recordId(), z.literal(BLANK_FILTER_VALUE)]);

/**
 * The fields of `transactionFilterFields` (the REST list, summary and bulk-action filters) as a
 * plain shape the SDK can publish. The REST fields preprocess comma-separated strings and
 * transform their output, which a published schema cannot describe, so each field is restated
 * here and the handler validates the arguments again with the REST schema. A unit test keeps
 * the two key sets equal.
 */
export const transactionFilterInput = {
  from: z.string().optional().describe('UTC ISO 8601 start'),
  to: z.string().optional().describe('UTC ISO 8601 end, at or after from'),
  transactionType: z.enum(TRANSACTION_TYPES).optional(),
  transferNatures: z
    .array(z.enum(TRANSACTION_TRANSFER_NATURE))
    .optional()
    .describe('Overrides transferFilter and excludeTransfer'),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  accountIds: z.array(recordId()).optional(),
  transactionIds: z.array(recordId()).optional().describe('Empty list matches nothing'),
  excludeAccountIds: z.array(recordId()).optional(),
  trackerIds: z.array(recordId()).optional(),
  excludedTrackerIds: z.array(recordId()).optional(),
  categoryIds: z.array(recordId()).optional(),
  excludedCategoryIds: z.array(recordId()).optional().describe('Main category and children only, ignoring splits'),
  tagIds: z
    .array(idOrBlank)
    .optional()
    .describe(`Only rows with these tag IDs; "${BLANK_FILTER_VALUE}" matches rows with no tag`),
  excludedTagIds: z.array(recordId()).optional(),
  payeeIds: z
    .array(idOrBlank)
    .optional()
    .describe(
      `Only rows with these payee (merchant) IDs; "${BLANK_FILTER_VALUE}" matches rows with no payee. get_payees resolves a name to an id`,
    ),
  amountGte: z.number().optional().describe('Minimum positive decimal in amountCurrency'),
  amountLte: z.number().optional().describe('Maximum positive decimal in amountCurrency'),
  amountCurrency: z.enum(AMOUNT_FILTER_CURRENCY).optional().describe('Original per row (default) or base currency'),
  noteSearch: z.string().optional().describe('Comma-separated terms'),
  search: z
    .string()
    .max(200)
    .optional()
    .describe('All terms in note, payee or tags. Numbers also match exact original or base amounts'),
  isPlanned: z.boolean().optional().describe('True for plans only, false for actual only. Omit for both'),
  hasAttachment: z.boolean().optional(),
  excludeTransfer: z.boolean().optional(),
  excludeRefunds: z.boolean().optional(),
  excludeRefundTxs: z.boolean().optional().describe('Exclude refunds, keep originals'),
  keepRefundsForTxId: recordId()
    .optional()
    .describe('Preserve these links despite excludeRefundTxs or the refund pivot'),
  excludeRefundedTxs: z.boolean().optional().describe('Exclude refunded originals'),
  refundPivotFrom: z
    .string()
    .optional()
    .describe(
      'Local day start (ISO 8601). Pair with refundPivotTo. Prior rows and same-day expenses are potential originals, later rows potential refunds',
    ),
  refundPivotTo: z.string().optional().describe('Local day end (ISO 8601), paired with refundPivotFrom'),
  excludeBalanceAdjustments: z.boolean().optional(),
  transferFilter: z.enum(FILTER_OPERATION).optional().describe('Overridden by transferNatures'),
  refundFilter: z.enum(FILTER_OPERATION).optional(),
  categorizationSource: z.enum(CATEGORIZATION_SOURCE).optional(),
  categorizedAt: z.string().optional().describe('ISO 8601 datetime'),
  batchId: recordId().optional().describe('Import batch'),
  linkedAssetId: recordId().optional().describe('Linked asset or vehicle account'),
};

/** The filters, validated by the schema the REST list and summary use and mapped for the service. */
export function parseTransactionFilters({ filters }: { filters: unknown }) {
  return toServiceFilters(transactionFiltersSchema.parse(filters));
}

/**
 * Whether a filter set narrows the selection at all, judged on the filters the REST schema
 * parsed (what `parseBulkTarget` returns), not on the arguments as sent: a value counts only
 * when it restricts the WHERE clause the service builds. So an empty or all-separator
 * `noteSearch` (the schema turns it into no terms), a blank `search`, an empty account list, an exclude flag that is off,
 * the `all` operation (including one that overrides a legacy `excludeTransfer`/`excludeRefunds`
 * flag), a lone `keepRefundsForTxId` and the refund pivot bounds (they only decide which
 * refund-linked rows stay linkable) all select everything. REST lets a bulk action run with such
 * filters, which selects every transaction the caller owns; an AI client must not delete that
 * much by sending nothing that filters.
 */
export function hasNarrowingFilter({ filters }: { filters: ReturnType<typeof parseTransactionFilters> }): boolean {
  const hasItems = (list: readonly unknown[] | undefined) => !!list?.length;

  // The model lets the enum operation win over the legacy boolean, and `all` restricts nothing.
  const transferOperation = filters.transferFilter ?? (filters.excludeTransfer ? FILTER_OPERATION.exclude : undefined);
  const refundOperation = filters.refundFilter ?? (filters.excludeRefunds ? FILTER_OPERATION.exclude : undefined);
  const restrictsTransfers =
    hasItems(filters.transferNatures) || (transferOperation ?? FILTER_OPERATION.all) !== FILTER_OPERATION.all;
  const restrictsRefunds = (refundOperation ?? FILTER_OPERATION.all) !== FILTER_OPERATION.all;

  const hasList = [
    filters.accountIds,
    filters.excludeAccountIds,
    filters.trackerIds,
    filters.excludedTrackerIds,
    filters.categoryIds,
    filters.excludedCategoryIds,
    filters.tagIds,
    filters.excludedTagIds,
    filters.payeeIds,
    filters.noteSearch,
  ].some(hasItems);

  const hasValue = [
    // The ledger always applies this filter when provided, so [] selects no rows.
    filters.transactionIds,
    filters.startDate,
    filters.endDate,
    filters.amountGte,
    filters.amountLte,
    filters.refAmountGte,
    filters.refAmountLte,
    filters.transactionType,
    filters.accountType,
    filters.categorizationSource,
    filters.categorizedAt,
    filters.batchId,
    filters.linkedAssetId,
    filters.search,
  ].some((value) => value !== undefined && value !== null);

  // A flag counts only when switched on. `false` on an exclude flag changes nothing, and `false` on
  // isPlanned or hasAttachment still keeps nearly every row, so it is no basis for a delete either.
  const hasFlag = [
    filters.isPlanned,
    filters.hasAttachment,
    filters.excludeRefundTxs,
    filters.excludeRefundedTxs,
    filters.excludeBalanceAdjustments,
  ].some((flag) => flag === true);

  return restrictsTransfers || restrictsRefunds || hasList || hasValue || hasFlag;
}

const bulkTargetSchema = z.object(bulkTargetFields).refine(hasOneBulkTarget, bulkTargetIssue);

/**
 * A bulk action's target, validated by the schema `POST /transactions/bulk-delete` uses: explicit
 * ids, or a selection of strict filters (an unknown key is refused, never dropped) less the
 * excluded ids.
 */
export function parseBulkTarget({
  transactionIds,
  filters,
  excludedIds,
}: {
  transactionIds?: string[];
  filters?: unknown;
  excludedIds?: string[];
}) {
  if (transactionIds !== undefined && excludedIds !== undefined) {
    throw new Error('"excludedIds" only applies together with "filters"');
  }

  return toBulkTarget(
    bulkTargetSchema.parse({
      transactionIds,
      selection: filters === undefined ? undefined : { filters, excludedIds },
    }),
  );
}

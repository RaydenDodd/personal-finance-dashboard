import { Op, Sequelize } from 'sequelize';

/** Settlement states shared by providers that store their native status differently. */
export const PRE_BOOKING_STATUSES = ['PDNG', 'HOLD'] as const;

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const PENDING_UPGRADE_WINDOW_DAYS = 14;
export const FINGERPRINT_WINDOW_DAYS = 2;

export function getSettlementStatus({
  externalData,
}: {
  externalData: Record<string, unknown> | null | undefined;
}): string | null {
  const normalizedStatus = externalData?.settlementStatus;
  if (typeof normalizedStatus === 'string') return normalizedStatus;

  const rawTransaction = externalData?.rawTransaction as { status?: unknown } | undefined;
  return typeof rawTransaction?.status === 'string' ? rawTransaction.status : null;
}

export function isPreBookingSettlementStatus({ status }: { status: string | null }): boolean {
  return status !== null && PRE_BOOKING_STATUSES.includes(status as (typeof PRE_BOOKING_STATUSES)[number]);
}

/** SQL twin of {@link isPreBookingSettlementStatus} for both normalized and native payload metadata. */
export function wherePreBookingSettlementStatus() {
  return Sequelize.where(
    Sequelize.literal(`COALESCE("externalData"->>'settlementStatus', "externalData"->'rawTransaction'->>'status')`),
    { [Op.in]: PRE_BOOKING_STATUSES },
  );
}

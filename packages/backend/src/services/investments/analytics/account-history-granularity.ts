const INTRADAY_THRESHOLD_MS = 7 * 86400000;

export function shouldUseIntradayHistory({
  override,
  shortFrom,
  today,
}: {
  override?: boolean;
  shortFrom?: string;
  today: string;
}): boolean {
  if (override !== undefined) return override;
  return Boolean(shortFrom && Date.parse(today) - Date.parse(shortFrom) <= INTRADAY_THRESHOLD_MS);
}

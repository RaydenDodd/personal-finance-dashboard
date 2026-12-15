export const getUtilizationColors = ({ utilization }: { utilization: number }) => {
  if (utilization >= 70) return { text: 'text-app-expense-color', bg: 'bg-app-expense-color' };
  if (utilization >= 40) return { text: 'text-warning-text', bg: 'bg-warning' };
  return { text: 'text-app-income-color', bg: 'bg-app-income-color' };
};

export function creditUsage({ used, limit }: { used: number; limit: number }) {
  if (limit <= 0) return undefined;
  const utilization = (used / limit) * 100;
  return {
    utilization,
    label: utilization > 0 && utilization < 0.1 ? '<0.1%' : `${Math.round(utilization * 10) / 10}%`,
    width: `${Math.min(utilization, 100)}%`,
    colors: getUtilizationColors({ utilization }),
  };
}

// Aggregate the converted amounts. Only balances with a known limit belong in the ratio.
export function summarizeCreditUsage(accounts: readonly { refUsed: number; refLimit: number }[]) {
  let debt = 0;
  let used = 0;
  let limit = 0;
  let available = 0;
  let missing = 0;
  for (const account of accounts) {
    debt += account.refUsed;
    if (account.refLimit <= 0) {
      missing++;
      continue;
    }
    used += account.refUsed;
    limit += account.refLimit;
    available += Math.max(0, account.refLimit - account.refUsed);
  }
  return { debt, used, limit, available, missing, usage: creditUsage({ used, limit }) };
}

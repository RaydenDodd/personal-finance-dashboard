/** The configured owner is the only user allowed to access the personal-finance workspace. */
export const financeOwnerUserId = (): number => Number(process.env.FINANCE_OWNER_USER_ID || '1');

export const isFinanceOwner = (userId: number): boolean => userId === financeOwnerUserId();

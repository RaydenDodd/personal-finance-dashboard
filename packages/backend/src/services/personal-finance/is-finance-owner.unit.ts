import { afterEach, describe, expect, it } from '@jest/globals';

import { isFinanceOwner } from './is-finance-owner';

const originalOwner = process.env.FINANCE_OWNER_USER_ID;

afterEach(() => {
  if (originalOwner === undefined) delete process.env.FINANCE_OWNER_USER_ID;
  else process.env.FINANCE_OWNER_USER_ID = originalOwner;
});

describe('isFinanceOwner', () => {
  it('uses the configured owner ID and denies every other account', () => {
    process.env.FINANCE_OWNER_USER_ID = '42';

    expect(isFinanceOwner(42)).toBe(true);
    expect(isFinanceOwner(1)).toBe(false);
    expect(isFinanceOwner(43)).toBe(false);
  });

  it('defaults to the existing owner account when no ID is configured', () => {
    delete process.env.FINANCE_OWNER_USER_ID;

    expect(isFinanceOwner(1)).toBe(true);
    expect(isFinanceOwner(2)).toBe(false);
  });
});

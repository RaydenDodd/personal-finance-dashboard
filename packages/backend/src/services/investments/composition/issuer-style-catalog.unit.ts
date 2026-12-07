import { styleMembership } from './issuer-style-catalog';

jest.mock('@root/redis-client', () => ({ redisClient: {} }));

it('classifies strong IDs once even when a company belongs to both style funds', () => {
  expect(styleMembership(new Set(['cusip:growth', 'cusip:blend']), new Set(['cusip:blend', 'cusip:value']))).toEqual([
    { id: 'cusip:growth', style: 'Growth' },
    { id: 'cusip:blend', style: 'Blend' },
    { id: 'cusip:value', style: 'Value' },
  ]);
});

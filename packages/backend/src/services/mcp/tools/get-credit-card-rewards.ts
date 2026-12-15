import { recordId } from '@common/lib/zod/custom-types';
import { getCreditCardRewards } from '@services/credit-cards/get-credit-card-rewards';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const getCreditCardRewardsTool = defineTool({
  name: 'get_credit_card_rewards',
  toolset: 'core',
  access: 'read',
  description:
    'Get your credit card limits, balances, rewards terms, caps, historical cash back and category coverage. Use coverage to identify missing bonuses: compare spend and best rates before caps and today. Reward rates are percentages. Estimates are based on saved card products, card purchases and issuer data. Use current issuer offers to compare new cards.',
  input: {
    from: z.iso.date().optional().describe('First date, inclusive. Defaults to January 1 of the report end year.'),
    through: z.iso.date().optional().describe('Last date, inclusive. Defaults to today. Maximum period: 366 days.'),
    timeZone: z.string().max(80).optional().describe('IANA time zone for transaction dates. Defaults to UTC.'),
    purchaseAmount: z
      .number()
      .min(0.01)
      .max(1000000)
      .optional()
      .describe('USD comparison purchase amount. Default: 100.'),
    transactionLimit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe('Include this many purchase rewards with source and effective rate. Omit for totals only.'),
    transactionOffset: z
      .number()
      .int()
      .min(0)
      .max(5000)
      .optional()
      .describe('Offset within newest-first purchase rewards.'),
    transactionAccountId: recordId().optional().describe('Optional filter for the purchase rewards page.'),
    includeCreditScores: z
      .boolean()
      .optional()
      .describe(
        'Include the latest FICO score per provider and up to 20 recent lender disclosures. For lender scores date means recorded on, scoreDate is optional.',
      ),
  },
  run: ({ userId, args }) => getCreditCardRewards({ userId, ...args }),
});

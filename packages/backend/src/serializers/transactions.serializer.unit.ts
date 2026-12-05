import { Money } from '@common/types/money';
import type Transactions from '@models/transactions.model';

import { serializeTransaction } from './transactions.serializer';

describe('transaction issuer category evidence', () => {
  const zero = Money.fromCents(0);
  const serializeSources = (historicalSources: unknown) =>
    serializeTransaction({
      amount: zero,
      refAmount: zero,
      commissionRate: zero,
      refCommissionRate: zero,
      cashbackAmount: zero,
      externalData: { historicalSources },
    } as unknown as Transactions);

  it('retains the Amex internet purchase signal across overlapping imports', () => {
    const result = serializeSources([
      { institution: 'American Express', category: 'Merchandise & Supplies-General Retail' },
      { institution: '  American Express ', category: 'Merchandise & Supplies-Internet Purchase' },
    ]);
    expect(result.issuerReportedOnlineRetail).toBe(true);
    expect(result).not.toHaveProperty('externalData');
  });

  it('omits the signal for generic retail, other issuers, and incomplete evidence', () => {
    const result = serializeSources([
      null,
      { institution: 'American Express', category: 'Merchandise & Supplies-General Retail' },
      { institution: 'Other issuer', category: 'Merchandise & Supplies-Internet Purchase' },
      { institution: 'American Express' },
    ]);
    expect(result.issuerReportedOnlineRetail).toBeUndefined();
    expect(serializeSources({}).issuerReportedOnlineRetail).toBeUndefined();
  });
});

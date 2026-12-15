import { brokerDataSchema } from '../broker-records/schema';
import { planHistoryEstimates } from './plan-history';

const flows = ['100', '50', '-10'].map((amount, i) => ({
  date: '2025-01-0' + (i + 1),
  amount,
  description: '[broker-row:' + String(i).repeat(64) + ']',
}));
const data = brokerDataSchema.parse({
  broker: 'alight',
  accountKey: 'test',
  documents: [{ name: 'activity.csv', sha256: 'a'.repeat(64) }],
  fundingCoverage: {
    verified: true,
    from: '2025-01-01',
    through: '2025-03-01',
    documentSha256: 'a'.repeat(64),
    netContributions: '140',
    sourceRowIds: flows.map((f) => f.description.slice(12, -1)),
  },
  accountObservations: ['103', '145'].map((v, i) => ({
    date: '2025-01-0' + (1 + 3 * i),
    id: String(i),
    currencyCode: 'USD',
    source: 'record',
    totalValue: v,
    cash: '0',
    investmentsValue: v,
  })),
});
const dates = ['2024-12-31', '2025-01-01', '2025-01-02', '2025-01-03', '2025-01-04', '2025-01-05', '2025-02-09'];
const today = '2025-03-02';
it('excludes observed days, resets on new balance and expires stale marks', () => {
  expect([...planHistoryEstimates(data, flows, dates, today)]).toEqual([
    ['2025-01-02', '153'],
    ['2025-01-03', '143'],
    ['2025-01-05', '145'],
  ]);
});
it('includes intervening cash flows when the chart starts mid-period', () => {
  expect(planHistoryEstimates(data, flows, dates.slice(3), today).get('2025-01-03')).toBe('143');
});
it('does not carry across unsupported funding or other brokers', () => {
  expect(planHistoryEstimates(data, flows.slice(1), dates, today).size).toBe(0);
  expect(planHistoryEstimates({ ...data, broker: 'public' }, flows, dates, today).size).toBe(0);
});

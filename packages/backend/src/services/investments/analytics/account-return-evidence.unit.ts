import { accountPeriodSeries, combinedPeriodReturns } from './account-history-gains';
import { accountReturnEvidence, type StatementEvidence } from './account-return-evidence';

const buy = {
  sourceRowId: 'retained',
  date: '2021-03-15',
  symbol: 'ABC',
  quantity: '1',
  kind: 'trade',
  action: 'Buy',
  cashAmount: '-80',
};
const statement: StatementEvidence = {
  portfolioId: 'one',
  broker: 'robinhood',
  markers: ['[broker-row:posted]'],
  securities: [{ id: '1', symbol: 'ABC', cusip: null }],
  snapshots: [],
  observations: [],
  sourceEvents: [buy, buy, { ...buy, sourceRowId: 'posted' }, { ...buy, sourceRowId: 'unverified', symbol: 'DEF' }],
};
const rows = [
  { date: '2021-03-14', knownValue: '100', netFunding: '100', coverage: { cash: false } },
  { date: '2021-03-15', knownValue: '261', netFunding: '330', coverage: { cash: false } },
  { date: '2021-03-16', knownValue: '263', netFunding: '330', coverage: { cash: false } },
];
const trades = [
  { date: '2021-03-14', flow: '100' },
  { date: '2021-03-15', flow: '80' },
];
describe('benchmark and account performance inputs', () => {
  it('subtracts verified retained buys once and ignores unmatched or native rows', () => {
    const aligned = accountReturnEvidence(rows, trades, statement);
    expect(aligned.map((r) => r.funding)).toEqual(['100', '260', '260']);
    expect(accountPeriodSeries(aligned).periodGains).toEqual(['0', '1', '3']);
  });
  it('includes retained sale proceeds', () => {
    const sale = { ...buy, action: 'Sell', cashAmount: '82', sourceRowId: 'sold', date: '2021-03-16' };
    const aligned = accountReturnEvidence(rows, trades, { ...statement, sourceEvents: [buy, sale] });
    expect(aligned[2]?.funding).toBe('178');
  });
  it('removes intermittent cash from securities performance without changing account totals', () => {
    const balances = rows.map((row, i) => (i === 1 ? { ...row, knownValue: '331', coverage: { cash: true } } : row));
    const evidence = accountReturnEvidence(balances, trades, {
      ...statement,
      snapshots: [{ asOf: '2021-03-15T00:00:00.000Z', cash: '70' }],
    });
    expect(accountPeriodSeries(evidence).periodGains).toEqual(['0', '1', '3']);
    expect(balances[1]!.knownValue).toBe('331');
    expect(accountReturnEvidence(balances, trades, statement)[1]?.value).toBeNull();
  });
  it('retains external funding for whole-plan estimates and continuous cash histories', () => {
    expect(accountReturnEvidence(rows, trades)[1]?.funding).toBe('330');
    expect(
      accountReturnEvidence(
        rows.map((r) => ({ ...r, coverage: { cash: true } })),
        trades,
        statement,
      )[1]?.funding,
    ).toBe('330');
  });
  it('weights capital first observed halfway through the period for half its duration', () => {
    const dates = rows.map((r) => r.date);
    const first = accountPeriodSeries(
      dates.map((date, i) => ({ date, value: i === 2 ? '110' : '100', funding: '100' })),
    );
    const second = accountPeriodSeries(
      dates.map((date, i) => ({
        date,
        value: i === 0 ? null : i === 1 ? '200' : '210',
        funding: i === 0 ? null : '200',
      })),
    );
    expect(combinedPeriodReturns(dates, [first, second])).toEqual({ openingDate: dates[0], returns: ['0', '0', '10'] });
    expect(combinedPeriodReturns(dates, []).returns).toEqual([null, null, null]);
  });
});

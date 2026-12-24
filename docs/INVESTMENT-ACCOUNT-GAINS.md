# Reconciled investment account gains

Reuse the existing personal-finance principal ledger (`getFinanceAccounts`, `getCashFlows`, `principalFor`), native cash-flow matching, native portfolio summaries/holding values, brokerage observations and persisted daily account values. The new read adapter reconciles these sources; it does not replace holdings, FIFO, transaction processing or pricing.

Reconciled net principal is distinct from dated cash deposits. Owner-confirmed aggregate corrections remain audited principal adjustments in the existing ledger, never fabricated deposits. Imported transfers and worksheet records are compared and matched once; original financial records remain intact. Purchase/sale cash is trading activity, not external funding. Crypto can expose a separately labelled purchase-cost estimate without assigning it cash deposits.

Available full account valuations are usable without an itemized cash snapshot. Holdings-only values remain estimates. Provider combined accounts (such as M1 Total) remain combined; any difference from component estimates is an explicit consolidation adjustment, never invented cash or an arbitrary allocation to a child account. Hidden or unselected components prevent using the full group balance.

Daily account gain is consecutive comparable account value change minus external net funding. Internal trading cash is not external funding. When only holdings values are supported, reuse native holding daily attribution and clearly label that fallback. Breakdowns show source values/dates, principal, recorded deposits/withdrawals, excluded overlaps and any estimate or unallocated group balance.

## Verified broker funding and performance comparisons

Reuse native `PortfolioTransfers` for external funding, `InvestmentTransactions` for purchases/sales/distributions, the existing broker-record JSON store for source evidence, and the existing account-gain read adapter. A funding coverage declaration lists the exact imported source references and their independently checked net control. It can establish cash-flow completeness without declaring transaction/position history complete. Use that verified native funding before an older worksheet checkpoint; never add both sources together.

Add dated aggregate account observations separately from position snapshots so recording a reported cash balance/account total cannot erase the existing quantity/cost-basis anchor. A date-only observation does not claim an exchange quote timestamp. Optional reported Pie-performance fields remain separate from external principal and whole-account gain. Reconcile recorded purchases minus sales, distributions and internal cash movements to these reported figures; expose unresolved differences instead of manufacturing cash flows, principal adjustments or per-security values.

## Date-selected Performance chart

The existing date selector controls all three chart displays: account value, dollar gain/loss, and percentage return. Combined portfolios remain the default; portfolio lines are optional. Dollar performance uses differences in persisted account value minus recorded external funding. It does not replay holdings or require `historyComplete`. Percentage performance is an estimated Modified Dietz return using dated daily funding weights, calculated in the same focused backend history response. This is not exact intraday TWR. Both numbers remain visible beside the chart regardless of display units. Missing opening evidence starts the supported interval at the first actual valuation, never an invented zero balance. Existing holding, transaction, FIFO, pricing and daily-cache services are unchanged.

## Dashboard period and mobile presentation

The main Dashboard passes its existing selected pay-month/custom range into every time-based Investments and payroll module. It overrides widget-local ranges only while rendered on the main Dashboard; navigating the Dashboard does not rewrite each widget's saved configuration or page layout. Portfolio Performance always combines eligible visible portfolios and shows both dollar gain and estimated return. Portfolio Comparison provides account lines. Current holdings and composition remain current snapshots; no historical fund composition or missing cash is manufactured for an earlier Dashboard month.

Mobile tiles grow in normal document flow, with desktop row spans and fixed heights applied only at desktop widths. Repeatable widget identifiers use the existing crypto.getRandomValues capability to generate valid UUIDs on private HTTP origins. Pie drilldown groups the native payroll allocation tree or existing per-fund exposure contributions; it does not recalculate taxes or fund look-through. Shared date controls use one popup trigger and include one week.

Dashboard Investments widgets share the selected period and the grid's requested benchmark symbols in their existing analytics query key. This prevents allocation, heatmap and benchmark tiles from starting separate full reports for the same selected accounts and dates. Focused account-value requests remain separate and continue using the persisted totals; no database connection or server configuration is changed.

## Comparing returns

Benchmark Comparison uses the portfolio's estimated Modified Dietz return. The index starts at the same opening close, including the prior trading session for a one-day view. Only shared observation dates are compared. If an index lacks the opening price, choose a range with coverage. A price-only index excludes reinvested dividends and does not measure total return.

For whole accounts with external funding data, including plan balance estimates, gains use recorded net funding. When a broker only records cash on occasional statements, performance uses invested securities and net purchases throughout the interval. This removes the statement cash from that calculation while keeping the original account balance intact. Purchases and sales from retained broker evidence follow the same identity and deduplication checks as historical valuation. When combining accounts, the contribution of each account's capital is weighted from its first supported opening value. These estimates depend on the available price and quantity history.

In the securities-only calculation, a purchase identified as a reinvestment is excluded from net purchases only when a distribution matches in the same portfolio, on the same trading day, for the same security, settlement currency, settlement amount and reporting amount. Each distribution can cover one purchase. The shares remain in the valuation. Unmatched purchases stay in net purchases and whole-account calculations still use external transfers. A daily Yahoo close with raw pricing takes precedence over a same-day quote, which can still carry the previous session’s fund price. Intraday replay uses the original observation timestamps.

The native owner-scoped historical refresh still uses the existing price provider, locking and price upsert service. Transactions, principal, FIFO and portfolio valuations are unchanged.

# Private financial source files

The Windows checkout holds the owner's source archive in `private/financial-downloads-2026-10-onward/`. The folder name refers to when the files were collected. The exports can cover older years. Find files by issuer and account in `archive-index.csv`, and read `RECONCILIATION.md` for the latest audit and earlier import records. The archive is local and Git-ignored. Access to the remote repository, the Pi or the MoneyMatter MCP connection does not grant access to these files.

## Find and verify evidence

1. Read the archive index before requesting an export. Match the issuer, owner, account suffix, currency and date coverage. Use Downloads for new material. Keep copies byte-for-byte and index their SHA-256 hashes and relative paths. Identical files and regenerated reports can describe the same records.
2. Verify live account ownership and the current ledger with the scoped MoneyMatter API or MCP tools. Match the source transaction ID when available. Otherwise use exact signed cents, merchant evidence, dates and occurrence counts. Preserve legitimate repeated purchases and hold conflicting rows for review.
3. Record the date, scope, results, held rows and private evidence path or import batch in the archive reconciliation notes. Files archived, transactions matched and transactions created are distinct checks.

## Import by source type

| Evidence                          | MoneyMatter workflow                                                                                                                                                                                                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Posted bank and card transactions | Use [historical transaction reconciliation](HISTORICAL-TRANSACTION-IMPORT.md) for owner-matched SimpleFIN accounts. Preview first and verify the replay, balances and transaction IDs after authorized execution.                                                                               |
| Card rewards                      | Attach issuer facts to the existing purchase, refund or statement credit. Preserve issuer categories and dates. Combine overlap and split-rate components for the same purchase. Keep pending rewards and standalone promotional entries in the source archive. [Credit cards](CREDIT-CARDS.md) |
| FICO score history                | Import dated observations into the owner's FICO history with their issuer, model and bureau. Verify unique observations by source and date. [Credit cards](CREDIT-CARDS.md#fico-score-history)                                                                                                  |
| Brokerage exports                 | Reconcile through the account's broker workflow. Executed trades, holdings, open tax lots, performance summaries and balance snapshots have different uses. [Broker imports](BROKER-PORTFOLIO-IMPORTS.md)                                                                                       |
| Payroll and tax sources           | Use the [payroll workflow](PAYROLL-IMPLEMENTATION.md) for pay statements and checkpoints. Keep templates and supporting tax documents as source material.                                                                                                                                       |

Use recurring merchant classification only when the source establishes the merchant and channel. Scope rules to the owner and the applicable card. The issuer export remains the evidence for the cash actually earned.

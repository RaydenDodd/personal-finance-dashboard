# Local integration of MoneyMatter v0.37.1

The fork at `37be60437` shares its base with [v0.33.20](https://github.com/letehaha/moneymatter/releases/tag/v0.33.20). The merged [official release](https://github.com/letehaha/moneymatter/releases/tag/v0.37.1) is `0f863a4baef08d8ea466b604db7cc72d58af7c8d`. This is a local integration. It does not change the live database.

## Which amounts change

The upstream migration `20261115100000-money-columns-to-decimal` converts 42 integer-cent columns and five JSON fields. It converts 12525 to 125.25 and rounds where the currency has fewer than two decimal places. Queries against the converted transaction and balance fields must now pass decimal currency amounts. The following rules apply.

- SimpleFIN settlement and historical import matching compare exact decimal amounts before reconciling merchant, date and identity.
- Bank income for payroll is already in dollars. The USD history correction converts bank decimals to cents once, before comparing them with the manual record.
- Private fields such as `balanceCents` and `amountCents` continue to hold integer cents. Investment quantities and prices have their own units. Do not rescale either set.
- Statistics accumulate integer minor units at the base currency's precision. The API converts these totals to decimals once. The fixed USD history path only applies to USD.

The official conversion and its frozen column list remain unchanged. A synthetic, in-memory PostgreSQL rehearsal exercised all 42 fields and all five JSON paths, a preserved view, negative and large values, nulls, USD and JPY rounding, duplicate execution, mixed types, malformed JSON and rollback after an intentionally conflicting view. This did not test a live backup or the full migration sequence.

## Before a live release

1. Finish reconciling concurrent local edits and recheck the final release commit. Keep the new frontend and backend together. Review the upstream release notes and verify the package lock and target runtime against the [deployment guide](HOW-TO-DEPLOY.md).
2. Record the running commit, image IDs, configuration and custom files. Under the deployment lock, stop writers for a consistent backup. Verify checksums, permissions and available storage. Restore the full PostgreSQL backup to a private, isolated database with external jobs, network integrations and email disabled. Verify the restore before any live migration.
3. Compare the restored migration ledger to this checkout by filename, including older newly introduced entries. There are 37 additional migrations relative to this fork base. Verify the pending set, column types, dependent views and JSON amount shapes. Stop on unexpected states. Run the normal migration runner against the restored copy and confirm a second check has no pending migrations.
4. Reconcile row counts and totals by account, transaction direction and currency with the pre-upgrade snapshot. For USD compare the new amounts multiplied by 100 to the original cents. Account for currency-specific rounding, verify private cent fields are unchanged and check transfers, refunds, balances, pending settlement, payroll matching, custom dashboards and hidden accounts. Test application startup and health against the isolated copy.
5. Obtain separate approval for production migration. Use the documented backup and deployment procedure. Keep writers stopped through verification. If validation fails, restore the verified pre-upgrade database with its matching images and configuration before reopening writes. A reverse migration can lose precision and cannot replace the backup.

# Local categorization and Tuesday spending reports

This installation uses a small local multinomial naive Bayes text classifier, not an LLM or agent. It needs only Python 3.11's standard library. Training and inference run briefly on the Pi. Transaction data is not sent to an AI provider, and there are no inference API fees.

Rules run before the learned model: explicit confirmed merchant corrections, consistent earlier merchant history, bank-supplied MCCs, common merchant names, sourced local venues, and whole-word name hints. Mixed-purpose stores and bars can sell food; their generic merchant hints require review. The naive Bayes score is **not calibrated confidence**. Learned-model output remains a suggestion, and only deterministic eligible matches may update uncategorized purchases. Existing categories, manual/rule choices, transfers, splits and locked payees are preserved. Only the latest 45 days are considered for updates. The original Google Sheet is not touched.

## MCC data

SimpleFIN's optional `mcc` field is retained in the existing transaction `externalData.mcc` JSONB field. The REST transaction response exposes `mcc` as nullable four-character text and the transaction editor displays it read-only when present. This is durable storage using the existing schema; no new migration is needed. Leading zeroes are preserved. Invalid/missing codes stay null; a later blank response does not erase a known bank code. Resync enriches an already imported row without replacing its category. The one-time backfill only changes that metadata, matching owner, linked account and original transaction ID.

MCCs describe the merchant's business, not the purchased items. The bank/aggregator may omit them from the feed even though card processing used a code. SimpleFIN does not guarantee the field, and coverage varies by institution and transaction type. The application cannot recover codes that were not supplied. The checked Discover and Capital One data had empty codes; Attune supplied codes. Codes like `0012` are retained as reported, but are not mapped to a guessed category.

## Schedule (America/New_York)

- `finance-classify.timer`: daily at 02:00, before the existing Monday 03:00 reboot. Persistent catch-up is enabled for missed classification.
- `finance-report-prepare.timer`: Tuesday 08:40, queues or joins bank sync, waits up to three minutes for fresh per-account completion, then runs local categorization and stages the report.
- `finance-report-send.timer`: Tuesday 09:00, sends a prepared report from the last hour. If preparation is missing or stale, it sends an unavailability notice with no invented totals. Reports cover the previous Monday–Sunday, with a separate Friday–Sunday subtotal. These are local-date intervals with exclusive end dates and DST-aware conversion.

Preparation joins an existing queued or running refresh. It waits for current results from every expected account. On partial success the email gives the completed count and distinguishes authorization failures, other failures and unfinished accounts. Only recognized institution names appear in the warning. Raw provider errors stay out of email. Reconnect affected institutions in SimpleFIN and check the next account sync. An import can finish before a bank publishes all of its charges.

Eligible pending purchases count toward spending. Each period shows their count and subtotal. The purchase, pending and category links use the same transaction IDs as the charts and totals. Transfers, recognized investment movements, balance adjustments and reporting opt-outs are excluded. Posted linked refunds reduce net spending. Unknown currency conversions are never invented.

For tip adjustments the report checks for a single pending USD card authorization marked `AUTH GRANTED` and a single posted purchase on the same account and Eastern day. It normalizes processor prefixes and spacing while retaining store numbers. A phone number replacing the city requires the full merchant name and matching state. Dining evidence and an increase of up to 30% are required. This is a conservative estimate. Ambiguous matches, equal amounts and different days stay separate. The email shows the number and subtotal of likely settled holds omitted from spending. The private snapshot retains the matched IDs. This report-only check never deletes, settles or hides ledger transactions. Late postings may make a later ledger view differ from the original email.

The send timer is not persistent: it does not send an unexpected old report after an extended outage. It uses sent/pending markers plus a stable Message-ID to suppress duplicate delivery. An ambiguous SMTP outcome requires review, rather than an automatic resend. SMTP acceptance is not proof that the recipient's inbox accepted or displayed the message.

## Private configuration and recovery

Install owner API credentials at `/etc/finance-operations/owner.json` and SMTP configuration at `/etc/finance-operations/email.json`, root-owned mode 0600, inside a mode-0700 directory. Use a dedicated Gmail app password or SMTP credentials, not the normal account password. Do not commit either file. Registered users with Tuesday reports enabled receive reports only for their own authorized transaction scope; report preferences default to enabled and each user can opt out in Settings > Email reports. An account verified by native authentication can receive reports at its account address. Otherwise the root administrator must approve the exact account ID, account email and configured report destination using an inbox confirmation code. Custom destinations always require this approval. The root-only `/etc/finance-operations/report-recipients.json` file (mode 0600) records approvals without changing login verification. Changing the destination requires a new approval. The existing general classifier authentication policy is unchanged.

From `deploy/local-finance`, run `sudo python3 report_authorization.py USER_ID` with the account owner's permission and enter the confirmation code received at that destination. A read-only test report can then be sent with `sudo python3 operations.py test-report --user-id USER_ID`; it does not refresh banks, categorize transactions or alter scheduled send markers. SMTP acceptance is not proof of final inbox delivery.

### In-app report recipient verification

Settings > Email reports now includes a Save address button, destination-specific verification status, Send verification email / resend, and an eight-digit code entry. The current account is derived from the authenticated MoneyMatter session. The backend communicates only with the existing Pi-local Python email system over a private Unix socket; it does not use Resend or receive SMTP credentials. The bridge looks up the account and stored destination itself, sends the confirmation using `/etc/finance-operations/email.json`, and saves the existing root-only approval record. Previously confirmed account/destination pairs remain valid. Codes expire after ten minutes; a challenge permits five guesses, and send requests are limited to one per minute and five per hour per account. A changed destination or opted-out account cannot reuse a pending code for another address. Login verification is unchanged.

Before recreating the backend with the updated Compose configuration, pull the committed release on the Pi and run `sudo sh deploy/install-report-verification.sh`. This creates the dedicated group (GID 29317), root-owned socket directory, and enabled systemd bridge. The backend mounts only the socket directory read-only and joins the dedicated group. No TCP port is opened, SMTP credentials and approval state are not mounted, and no email is sent during installation. The frontend and backend require their normal builds/redeployment to expose the new settings controls. Check `sudo systemctl status finance-report-verification.service` if the UI cannot connect. Re-run the installer after updating bridge code. Do not remove the prior root-only recipient approvals or alter application email-verification flags.

The nightly and post-sync classifier use verified household accounts or the configured owner's normal password login. The returned session identity must match the intended account. An unverified household account without a configured login is skipped, and its pending notification is retained. A post-sync timer run that finds the pipeline lock held leaves the work for the next run. Check timer activity with `systemctl list-timers 'finance-*'` and individual job outcomes with `systemctl show finance-classify.service -p Result -p ExecMainStatus`.

State, before-images, predictions and reports live in `/var/lib/finance-reports` with root-only access. `applied.json` excludes the classifier's own unchanged labels from future training. A changed category or later manual correction can become new evidence. Before-images are saved before writes and each update is re-read. A shared flock prevents nightly/report jobs from overlapping; report preparation waits up to 15 minutes for the lock and then has a bounded 30-minute service timeout.

Explicit corrections can be stored in `confirmed-merchants.json` under the state directory as an array of `{ "merchant": "merchant name", "category": "existing category name" }`. They affect production prediction only; the historical blind evaluation disables these current overrides. All categories must already exist; this system does not split, merge or invent categories.

Install the three service/timer pairs from `deploy/` with systemd. The existing finance boot/recovery services restore containers after reboot. These jobs do not restart Minecraft, WireGuard or other unrelated services. Useful checks:

```
systemctl list-timers 'finance-*'
journalctl -u finance-classify.service -u finance-report-prepare.service -u finance-report-send.service
```

## Evaluation

`operations.py evaluate --start 2026-11-09 --end 2026-11-16` predicts on posted expenses from that local-date week, using only earlier eligible purchases. It removes all test category/payee/rule inputs from prediction and excludes labels corrected after the cutoff. Predictions are saved before joining reference labels. It also evaluates with all matching test merchants removed from training. Current user overrides are disabled.

The export contains merchant, date, amount, bank MCC, saved target label, prediction, method, score, automatic eligibility, reason, unseen-merchant prediction and transaction ID. Saved labels are reference labels, not independently verified truth. Repeated merchant purchases and a small test sample limit the conclusions. Accuracy, abstention rate and automatic-match precision must all be considered. A low overall result is a reason to retain manual review, not loosen the threshold or train on held-out answers.

Run synthetic tests with `python3 -m unittest -v test_classifier` from `deploy/local-finance`. They cover label isolation, temporal holdout, MCC handling, correction precedence, mixed-purpose merchants, word boundaries, transfer filtering, local dates/DST and mail deduplication. The MCC TypeScript unit tests cover code validation. No outage or Pi reboot is required to verify the timers.

### Dashboard reporting scope

Household spending excludes investment, crypto and savings account outflows and the funding calendar's exact recognized brokerage-payment descriptions; posted ledger rows remain visible in Transactions. Income reports and the funding calendar retain posted dividends and savings interest as earned income. Internal brokerage purchases and reinvestments appear as investment activity, not additional external contributions. The spending calendar links to the expense rows selected by its report, while the funding calendar links to its recorded transaction IDs. Account and transaction reporting opt-outs remain respected in spending reports. Calendars follow the dashboard's selected period. Latest Transactions is a live chronological ledger feed independent of the analytics date range. It includes income, expenses, and transfers by default; explicit widget exclusions still apply. Future transactions remain excluded.

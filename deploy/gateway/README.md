# MoneyMatter public access

Open [MoneyMatter](https://moneymatter.raydendodd.com/personal-finance). Sign in through the gateway with your second factor, then use your own MoneyMatter login. Re-add the Home Screen icon from the new URL. For payroll sync, [reinstall the updated ADP companion](../../docs/PAYROLL-ADP-EXPORT.md).

## Remote MCP

Use `https://moneymatter.raydendodd.com/mcp` with OAuth. Reconnect each account separately. Complete gateway MFA, MoneyMatter login and consent, choosing only the intended tools and permissions. Verify a fresh read for the correct account before retiring the old connector. Keep existing client redirect URIs where the client owns the callback. Never forward access tokens or replay authorization codes across hosts.

- Public issuer `https://moneymatter.raydendodd.com/api/v1/auth`. Resource and authorization discovery are served dynamically. PKCE uses S256. Login, consent and error redirects derive from the selected public profile at `/sign-in`, `/oauth/authorize` and `/auth/callback`.
- [Caddy site](finance-tunnel.caddy) accepts the exact public Host via HTTP on 127.0.0.1:9080. The edge must enforce HTTPS, preserve Host without a port, and bypass cache. Upstream HTTPS scheme headers are set by Caddy. Keep port 8095 private and retain the existing single trusted Caddy peer in nginx. Strip client identity and origin hints before authorization.
- Only the exact machine paths in the site omit browser MFA. They strip browser cookies. The MCP server still requires a bearer token, the resource binding and native scopes and account permissions. OAuth browser routes still require both login layers. Ordinary unauthenticated API calls must return 401 with the gateway marker.
- The shared gateway keeps separate cookie domains for MoneyMatter and Travel. Both finance users require two factors. Travel allows the owner only with two factors. Keep default deny. Do not share an apex cookie or forward portal cookies to the travel application.

## Checks

Run `python3 deploy/gateway/test-origins.py` on fixtures. Run `python3 deploy/gateway/test-tunnel.py` with Caddy installed for an isolated rehearsal using random loopback ports, fake upstreams and a disabled admin endpoint. No live user is required.

From the Pi, `sh deploy/gateway/status.sh` checks the application through the loopback listener. Use `python3 deploy/gateway/check-origin.py --public` for public HTTPS with certificate verification. Before switching, use `--gateway-only` to test routing without expecting the new issuer yet. Use `--check-retired` to verify that the retired host cannot start an authorization flow on the loopback gateway. These checks never submit credentials or follow a redirect. Separately verify a real MFA session, sign-in, sign-out, background resume and fresh OAuth pairing with the owner.

## Gateway maintenance and recovery

The original direct TLS site is retired. Keep its routes and cookies disabled. Networking owns shared Caddy, the tunnel, TLS and DNS. The legacy activation command only verifies enrollment evidence and current protections. It cannot change Caddy.

1. Deploy frontend and companion changes through the [standard workflow](../../docs/HOW-TO-DEPLOY.md). Keep rollback images and verify the uploaded manifest. Preserve PostgreSQL backups and restore verification for app profile changes.
2. Keep the existing private configuration, session keys, accounts and factor store. Never install the public template over an enrolled gateway. For pre-migration snapshots, `stage-origins.py` takes a private directory with `rollback/env.pi.local` and `rollback/configuration.yml`. It prepares current-only candidates offline. Use `gateway()` alone for a dual-host policy when the app is already current. Never print private files, their diffs or raw validation output.
3. Take the nonblocking `private/prebuilt-deploy.lock` shared with deployment and notifier rotation before gateway changes. Validate the pinned image and Compose project. Check policies for both finance users and an unrelated user against both current hosts and the retired host. Require isolated startup health with disposable state before interrupting the shared service. If startup fails, leave the live service running.
4. Run `python3 deploy/gateway/backup.py`. Recheck the baseline and atomically install the candidate with mode 0600. Recreate only Authelia in the existing Compose project with `--no-deps --no-build --pull never --force-recreate --wait`. Verify both portals, cookie scopes, API challenges and policy decisions. Verify public HTTPS separately.
5. Recover using a known-good configuration with current domains and current mail settings. Never restore revoked passwords, reset factors or weaken MFA. Preserve Travel protection. The one-time app profile switch from the original environment takes the same lock itself. Do not rerun it on a migrated environment. Coordinate app recovery with networking and verify the current issuer.
6. Reinstall the current-only companion (1.0.2 or later) and refresh saved links. Verify owner sign-in, sign-out and OAuth pairing separately.

## Verification on 2026-12-26 UTC

Frontend `c3df8b6f5` passed 808 tests with 33 skipped and a Windows production build. The deployed 1.0.2 companion archive matched the release SHA-256. All nine gateway policy decisions, both public portals, the retired-host rejection and 17 anonymous public routing and discovery checks passed. No authenticated sessions were used.

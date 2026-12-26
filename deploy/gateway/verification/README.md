# Authelia device verification hotfix

This directory holds the downstream web patch for Authelia [v4.39.28](https://github.com/authelia/authelia/tree/8da42b2348b0351c6284a2940a9c5eec3d4cd3fd). It applies to the shared Travel and MoneyMatter portal. The device settings dialog stays open through the parent component's opening callback. It handles rejected verification requests and timeouts, honors the server's retry time, and never submits automatically. The server still makes every authentication decision.

## Rebuild

1. Use a clean, LF checkout of the exact upstream revision `8da42b2348b0351c6284a2940a9c5eec3d4cd3fd`. Run `git apply --check` and then `git apply` with the absolute path to [the patch](./authelia-4.39.28.patch). Seven files should change. The patch includes regression tests and the English strings. Upstream licensing applies.
2. In the upstream `web` directory install the frozen dependencies with the pinned pnpm version. Run the following offline fixture tests, then the normal production web build.

   ```sh
   pnpm install --frozen-lockfile --ignore-scripts
   pnpm exec vitest run --maxWorkers=2 \
     src/services/{Api,UserSessionElevation}.test.ts \
     src/views/Settings/Common/{IdentityVerificationDialog,SecondFactorDialog}.test.tsx \
     src/views/Settings/TwoFactorAuthentication/{WebAuthnIdentityVerification,WebAuthnCredentialsPanel,OneTimePasswordPanel}.test.tsx \
     src/views/Settings/Security/SecurityView.test.tsx
   pnpm build
   ```

3. Use the upstream release build procedure on a build machine. Preserve the generated web output in `internal/server/public_html`, including the matching Swagger UI 5.33.0 and upstream API templates. Verify Go modules and use the Linux ARM64 glibc PIE build with CGO and SQLite enabled. This release used Go 1.27.1, the upstream glibc hardening flags and the downstream build suffix `travel-ui-0e5988b9`.
4. Package only the verified executable at `/app/authelia` over the exact image pinned in [the gateway Compose file](../compose.yml). Compare all base layers. Check the binary SHA-256, architecture, PIE, RELRO, non-executable stack, build metadata and versions. Keep artifacts, server data and all private files out of Git.

## Current release and rollback

The deployment uses the original Compose file plus a private image-only override. The override pins a host-local image digest. An ordinary host reboot preserves the configured container. **Recreating with the base file alone restores the stock UI**, including during an independent notifier reload. Check the image after any such maintenance.

| Item                         | Identifier                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| Local image                  | `local/finance-authelia@sha256:f4f7b94cafce0df5af31e1c6cf638b518447f6dc487704ed1f39a6f0d094ade7` |
| Linux ARM64 executable       | `3910d35fadb0271062d09e7f0d92bedb68e3b9922cc131805aee42f254319fcc`                               |
| Repository-relative override | `private/finance-gateway/releases/verification-3910d35f/compose.verification.yml`                |
| Patched portal entry         | `index.4SRivBUI.js`                                                                              |
| Original rollback            | `local/finance-authelia:rollback-4.39.28-bd97cff4` and the pinned stock image                    |

Follow the [gateway maintenance procedure](../README.md#gateway-maintenance-and-recovery) before each rollout. Hold the nonblocking deployment lock, verify the base and candidate pins, compare rendered Compose configurations, rehearse startup with disposable state, check the policy matrix and verify the gateway backup. Only the image may differ. From the project root the patched Compose invocation uses `-p finance-gateway --env-file .env.pi.local -f deploy/gateway/compose.yml -f private/finance-gateway/releases/verification-3910d35f/compose.verification.yml`. Limit the change to `up -d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 120 authelia`.

For rollback omit only the second Compose file and verify the original pinned image. Keep the existing configuration, keys and enrollment state. Check container health, both host-specific cookie scopes and redirects, all nine policy decisions, protected API and MCP endpoints, and local and public portal bundles. Never use a real emailed verification value for automated checks.

On the next gateway version, check whether upstream has fixed both the HTTP 429 and dialog opening cases before carrying this patch forward.

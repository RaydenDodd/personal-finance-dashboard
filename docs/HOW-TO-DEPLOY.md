# How to deploy MoneyMatter

This guide applies to the customized Raspberry Pi deployment, not the upstream generic Docker setup. For installation, network configuration and recovery see [deploy/README.md](../deploy/README.md).

## Prerequisites

- Windows checkout on the current `origin/dev`, Node, Python 3 (`python`), and installed npm dependencies. The Pi uses its existing `python3` for artifact verification.
- SSH alias `raspberrypi5`, Pi checkout `~/personal-finance-dashboard`, existing Compose stack and ignored `.env.pi.local`.
- Commit/push your intended code first. Preserve unrelated tracked changes and never reset a dirty checkout. Untracked notes are okay.
- Run only the component that changed (both if shared code, API contract or metadata requires both). Build on Windows because the Pi has previously struggled with source compilation.

## Recommended: automated scripts

In Windows PowerShell, from the repository root:

```powershell
git status
git switch dev
git pull --ff-only origin dev
# Frontend only:
.\deploy\build-frontend.ps1
# Backend only:
.\deploy\build-backend.ps1
```

The scripts build **only the requested component**. Focused tests follow changed source dependencies using Jest `--findRelatedTests` or Vitest `related`, including changes in shared source. Explicit patterns and full suites remain available. Missing test baselines or build-context markers do **not** force full suites. Use the saved ancestor commit when valid, otherwise the current commit's parent. An explicit `-TestBase` always controls the comparison range; an invalid explicit base fails instead of silently changing it. If no previous commit is available, supply a valid base or explicitly choose `-FullTests`. Actual dependency, compiler, or test-configuration changes still select conservative full component validation by default. Changes only to deployment npm scripts or public assets do not. Selected failures (including zero tests discovered for a nonempty selection) stop the build. Backend lint-rule tests remain part of full validation. Existing CI full-suite, e2e and migration checks remain intact.

```powershell
# Inspect reuse/build decisions without builds, SSH or Docker:
.\deploy\build-components.ps1 -Plan
# Build/check both components, reusing each independently:
.\deploy\build-components.ps1
# Optional parallel builds on Windows (4 logical CPUs and 8 GiB free RAM required):
.\deploy\build-components.ps1 -Parallel
# Keep a validated artifact locally, then rerun without -NoUpload to upload it:
.\deploy\build-frontend.ps1 -NoUpload
.\deploy\build-frontend.ps1
# Select additional validation (identical passing checks are reused):
.\deploy\build-backend.ps1 -TestPattern 'read-model'
.\deploy\build-backend.ps1 -TestBase <previous-commit>
.\deploy\build-backend.ps1 -FullTests
.\deploy\build-frontend.ps1 -FullTests
# Lightweight workflow regression tests (no production access):
npm run test:deploy
npm run test:deploy:workflow # Windows: stubbed build/upload integration
```

`-Test` explicitly selects focused validation; it is no longer needed to enable tests. `-TestPattern` is always honored, including without baseline/context markers; it does not advance the general tested baseline. Full suites remain available with `-FullTests` and in CI. Long related-source lists are chunked to fit Windows command limits instead of upgrading to the entire suite. Successful unit checks and backend typechecks are cached independently under ignored `private/validated-checks/`, keyed by exact component fingerprint, build context, command and arguments. A build or upload failure does not erase successful checks. Failures are never cached; changed inputs invalidate the matching results. Explicit test selection can reuse a compatible artifact without recompiling. To deliberately rerun a check, remove its private cache record or invoke its npm command directly. Test context includes Node version, NODE_OPTIONS, TZ and CI as well as the existing dependency/environment digests. Frontend production builds already run `vue-tsc`; do not run a second frontend typecheck. Backend Vite transpiles without checking types, so its mandatory `tsc --noEmit` remains, with incremental state in ignored `private/backend.tsbuildinfo`. TypeScript invalidates that state for source/config/dependency changes; delete it to diagnose a suspected compiler-cache issue. Frontend incremental checking is not enabled: retaining its existing production command avoids changing Vue build behavior without measured evidence.

### Fingerprints, provenance and retries

`deploy/artifacts.py` fingerprints committed Git tree entries (paths, file modes and content IDs), independent of Windows/Linux checkout line endings. Each component includes its entire workspace, shared workspace, root manifests/lockfile/configuration, patches and deployment/packaging inputs. Each component includes its self-hosting container inputs; frontend additionally includes companion-generation scripts. Runtime base images remain managed by the existing runtime-image procedure: refresh that base explicitly after changing its Dockerfile/entrypoint, and never bypass the backend lockfile gate. Documentation outside source/public assets does not invalidate builds. Shared or packaging changes conservatively invalidate both components. Changes to application API contracts still require the developer to check both consumers; the fingerprint is not an API compatibility proof.

Artifacts remain in `private/<component>-<release-commit>`. The manifest records the original **built commit**, intended **release commit**, component fingerprint, validation mode, a digest of local build inputs (Node version, installed lockfile, production env files and VITE/SENTRY overrides), and SHA-256 of every packaged file. Secrets are never written into the manifest. Reuse requires matching committed inputs, matching local build context and intact payload. The Pi independently checks committed-input compatibility, provenance and payload; backend also retains its ARM64 runtime lockfile gate. It does not compare the Pi's runtime environment with Windows build-time settings.

After an SSH/upload failure, rerun the same component command **without explicit revalidation flags**. Successful tests/build/package persist before uploading, so it retries from the verified artifact instead of recompiling. Existing remote artifacts are accepted only when their manifest and payload are identical. Conflicting artifacts fail; never overwrite an active artifact. Incompatible, damaged or legacy artifacts without manifests are not reused. The first build after this upgrade creates a new manifest-backed baseline. Reuse across unrelated commits keeps the original compiled version identifier; the manifest separately identifies the current release source. No binary version strings are rewritten.

Both scripts still require tracked cleanliness and exact `origin/dev` identity. Untracked source/build inputs must also be committed; private evidence and ignored local configuration remain outside Git. Parallel builds serialize Git fetch, use separate component outputs/logs and propagate either failure. Parallel mode is optional, never used on the Pi. Full per-command output is retained under `private/deploy-logs/` next to the transcript. Console output contains start/progress messages, test totals, elapsed times and status; failed commands include a bounded error tail and the full-log path. Pi deployment logs still capture shell tracing and every command through `tee`; a concise stream shows deployment steps/errors and failure tails. Logging/filter failures also fail deployment. Existing backups, locks, rollback images, health checks, host verification and integrity checks remain mandatory. `-TraceCommands` is an opt-in troubleshooting mode with verbose PowerShell tracing.

Automated SSH commands disable stdin and terminal allocation (`-n -T`); SSH and SCP both require an already trusted host key (`StrictHostKeyChecking=yes`) and use batch authentication, a 10-second connection timeout and server keepalives (10 seconds, three unanswered probes). Configure a trusted host key and working SSH key/agent in advance. If upload stalls at the first SSH command and resumes on Enter, verify `ssh.exe -n -T -o BatchMode=yes -o ConnectTimeout=10 raspberrypi5 "echo SSH_OK"` from the same PowerShell session. If the updated script still pauses, check classic Windows Console QuickEdit/selection mode or try Windows Terminal. The keepalives detect an unresponsive SSH peer, not a slow remote command; no overall transfer deadline is imposed.

On green PASS, SSH into the Pi:

```powershell
ssh raspberrypi5
```

```sh
cd ~/personal-finance-dashboard
git pull --ff-only origin dev
# Frontend only:
sh deploy/deploy-frontend.sh
# Backend only:
sh deploy/deploy-backend.sh
```

The deployment scripts lock against overlapping scripted deployments, verify manifest-backed source-compatible artifacts, tag the running image as `:previous`, build with the existing prebuilt helpers, restart only the selected service and wait for health checks. Backend also takes a successful database backup and reloads nginx. If the running component has the same verified artifact identity (inputs, build context and payload) and is healthy, deployment exits without rebuilding an image, taking an unnecessary backup or restarting it. Backend checks the worker health as well. The first manifest-backed deployment labels the image for this comparison. A green result means the selected deployment/health check succeeded, not that every business feature has been tested. A red result means stop and inspect the error. The scripts print commands and responses and write logs under `private/deploy-logs/` on the machine running them. Review logs for sensitive information before sharing.

## Manual mode: frontend

Windows PowerShell, from the root, with the intended commit checked out:

```powershell
npm run test:unit -w packages/frontend -- --run
npm run build -w packages/frontend
```

Stop on a failed command. Require the same clean committed source as the automated scripts. Use a new empty artifact directory to prevent stale assets; the example uses a timestamp.

```powershell
$artifact = "private/manual-frontend-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Force "$artifact/frontend-dist" | Out-Null
Copy-Item packages/frontend/dist/* "$artifact/frontend-dist" -Recurse -Force
Copy-Item packages/frontend/nginx.conf "$artifact/nginx.conf" -Force
$entry = Get-Content self-hosting/frontend/docker-entrypoint.sh -Raw
[IO.File]::WriteAllText((Join-Path $PWD "$artifact/docker-entrypoint.sh"), $entry.Replace("`r`n", "`n"), [Text.UTF8Encoding]::new($false))
$commit = (git rev-parse HEAD).Trim()
[IO.File]::WriteAllText((Join-Path $PWD "$artifact/source-commit.txt"), $commit)
python deploy/artifacts.py seal frontend $artifact --validation full
python deploy/artifacts.py verify frontend $artifact --local
scp -r $artifact raspberrypi5:personal-finance-dashboard/private/
```

Note the artifact folder printed by your terminal (`$artifact`) and commit SHA. On the Pi (replace the example folder with that exact name):

```sh
cd ~/personal-finance-dashboard
git pull --ff-only origin dev
git log -1 --oneline
# Verify this matches the Windows build before continuing.
docker tag personal-finance-dashboard-frontend:local personal-finance-dashboard-frontend:previous
sh deploy/build-prebuilt-frontend.sh private/manual-frontend-YYYYMMDD-HHMMSS
docker compose --env-file .env.pi.local -f docker-compose.pi.yml up -d --no-deps --no-build --wait frontend
sh deploy/status.sh
```

Frontend deploys do not require a database backup because they do not migrate or restart PostgreSQL.

## Manual mode: backend

Windows PowerShell:

```powershell
npm run typecheck -w packages/backend
npm run test:lint-rules -w packages/backend
npm run test:unit -w packages/backend -- --testMatch "**/*.unit.ts" --passWithNoTests=false --runInBand
npm run build -w packages/backend
```

Stop on any failure. For focused tests add `--testPathPattern="pattern"`. The default Jest configuration has previously discovered zero tests on Windows; the override above worked for the MCP investment tests.

```powershell
$artifact = "private/manual-backend-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Force "$artifact/backend-dist" | Out-Null
New-Item -ItemType Directory -Force "$artifact/migrations" | Out-Null
Copy-Item packages/backend/dist/* "$artifact/backend-dist" -Recurse -Force
Copy-Item packages/backend/src/migrations/* "$artifact/migrations" -Recurse -Force
Copy-Item package-lock.json "$artifact/package-lock.json" -Force
$commit = (git rev-parse HEAD).Trim()
[IO.File]::WriteAllText((Join-Path $PWD "$artifact/source-commit.txt"), $commit)
python deploy/artifacts.py seal backend $artifact --validation full
python deploy/artifacts.py verify backend $artifact --local
scp -r $artifact raspberrypi5:personal-finance-dashboard/private/
```

On the Pi:

```sh
cd ~/personal-finance-dashboard
git pull --ff-only origin dev
git log -1 --oneline
# Verify the build commit matches.
docker compose --env-file .env.pi.local -f docker-compose.pi.yml run --rm --no-deps backup once
# Continue only after the backup succeeds.
docker tag personal-finance-dashboard-backend:local personal-finance-dashboard-backend:previous
sh deploy/build-prebuilt-backend.sh private/manual-backend-YYYYMMDD-HHMMSS
docker compose --env-file .env.pi.local -f docker-compose.pi.yml up -d --no-deps --no-build --wait backend
docker exec personal-finance-dashboard-frontend-1 nginx -s reload
sh deploy/status.sh
```

The runtime helper compares the artifact lockfile with the installed ARM64 dependencies. If they differ, do not bypass it: build/load a matching ARM64 dependency image as explained in [Pi deployment](../deploy/README.md#updates-and-rollback). Manual commands do not share the scripted deployment lock; avoid concurrent deployments.

## Verify and troubleshoot

```sh
sh deploy/status.sh
docker compose --env-file .env.pi.local -f docker-compose.pi.yml logs --tail 100 backend
docker exec personal-finance-dashboard-backend-1 printenv MCP_READ_ONLY
```

Expected: all six finance services healthy; MCP_READ_ONLY is false when the owner has enabled writes in Compose. Check the website, relevant page and a bounded read-only API/UI smoke test. For MCP reconnect with the required investment/read/write scopes and verify the actual client tool list; healthy Docker containers do not prove ChatGPT discovery. See [MCP instructions](../deploy/README.md#authenticated-mcp).

If the Pi emits the previously observed cgroup memory-limit warning, note that Docker memory ceilings are not enforced until host configuration is corrected; do not assume that source builds or large analytics queries are safe.

## Backups and rollback

PostgreSQL backups are in `private/backups/` and the scheduled backup service retains 30 days. A backend deployment requires a successful fresh dump. Each selected service preserves one previous image tag. Backups do not include attachments or the separate environment/encryption secrets; maintain protected copies of those too.

If a deploy fails, preserve logs and backup first. For an image-only rollback **only after confirming no incompatible migration was applied**:

```sh
# Select backend or frontend; example backend:
docker tag personal-finance-dashboard-backend:previous personal-finance-dashboard-backend:local
docker compose --env-file .env.pi.local -f docker-compose.pi.yml up -d --no-deps --no-build --wait backend
docker exec personal-finance-dashboard-frontend-1 nginx -s reload
sh deploy/status.sh
```

An image rollback cannot reverse database migrations. Restore a matching backup into a separate database for verification before any production recovery. Never run `docker compose down -v`, delete volumes, or overwrite the live database as a routine deployment or troubleshooting step.

## Proposed agent guidance update (approval pending)

`AGENTS.md` is intentionally unchanged. Suggested edits for owner approval:

- Change its SSH alias from `cardgames-pi` to `raspberrypi5`.
- Replace its old changed-test instructions with the default dependency-aware focused selection above; retain full CI and explicit full-suite commands.
- Note that backend typechecking remains mandatory (Vite does not check types), now incremental; frontend production build already checks Vue types.
- Reuse manifest-verified artifacts/checks for unchanged inputs and retry uploads without rebuilding. Continue authorized work through targeted verification; do not repeat already passing commands without changed inputs or a new concern.

## Windows browser-storage unit-test environment

On the inspected Windows installation, Node 26 exposes a `localStorage` global which returns `undefined` without a storage file. Vitest preserved that Node global instead of jsdom's browser storage. The test-only setup in `packages/frontend/tests/browser-storage-setup.ts` binds local/session storage to the jsdom window. This keeps real browser `Storage` methods and prototype spies; it does not use a persistent local storage file or alter application code. The project's pinned Node version remains unchanged. Focused regression coverage includes both storage identity and existing storage consumers.

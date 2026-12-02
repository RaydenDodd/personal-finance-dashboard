"""Isolated Git fixtures; never connects to Docker, SSH or financial data."""
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("artifacts", Path(__file__).with_name("artifacts.py"))
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)

class ArtifactTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "user.name", "Fixture")
        for name in ["packages/frontend/src/a.ts", "packages/backend/src/a.ts", "packages/shared/src/a.ts", "package-lock.json", "tsconfig.json", "deploy/frontend.prebuilt.Dockerfile", "scripts/adp-companion/package.mjs"]:
            self.write(name, "initial")
        self.commit()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.root), *args], stderr=subprocess.STDOUT).decode().strip()

    def write(self, name, text):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self):
        self.git("add", ".")
        self.git("commit", "-qm", "fixture")
        return self.git("rev-parse", "HEAD")

    def test_component_isolation_and_documentation(self):
        old = {c: a.fingerprint(self.root, c) for c in ["frontend", "backend"]}
        self.write("packages/frontend/src/a.ts", "changed")
        self.commit()
        self.assertNotEqual(old["frontend"], a.fingerprint(self.root, "frontend"))
        self.assertEqual(old["backend"], a.fingerprint(self.root, "backend"))
        now = a.fingerprint(self.root, "frontend")
        self.write("deploy/README.md", "docs only")
        self.commit()
        self.assertEqual(now, a.fingerprint(self.root, "frontend"))

    def test_shared_lock_config_and_packaging_invalidate(self):
        for name in ["packages/shared/src/a.ts", "package-lock.json", "tsconfig.json", "deploy/frontend.prebuilt.Dockerfile"]:
            old = [a.fingerprint(self.root, c) for c in ["frontend", "backend"]]
            self.write(name, "changed " + name)
            self.commit()
            self.assertTrue(all(old[i] != a.fingerprint(self.root, c) for i,c in enumerate(["frontend", "backend"])), name)

    def artifact(self):
        directory = self.root / "private/frontend-fixture"
        for name in ["frontend-dist/index.html", "nginx.conf", "docker-entrypoint.sh"]:
            self.write("private/frontend-fixture/" + name, "compiled")
        self.write("private/frontend-fixture/source-commit.txt", self.git("rev-parse", "HEAD"))
        a.seal(self.root, "frontend", directory)
        return directory

    def test_reuse_after_upload_failure_and_unrelated_commit(self):
        d = self.artifact()
        original = a.verify(self.root, "frontend", d)["builtCommit"]
        self.assertEqual(str(d.resolve()), a.plan(self.root, "frontend")["reuse"])
        self.write("packages/backend/src/a.ts", "backend-only")
        self.git("add", "packages/backend")
        self.git("commit", "-qm", "backend only")
        self.assertEqual(original, a.plan(self.root, "frontend")["builtCommit"])

    def test_current_release_artifact_preferred_over_older_cache(self):
        import shutil
        old = self.artifact()
        target = self.root / ("private/frontend-" + self.git("rev-parse", "HEAD"))
        shutil.copytree(old, target)
        self.assertEqual(str(target.resolve()), a.plan(self.root, "frontend")["reuse"])

    def test_tampered_stale_or_missing_payload_rejected(self):
        d = self.artifact()
        (d / "frontend-dist/index.html").write_text("tampered")
        with self.assertRaisesRegex(ValueError, "integrity"):
            a.verify(self.root, "frontend", d)
        self.assertIsNone(a.plan(self.root, "frontend")["reuse"])
        a.seal(self.root, "frontend", d)
        self.write("packages/frontend/src/a.ts", "new code")
        self.git("add", "packages/frontend")
        self.git("commit", "-qm", "frontend changed")
        with self.assertRaisesRegex(ValueError, "Stale"):
            a.verify(self.root, "frontend", d)

    def test_wrong_component_and_provenance_rejected(self):
        d = self.artifact()
        with self.assertRaisesRegex(ValueError, "component"):
            a.verify(self.root, "backend", d)
        (d / "source-commit.txt").write_text("wrong")
        with self.assertRaises(ValueError):
            a.verify(self.root, "frontend", d)

    def test_deleted_input_and_public_text_invalidate(self):
        before = a.fingerprint(self.root, "frontend")
        self.write("packages/frontend/public/robots.txt", "asset")
        self.commit()
        self.assertNotEqual(before, a.fingerprint(self.root, "frontend"))
        before = a.fingerprint(self.root, "frontend")
        (self.root / "packages/frontend/src/a.ts").unlink()
        self.commit()
        self.assertNotEqual(before, a.fingerprint(self.root, "frontend"))

    def test_build_environment_invalidates_reuse(self):
        from unittest.mock import patch
        d = self.artifact()
        with patch.dict("os.environ", {"VITE_APP_API_HTTP": "https://different.invalid"}):
            a.build_context.cache_clear()
            with self.assertRaisesRegex(ValueError, "environment"):
                a.verify(self.root, "frontend", d, local=True)
            self.assertIsNone(a.plan(self.root, "frontend")["reuse"])
        a.build_context.cache_clear()

    def test_frontend_environment_does_not_invalidate_backend(self):
        from unittest.mock import patch
        a.build_context.cache_clear()
        backend = a.build_context(self.root, "backend")
        frontend = a.build_context(self.root, "frontend")
        with patch.dict("os.environ", {"VITE_APP_API_HTTP": "https://frontend-only.invalid"}):
            a.build_context.cache_clear()
            self.assertEqual(backend, a.build_context(self.root, "backend"))
            self.assertNotEqual(frontend, a.build_context(self.root, "frontend"))
        a.build_context.cache_clear()

    def test_missing_required_and_legacy_artifacts_rejected(self):
        d = self.artifact()
        (d / "nginx.conf").unlink()
        a.seal(self.root, "frontend", d)
        with self.assertRaisesRegex(ValueError, "Required"):
            a.verify(self.root, "frontend", d)
        (d / "artifact-manifest.json").unlink()
        self.assertIsNone(a.plan(self.root, "frontend")["reuse"])

    def test_release_relabel_preserves_artifact_identity(self):
        d = self.artifact()
        old = a.verify(self.root, "frontend", d)
        self.write("docs/readme.md", "new docs")
        self.git("add", "docs")
        self.git("commit", "-qm", "docs")
        (d / "source-commit.txt").write_text(self.git("rev-parse", "HEAD"))
        new = a.seal(self.root, "frontend", d, built_commit=old["builtCommit"])
        self.assertEqual(old["artifactId"], new["artifactId"])
        self.assertNotEqual(old["sourceCommit"], new["sourceCommit"])
        a.verify(self.root, "frontend", d)

    def test_untracked_source_cannot_enter_build(self):
        self.write("packages/frontend/src/untracked.ts", "unsafe")
        with self.assertRaisesRegex(ValueError, "Untracked"):
            a.check_inputs(self.root, "frontend")
        a.check_inputs(self.root, "backend")

    def test_concise_output_preserves_errors_and_progress(self):
        spec = importlib.util.spec_from_file_location("concise", Path(__file__).with_name("concise-output.py"))
        output = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(output)
        for line in ["STEP: Backing up database", "PASS: healthy", "ERROR build failed", "Total deployment elapsed: 5s"]:
            self.assertTrue(output.significant(line), line)
        for line in ["+ docker inspect secret-free-command", "ordinary verbose compiler output", "+ echo 'failed'"]:
            self.assertFalse(output.significant(line), line)

    def test_uncommitted_checkout_line_endings_do_not_affect_git_fingerprint(self):
        fp = a.fingerprint(self.root, "frontend")
        self.write("packages/frontend/src/a.ts", "initial\r\n")
        self.assertEqual(fp, a.fingerprint(self.root, "frontend"))
        # Build wrapper independently requires a clean tracked checkout.

if __name__ == "__main__":
    unittest.main()

"""Content-addressed prebuilt artifacts. No production access; Python standard library only."""
import argparse
import hashlib
import json
import os
import re
from functools import lru_cache
import subprocess
from pathlib import Path

VERSION = 1

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])

def relevant(component, name):
    # Conservative within each workspace, independent across workspaces.
    if name.endswith((".md", ".txt")) and "/src/" not in name and "/public/" not in name:
        return False
    common = ("packages/shared/", "patches/", "deploy/")
    if name.startswith((f"packages/{component}/", *common)):
        return True
    if "/" not in name:
        return not name.endswith((".md", ".txt"))
    return name.startswith(f"self-hosting/{component}/") or (component == "frontend" and name.startswith("scripts/"))

def fingerprint(root, component, ref="HEAD"):
    entries = git(root, "ls-tree", "-r", "-z", ref).split(b"\0")
    selected = []
    for entry in entries:
        if not entry:
            continue
        meta, name = entry.split(b"\t", 1)
        if relevant(component, name.decode()):
            selected.append(entry)
    if not selected:
        raise ValueError("No component inputs found")
    return hashlib.sha256(str(VERSION).encode() + b"\0" + b"\0".join(selected)).hexdigest()

def payload(directory):
    return {p.relative_to(directory).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(directory.rglob("*")) if p.is_file() and p.name != "artifact-manifest.json"}

@lru_cache(maxsize=4)
def build_context(root, component="frontend"):
    # Local build inputs absent from Git. Only their digest is persisted (never secrets).
    values = {k: v for k, v in os.environ.items() if (component == "frontend" and k.startswith(("VITE_", "SENTRY_"))) or k in ("NODE_ENV", "NODE_OPTIONS", "TZ", "CI")}
    env_root = "" if component == "frontend" else "packages/backend/"
    names = [env_root + name for name in [".env", ".env.local", ".env.production", ".env.production.local"]]
    for name in [*names, "node_modules/.package-lock.json"]:
        p = root / name
        values[name] = hashlib.sha256(p.read_bytes()).hexdigest() if p.exists() else None
    values["node"] = subprocess.check_output(["node", "--version"]).decode().strip()
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()

def artifact_id(manifest):
    # Release commit labels do not change the executable payload when reusing an artifact.
    content = {"fingerprint": manifest["fingerprint"], "buildContext": manifest["buildContext"],
               "files": {k: v for k, v in manifest["files"].items() if k != "source-commit.txt"}}
    return hashlib.sha256(json.dumps(content, sort_keys=True).encode()).hexdigest()

def seal(root, component, directory, built_commit=None, validation="focused"):
    commit = git(root, "rev-parse", "HEAD").decode().strip()
    manifest = dict(version=VERSION, component=component, fingerprint=fingerprint(root, component),
                    sourceCommit=commit, builtCommit=built_commit or commit, validation=validation,
                    buildContext=build_context(root, component), files=payload(directory))
    manifest["artifactId"] = artifact_id(manifest)
    (directory / "artifact-manifest.json").write_text(json.dumps(manifest, sort_keys=True), encoding="utf-8")
    return manifest

def verify(root, component, directory, local=False):
    m = json.loads((directory / "artifact-manifest.json").read_text(encoding="utf-8"))
    if not all(re.fullmatch(r"[0-9a-f]{40}", m[key]) for key in ["sourceCommit", "builtCommit"]):
        raise ValueError("Invalid source commit provenance")
    if m.get("validation") not in ["focused", "full"]:
        raise ValueError("Missing validation evidence")
    if m["version"] != VERSION or m["component"] != component:
        raise ValueError("Artifact schema/component mismatch")
    if m["fingerprint"] != fingerprint(root, component):
        raise ValueError("Stale or incompatible artifact inputs")
    if m.get("artifactId") != artifact_id(m):
        raise ValueError("Artifact identity mismatch")
    if m["files"] != payload(directory):
        raise ValueError("Artifact payload integrity failure")
    if local and m.get("buildContext") != build_context(root, component):
        raise ValueError("Local build environment changed")
    # Prove the original build inputs match the current release, not just a copied label.
    if fingerprint(root, component, m["builtCommit"]) != m["fingerprint"]:
        raise ValueError("Build provenance mismatch")
    if (directory / "source-commit.txt").read_text().strip() != m["sourceCommit"]:
        raise ValueError("Release provenance mismatch")
    required = [f"{component}-dist/" + ("app.js" if component == "backend" else "index.html")]
    required += ["backend-dist/investment-worker.js", "package-lock.json"] if component == "backend" else ["nginx.conf", "docker-entrypoint.sh"]
    if not all(name in m["files"] for name in required):
        raise ValueError("Required packaging input missing")
    return m

def check_inputs(root, component):
    untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z").decode().split("\0")
    unsafe = [name for name in untracked if name and relevant(component, name)]
    if unsafe:
        raise ValueError("Untracked build inputs must be committed: " + ", ".join(unsafe))
    return {"inputs": "committed"}

def plan(root, component):
    fp = fingerprint(root, component)
    current = component + "-" + git(root, "rev-parse", "HEAD").decode().strip()
    candidates = (root / "private").glob(f"{component}-*")
    for directory in sorted(candidates, key=lambda p: (p.name == current, p.name), reverse=True):
        if not directory.is_dir():
            continue
        try:
            m = verify(root, component, directory, local=True)
            return dict(fingerprint=fp, buildContext=build_context(root, component), reuse=str(directory.resolve()), builtCommit=m["builtCommit"], validation=m["validation"])
        except (ValueError, KeyError, OSError, subprocess.CalledProcessError):
            continue
    return dict(fingerprint=fp, buildContext=build_context(root, component), reuse=None)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["plan", "verify", "seal", "fingerprint", "check"])
    parser.add_argument("component", choices=["frontend", "backend"])
    parser.add_argument("directory", nargs="?", type=Path)
    parser.add_argument("--local", action="store_true")
    parser.add_argument("--built-commit")
    parser.add_argument("--validation", default="focused")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    if args.action == "check":
        result = check_inputs(root, args.component)
    elif args.action == "plan":
        result = plan(root, args.component)
    elif args.action == "fingerprint":
        result = fingerprint(root, args.component)
    elif args.action == "seal":
        result = seal(root, args.component, args.directory, args.built_commit, args.validation)
    else:
        result = verify(root, args.component, args.directory, local=args.local)
    print(json.dumps(result))

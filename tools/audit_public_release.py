#!/usr/bin/env python3
"""Pre-publication audit of tracked files and repository history.

Only masked finding types and paths are written to reports, never credential values.
This is a heuristic check, not a substitute for GitHub secret scanning or owner review.
"""
import json
import pathlib
import re
import subprocess
import sys

def git(*args):
    run = subprocess.run(["git", *args], check=True, capture_output=True, text=True)
    return run.stdout

def sensitive_path(path):
    base = pathlib.PurePosixPath(path).name.lower()
    if base == ".env.example":
        return False
    return (base == ".env" or base.startswith(".env.") or
            base.endswith((".pem", ".p12", ".pfx", ".key", ".keystore")) or
            base in {"id_rsa", "id_ed25519", "credentials.json", "service-account.json"})

patterns = {
    "private-key-block": re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----"),
    "github-token": re.compile(r"\\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,})\\b"),
    "aws-access-key": re.compile(r"\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b"),
    "anthropic-token": re.compile(r"\\bsk-ant-[A-Za-z0-9_-]{20,}"),
    "openai-token": re.compile(r"\\bsk-(?:proj-|svcacct-)[A-Za-z0-9_-]{28,}"),
    "stripe-live-key": re.compile(r"\\bsk_live_[A-Za-z0-9]{24,}"),
    "google-api-key": re.compile(r"\\bAIza[0-9A-Za-z_-]{35}\\b"),
}
current = git("ls-files").splitlines()
history_paths = sorted({p for p in git("log", "--all", "--name-only", "--format=").splitlines() if p.strip()})
current_sensitive = [p for p in current if sensitive_path(p)]
historical_sensitive = [p for p in history_paths if sensitive_path(p)]
findings = []
path = ""
for line in git("log", "--all", "--root", "--no-ext-diff", "--no-color", "-p", "--format=").splitlines():
    if line.startswith("diff --git a/"):
        path = line.partition(" b/")[2]
        continue
    if not line.startswith("+") or line.startswith("+++"):
        continue
    for kind, regex in patterns.items():
        if regex.search(line[1:]):
            findings.append({"type": kind, "path": path})
findings = list({(f["type"], f["path"]): f for f in findings}.values())
report = {
    "scan_scope": "all local Git refs, added diff lines, tracked filenames",
    "tracked_files": len(current),
    "historical_filenames": len(history_paths),
    "current_sensitive_paths": current_sensitive,
    "historical_sensitive_paths": historical_sensitive,
    "high_confidence_findings": findings,
    "note": "Heuristic scan only. Does not guarantee absence of secrets or sensitive personal data.",
}
pathlib.Path("test-results").mkdir(exist_ok=True)
pathlib.Path("test-results/atlas-public-audit.json").write_text(json.dumps(report, indent=2) + "\\n")
print(json.dumps(report, indent=2))
if current_sensitive or historical_sensitive or findings:
    print("Publication blocked: investigate findings before making repository public.", file=sys.stderr)
    sys.exit(1)
print("Preliminary high-confidence scan passed; manual historical/content review still required.")

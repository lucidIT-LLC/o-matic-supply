#!/usr/bin/env python3
"""Verify that the published roster reproduces every distributed projection."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import tomllib

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "omatic-gold-agents"
ROSTER = set("andy brandy carver data fred jake jay jerry jo monet netbot probot scout smith walter".split())
PROJECTIONS = ("agents", "workstation", "a2a")
MANIFESTS = (".codex-plugin/plugin.json", ".claude-plugin/plugin.json",
             ".cursor-plugin/plugin.json", "plugin.json")


def files(root, directories):
    return {path.relative_to(root): path.read_bytes()
            for directory in directories for path in (root / directory).rglob("*") if path.is_file()}


def verify():
    with tempfile.TemporaryDirectory(prefix="omatic-gold-build-") as temp:
        workspace = Path(temp)
        (workspace / "scripts").mkdir()
        generator = workspace / "scripts/build-gold-agents.py"
        shutil.copy2(ROOT / "scripts/build-gold-agents.py", generator)
        rebuilt = workspace / PACK.name
        shutil.copytree(PACK / "source", rebuilt / "source")
        subprocess.run([sys.executable, str(generator)], check=True)
        expected = files(rebuilt, PROJECTIONS)
        shipped = files(PACK, PROJECTIONS)
        different = sorted(str(path) for path in expected.keys() | shipped.keys()
                           if expected.get(path) != shipped.get(path))
        if different:
            raise ValueError("stale or unexpected projections: " + ", ".join(different))

    manifest = json.loads((PACK / "workstation/manifest.json").read_text())
    entries = {entry["name"]: entry for entry in manifest["agents"]}
    if entries.keys() != ROSTER or len(manifest["agents"]) != len(ROSTER):
        raise ValueError("published roster mismatch")
    for relative in MANIFESTS:
        plugin = json.loads((PACK / relative).read_text())
        if plugin["name"] != PACK.name or plugin["version"] != manifest["version"]:
            raise ValueError("plugin manifest identity mismatch: " + relative)
    attestation = json.loads((PACK / "build-attestations.json").read_text())
    builds = {record["agent_name"]: record for record in attestation["builds"]}
    if (attestation["target_type"] != "l2_agent" or
            attestation["template_id"] != "supply-native-codex" or
            attestation["template_version"] != manifest["version"] or builds.keys() != entries.keys() or
            len({record["id"] for record in attestation["builds"]}) != len(entries) or
            len(attestation["builds"]) != len(entries)):
        raise ValueError("expected one governed build attestation per native profile")
    for name, entry in entries.items():
        profile = (PACK / entry["native_profile"]).read_bytes()
        source = (PACK / "source/gold" / (name + ".json")).read_bytes()
        parsed = tomllib.loads(profile.decode())
        gold = json.loads(source)
        embedded = parsed["developer_instructions"].split("\nFULL PUBLISHED GOLD IDENTITY\n", 1)[1]
        if set(parsed) != {"name", "description", "developer_instructions"} or parsed["name"] != name:
            raise ValueError("invalid native profile fields: " + name)
        if json.loads(embedded) != gold or entry["source_version_id"] != gold["version"]["id"]:
            raise ValueError("embedded source differs from published gold: " + name)
        if (hashlib.sha256(profile).hexdigest() != entry["sha256"] or
                hashlib.sha256(source).hexdigest() != entry["gold"]["source_sha256"] or
                gold["version"]["identity_signature"] != entry["gold"]["identity_signature"]):
            raise ValueError("gold provenance mismatch: " + name)
        build = builds[name]
        if (type(build["id"]) is not int or build["id"] < 1 or
                build["persona_version_id"] != entry["source_version_id"] or
                build["output_checksum"] != entry["sha256"] or build["output_bytes"] != len(profile)):
            raise ValueError("governed build attestation mismatch: " + name)
        route = json.loads((PACK / "a2a/profiles" / (name + ".template.json")).read_text())
        card = json.loads((PACK / "a2a/agent-cards" / (name + ".template.json")).read_text())
        if route["profile_state"] != "opt_in" or route["http_endpoint"] is not None or not card["template_only"]:
            raise ValueError("shipped route must be inactive: " + name)
    print(f"Verified {len(entries)} complete native profiles and their governed build attestations")


if __name__ == "__main__":
    verify()

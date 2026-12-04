#!/usr/bin/env python3
"""Exercise the installer against disposable projects and an assembled pack."""
from pathlib import Path
from unittest.mock import patch
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("gold_install", ROOT / "omatic-gold-agents/install.py")
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)

MCP = '[mcp_servers.o-matic-server]\nurl = "https://factory.example.invalid/mcp"\n'
CONFIG = MCP + '\n[plugins."agency@prior-marketplace"]\nenabled = true\n'
CONFIG += '\n[plugins."wordpress@o-matic-supply"]\nenabled = true\n'


class InstallTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.project = self.root / "project"
        self.project.mkdir()
        self.codex = self.project / ".codex"
        self.agents = self.codex / "agents"
        self.config = self.codex / "config.toml"
        self.backups = tempfile.mkdtemp

        def private_backup(*args, **kwargs):
            return self.backups(*args, dir=self.root, **kwargs)

        mock = patch.object(installer.tempfile, "mkdtemp", side_effect=private_backup)
        mock.start()
        self.addCleanup(mock.stop)

    def test_plan_full_apply_and_idempotence(self):
        self.codex.mkdir()
        self.config.write_text(CONFIG)
        plan = installer.install(self.project)
        self.assertEqual(len(plan["roles"]), 8)
        self.assertFalse(self.agents.exists())
        result = installer.install(self.project, apply=True)
        self.assertEqual(len(list(self.agents.glob("*.toml"))), 8)
        self.assertEqual(len(json.loads((self.agents / "omatic-bindings.json").read_text())["files"]), 8)
        self.assertEqual(self.config.read_bytes(), CONFIG.encode())
        self.assertFalse(result["runtime_verified"])
        self.assertEqual(installer.install(self.project, apply=True)["files_to_change"], [])

    def test_retire_legacy_exact_config_and_backup(self):
        self.codex.mkdir()
        self.config.write_text(CONFIG)
        result = installer.install(self.project, ["data"], apply=True, retire=True)
        actual = self.config.read_bytes()
        expected = CONFIG.replace('prior-marketplace"]\nenabled = true', 'prior-marketplace"]\nenabled = false')
        self.assertEqual(actual, expected.encode())
        self.assertEqual(tomllib.loads(actual.decode())["mcp_servers"], tomllib.loads(MCP)["mcp_servers"])
        receipt = json.loads((Path(result["backup"]) / "rollback.json").read_text())
        backup = next(entry["backup"] for entry in receipt if entry["path"] == str(self.config))
        self.assertEqual(Path(backup).read_bytes(), CONFIG.encode())
        self.assertEqual(installer.install(self.project, ["data"], retire=True)["files_to_change"], [])

    def test_nested_and_inline_are_preserved_or_refused(self):
        nested = CONFIG + '\n[plugins."agency@prior-marketplace".options]\nexample = true\n'
        data, changed = installer.retire_legacy(nested.encode())
        self.assertEqual(changed, ["agency@prior-marketplace"])
        self.assertTrue(tomllib.loads(data.decode())["plugins"]["agency@prior-marketplace"]["options"]["example"])
        inline = MCP + '\n[plugins]\n"agency@prior-marketplace" = {enabled = true}\n'
        with self.assertRaisesRegex(ValueError, "unsupported legacy registration shape"):
            installer.retire_legacy(inline.encode())

    def test_refuse_unmanaged_then_replace_with_backup(self):
        self.agents.mkdir(parents=True)
        target = self.agents / "data.toml"
        target.write_text('name = "data"\n')
        with self.assertRaisesRegex(ValueError, "unmanaged existing profile"):
            installer.install(self.project, ["data"], apply=True)
        result = installer.install(self.project, ["data"], apply=True, replace=True)
        receipt = json.loads((Path(result["backup"]) / "rollback.json").read_text())
        self.assertEqual(Path(receipt[0]["backup"]).read_text(), 'name = "data"\n')
        self.assertIn("developer_instructions", tomllib.loads(target.read_text()))

    def test_roll_back_if_config_write_fails(self):
        self.agents.mkdir(parents=True)
        self.config.write_text(CONFIG)
        existing = self.agents / "data.toml"
        existing.write_text("original bytes")
        atomic = installer.atomic

        def fail_config(path, data, mode=0o600):
            if path == self.config:
                raise OSError("test write failure")
            atomic(path, data, mode)

        with patch.object(installer, "atomic", side_effect=fail_config):
            with self.assertRaisesRegex(OSError, "test write failure"):
                installer.install(self.project, ["brandy", "data"], apply=True, replace=True, retire=True)
        self.assertEqual(existing.read_text(), "original bytes")
        self.assertFalse((self.agents / "brandy.toml").exists())
        self.assertFalse((self.agents / "omatic-bindings.json").exists())
        self.assertEqual(self.config.read_bytes(), CONFIG.encode())

    def test_refuse_unknown_role_and_symlink(self):
        for role in ("andy", "jay", "jerry", "jo", "netbot", "smith", "tim", "walter"):
            with self.subTest(role=role), self.assertRaisesRegex(ValueError, "unknown roles"):
                installer.install(self.project, [role], apply=True)
        self.codex.symlink_to(self.root / "missing", target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "symlinked"):
            installer.install(self.project, apply=True)

    def test_concurrent_apply_is_refused(self):
        lock = self.project / ".omatic-agent-install.lock"
        lock.mkdir()
        self.assertEqual(len(installer.install(self.project)["roles"]), 8)
        with self.assertRaisesRegex(ValueError, "another installation is active"):
            installer.install(self.project, apply=True)
        self.assertTrue(lock.is_dir())
        self.assertFalse(self.agents.exists())

    def test_checksum_tampering(self):
        pack = self.root / "copy"
        shutil.copytree(installer.PACK, pack)
        target = pack / "workstation/codex/agents/data.toml"
        target.write_bytes(target.read_bytes() + b"\n")
        with patch.object(installer, "PACK", pack):
            with self.assertRaisesRegex(ValueError, "profile checksum mismatch"):
                installer.install(self.project, ["data"], apply=True)
        self.assertFalse(self.agents.exists())

    def test_assembled_marketplace_installer(self):
        market = self.root / "market"
        subprocess.run([sys.executable, ROOT / "scripts/assemble-marketplace.py", market], check=True)
        for catalog in (".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json",
                        ".cursor-plugin/marketplace.json"):
            names = [entry["name"] for entry in json.loads((market / catalog).read_text())["plugins"]]
            self.assertEqual(names.count("omatic-gold-agents"), 1)
            self.assertTrue(set(names).isdisjoint({"agency", "firm", "studio", "omatic-core-crew"}))
        result = subprocess.run([sys.executable, market / "scripts/install-workstation-agents.py",
                                 "--project", self.project, "--role", "scout"], check=True,
                                capture_output=True, text=True)
        self.assertEqual(json.loads(result.stdout)["roles"], ["scout"])


if __name__ == "__main__":
    unittest.main()

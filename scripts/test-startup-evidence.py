#!/usr/bin/env python3
"""Isolated public Supply startup contract tests; no network or live Server."""
from datetime import datetime, timedelta, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HOOKS = Path(__file__).resolve().parents[1] / "omatic-governance" / "hooks"
spec = importlib.util.spec_from_file_location("checkpoint", HOOKS / "checkpoint.py")
checkpoint = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checkpoint)
PROOF = "v1.1234567890." + "0" * 32 + "." + "a" * 64


def packet(**fields):
    return {"state": "READY", "connection": "example-factory", "startup_proof": PROOF,
            "startup_proof_scope": "ready", "capabilities": {"session_checkpoint": True},
            "code_integrity": {"state": "UNVERIFIED", "manifest_integrity": "match",
                               "github_verification": {"state": "SKIPPED", "reason_code": "no_token"}},
            "session_tool_surface": {"state": "CURRENT", "transport": "stateless",
                                     "tool_list_evidence": "authenticated_client",
                                     "this_principal_listed_by_this_process": True},
            **fields}


def call(output, **inputs):
    return {"session_id": "fixture", "hook_event_name": "PostToolUse",
            "tool_name": "mcp__o_MATIC_Server__startup",
            "tool_input": {"connection": "example-factory", "conversation_key": "fixture-conversation", **inputs},
            "tool_response": {"structuredContent": output}}


class EvidenceTests(unittest.TestCase):
    def test_local_only_and_legacy_current_are_not_confirmation(self):
        self.assertEqual(checkpoint.startup_observations(packet()), ("match", "SKIPPED", "CURRENT"))
        self.assertEqual(checkpoint.startup_observations(packet(code_integrity={"state": "CURRENT"})),
                         ("unmeasured", "NOT_RUN", "CURRENT"))

    def test_confirmation_requires_full_fresh_explicit_evidence(self):
        now = datetime.now(timezone.utc)
        github = {"state": "CONFIRMED", "reason_code": "github_commit_verified",
                  "checked_at": (now - timedelta(seconds=10)).isoformat(),
                  "expires_at": (now + timedelta(seconds=10)).isoformat()}
        code = {"state": "CURRENT", "manifest_integrity": "match", "running_commit": "a" * 40,
                "github_verification": github}
        self.assertEqual(checkpoint.startup_observations(packet(code_integrity=code), now)[1], "CONFIRMED")
        self.assertEqual(checkpoint.startup_observations(packet(code_integrity=code), now + timedelta(seconds=11))[1],
                         "UNVERIFIED")
        self.assertEqual(checkpoint.startup_observations(packet(code_integrity={**code, "running_commit": "a"}), now)[1],
                         "UNVERIFIED")
        self.assertEqual(checkpoint.startup_observations(packet(code_integrity={**code, "github_verification":
                         {**github, "expires_at": None}}), now)[1], "UNVERIFIED")

    def test_discovery_is_separate_and_uses_declared_evidence(self):
        for surface, expected in [
            ({"state": "CURRENT", "this_session_listed_by_this_process": True}, "CURRENT"),
            ({"state": "CURRENT", "tool_list_evidence": "mcp_session",
              "this_session_listed_by_this_process": True}, "CURRENT"),
            ({"state": "CURRENT", "tool_list_evidence": "authenticated_client", "transport": "stateless",
              "this_principal_listed_by_this_process": True}, "CURRENT"),
            ({"state": "CURRENT", "tool_list_evidence": "authenticated_client",
              "this_session_listed_by_this_process": True}, "UNVERIFIED"),
            ({"state": "CURRENT", "tool_list_evidence": "unknown",
              "this_session_listed_by_this_process": True}, "UNVERIFIED"),
            ({"state": "CURRENT"}, "UNVERIFIED"), (None, "UNVERIFIED")]:
            with self.subTest(surface=surface):
                self.assertEqual(checkpoint.startup_observations(packet(session_tool_surface=surface))[2], expected)


class HookTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.path = Path(self.root.name)
        self.state = self.path / "checkpoints" / (hashlib.sha256(b"fixture").hexdigest() + ".json")

    def run_startup(self, output, **inputs):
        result = checkpoint.run(call(output, **inputs), self.path)
        self.assertNotIn(PROOF, json.dumps(result))
        return result

    def stop(self, turn="turn-1"):
        return checkpoint.run({"session_id": "fixture", "hook_event_name": "Stop", "turn_id": turn}, self.path)

    def test_ready_local_only_prompts_recall_and_checkpoint_without_proof_persistence(self):
        result = self.run_startup(packet())
        context = result["hookSpecificOutput"]["additionalContext"]
        self.assertIn("canonical commit: SKIPPED", context)
        self.assertIn("tool discovery: CURRENT", context)
        self.assertTrue(self.state.is_file())
        self.assertNotIn(PROOF, self.state.read_text())
        self.assertEqual(set(json.loads(self.state.read_text())), {"connection", "key"})
        self.assertEqual(self.stop()["decision"], "block")
        self.assertEqual(self.stop(), {})

    def test_degraded_and_read_scope_allow_recall_but_no_checkpoint(self):
        for state in ("READY", "DEGRADED"):
            self.run_startup(packet())
            result = self.run_startup(packet(state=state, startup_proof_scope="read"))
            self.assertIn("read-only", result["hookSpecificOutput"]["additionalContext"])
            self.assertFalse(self.state.exists())
            self.assertEqual(self.stop(), {})

    def test_legacy_ready_and_degraded_compatible_without_scope(self):
        old = packet()
        del old["startup_proof_scope"]
        self.assertIn("additionalContext", self.run_startup(old)["hookSpecificOutput"])
        self.assertTrue(self.state.is_file())
        self.assertIn("read-only", self.run_startup({**old, "state": "DEGRADED"})["hookSpecificOutput"]["additionalContext"])
        self.assertFalse(self.state.exists())

    def test_failed_or_mismatched_startup_clears_stale_checkpoint(self):
        for output in (packet(state="BLOCKED"), packet(connection="another-factory"),
                       packet(startup_proof=None), packet(startup_proof_scope="unknown"),
                       packet(state="DEGRADED", startup_proof_scope="ready")):
            self.run_startup(packet())
            self.assertEqual(self.run_startup(output), {})
            self.assertFalse(self.state.exists())

    def test_preflight_preserves_stateless_read_and_denies_unbound_or_mutating_requests(self):
        def invoke(**fields):
            args = {"connection": "example-factory", "conversation_key": "fixture-conversation",
                    "startup_proof": PROOF, "sql": "SELECT 1", **fields}
            return subprocess.run([sys.executable, "-B", str(HOOKS / "preflight.py")],
                                  input=json.dumps({"tool_name": "mcp__o_MATIC_Server__factory_query",
                                                    "tool_input": args}), text=True, capture_output=True)
        self.assertEqual(invoke().returncode, 0)
        for args in ({"startup_proof": ""}, {"conversation_key": ""}, {"sql": "DELETE FROM example"}):
            result = invoke(**args)
            self.assertEqual(result.returncode, 2)
            self.assertNotIn(PROOF, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)

#!/usr/bin/env python3
"""Smoke the installed, relocated website package, not its source checkout."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ASSEMBLER_PATH = Path(__file__).with_name("assemble-marketplace.py")
spec = importlib.util.spec_from_file_location("assemble_marketplace", ASSEMBLER_PATH)
assembler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assembler)
IDENTITY = "o-matic-site-factory"
REQUESTS = "".join(
    json.dumps(request) + "\n"
    for request in (
        {"jsonrpc": "2.0", "id": 1, "method": "initialize",
         "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                    "clientInfo": {"name": "bundle-smoke", "version": "1.0.0"}}},
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    )
)


def read(path):
    return json.loads(path.read_text())


def run(shape, root_var, plugin, project, home, node, version, no_runtime=False):
    assert list(shape) == [IDENTITY], f"{root_var} must declare exactly one canonical server"
    server = shape[IDENTITY]
    if root_var == "CODEX_HOME":
        expected = f"plugins/cache/o-matic-supply/wordpress/{version}/bin/omatic-wp-launch.sh"
        installed = home / expected.removesuffix("/bin/omatic-wp-launch.sh")
        if not installed.exists():
            installed.parent.mkdir(parents=True)
            shutil.copytree(plugin, installed)
        cwd = home  # matched native Codex app-server subprocess cwd
    else:
        expected = f"${{{root_var}}}/bin/omatic-wp-launch.sh"
        cwd = project
    assert server["args"] == [expected, "dist/factory.mjs", "factory"]
    assert server["command"] == "/bin/sh"
    roots = {root_var: str(plugin), "CLAUDE_PROJECT_DIR": str(project)}

    def expand(value):
        # Simulate native-root substitution. Deliberately leave other variables
        # unexpanded, as a GUI host may when nothing is configured.
        if isinstance(value, str):
            for key, path in roots.items():
                value = value.replace("${" + key + "}", path)
        return value

    env = {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": str(home),
           "OMATIC_NODE": node, "TMPDIR": str(project)}
    if no_runtime:
        env["OMATIC_FORCE_NO_RUNTIME"] = "1"
    env.update({key: expand(value) for key, value in server["env"].items()})
    command = [expand(server["command"]), *map(expand, server["args"])]
    return subprocess.run(command, cwd=cwd, env=env, input=REQUESTS,
                          text=True, capture_output=True, timeout=15)


def main():
    source = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
    node = shutil.which("node")
    assert node, "Node.js 18+ is needed to exercise the installed runtime"
    with tempfile.TemporaryDirectory(prefix="website-plugin-test-") as tmp:
        base = Path(tmp)
        assembled = base / "ready marketplace"
        if source is None:
            assembler.assemble(assembled)
        else:
            shutil.copytree(source, assembled, symlinks=True)
        plugin = (assembled / "wordpress").resolve()
        assembler.require_website_payload(plugin)
        assert not (plugin / "node_modules").exists()
        for catalog in assembler.CATALOGS:
            entries = read(assembled / catalog)["plugins"]
            matches = [entry for entry in entries if entry["name"] == "wordpress"]
            assert len(matches) == 1
            location = matches[0]["source"]
            if isinstance(location, dict):
                assert location["source"] == "local"
                location = location["path"]
            assert (assembled / location).resolve() == plugin
        codex = read(plugin / ".codex-plugin/plugin.json")
        cursor = read(plugin / ".cursor-plugin/plugin.json")
        claude = read(plugin / ".claude-plugin/plugin.json")
        assert all(document["name"] == "wordpress" for document in (codex, cursor, claude))
        entries = {
            "CODEX_HOME": read(plugin / codex["mcpServers"]),
            "CURSOR_PLUGIN_ROOT": read(plugin / cursor["mcpServers"])["mcpServers"],
            "CLAUDE_PLUGIN_ROOT": claude["mcpServers"],
        }
        for index, (root_var, shape) in enumerate(entries.items()):
            project = base / f"empty project {index}"
            home = base / f"empty home {index}"
            project.mkdir()
            home.mkdir()
            completed = run(shape, root_var, plugin, project, home, node, codex["version"])
            # Never print raw child environment, MCP payloads, or stderr.
            assert completed.returncode == 0, f"{root_var} packaged startup failed"
            replies = {reply.get("id"): reply for reply in map(json.loads, completed.stdout.splitlines())}
            assert replies[1]["result"]["protocolVersion"] == "2025-06-18"
            tools = {item["name"] for item in replies[2]["result"]["tools"]}
            assert 1 <= len(tools) <= 8 and "site_factory_status" in tools, f"{root_var} setup not exposed"
            assert all(tool.startswith("site_factory_") for tool in tools), f"{root_var} exposed site tools"
            print(f"PASS {root_var}: one complete stdio server, {len(tools)} shared setup tools, no site tools")
        fallback = run(entries["CLAUDE_PLUGIN_ROOT"], "CLAUDE_PLUGIN_ROOT", plugin, project, home, node,
                       codex["version"], no_runtime=True)
        assert fallback.returncode == 0
        fallback_replies = {reply.get("id"): reply for reply in map(json.loads, fallback.stdout.splitlines())}
        assert [t["name"] for t in fallback_replies[2]["result"]["tools"]] == ["omatic_wp_runtime_status"]
        print("PASS complete package without Node: advisory only")

        (plugin / "dist/factory.mjs").unlink()
        try:
            assembler.require_website_payload(plugin)
        except SystemExit as error:
            assert "dist/factory.mjs" in str(error)
        else:
            raise AssertionError("marketplace packaging accepted a missing runtime")
        missing = run(entries["CLAUDE_PLUGIN_ROOT"], "CLAUDE_PLUGIN_ROOT", plugin, project, home, node,
                      codex["version"], no_runtime=True)
        assert missing.returncode == 78 and not missing.stdout, "incomplete package registered tools"
        assert "bundle is missing" in missing.stderr and "wordpress@o-matic-supply" in missing.stderr
        print("PASS incomplete package: assembly refusal and no tools even without Node")


if __name__ == "__main__":
    main()

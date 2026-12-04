#!/usr/bin/env python3
"""Install complete native Codex profiles while preserving the existing MCP connection."""
import argparse
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import tomllib

PACK = Path(__file__).resolve().parent
LEGACY = {"agency", "firm", "studio", "omatic-core-crew", "omatic-server-connection", "o-matic-server-connector"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def atomic(path, data, mode=0o600):
    fd, tmp = tempfile.mkstemp(prefix=".omatic-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def retire_legacy(data):
    """Change only known legacy plugin sections, never an MCP registration."""
    before = tomllib.loads(data.decode())
    text = data.decode()
    sections = re.split(r"(?m)(?=^\[)", text)
    changed = []
    for i, section in enumerate(sections):
        first = section.splitlines()[0] if section else ""
        if not re.fullmatch(r"\[plugins\.(?:\"(?:[^\"\\]|\\.)+\"|'[^']+'|[A-Za-z0-9_-]+)\]\s*(?:#.*)?", first):
            continue
        parsed = tomllib.loads(section)
        keys = list(parsed.get("plugins", {}))
        if len(keys) != 1:
            continue
        key = keys[0]
        name, _, marketplace = key.partition("@")
        if name not in LEGACY and marketplace not in {"o-matic-server-connector", "omatic-server-connection"}:
            continue
        if parsed["plugins"][key].get("enabled") is False:
            continue
        newline = "\r\n" if "\r\n" in section else "\n"
        if re.search(r"(?m)^enabled\s*=", section):
            section = re.sub(r"(?m)^enabled\s*=.*$", "enabled = false", section)
        else:
            pos = section.find("\n")
            if pos < 0:
                section += newline + "enabled = false" + newline
            else:
                section = section[:pos + 1] + "enabled = false" + newline + section[pos + 1:]
        sections[i] = section
        changed.append(key)
    result = "".join(sections).encode()
    after = tomllib.loads(result.decode())
    expected = deepcopy(before)
    for key in changed:
        expected["plugins"][key]["enabled"] = False
    if after != expected:
        raise ValueError("migration would change settings outside legacy plugin activation")
    for key, value in before.get("plugins", {}).items():
        name, _, marketplace = key.partition("@")
        if name in LEGACY or marketplace in {"o-matic-server-connector", "omatic-server-connection"}:
            if after.get("plugins", {}).get(key, {}).get("enabled") is not False:
                raise ValueError("unsupported legacy registration shape: " + key)
    return result, changed


def install(project, roles=None, apply=False, replace=False, retire=False, host_config=None,
            mcp_alias="o-matic-server", factory_connection=None):
    project = project.expanduser().resolve(strict=True)
    if not project.is_dir():
        raise ValueError("project must be an existing directory")
    if not apply:
        return install_plan(project, roles, apply, replace, retire, host_config, mcp_alias, factory_connection)
    lock = project / ".omatic-agent-install.lock"
    try:
        lock.mkdir(mode=0o700)
    except FileExistsError as exc:
        raise ValueError("another installation is active for " + str(project)) from exc
    try:
        return install_plan(project, roles, apply, replace, retire, host_config, mcp_alias, factory_connection)
    finally:
        lock.rmdir()


def install_plan(project, roles, apply, replace, retire, host_config, mcp_alias, factory_connection):
    manifest = json.loads((PACK / "workstation/manifest.json").read_text())
    available = {a["name"]: a for a in manifest["agents"]}
    selected = sorted(set(roles or available))
    if set(selected) - set(available):
        raise ValueError("unknown roles: " + ", ".join(sorted(set(selected) - set(available))))
    codex, destination = project / ".codex", project / ".codex/agents"
    if codex.is_symlink() or destination.is_symlink():
        raise ValueError("refusing a symlinked agent/config directory")
    binding_path = destination / "omatic-bindings.json"
    if binding_path.is_symlink():
        raise ValueError("refusing symlinked runtime bindings")
    previous = json.loads(binding_path.read_text()) if binding_path.exists() else {}
    managed = previous.get("files", {})
    writes = {}
    for name in selected:
        item = available[name]
        source = PACK / item["native_profile"]
        data = source.read_bytes()
        if digest(data) != item["sha256"]:
            raise ValueError("profile checksum mismatch: " + name)
        parsed = tomllib.loads(data.decode())
        if parsed.get("name") != name or not parsed.get("developer_instructions"):
            raise ValueError("invalid native profile: " + name)
        target = destination / (name + ".toml")
        if target.is_symlink():
            raise ValueError("refusing a symlinked profile: " + name)
        existing = target.read_bytes() if target.exists() else None
        if existing is not None and existing != data and digest(existing) != managed.get(target.name) and not replace:
            raise ValueError("unmanaged existing profile: " + name + "; inspect it, then use --replace-existing")
        if existing != data:
            writes[target] = data
    config = host_config.expanduser().absolute() if host_config else codex / "config.toml"
    retired = []
    if retire and config.is_symlink():
        raise ValueError("refusing a symlinked host config")
    if retire and config.exists():
        data = config.read_bytes()
        replacement, retired = retire_legacy(data)
        if replacement != data:
            writes[config] = replacement
    files = dict(managed)
    files.update({name + ".toml": available[name]["sha256"] for name in selected})
    bindings = {"schema": 1, "package": "omatic-gold-agents", "package_version": manifest["version"],
        "runtime_host": "codex-workspace", "mcp_alias": mcp_alias,
        "factory_connection": factory_connection, "factory_grants": "resolve from live startup, never from this file",
        "permissions": "inherit parent", "provider": "inherit parent", "model": "inherit parent",
        "delivery": "host_native", "enrollment_state": "requires_live_server_verification", "files": files}
    data = (json.dumps(bindings, indent=2, sort_keys=True) + "\n").encode()
    if not binding_path.exists() or binding_path.read_bytes() != data:
        writes[binding_path] = data
    plan = {"mode": "apply" if apply else "plan", "roles": selected,
            "files_to_change": [str(p) for p in writes], "legacy_plugins_to_disable": retired,
            "mcp_connection": "preserved", "runtime_verified": False}
    if not apply or not writes:
        return plan
    destination.mkdir(parents=True, exist_ok=True)
    backup = Path(tempfile.mkdtemp(prefix="omatic-agent-install-backup-"))
    saved = {}
    rollback = []
    for index, (path, data) in enumerate(writes.items()):
        old = path.read_bytes() if path.exists() else None
        mode = path.stat().st_mode & 0o777 if old is not None else 0o600
        saved[path] = (old, mode)
        copy = backup / str(index) if old is not None else None
        if copy:
            atomic(copy, old)
        rollback.append({"path": str(path), "backup": str(copy) if copy else None,
                         "original_mode": oct(mode) if copy else None, "installed_sha256": digest(data)})
    atomic(backup / "rollback.json", (json.dumps(rollback, indent=2) + "\n").encode())
    completed = []
    try:
        for path, data in writes.items():
            old, mode = saved[path]
            if (path.read_bytes() if path.exists() else None) != old or path.is_symlink():
                raise ValueError("destination changed while preparing installation: " + str(path))
            atomic(path, data, mode)
            completed.append(path)
            if path.read_bytes() != data:
                raise ValueError("installed bytes failed readback")
    except BaseException:
        for path in reversed(completed):
            old, mode = saved[path]
            if old is None:
                path.unlink(missing_ok=True)
            else:
                atomic(path, old, mode)
        raise
    plan["backup"] = str(backup)
    return plan


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--project", type=Path, required=True)
    p.add_argument("--role", action="append", help="repeat to select roles; defaults to the Supply roster")
    p.add_argument("--apply", action="store_true", help="default prints a plan")
    p.add_argument("--replace-existing", action="store_true", help="back up and replace inspected, unmanaged profiles")
    p.add_argument("--retire-legacy", action="store_true", help="disable legacy persona plugin sections in the selected config")
    p.add_argument("--host-config", type=Path, help="explicit config to migrate; default project .codex/config.toml")
    p.add_argument("--mcp-alias", default="o-matic-server", help="name of the existing parent MCP connection; no new connection is created")
    p.add_argument("--connection", help="optional exact factory grant; does not create or widen a grant")
    a = p.parse_args()
    try:
        print(json.dumps(install(a.project, a.role, a.apply, a.replace_existing, a.retire_legacy,
                                 a.host_config, a.mcp_alias, a.connection), indent=2))
    except (ValueError, OSError) as exc:
        p.exit(1, str(exc) + "\n")


if __name__ == "__main__":
    main()

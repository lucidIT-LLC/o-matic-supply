#!/usr/bin/env python3
"""Build a self-contained local copy of the public Supply marketplace."""
import argparse
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parent.parent
CATALOGS = (
    ".agents/plugins/marketplace.json",
    ".claude-plugin/marketplace.json",
    ".cursor-plugin/marketplace.json",
)


def read_json(root, catalog):
    return json.loads((root / catalog).read_text())


def require_website_payload(plugin):
    """Refuse to publish a marketplace copy with a registration but no runtime."""
    required = (
        ".codex-plugin/plugin.json", ".claude-plugin/plugin.json", ".cursor-plugin/plugin.json",
        ".mcp.json", "mcp.json", "bin/omatic-wp-launch.sh", "bin/omatic-wp-degraded-server.sh",
        "dist/factory.mjs",
    )
    for entry in required:
        path = plugin / entry
        if path.is_symlink() or not path.is_file() or path.stat().st_size == 0:
            raise SystemExit(f"Incomplete WordPress & Elementor package: missing or empty {entry}")


def assemble(destination):
    if destination.exists():
        raise SystemExit(f"Choose a new destination. This path already exists: {destination}")
    if not destination.parent.is_dir():
        raise SystemExit(f"Destination parent does not exist: {destination.parent}")

    with tempfile.TemporaryDirectory(prefix=".supply-", dir=destination.parent) as temp:
        stage = Path(temp)
        output = stage / "marketplace"
        output.mkdir()
        catalog_by_path = {path: read_json(ROOT, path) for path in CATALOGS}
        public_plugins = {entry["name"] for catalog in catalog_by_path.values() for entry in catalog["plugins"]}
        # Include Core Crew for explicit local use without registering it in a catalog.
        for name in sorted(public_plugins | {"omatic-core-crew"}):
            shutil.copytree(ROOT / name, output / name, symlinks=True,
                            ignore=shutil.ignore_patterns("__pycache__", "node_modules", ".DS_Store"))
        if "wordpress" in public_plugins:
            require_website_payload(output / "wordpress")
        shutil.copy2(ROOT / "MIGRATION.md", output)
        scripts = output / "scripts"
        scripts.mkdir()
        shutil.copy2(ROOT / "scripts/install-workstation-agents.py", scripts)

        for path, catalog in catalog_by_path.items():
            target = output / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")
        output.rename(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="a new local marketplace directory")
    args = parser.parse_args()
    assemble(args.destination.expanduser().resolve())
    print(f"Supply marketplace assembled at {args.destination.expanduser().resolve()}")


if __name__ == "__main__":
    main()

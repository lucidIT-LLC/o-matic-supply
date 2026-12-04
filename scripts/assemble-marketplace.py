#!/usr/bin/env python3
"""Build a local Supply catalog with the signed-in operator's selected private packs."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent.parent
CATALOGS = (
    ".agents/plugins/marketplace.json",
    ".claude-plugin/marketplace.json",
    ".cursor-plugin/marketplace.json",
)
PRIVATE_PACKS = ("agency", "firm", "studio")


def read_json(root, catalog):
    return json.loads((root / catalog).read_text())


def assemble(destination, packs):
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
        if "agency" in packs:
            for catalog in catalog_by_path.values():
                catalog["plugins"] = [entry for entry in catalog["plugins"] if entry["name"] != "omatic-core-crew"]
            public_plugins.discard("omatic-core-crew")
        for name in sorted(public_plugins):
            shutil.copytree(ROOT / name, output / name, symlinks=True)

        for name in packs:
            source = stage / name
            subprocess.run(["git", "clone", "--quiet", "--depth", "1",
                            f"https://github.com/lucidIT-LLC/o-matic-{name}.git", str(source)], check=True)
            for path, catalog in catalog_by_path.items():
                matches = [entry for entry in read_json(source, path)["plugins"] if entry["name"] == name]
                if len(matches) != 1:
                    raise SystemExit(f"{name} does not expose exactly one matching plugin in {path}")
                catalog["plugins"].extend(matches)
            shutil.copytree(source / name, output / name, symlinks=True)
            sha = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
            print(f"{name} {sha}")

        for path, catalog in catalog_by_path.items():
            target = output / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")
        output.rename(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="a new local marketplace directory")
    parser.add_argument("--include", choices=PRIVATE_PACKS, action="append", default=[],
                        help="fetch an authorized private pack; repeat for more packs")
    args = parser.parse_args()
    assemble(args.destination.expanduser().resolve(), tuple(dict.fromkeys(args.include)))
    print(f"Supply marketplace assembled at {args.destination.expanduser().resolve()}")


if __name__ == "__main__":
    main()

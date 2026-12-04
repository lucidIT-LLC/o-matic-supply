#!/usr/bin/env python3
"""Run the self-contained installer shipped inside the gold agent pack."""
from pathlib import Path
import runpy
if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).resolve().parent.parent / "omatic-gold-agents/install.py"), run_name="__main__")

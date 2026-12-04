# Move to Supply 1.7

Supply 1.7 places eight published gold agents in one public pack. Install the native Codex profiles from Gold, then retire legacy persona registrations where the same roles would appear twice. Keep your existing Server MCP registration for cloud or on-premises use.

## Preview and apply

1. Run the installer against an existing project. Review the selected roles and intended writes.

   ```sh
   python3 scripts/install-workstation-agents.py --project /path/to/project --retire-legacy
   ```

2. Add `--apply` once the plan matches the project. Use `--host-config /path/to/config.toml` when the legacy plugin entries live in a separate Codex config. Use `--replace-existing` only after inspecting an unmanaged profile you intend to replace. A modified managed profile also requires this option.
3. Save the private backup directory reported by the installer in a protected location. The installer saves replaced files and lists their backup paths in `rollback.json`. To restore an entry manually, first compare its current bytes to `installed_sha256`, then restore the saved file or remove the installer-created entry if its backup is null. This avoids overwriting edits made since installation.
4. Open a fresh Codex session and confirm it discovers the selected native agents and the existing Server MCP tools. Run governed startup on the intended factory. Enroll only approved roles, then verify an actual same-kernel return using the [A2A guide](o-matic-server/A2A.md).

Retirement sets supported legacy Agency, Firm, Studio, Core Crew, and legacy Server connector plugin entries to disabled in the selected Codex config. It preserves MCP registrations, authentication, grants, existing conversations, and old pack files. For a legacy connector plugin that supplies the only Server registration, verify a working parent MCP registration before disabling that plugin. Other hosts manage plugin retirement in their own settings.

The public marketplace assembler now reads this checkout only. Remove legacy `--include` flags from assembly commands. The catalog already includes the complete Gold pack.

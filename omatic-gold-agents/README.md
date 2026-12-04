# o-MATIC Gold Agents

Supply packages the full published roster for native Codex workstations. The same pack distributes the gold records and portable Markdown definitions for review and for hosts whose agent format supports them.

| Role | Lane |
|---|---|
| Andy | Apple platforms and support |
| Brandy | Brand, market, and channel strategy |
| Carver | Software implementation and delivery |
| Data | Data analysis, PostgreSQL, and retrieval |
| Fred | Workspace, records, and file custody |
| Jake | AI coaching and workflow learning |
| Jay | Personal assistance and operational coordination |
| Jerry | Household and business finance |
| Jo | Editorial feedback and writing mentorship |
| Monet | Visual design, typography, and art direction |
| Netbot | Network and estate posture |
| Probot | Factory startup and orchestration |
| Scout | Research and source verification |
| Smith | Critical review and risk assessment |
| Walter | News and briefings |

## Install

Install into an existing project with Python 3.11 or later.

```sh
python3 omatic-gold-agents/install.py --project /path/to/project
python3 omatic-gold-agents/install.py --project /path/to/project --apply
```

Use `--role` repeatedly to choose a subset. The installer writes native TOML profiles to the project's `.codex/agents/` directory and records checksums and connection hints in `omatic-bindings.json`. The parent Codex session supplies the model, provider, permissions, and MCP access. The bindings file records the expected connection alias and optional factory name for reference. The Server startup response determines live access.

See the [migration guide](../MIGRATION.md) for legacy pack retirement and backup details. Install the [Server connector](../o-matic-server/SETUP.md) only if the host still needs a working registration.

## Source and verification

- `source/gold/` contains the published gold exports, including their source version IDs and identity signatures.
- `workstation/codex/agents/` contains the full native profiles. Each profile embeds its role identity.
- `agents/` contains complete Markdown projections. Check your host's format and loading behavior before using them there.
- `workstation/manifest.json` binds each native profile checksum to its gold source checksum and version.
- `build-attestations.json` records the Server build IDs, source version IDs, and exact native profile checksums.
- `a2a/profiles/` and `a2a/agent-cards/` contain enrollment and HTTP Agent Card templates. An HTTP card needs a separately installed, authorized worker runtime.

Factory activation requires the target's live agreement, role and grants, and a verified return on the original assignment. Walter's published gold is included. His current role one-sheet is unavailable, so enrollment remains opt-in and unverified. See [A2A setup and verification](../o-matic-server/A2A.md).

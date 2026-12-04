<p align="center">
  <img src=".github/brand/omatic-wordmark.png" width="240" alt="o-MATIC" />
</p>

<p align="center">
  Built by <a href="https://o-matic.ai">o-MATIC</a>, the AI research division of <a href="https://lucidit.io">LucidIT, LLC</a>.
</p>

# o-MATIC Supply

Supply 1.7 brings eight published gold agent identities and the o-MATIC connectors into one public marketplace. The agent pack includes the full character, lane, and voice contracts and native Codex profiles. Each deployment uses the host's existing permissions and the factory's live Server grants.

| Package | What it contains |
|---|---|
| [o-MATIC Gold Agents](omatic-gold-agents/README.md) | Brandy, Carver, Data, Fred, Jake, Monet, Probot, and Scout. |
| [o-MATIC Server](o-matic-server/SETUP.md) | Remote MCP for governed startup, retrieval, and delegation. Supports cloud and reachable on-premises deployments. |
| [o-MATIC Server for Codex](omatic-governance/README.md) | Governance, memory checkpoints and A2A handoff context with the existing Server pairing. |
| [WordPress](wordpress/README.md) | WordPress and Elementor MCP connectors for content, layout, media, and sandboxed export and import. |
| [Microsoft 365](microsoft-365/README.md) | Team Assistant MCP for Planner, Teams, SharePoint Lists, and OneNote. Uses Microsoft Graph with per-user OAuth and OS-keychain token storage. |
| [Microsoft 365 Copilot MCP package](omatic-server/README.md) | A separate connector archive for the Microsoft 365 admin center tool registry. |

Andy belongs to phot-o-MATIC.

## Install a connector

Where the host supports marketplace commands, add Supply and install the connector you need.

```text
/plugin marketplace add lucidIT-LLC/o-matic-supply
/plugin install o-matic-server@o-matic-supply
```

For Cursor Teams and Enterprise, a team admin can import the repository under **Dashboard → Plugins & MCPs → Team Marketplaces → Add Marketplace → Import from Repo**. See the [host adapter guide](o-matic-server/adapters/README.md) for other installation routes.

Use your existing Server connection when it already works. The cloud endpoint is `https://factory.o-matic.ai/mcp`. For a new on-premises connection, use the [connection setup page](o-matic-server/setup/index.html) and enter the HTTPS endpoint that your host can reach. The host handles OAuth and SSO.

## Install native Codex agents

From a checkout or assembled marketplace, run the installer with Python 3.11 or later. The first command previews the full roster. The second applies it.

```sh
python3 scripts/install-workstation-agents.py --project /path/to/project
python3 scripts/install-workstation-agents.py --project /path/to/project --apply
```

Use `--role` to select individual agents. See the [migration guide](MIGRATION.md) to retire older persona packs and preserve backups. Read the [A2A guide](o-matic-server/A2A.md) to enroll a worker and verify its return in the Server ledger.

To assemble a local copy of the complete public marketplace, run:

```sh
python3 scripts/assemble-marketplace.py ~/omatic-supply-local
```

Add the resulting directory as a local marketplace in your host. The assembly includes Gold and its installer from this checkout.

## Security and license

Read [Security](SECURITY.md) before deploying. The connectors use host-managed credentials and existing authentication controls. The package ships no credentials or factory grants.

Supply uses the [Business Source License 1.1](LICENSE.md) and converts to Apache License 2.0 on 2030-09-05.

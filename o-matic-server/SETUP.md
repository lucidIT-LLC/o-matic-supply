# o-MATIC Server setup

The portable Agent Plugins package points to the cloud Server by default:

```text
https://factory.o-matic.ai/mcp
```

The user authenticates with the host's OAuth/SSO flow. The package contains no
bearer token, password, or client secret. Each host establishes its own
authorization and the Server continues to enforce that host's factory grants.
This package has no static bearer or local-password option. Deprecating local
Server authentication itself is a separate Server policy and rollout.

## Choose cloud or on-premises

The Agent Plugins standard does not define a shared installation settings
dialog. Open `setup/index.html` in a browser to choose the cloud endpoint or
check **Use an on-premises Server** and enter the HTTPS MCP URL. The page creates
a portable `mcp.json` configuration for the selected endpoint; import it using
the host's documented MCP configuration flow, then authenticate in that host.

Claude Code has its own plugin configuration prompt for the Server URL. Other
hosts use their own remote MCP setup dialog or config file. See
[`adapters/README.md`](adapters/README.md) for the current host paths.

An on-premises Server must be reachable from the target host, present trusted
HTTPS, expose Streamable HTTP at its MCP URL, and provide working OAuth
discovery and SSO. SaaS-hosted connectors cannot reach an isolated LAN unless
the host provides an approved network path.

## Startup

Call Server `startup` before factory work. The Supply plugin is the connector;
it does not bundle an agent persona or startup skill. Use the o-MATIC Gold
Probot profile in Codex, or add the short startup sequence to the host's
required instructions. After a sign-in or permission change, refresh or
rediscover MCP tools. Installation alone does not invoke startup on every new
chat.


### Interpret startup evidence independently

- Use the returned factory readiness and scoped startup proof for the exact
  authenticated connection and conversation. READY and DEGRADED read-only
  operation do not require a transport session ID or GitHub credential.
  BLOCKED does not authorize factory work. The Server remains the authority.
- A local manifest match (`code_integrity.manifest_integrity: match`) is not
  canonical provenance. Report `CURRENT` only with explicit
  `github_verification.state: CONFIRMED`, a full running commit, and fresh
  checked/expiry timestamps; a skipped, expired, missing or failed observation
  is not confirmation. This does not establish a signed release or approval.
- Report tool discovery separately: `session_tool_surface.state: CURRENT` requires
  the exact session-list fact or the explicit authenticated-client/stateless
  list fact. A successful known read is not proof of complete discovery.
  An older response without adequate evidence is unverified; do not invent it.
- Never display the startup proof, require a GitHub token for ordinary reads,
  or treat diagnostic evidence as a grant. Refresh discovery when needed; never
  repeatedly retry tools or invoke an unavailable capability.

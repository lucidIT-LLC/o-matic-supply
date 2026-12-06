# o-MATIC Server plugin design

**Status:** working design, package version 0.1.0  
**Scope:** connect agent hosts to the existing o-MATIC Server MCP surface.

## Design decision

Ship the o-MATIC Server connection as a remote MCP plugin in o-MATIC Supply.
Use Streamable HTTP over HTTPS and OAuth/SSO, with the cloud MCP URL as the
default. Let the user select an on-premises endpoint in host configuration or
the included configuration helper. Do not bundle a local proxy, database
connection, static bearer token, local password, or second copy of Server
governance.

The package has two pieces:

1. A portable Agent Plugins manifest and MCP connection.
2. Host overlays and setup notes where installation, URL selection, OAuth, or
   lifecycle behavior differs.

The connection exposes the Server's existing MCP tools. It does not add tool
authority or issue grants.

## Roundtable summary

Three independent implementation and architecture reviewers converged on these
points:

- MCP is the interoperability layer. A host can use the Server by URL even if
  it does not install this plugin format.
- Package installation can distribute MCP configuration, but hosts decide when
  instructions load and whether a session-start hook runs. Supply stays a
  connector pack; the Gold pack supplies Probot’s native Codex profile.
- Therefore, plugin installation cannot guarantee `startup` on every new
  conversation. Hosts with lifecycle hooks can add a host-specific startup
  gate; other hosts need a required instruction or an explicit startup step.
- Server-side home sessions depend on running a compatible Server release.
  Installing this connector alone does not verify the current factory session.
- OAuth/SSO authenticates the person to a host/Server connection. It does not
  create the selected factory grant. Server-side grant resolution and governance
  remain authoritative.
- A private on-prem endpoint works only when the connecting host can reach it.
  Hosted agents such as Grok web or Claude Cowork may need a publicly reachable
  trusted endpoint or an approved private-network route.

The reviewers were independent code/architecture reviewers, not authenticated
o-MATIC roster agents. Roster-role conclusions are not attributed to any named factory agent.

## Factory sessions

The [setup guide](SETUP.md#factory-session) covers automatic home sessions and
the older Server fallback. The Server owns readiness, retrieval permissions,
and the write gate. A local Cursor hook recognizes the configured HTTPS
endpoint and preserves the Server’s result; it does not establish authority.

## Authority and state placement

| Information | Owner | Reason |
|---|---|---|
| Policies, SOPs, roster, factory grants, tasks, decisions, memory, audit and readiness | o-MATIC Server database | These change per factory and are governed by the Server. |
| OAuth tokens and host pairing | Agent host's auth store and the Server's identity layer | Credentials are per host/user and must not be copied between clients. |
| Server endpoint selection | Host plugin configuration; cloud URL as default | Different clients may reach different Server deployments. Store no secret here. |
| Portable startup sequence | Gold Probot profile and host instructions; this package documents the connection requirements | It is a repeatable client workflow, separate from the connector. |
| Required startup enforcement | Host settings/hooks, or a future Server gate | The portable plugin format does not run uniformly on every host. |
| Project files, client-specific rules and local environment context | Relevant workspace/repository | These are local to the project and cannot safely move to a shared Server plugin. |

The plugin can reduce copied connection instructions and repeated startup
procedures. It does not eliminate project files that define local code,
environment boundaries, or client-specific work.

## Does the Server need an update?

No Server update is part of packaging the connection or distributing its
host setup guidance. The live Foundry startup reported Server 3.0.3 as current and its
existing capabilities as ready. That demonstrates the current Server surface is
available to this authenticated Codex connection; it does not prove every host's
OAuth flow or the public plugin-review flow end to end.

Before claiming first-party OAuth setup is verified in a host, complete a real
user sign-in and call `startup` through that host. If that host's OAuth linking
requirements need MCP tool-level security metadata or a different discovery
contract that the Server does not currently return, scope a separate Server
change. Keep local-auth deprecation as a distinct Server policy and rollout;
this package simply ships no local-password or static-token option.

## Release and rollout

- Supply plugin source is `o-matic-server/` in this checkout.
- Current package edits are not yet available to Supply users through GitHub.
- A Supply update from the remote will include the plugin only after the change
  is committed, pushed, and packaged into the next Supply catalog release.
- Publishing in an individual host's official plugin directory is a separate
  review/submission step from updating the Supply GitHub repository.
- After any host sign-in, refresh MCP discovery before assuming newly granted
  tools or capabilities are visible.

## Unverified

- End-to-end OAuth/SSO sign-in and `startup` in ChatGPT/Codex, Copilot, Cursor,
  Claude, Grok web, and Grok Bot.
- On-prem connectivity from each cloud-hosted product and organization network.
- Host packaging and update behavior for the next Supply release.
- Automatic startup on every chat for any host other than where a separately
  configured and proven startup hook/instruction exists.

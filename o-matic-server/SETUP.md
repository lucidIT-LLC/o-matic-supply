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

## Governed factory questions and memory

After sign-in, rediscover MCP tools. On a Server that advertises
`factory_context`, route ordinary factory questions through that action before
the host composes an answer. Pass the host's stable per-chat conversation key.
For an authenticated home lead, the Server opens or reuses the resident kernel
and searches the factory corpus in one call. The response distinguishes measured
retrieval from resident memory. Cite the returned source IDs and use
`factory_fetch` to expand a source under the same current factory grant.

On an older Server, use `startup`, `search`, and `kernel_session_get` as
advertised and authorized. A factory request needs live evidence. Surface an
empty result, a refusal, or degraded retrieval explicitly. Keep startup proofs
in the connector and carry the same conversation key throughout the chat.

For Standard Copilot Studio, configure an explicit topic or workflow action
before answer generation. For IDEs and other MCP hosts, put the routing procedure above in the host's
required factory instructions. A connector installation supplies
tools. The host controls when it calls them. Keep the agent's own approved home
identity and use an existing scoped OAuth route.

Memory writes use the existing Server routes. The lead updates a changed
resident plan with `kernel_plan_update` in the same keyed conversation. Use
the governed checkpoint or record workflow for durable memory. Fetch and
retrieval never authorize or perform either write.

The connector uses the approved Backbone mark (Foundry decision #848). The
bundled SVG and PNG come from the Copilot package's canonical
[`omatic-server/icons` sources](https://github.com/lucidIT-LLC/o-matic-supply/tree/80321c3748e51a50c8f4ade6fec70c58375c9905/omatic-server/icons).

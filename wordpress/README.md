# o-MATIC WordPress Factory

Private work-in-progress repository for the o-MATIC WordPress Factory plugin.

## Intent

Give small independent website builders a practical factory for WordPress and Elementor work:

- Brandy for brand checks, messaging fit, brand styling, theme selection, brand onboarding, and brand gates
- Carver for code, Python, Java, HTML, React artifacts, plugins, integrations, automation, WordPress, and Elementor implementation
- Jo for writing coaching, writing feedback, business/professional review, voice development, and manuscript-level critique
- Monet for visual structure, diagrams, dashboards, web artifact UI direction, layout thinking, design direction, and static art-object visuals

The plugin packages configurable MCP connector access so each project can point at its own site credentials and MCP endpoints.

## Bundled Skills

Brandy, Carver, Jo, and Monet are the bundled skills in this repository:

```text
skills/wp-factory-brandy/SKILL.md
skills/wp-factory-carver/SKILL.md
skills/jo/SKILL.md
skills/wp-factory-monet/SKILL.md
```

Brandy is the brand creator and guardian. She owns brand voice, messaging, naming, claim discipline, visual brand implications, brand styling passes, theme selection and generation, brand onboarding, and brand gates. For o-MATIC work she carries the Factory 2.0 updates: brand locks, authority tiers, no-overclaim doctrine, Ao language, compatibility-tier caution, and DB/Brand Book source order. She can apply active-brand colors, typography, contrast, accent use, and fallback fonts to artifacts without importing another company's brand tokens. She can also offer theme families or create a custom theme for unbranded or exploratory artifacts, but themes do not override an active brand source. She stays warm and sharp, not generic-marketing polite.

Carver is polyglot and code-first. WordPress and Elementor are the current delivery surface for this plugin, not the boundary of the role. He owns implementation, debugging, Python, Java, JavaScript, TypeScript, HTML, CSS, shell, SQL, PHP, React/TypeScript artifact builds, unfamiliar-stack ramp-up, scripts, services, integrations, plugins, themes, connector wiring, and verification. The skill keeps his builder personality while adding the archetypes needed for high-detail work: Master Craftsperson, Polyglot Engineer, Build Foreman, Adapter Engineer, Inspector, Systems Joiner, and Responsible Builder.

Jo is the exact Writing Coach skill from the o-MATIC Consulting Pack. She coaches writing without ghostwriting: deep reads, quick reads, collection/manuscript patterns, craft coaching, business/professional review, and voice development. The pen stays in the writer's hand.

Monet is the visual systems skill. He owns diagrams, charts, dashboards, IA maps, web artifact UI direction, layout direction, source-backed visual explanations, and static design artifacts. Art Object Mode adds the useful canvas-design baseline: create a visual philosophy first, embed a subtle conceptual thread, keep text sparse and visual-first, communicate through composition, and take a second refinement pass for margins, containment, spacing, hierarchy, and polish. Web Artifact Design Mode adds React/Tailwind/shadcn visual direction, component hierarchy, responsive QA, and anti-slop guidance while Carver owns implementation and bundling. These modes do not replace Monet's factual discipline for diagrams and dashboards.

The skills are packaged for Codex through `.codex-plugin/plugin.json` and referenced for Claude-oriented plugin use through `.claude-plugin/plugin.json`. Generic hosts can still load the same `SKILL.md` files as prompt/runtime instruction files.

Bundled skills use version-aware sync semantics. Run `npm run skills:sync` to install missing skills into `${CODEX_HOME:-~/.codex}/skills` or update older installed copies. The script skips installed skills that are already the same version or newer. Use `npm run skills:check` for a non-mutating audit.

## Current Scope

The plugin starts one stdio MCP server for WordPress and Elementor. Its
seven `site_factory_*` setup tools take `connector: "wordpress"` or
`"elementor"`. The two targets retain separate profiles, credentials,
endpoints, and upstream sessions. WordPress tools use the `wp__` prefix;
Elementor tools use `elementor__`.

## Requirements

Create a WordPress Application Password from `wp-admin -> Users -> Edit User`. WordPress REST API requests use HTTPS Basic Auth with the username and Application Password.

Default MCP endpoints:

```text
WordPress:  /wp-json/mcp/mcp-adapter-default-server
Elementor:  /wp-json/mcp/emcp-tools-server
```

Override the path during setup when a project uses a different WordPress or Elementor MCP endpoint.

The connectors discover the target site's REST API root during verification. This matters for WordPress 7.0 and older installs alike because WordPress supports both pretty-permalink REST roots such as `/wp-json/` and fallback roots such as `/?rest_route=/`.

## Setup

1. Start the plugin in the intended project. Set `OMATIC_PROJECT_ROOT` if the
   host does not supply a project path.
2. Provision a WordPress Application Password outside the connector. Configure
   it by reference with `site_factory_configure`:

```json
{
  "connector": "wordpress",
  "profile": "editorial",
  "site_url": "https://example.com",
  "username": "editor",
  "application_password_env": "WP_CLIENT_APP_PASSWORD"
}
```

   For Elementor, select `"connector": "elementor"` and its own profile and
   environment-variable name. Default verification checks the site and caches
   its available schemas; it does not activate the profile.

3. `site_factory_status` names saved profiles, even if there is no default.
   Pass `profile` to inspect one without changing the active connection. Use
   `site_factory_activate_profile` with the selected connector and profile to
   open its site tools. An explicitly configured `OMATIC_*_FACTORY_PROFILE`
   can also select a stored profile at launch. Full environment-based settings
   remain active by operator choice and are read-only.
4. After activation, use the forwarded names from `tools/list`. The server
   notifies hosts that the list changed; hosts that do not use the notification
   must refresh `tools/list` themselves. Use `site_factory_refresh_tools` if
   the active site's MCP tools change. Refreshing an inactive profile only
   updates its cache.

`site_factory_usage_guide` is a short optional guide. Pass `detail: true`
for target-specific tool guidance and redacted profile details. Use
`site_factory_status` with `verify_mcp: true` for a live capability check.

### Write policy

Profiles are read-only unless the operator explicitly sets
`"allowWrites": true` on that saved profile in its local factory information
file. The connector configure tool cannot grant this permission. Reconfiguring
the profile to a different site, account, route, or credential reference
clears the flag. The upstream WordPress account still needs appropriate
permissions for every operation.

Read-only profiles expose only known read and discovery tools. The connector
refuses write/delete tools, unrecognized names, and the generic WordPress
`execute-ability` tool even if they are called directly or remain visible in
an older client cache. A remote tool's annotation is not authorization.

## Factory Information

By default the connectors store project connection profiles at:

```text
<OMATIC_PROJECT_ROOT>/.omatic/wordpress-factory.json
<OMATIC_PROJECT_ROOT>/.omatic/elementor-factory.json
```

Files are written with `0600` permissions. The connectors also write `.omatic/.gitignore` entries for their factory files and temporary writes.

**The factory file never holds an Application Password (1.3.5+).** Each profile stores a `credential` reference, resolved at use time:

- `{ "source": "env", "env": "WP_CLIENT_APP_PASSWORD" }` when configured with `application_password_env` (only the variable name is stored), or
- `{ "source": "keychain", "service": "o-matic.wordpress-connector", "account": "<profile>/<username>@<host>" }` when configured with `"application_password_keychain": true` on macOS. The connector reads the existing item, but does not create or overwrite it. Provision the item yourself in the login Keychain with service `o-matic.wordpress-connector` (or `o-matic.elementor-connector`) and account `<profile>/<username>@<host>` before configuring.

On hosts other than macOS use `application_password_env`. A raw `application_password` is refused on every host. Supply exactly one reference.

Profiles written by 1.3.4 or earlier hold the password in plaintext. On its next load of the file the connector moves each value into the Keychain, confirms it reads back, and rewrites the file atomically (temp file + rename) with the reference. `*_status` and `*_list_profiles` report the migration by profile name and show where each secret lives (env name or Keychain item), never the value. Backup copies you made of an old factory file are not touched; delete them yourself.

When verification is enabled, each profile stores the discovered `restApiRoot`, detected `wordpressVersion` when the site exposes it, and `lastVerifiedAt`. The connector uses that REST root for forwarded MCP calls, so sites without pretty permalinks can use the `?rest_route=/...` form automatically.

Never submit a credential in tool arguments or embed it in a URL. HTTPS is required except for loopback development hosts such as `localhost` and `127.0.0.1`.

You can bypass stored factory information and configure from environment variables instead:

```sh
OMATIC_WP_URL=https://example.com
OMATIC_WP_USERNAME=admin
OMATIC_WP_APP_PASSWORD='xxxx xxxx xxxx xxxx xxxx xxxx'
OMATIC_WP_MCP_PATH=/wp-json/mcp/mcp-adapter-default-server
OMATIC_WP_REST_API_ROOT=https://example.com/wp-json/
OMATIC_WP_TIMEOUT_MS=15000
OMATIC_WP_TOOL_CALLS_PER_MINUTE=120
OMATIC_WP_RESPONSE_BODY_LIMIT_BYTES=2097152

OMATIC_ELEMENTOR_URL=https://example.com
OMATIC_ELEMENTOR_USERNAME=admin
OMATIC_ELEMENTOR_APP_PASSWORD='xxxx xxxx xxxx xxxx xxxx xxxx'
OMATIC_ELEMENTOR_MCP_PATH=/wp-json/mcp/emcp-tools-server
OMATIC_ELEMENTOR_REST_API_ROOT=https://example.com/wp-json/
OMATIC_ELEMENTOR_TIMEOUT_MS=15000
OMATIC_ELEMENTOR_TOOL_CALLS_PER_MINUTE=120
OMATIC_ELEMENTOR_RESPONSE_BODY_LIMIT_BYTES=2097152
```

## Host Support

- Codex: `.codex-plugin/plugin.json`, `skills/`, and `.mcp.json`
- Claude Code: `.claude-plugin/plugin.json`, `skills/`, and `config/examples/claude-code.mcp.json`
- Claude Cowork: `config/examples/cowork-mcpb-manifest.json` and `config/examples/cowork-elementor-mcpb-manifest.json`
- Generic MCP hosts: `config/examples/generic-mcp.json`

The combined server speaks standard stdio MCP and forwards to each selected site’s Streamable HTTP MCP endpoint.

Each connector within the shared process applies a 120 call-per-minute limit and a 2 MiB upstream response-body limit by default. Set the corresponding `*_TOOL_CALLS_PER_MINUTE` or `*_RESPONSE_BODY_LIMIT_BYTES` environment variable only when a host's governed workload needs a lower or higher limit. A rate-limited call returns a normal MCP tool result with `isError: true`, so the host can see and retry the condition.

## Development

```sh
npm run check
npm run skills:check
npm run skills:sync
```

The check command verifies the shipped bundles, credential custody, the seven shared setup schemas, lazy activation, and per-profile read/write enforcement against isolated fixtures. Skill sync is separate because it inspects or changes the operator's installed skill root.

## Status

WIP. Keep private until the plugin shape, connector setup, bundled skills, and onboarding flow are ready for release. Brandy, Carver, Jo, and Monet are now bundled.

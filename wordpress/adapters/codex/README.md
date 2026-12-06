# Codex Adapter

Install `wordpress@o-matic-supply` from the Supply marketplace. It is one plugin
and registers one local MCP server for both WordPress and Elementor. The plugin
ships the server and its dependencies. Node.js 18 or later must already be
available to the launcher; there is no `npm install` or build step.

Codex starts this package's compatibility `.mcp.json` subprocess in its
Codex home, so the launcher path is relative to the exact installed package.
The compatibility file cannot use the plugin-root substitution documented for
[portable plugins](https://developers.openai.com/plugins/deploy/desktop-only):
the tested Codex runtime passes that placeholder through literally. The
package check keeps the launcher path pinned to the manifest version; update
both when cutting a new version. The host or project profile supplies site
configuration separately.

If the host reports that plugin files are missing, remove the broken legacy
standalone registration in the host's settings, then install the named Supply
plugin and open a fresh thread. That does not require deleting site profiles
or configuring another MCP server by hand.

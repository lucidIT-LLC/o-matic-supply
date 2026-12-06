# Codex Adapter

Install `wordpress@o-matic-supply` from the Supply marketplace. It is one plugin
and registers one local MCP server for both WordPress and Elementor. The plugin
ships the server and its dependencies. Node.js 18 or later must already be
available to the launcher; there is no `npm install` or build step.

The Codex manifest points to the package's `.mcp.json`, which launches the
bundled server using Codex's [local plugin root](https://developers.openai.com/plugins/deploy/desktop-only).
The host or project profile supplies any site configuration separately.

If the host reports that plugin files are missing, remove the broken legacy
standalone registration in the host's settings, then install the named Supply
plugin and open a fresh thread. That does not require deleting site profiles
or configuring another MCP server by hand.

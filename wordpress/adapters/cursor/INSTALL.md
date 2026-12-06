# Cursor: install WordPress & Elementor

1. Add `lucidIT-LLC/o-matic-supply` as a Cursor plugin marketplace.
2. Install `wordpress@o-matic-supply`. It registers one local server,
   `o-matic-site-factory`, with setup for both WordPress and Elementor.
3. Start a fresh session, then use the live connector to inspect or configure
   site profiles. Use secret references, not raw Application Passwords.

The marketplace copy includes the launcher and compiled server. Cursor resolves
the launcher via `${CURSOR_PLUGIN_ROOT}`, leaving the working directory to the
host. Node.js 18 or later is required; nothing needs to run `npm install` in the
installed plugin. If a legacy entry has no package on this computer, remove
that entry from the host settings and reinstall the named Supply plugin.
Do not delete the project’s profile or credentials.

The connector needs a host that can launch a local stdio MCP server.

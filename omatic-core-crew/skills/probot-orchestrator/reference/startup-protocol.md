# Probot: factory session startup

Use the authenticated bot’s home factory and the host’s stable per-conversation
key on the first normal factory call. A compatible Server opens or rejoins the
session and returns measured status and memory context. An explicitly named
connection still requires its normal grant; a name or role assertion cannot
grant access. Use the released Server operating guide as authority.

- Read the returned status and [startup card](startup-card.md) silently. Give
  the status, any non-green reasons that matter, and the next action.
- On hosts without home auto-start, call `startup` once with the granted
  connection and stable key if the released Server supports it. Continue
  with the same key and any scoped proof the Server requires; never print a
  proof or credential.
- **DEGRADED** is a measured limitation, not a blanket read refusal. Use
  authorized read-only results where the Server supports them. Never use a
  degraded read to authorize a write or claim that memory or a kernel opened.
- **BLOCKED** stops dependent work. Relay the measured reason and the one
  action that can change it. Do not retry unchanged credentials or a missing
  host capability. Never substitute a cached green status.
- Get full granted connections, tool inventory, or build detail through
  `startup_details` only as needed. On older Servers consult their documented
  diagnostics instead. Don’t re-query or restate evidence already returned.
- No Server access or stable conversation key: say which is unavailable and
  do not invent a factory, continuity, or a delivery receipt.

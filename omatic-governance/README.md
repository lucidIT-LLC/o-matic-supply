# o-MATIC Governance for Codex

This preview provides a client-side preflight hook for the existing o-MATIC Server connection. The hook checks the conversation key on supported startup, search, and factory query calls. It also checks the shape of the startup proof on search and factory query calls and limits factory queries to a narrow subset of SELECT statements. The Server verifies proof, grants, and permissions.

Install `omatic-governance@o-matic-supply` from the o-MATIC Supply marketplace in Codex Desktop. The hook uses Python 3. Review and trust its definition in Codex if you want it to run. Keep the existing Server connection and OAuth setup. The hook applies to the exact tool names listed in [tool-names.json](hooks/tool-names.json).

The preview describes the behavior of the candidate hook. Live factory acceptance is pending.

## 3.1 factory checkpoints

After a successful startup, Codex asks the agent to recall relevant factory memory. With a Server that advertises checkpoint support, Codex asks once per factory turn for a short handoff when the work produced a durable result, correction, or open commitment. The Server returns the canonical memory ID and reports whether the existing semantic index has embedded it. An older Server continues to support recall and does not activate automatic write-back.

The adapter displays the sender role from a Server-returned, scope-checked delegation. A generic forwarded prompt does not establish the sender's role or individual identity.


## Startup evidence and read-only compatibility

The checkpoint hook reports local manifest integrity, fresh canonical commit
confirmation and tool discovery separately. It accepts both exact MCP-session
and explicit authenticated-client/stateless discovery evidence; a legacy
CURRENT label alone is insufficient for canonical confirmation.

A scoped READY or DEGRADED response can prompt read-only recall, but only READY
with a compatible writable scope and explicitly advertised session-checkpoint
capability can schedule the existing end-of-turn checkpoint prompt. Older
Servers without an explicit scope retain their READY capability-based behavior.
The Server validates each proof and grant; the hook does not persist the proof,
grant rights, attest a signed release, or require a GitHub credential to read.

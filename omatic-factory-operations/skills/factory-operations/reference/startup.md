# Startup and memory

| Signal | Check first |
| --- | --- |
| Missing or wrong home | Check the authenticated agent binding, existing grant, configured standing lead, and stable conversation key. A display name or shared login alone does not prove agent identity. |
| Multiple factories report an unhealthy service | Check the failing unit's journal, running build and source identity, and measured deployment record. Missing provenance can fail health while the database and retrieval remain operational. Never record an unverified build. |
| DEGRADED, reads available | Use the installed release's authenticated read-only route and preserve the degraded reason. Do not retry writes, clear the state by hand, or switch identities to bypass it. |
| No recent packets | Check the actual worker, retrieval, and pending work separately. Idle time alone does not prove failure. |
| Suspect retrieval or memory | Read one known, current record in the authorized factory. Verify source, retrieval mode, factory identity, and session continuity. Use the normal derived-index pipeline if embeddings are pending. |
| No stable conversation identity | Report the connector limitation once. Use the host's durable conversation identifier where supported; never share a substitute key across chats. |

Distinguish operational health from checklist conformance. Do not restart
healthy services or rerun upgrades to clear an unrelated warning. Report the
exact build, affected factory, observed behavior, and any needed approval.

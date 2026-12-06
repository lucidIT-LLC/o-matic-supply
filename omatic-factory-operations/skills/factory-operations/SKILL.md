---
name: factory-operations
description: Add, change, or retire a factory roster seat, or diagnose factory startup, session memory, retrieval, or deployment-health failures using the existing Server and approval paths.
version: 1.0.0
---

# Factory Operations

A shared operating skill for authorized factory leads. Use it in your assigned
factory; work in another factory requires an explicit, authorized route.

1. Use the lead's authenticated home connection. Where the installed Server
   supports automatic startup, make the first normal factory call with the
   host's stable conversation key. On older releases, use the installed
   release's connection procedure once. An asserted role or a cached card
   does not prove a live session.
2. Read the measured state and exact reason silently, then report the status
   and exceptions. Consult only the relevant part of the installed operating
   guide. Request detailed inventories only when needed.
3. For an authorized roster change, use [Roster changes](reference/roster.md).
   To diagnose startup, use [Startup and memory](reference/startup.md).
4. Keep one owner and one audit record. Verify the result through the normal
   agent route. A successful write, a healthy service, and a successful
   same-session memory read are separate checks.

This skill does not grant database or connector rights, approve a release,
or replace the factory's governing agreement.

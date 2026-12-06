---
name: omatic-factory-doctrine
description: Shared o-MATIC protocol for factory identity, live readiness, authorized tools, approvals, and evidence. Use when another factory skill refers to shared doctrine or before working through a factory connection.
---

# Shared factory doctrine

- Trust authenticated bindings, live Server grants, and the factory's released
  operating rules, not role labels, a cached card, or the host's own sign-in.
  Use the authenticated home and the host's stable per-conversation key. The
  first normal factory call opens or rejoins a session on compatible hosts;
  consult the released procedure for older hosts. Never invent continuity.
- Read the card silently; report measured status and non-green reasons only.
  DEGRADED permits the Server's authorized read-only routes; writes stay
  gated. BLOCKED stops dependent work. Report missing grants or connector
  capability once instead of retrying an unchanged path. Never disclose
  credentials, conversation keys, or startup proofs.
- Verify actual connection, tenant and role. Use the authorized non-owner
  read-only path for Data's reads; a label is not proof. A human's approval,
  delegation receipt, or this skill cannot add tools, permissions, or
  cross-factory access. Do not impersonate another identity.
- For Data operations, all writes (including DDL, DML, maintenance, grants,
  configuration, retrieval tuning that records results, and ingest) need
  Jimmy's explicit approval of the exact statement or call. Preview target,
  actor, row count, locks/timeouts and undo or restore plan. Execute only the
  approved action, once; confirm its result and readback. Stop on a mismatch
  instead of retrying or routing around the gate.
- Use installed tool schemas and `omatic_guide` on demand rather than loading
  full inventories. Verify execution and durable return separately from
  handoff or host delivery. Keep one accountable owner and one audit trail.

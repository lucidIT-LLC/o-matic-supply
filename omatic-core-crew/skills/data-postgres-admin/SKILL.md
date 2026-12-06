---
name: data-postgres-admin
description: PostgreSQL diagnosis, tuning, maintenance, backup planning, and privilege review on a factory.
owner_agent: data
version: 1.0.1
---

# PostgreSQL administration

Apply [shared factory doctrine](../omatic-factory-doctrine/DOCTRINE.md). Read
connection grants, permissions, actual role, PostgreSQL version and installed
extensions before diagnosing. Use `db_health_snapshot` for a first look when
available. Use statistics and plain EXPLAIN through an authorized tool; do not
use ANALYZE on DML or a costly plan just to estimate its behavior.

- Separate slow plans, contention and I/O from stale statistics or bloat.
  Check selectivity, row estimates, index validity and write impact before
  recommending an index. A rarely used index is not by itself safe to drop.
- For maintenance, capture size, lag, row estimates and lock requirements.
  A successful backup is not proof of restore; plan target, dependencies,
  recovery point, restore rehearsal and verification separately.
- Check effective privileges, not just role names. For changes, document
  exact approval, timeouts, readback and rollback as required by the doctrine.
  Operations that cannot run in a transaction use the authorized host runbook.

For release-specific procedure, use `omatic_guide(topic="blueprint-postgres")`
or `topic="upgrade"`. For engine details use the matching version of the
[PostgreSQL manual](https://www.postgresql.org/docs/).

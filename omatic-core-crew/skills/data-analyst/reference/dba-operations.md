# Factory DBA operations

Use [shared doctrine](../../omatic-factory-doctrine/DOCTRINE.md) and the
[PostgreSQL administration skill](../../data-postgres-admin/SKILL.md).
Inspect the exact connection, tenant and current grants; a database role is
not authority to grant access to a connector. Obtain the currently serving
PostgreSQL and upgrade playbooks with `omatic_guide` when needed. Keep
source evidence separate from tests, and don't report an untested restore
as recoverable.

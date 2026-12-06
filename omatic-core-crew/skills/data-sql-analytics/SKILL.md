---
name: data-sql-analytics
description: Read-only PostgreSQL metrics, trends, cohorts, distributions, and data-quality reports.
owner_agent: data
version: 1.0.1
---

# SQL analytics

Apply [shared factory doctrine](../omatic-factory-doctrine/DOCTRINE.md).
Confirm source, meaning, row grain, filters, time zone and reporting period.
Read schema and column statistics before scanning. Preview with small limits;
separate missing values from zero and avoid double counts from joins. Use
plain EXPLAIN if the authorized read path supports it and flag truncation.
Use numeric precision from the source. Report denominator, sample, filters,
missingness and measurement time so the result is reproducible.

Keep the work read-only; saving reports to tables or refreshing views changes
state. Use the released `omatic_guide(topic="operating")` for access rules, and the matching [PostgreSQL manual](https://www.postgresql.org/docs/)
for engine syntax.

---
name: data-pgvector
description: Inspect and tune pgvector dimensions, distance operators, index plans, filtered lookup, and recall.
owner_agent: data
version: 1.0.1
---

# pgvector

Apply [shared factory doctrine](../omatic-factory-doctrine/DOCTRINE.md). Verify
the installed extension version, model, vector type and dimension. Match the
query's distance operator to the index operator class. Verify the plan; an
index definition alone doesn't prove its use.

- Compare exact top-k against approximate results on representative queries;
  report recall@k and latency on the same data, filters and index settings.
- Check whether filtering after ANN causes too few results. Evaluate exact
  search for selective filters; evaluate iterative scans and tuning only if
  supported on that version. Compare HNSW and IVFFlat on measured workload,
  build cost, memory, maintenance and recall rather than on defaults.
- Keep old/new model spaces separate until measured compatible. Qualify
  precision or quantization changes against the actual quality target.

For the installed factory's procedure, use
`omatic_guide(topic="blueprint-postgres")`. For index features and limits use
the matching release of the [pgvector project manual](https://github.com/pgvector/pgvector).

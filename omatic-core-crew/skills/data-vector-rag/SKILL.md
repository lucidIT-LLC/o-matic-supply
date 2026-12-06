---
name: data-vector-rag
description: Diagnose and evaluate factory vector, lexical, or hybrid retrieval and corpus quality.
owner_agent: data
version: 1.0.1
---

# Vector retrieval and RAG

Apply [shared factory doctrine](../omatic-factory-doctrine/DOCTRINE.md).
Use the Server's `search` with the right tier. Entity summaries help locate
records; content chunks carry evidence. Check tenant, filters, model/version,
embedding backlog and stale sources before changing parameters.

Baseline exact queries and labeled relevance; compare lexical, vector and
hybrid results at the same corpus snapshot. Inspect failure examples across
chunking, fusion and reranking. Report mode, recall/rank metrics, latency
and attribution. Keyword or partial retrieval is useful when disclosed, not
proof that vector retrieval worked. Fetch tuning status first; runs that record
scores and applying a recommendation are writes.

For released mechanics use `omatic_guide(topic="architecture")`,
`topic="reader-workflow"` or `topic="blueprint-postgres"` as appropriate.
Don't assume the embedder, retrieval provider, or tuning tool is available.

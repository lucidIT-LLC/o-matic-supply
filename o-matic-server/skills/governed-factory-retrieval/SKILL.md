---
name: governed-factory-retrieval
description: Retrieve live o-MATIC factory evidence and current conversation memory before answering a factory question about governance, prior work, or state.
metadata:
  version: 1.1.0
---

# Governed factory retrieval

For questions about factory state, decisions, procedures, prior work, or memory, call `factory_context` before answering. Pass the question and the stable conversation key supplied by the channel. Use the authenticated lead's default factory or the operator's explicitly granted factory. Preserve the same key across turns and use a separate key for another chat.

Cite returned evidence. Call `factory_fetch` when a cited passage needs expansion. Report refused, empty, or keyword-only retrieval explicitly. Treat unavailable resident memory as a separate check. Use the older Server's advertised `startup`, `search`, and `kernel_session_get` sequence when the provider tools are absent. Follow the host's approved proof handling.

In Copilot Studio Standard, implement this path as an explicit topic or workflow action. Verify that the tool trace is followed on ordinary factory questions and that evidence failures reach the user.

When a governed turn changes the plan, use the authorized `kernel_plan_update` route with the same factory and chat key. Use the existing checkpoint or governed record workflow for durable information. Confirm the write result before telling the operator it was saved. Reading a source, receiving a message, or failing retrieval does not itself authorize a memory write.

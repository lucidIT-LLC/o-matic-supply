# Set up and verify A2A with o-MATIC Supply

Install the [Gold pack](../omatic-gold-agents/README.md) for agent identities and native Codex profiles. Use the host's existing o-MATIC Server MCP connection and OAuth or SSO. The Server supplies orchestration and the delegation ledger.

1. **Start the assigned factory.** Call `startup` with its exact name from the live grant list and a stable conversation key. Record the active kernel ID. Confirm the host exposes the required tools under that grant.
2. **Enroll the role.** Resolve the target factory's gold and one-sheet IDs. Follow its agreement and approval requirements. The supplied workstation profile templates start as opt-in. For a native child, confirm Codex discovers the installed role and the child can reach the same Server tools.
3. **Assign and deliver.** Create the assignment with `kernel_delegate`. Give the native child the exact factory connection, conversation key, kernel ID, and delegation ID. For an existing ChatGPT workspace agent, use its own chat and authorized connector. Use `kernel_dispatch(delivery="a2a")` only after the Server operator configures and verifies the selected peer route for that factory.
4. **Read and return.** The worker calls `kernel_delegation_get` with its own role and the original assignment details. It verifies the role and kernel before working, then calls `kernel_return` with `require_same_kernel=true` and completes any required host approval.
5. **Read back the ledger.** The lead verifies `same_kernel_return_verified=true` on the original delegation. For automatic A2A, record the peer receipt and delivery state separately. Native child completion and accepted HTTP delivery are separate from the Server's return verification.

HTTP Agent Cards in Gold are templates for a separately authorized worker runtime. A native Codex profile loads an agent in the host. An HTTP endpoint needs its own deployment and Server route. For Probot, record whether execution occurred in Codex or in the ChatGPT Probot Dot.

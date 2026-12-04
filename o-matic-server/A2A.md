# Distribute A2A with o-MATIC Supply

Install **o-MATIC Server** for the connection and choose either **o-MATIC Core
Crew** or the authorized **Agency** pack for Probot, Fred, and Data. Add Firm
and Studio where the workspace has access. The server supplies orchestration
and the delegation ledger through its existing MCP connection. The host uses
its existing OAuth/SSO sign-in and factory grant. A separate orchestration API
key is unnecessary.

1. Connect to your server over HTTPS. For the cloud server use
   `https://factory.o-matic.ai/mcp`. Reuse a working workspace registration
   for that URL and authentication scope.
2. Call `startup` on the exact name of the intended factory and pass a stable
   conversation key. Record the active kernel ID.
3. Assign the work through `kernel_delegate` and record the delegation ID.
   Dispatch with `kernel_dispatch(delivery="a2a")` only when the server operator
   has configured and verified the selected role's peer route for this factory.
   For an existing ChatGPT workspace agent, hand it the assignment in its own
   chat and have it use the workspace's existing MCP connector.
4. The assigned worker calls `kernel_delegation_get` with its role, the
   factory connection, the conversation key, and the delegation ID. It checks
   the assignment and kernel before doing the work. It calls `kernel_return`
   on the same assignment with `require_same_kernel=true`, completing any
   host approval that the operator is required to grant.
5. The lead reads the delegation back and requires
   `same_kernel_return_verified=true`. For a configured A2A peer dispatch,
   also check the peer receipt and state. A native chat handoff verifies the
   kernel return through MCP. An A2A peer receipt verifies the automatic
   delivery route separately.

Existing worker routes stay bound to their factory and its grants. New sites
configure their own worker roles and routes. The same installation can support
document workers, network workers, or other factory-specific jobs.

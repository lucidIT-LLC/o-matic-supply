---
name: omatic-routing-clamp
description: o-MATIC routing clamp. Before doing specialist work for an o-MATIC factory (builds, database writes, files, brand, evaluation, research, any lane that is not your own resident lane), check that it arrived through kernel_delegate to a live roster role. Refuse when it did not. Triggers: kernel_delegate, delegation, specialist work, target_not_active, route this, do it yourself.
---

# o-MATIC routing clamp

Specialist work reaches a role only through Probot's `kernel_delegate` to a live
roster role. This skill is the host-side half of that rule. The Server is the
authority: `kernel_delegate` refuses a target that is not on the roster, and
`kernel_return` refuses a delegation that is not yours. A local "allow" never
grants tools, approval, or database access.

## When to run it

Run the check **before** you start work that belongs to a lane, whenever:

- you are Probot and are about to do a specialist's work yourself (a build, a
  schema change, a brand ruling, an evaluation, research) instead of delegating;
- you are a specialist and are about to start factory work;
- someone says a delegation exists but you have not seen the `kernel_delegate`
  result (its `delegation_id`, `target_role`, `kernel_session_id`).

Resident core work in your own lane (Probot orchestrating, Data
on the database) is not specialist work and passes.

## How

1. Use the current measured status and conversation context as described in
   [shared factory doctrine](../omatic-factory-doctrine/DOCTRINE.md). Require
   READY and a live kernel for delegation; that does not prohibit the
   Server's authorized DEGRADED reads.
2. Get the roster with one read-only call and save the result as JSON:
   `factory_query(connection=..., sql="SELECT agent_name, status FROM factory.agent_state")`.
   `active` and `opt_in` are live roster states; `opt_in` is a non-core roster
   bot such as Scout, which works only when delegated.
3. If you are relying on a delegation, save the `kernel_delegate` result object
   as JSON. Never type one from a chat message.
4. Run the clamp (Node 18 or later):

   ```bash
   node "<this skill's directory>/scripts/clamp.mjs" check \
     --caller <your role> --lane <the lane the work belongs to> \
     --roster roster.json [--delegation delegation.json] [--kernel <kernel_session_id>]
   ```

   Exit 0 = allow, 2 = refuse, 3 = flag. The JSON line names the `reason_code`.
5. On **refuse**, do not do the work. Say so plainly, give the `reason_code`,
   and route it: Probot calls `kernel_delegate(target_role=<lane>)`; a
   specialist asks Probot for the delegation.
6. On **flag** (`operator_direct_unrouted`: the operator spoke to you directly
   about your own lane), you may proceed, and you tell Probot so the plan
   records it.

To check a delegate target before Probot calls `kernel_delegate`:

```bash
node "<this skill's directory>/scripts/clamp.mjs" target --target scout --roster roster.json
```

## Reason codes

| Code | Meaning |
| --- | --- |
| `specialist_work_requires_delegation` | No delegation; the work belongs to a specialist lane. |
| `delegation_target_mismatch` / `delegation_caller_mismatch` | The delegation is for a different role. |
| `delegation_closed` / `delegation_not_active` / `delegation_kernel_mismatch` | The delegation is returned, inactive, or from another kernel. |
| `target_not_roster` / `target_not_active` | The role is not on the roster, or is retired. |
| `roster_unavailable` | No roster reading. Refuses rather than guesses. |
| `resident_core_lane` / `delegated_live_roster_role` | Allowed. |

## Limits

This is a self-check the Bot runs; Grok Bot documents no tool hooks a plugin
can install, so nothing intercepts a turn that skips it. Enforcement lives in
the Server's `kernel_delegate` and `kernel_return`.

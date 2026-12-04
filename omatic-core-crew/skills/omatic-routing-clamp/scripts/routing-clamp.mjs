// o-MATIC routing clamp: specialist work must arrive through kernel_delegate
// to a live roster role. Pure decision logic, no I/O, no credentials.
//
// Host side this is a self-check a Bot runs before specialist work (Grok Bot
// has no documented tool hooks), and a fixture-tested contract for the Server
// patch that enforces the same rule. The Server's kernel_delegate /
// kernel_return remain the authority; a client-side "allow" never grants
// tools, approval, or database access.

export const CORE_ROLES = Object.freeze(["probot", "fred", "data"]);
// factory.agent_state.status values that count as a live roster role.
// `opt_in` is a non-core roster bot (Scout, Walter, Jake, ...) that works only
// when delegated; `retired` and unknown roles are never delegate targets.
export const LIVE_ROSTER_STATES = Object.freeze(["active", "opt_in"]);
const ROLE_ID = /^[a-z][a-z0-9_-]{0,39}$/;
const DELEGATION_ID = /^[0-9a-f]{8}(?:-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$|^[0-9a-f]{8}$/i;

function refuse(reason_code, detail) {
  return { decision: "refuse", reason_code, detail };
}

export function normalizeRoster(roster) {
  // Accepts {role: status}, [{agent_name, status}], or a factory_query result
  // ({rows: [...]}). Anything else is "unavailable" -> fail closed.
  const rows = Array.isArray(roster) ? roster : Array.isArray(roster?.rows) ? roster.rows : null;
  const out = new Map();
  if (rows) {
    for (const row of rows) {
      const name = row?.agent_name ?? row?.role_id ?? row?.role;
      if (typeof name === "string" && typeof row?.status === "string") out.set(name, row.status);
    }
  } else if (roster && typeof roster === "object") {
    for (const [name, status] of Object.entries(roster)) {
      if (typeof status === "string") out.set(name, status);
    }
  }
  return out;
}

export function evaluateDelegateTarget(targetRole, roster) {
  if (typeof targetRole !== "string" || !ROLE_ID.test(targetRole)) return refuse("invalid_target", "target role id is malformed");
  const map = normalizeRoster(roster);
  if (map.size === 0) return refuse("roster_unavailable", "no roster reading; refusing rather than guessing");
  const status = map.get(targetRole);
  if (status === undefined) return refuse("target_not_roster", `${targetRole} is not on this factory's roster`);
  if (!LIVE_ROSTER_STATES.includes(status)) return refuse("target_not_active", `${targetRole} roster status is ${status}`);
  return { decision: "allow", reason_code: "live_roster_target", target_role: targetRole, roster_status: status,
           core: CORE_ROLES.includes(targetRole) };
}

// callerRole: the role actually doing the work (the Bot's own role).
// workLane:   the role whose lane the work belongs to (e.g. "carver" for builds).
// delegation: the kernel_delegate result being relied on, or null.
// operatorDirect: the operator addressed this Bot directly (flagged, not refused,
//   for the Bot's OWN lane only; it never lets one role do another's lane).
export function evaluateSpecialistWork({ callerRole, workLane, delegation = null, roster, kernelSessionId = null,
                                         operatorDirect = false } = {}) {
  if (typeof callerRole !== "string" || !ROLE_ID.test(callerRole)) return refuse("invalid_caller", "caller role id is malformed");
  if (typeof workLane !== "string" || !ROLE_ID.test(workLane)) return refuse("invalid_lane", "work lane id is malformed");
  const target = evaluateDelegateTarget(workLane, roster);
  if (target.decision !== "allow") return target;
  const map = normalizeRoster(roster);
  if (!LIVE_ROSTER_STATES.includes(map.get(callerRole))) return refuse("caller_not_active", `${callerRole} is not a live roster role`);

  // A core role working its own lane is resident work, not specialist work.
  if (CORE_ROLES.includes(workLane) && callerRole === workLane) {
    return { decision: "allow", reason_code: "resident_core_lane", caller_role: callerRole, work_lane: workLane };
  }
  if (delegation == null) {
    if (operatorDirect && callerRole === workLane) {
      return { decision: "flag", reason_code: "operator_direct_unrouted",
               detail: "operator addressed this role directly; record it for Probot, no kernel delegation exists",
               caller_role: callerRole, work_lane: workLane };
    }
    return refuse("specialist_work_requires_delegation",
      callerRole === workLane
        ? `${workLane} work needs a kernel_delegate from Probot first`
        : `${callerRole} may not do ${workLane} work; Probot must kernel_delegate it to ${workLane}`);
  }
  if (typeof delegation !== "object") return refuse("invalid_delegation", "delegation must be the kernel_delegate result object");
  if (typeof delegation.delegation_id !== "string" || !DELEGATION_ID.test(delegation.delegation_id)) {
    return refuse("invalid_delegation", "delegation_id is missing or malformed");
  }
  if (delegation.kernel_state !== undefined && delegation.kernel_state !== "active") {
    return refuse("delegation_not_active", `kernel_state is ${delegation.kernel_state}`);
  }
  if (delegation.returned === true || delegation.state === "returned" || delegation.state === "closed") {
    return refuse("delegation_closed", "this delegation was already returned");
  }
  if (delegation.target_role !== workLane) return refuse("delegation_target_mismatch", `delegation is for ${delegation.target_role}, not ${workLane}`);
  if (callerRole !== workLane) return refuse("delegation_caller_mismatch", `delegation to ${workLane} does not let ${callerRole} do the work`);
  if (kernelSessionId && delegation.kernel_session_id && delegation.kernel_session_id !== kernelSessionId) {
    return refuse("delegation_kernel_mismatch", "delegation belongs to a different kernel");
  }
  return { decision: "allow", reason_code: "delegated_live_roster_role", caller_role: callerRole, work_lane: workLane,
           delegation_id: delegation.delegation_id, roster_status: target.roster_status, core: target.core };
}

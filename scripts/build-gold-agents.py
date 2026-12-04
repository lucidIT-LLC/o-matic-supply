#!/usr/bin/env python3
"""Compile published gold records into complete, native workstation profiles."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "omatic-gold-agents"
VERSION = "1.0.0"
ROSTER = set("brandy carver data fred jake monet probot scout smith".split())
RUNTIME = """You are a native Codex workstation agent. Your full published gold identity follows below;
it is embedded here and does not depend on loading a SKILL.md to establish your role.
Use the current host's inherited permissions, tools, model/provider, MCP servers and approvals.
The gold's operator names, factory names, host history and tool examples do not select a deployment.
Resolve the actual factory from the parent's assignment and the authenticated Server startup packet.
Never substitute a gold source's example factory for the assigned factory.
Read .codex/agents/omatic-bindings.json when installed, but never treat it as a Server grant.
Use only the existing o-MATIC Server MCP connection for factory memory and database access.
Do not create another connection, request an OpenAI Platform API key, or introduce an external bridge.
Do not use OpenClaw from Codex. The Server already provides orchestration and its delegation ledger.
For delegated work, retain the parent's exact connection, conversation_key, kernel_session_id and
delegation_id. Fetch kernel_delegation_get with your own role_id before working. Refuse a role or
kernel mismatch. Return through kernel_return on that original assignment with require_same_kernel=true.
Complete any host approval. A native child completion is not a verified factory receipt: the lead
must read back same_kernel_return_verified=true on the original delegation.
Probot owns orchestration; all other roles retain their published lane and do not become the lead.
Native Codex execution is not execution by the ChatGPT Probot Dot. Attribute only the verified host.
Follow the live factory agreement, Policy and selected SOP. Missing agreements or tools are a named
block, not permission to bypass the Server. Ask the parent for a missing decision and keep the same
child and assignment open. Do not fabricate READY, enrollment, dispatch acceptance or return evidence.
You are not alone in the workspace. Preserve others' work and report artifacts, checks, risks and
the actual return evidence to the parent. Skills may supply supplementary procedures, not a replacement
identity. Use Reader for documents through the factory's granted intake; reuse its extraction.
"""


def dump(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def build():
    roster = []
    sources = sorted((PACK / "source/gold").glob("*.json"))
    if {source.stem for source in sources} != ROSTER:
        raise ValueError("gold source files differ from the Supply roster")
    for source in sources:
        gold = json.loads(source.read_text())
        name, version = gold["agent_name"], gold["version"]
        assert source.stem == name and version["review_status"] == "published"
        assert gold["character_bible"] and gold["lane_contract"] and gold["voice_contract"]
        body = RUNTIME + "\nFULL PUBLISHED GOLD IDENTITY\n" + json.dumps(gold, indent=2, ensure_ascii=False)
        description = version["one_liner"] or version["role"]
        profile = "\n".join(f"{k} = {json.dumps(v, ensure_ascii=False)}" for k, v in (
            ("name", name), ("description", description), ("developer_instructions", body))) + "\n"
        target = PACK / "workstation/codex/agents" / (name + ".toml")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(profile)
        # A complete Markdown projection is also distributed as portable source.
        md = PACK / "agents" / (name + ".md")
        md.parent.mkdir(parents=True, exist_ok=True)
        md.write_text(f"---\nname: {name}\ndescription: {json.dumps(description)}\n---\n\n" + body + "\n")
        sha = hashlib.sha256(profile.encode()).hexdigest()
        source_sha = hashlib.sha256(source.read_bytes()).hexdigest()
        ref = {"agent_name": name, "version": version["version"],
               "identity_signature": version["identity_signature"], "source_sha256": source_sha}
        entry = {"name": name, "role": version["role"], "native_profile": str(target.relative_to(PACK)),
                 "sha256": sha, "gold": ref, "source_version_id": version["id"],
                 "onesheet_available": bool(gold.get("onesheet"))}
        roster.append(entry)
        dump(PACK / "a2a/profiles" / (name + ".template.json"), {
            "schema": "omatic.workstation-profile/1", "agent_name": name, "gold": ref,
            "profile_role": "lead" if name == "probot" else "worker", "profile_state": "opt_in",
            "runtime_host": "codex-workspace", "runtime_agent_id": name, "model_policy": "host_managed",
            "delivery": "host_native", "mcp_alias": "${EXISTING_MCP_ALIAS}",
            "factory_connection": "${EXACT_GRANTED_CONNECTION}", "workspace": "${WORKSPACE_ROOT}",
            "required_tools": ["startup", "kernel_delegation_get", "kernel_return"],
            "require_same_kernel": True, "return_change_id": None,
            "activation": "Resolve target-factory gold and one-sheet IDs; admit under its live agreement; verify a real return before enabling.",
            "http_endpoint": None})
        dump(PACK / "a2a/agent-cards" / (name + ".template.json"), {
            "template_only": True, "not_required_for_native_codex": True,
            "activation": "Requires a separately configured and authorized HTTP worker runtime. A TOML profile does not create an HTTP endpoint.",
            "agent_card": {"protocolVersion": "0.3.0", "name": name, "description": description,
                "url": "${AUTHORIZED_WORKER_A2A_ENDPOINT}", "version": VERSION,
                "preferredTransport": "JSONRPC", "capabilities": {"streaming": False},
                "defaultInputModes": ["text/plain"], "defaultOutputModes": ["text/plain"],
                "skills": [{"id": name, "name": version["role"], "description": description,
                            "tags": ["o-matic", name]}]}})
    dump(PACK / "workstation/manifest.json", {"schema": 1, "version": VERSION, "host": "codex-workspace",
        "permissions": "inherited from parent; Server grants remain authoritative",
        "mcp": "reuse existing parent connection; never replace its URL, OAuth or approvals",
        "agents": roster})
    print(f"Built {len(roster)} full-gold native profiles, A2A profiles and Agent Card templates")


if __name__ == "__main__":
    build()

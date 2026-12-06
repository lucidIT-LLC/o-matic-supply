#!/usr/bin/env python3
"""Thin local validation only. It neither grants access nor caches proofs."""
import json
import os
import re
import sys
from urllib.parse import urlsplit

GOVERNED = {
    "startup", "search", "factory_query", "factory_owner_ddl", "work_claim_acquire",
    "work_claim_release", "kernel_session_open", "kernel_session_get",
    "kernel_plan_update", "kernel_delegate", "kernel_return", "kernel_session_close",
    "kernel_dispatch", "kernel_cancel", "kernel_accept_native",
}
SECRET_FORMAT = re.compile(r"v1\.\d{1,12}\.[0-9a-f]{32}\.[0-9a-f]{64}\Z")
KEY_FORMAT = re.compile(r"[^\x00-\x1f\x7f]{1,200}\Z")
CURSOR_SERVERS = {"omatic-server", "o-matic-server"}
PUBLIC_ENDPOINT = "https://factory.o-matic.ai/mcp"
READ_TOOLS = {"search", "kernel_session_get", "kernel_delegation_get"}
GOVERNED.add("kernel_delegation_get")
SQL_TOKEN = re.compile(
    r"""(?P<skip>\s+|--[^\n]*|/\*(?:(?!/\*|\*/)[\s\S])*\*/)|"""
    r"""(?P<quoted>'(?:''|[^'\\])*'|"(?:""|[^"])*")|"""
    r"""(?P<word>[a-z_][a-z0-9_$]*)|(?P<semi>;)|(?P<punct>[0-9.,()*=+<>!%|:&/\[\]?-])""",
    re.IGNORECASE,
)
READ_START = {"SELECT", "SHOW", "TABLE", "VALUES", "WITH", "EXPLAIN"}
WRITE_WORDS = {
    "INSERT", "UPDATE", "DELETE", "MERGE", "TRUNCATE", "DROP", "ALTER", "CREATE",
    "GRANT", "REVOKE", "CALL", "DO", "COPY", "INTO", "ANALYZE", "LOCK",
}


def looks_like_one_read(sql):
    """Conservative convenience filter, never the database security boundary.

    Unknown syntax keeps the stricter path. The Server classifies the complete
    statement and enforces grants and the degraded read-only transaction.
    """
    if not isinstance(sql, str) or not sql:
        return False
    position, first, ended = 0, None, False
    while position < len(sql):
        token = SQL_TOKEN.match(sql, position)
        if not token or (sql.startswith("/*", position) and token.lastgroup != "skip"):
            return False
        position = token.end()
        kind = token.lastgroup
        if kind == "skip":
            continue
        if ended:
            return False
        if first is None:
            if kind != "word" or token.group().upper() not in READ_START:
                return False
            first = token.group().upper()
        if kind == "word" and token.group().upper() in WRITE_WORDS:
            return False
        if kind == "semi":
            ended = True
    return first is not None


def endpoint_identity(raw):
    if not isinstance(raw, str) or not raw:
        return None
    try:
        u = urlsplit(raw)
        if u.scheme != "https" or not u.hostname or u.username or u.password or u.query or u.fragment:
            return None
        return u.hostname.casefold(), u.port or 443, u.path.rstrip("/") or "/"
    except ValueError:
        return None


def is_cursor_server(item, legacy_name):
    """Prefer the endpoint furnished by Cursor, never a tool argument.

    Older hosts sometimes omit the endpoint; retain the known legacy aliases
    only in that case. An unrelated URL never matches by display name.
    """
    reported = item.get("mcp_server_url") or item.get("url")
    if reported is not None:
        configured = os.environ.get("OMATIC_MCP_SERVER_URL") or os.environ.get("SERVER_URL")
        expected = endpoint_identity(configured or PUBLIC_ENDPOINT)
        return expected is not None and endpoint_identity(reported) == expected
    name = item.get("mcp_server_name")
    return isinstance(name, str) and name.casefold() in (CURSOR_SERVERS | {legacy_name.casefold()})


def evaluate(host, item, server):
    name = item.get("tool_name", "")
    args = item.get("tool_input")
    if host == "cursor":
        if not is_cursor_server(item, server):
            return None
        if not isinstance(name, str):
            return "o-MATIC: invalid tool name"
        name = name.removeprefix("MCP:")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except (ValueError, TypeError):
                return "o-MATIC: invalid MCP arguments"
    else:
        prefix = f"mcp__{server}__"
        if not isinstance(name, str) or not name.startswith(prefix):
            return None
        name = name.removeprefix(prefix)
    if name not in GOVERNED:
        return None
    if not isinstance(args, dict):
        return "o-MATIC: invalid MCP arguments"
    key = args.get("conversation_key")
    valid_key = isinstance(key, str) and key.strip() == key and bool(KEY_FORMAT.fullmatch(key))
    proof = args.get("startup_proof")
    valid_proof = isinstance(proof, str) and bool(SECRET_FORMAT.fullmatch(proof))

    if host == "cursor":
        # No local health cache and no prompt ritual. Degraded reads are
        # decided by the Server, which also validates any supplied proof.
        read = name in READ_TOOLS or (name == "factory_query" and looks_like_one_read(args.get("sql")))
        if ("conversation_key" in args and not valid_key) or ("startup_proof" in args and not valid_proof):
            return "o-MATIC: invalid conversation metadata; check the connector configuration"
        if read or name == "startup":
            return None
        if not valid_key:
            return "o-MATIC: session writes require this connector's stable conversation key"
        # The SQL tool accepts a Server-signed READY proof; kernel mutation
        # schemas do not. They remain on the Server's authenticated session
        # path, which checks lead rights and current readiness.
        if not name.startswith("kernel_") and not valid_proof:
            return "o-MATIC: a write needs a verified READY session; report the blocker rather than retrying"
        return None

    if not valid_key:
        return "o-MATIC: supply this conversation's stable conversation_key"
    if name != "startup" and not valid_proof:
        return "o-MATIC: pass this factory's current READY startup proof"
    return None


def main():
    host, = sys.argv[1:]
    server = os.environ.get("OMATIC_MCP_SERVER_NAME", "o-matic-server")
    try:
        raw = sys.stdin.read(2_000_001)
        payload = json.loads(raw) if len(raw) < 2_000_001 else None
        if not isinstance(payload, dict):
            raise ValueError
    except (ValueError, UnicodeError):
        print("o-MATIC: invalid hook input", file=sys.stderr)
        return 2
    reason = evaluate(host, payload, server)
    if not reason:
        # No allow decision or rewritten payload: preserve each host's normal
        # execution rules, approval flow and competing hooks.
        return 0
    if host == "cursor":
        print(json.dumps({"permission": "deny", "user_message": reason, "agent_message": reason}))
        return 0
    print(reason, file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

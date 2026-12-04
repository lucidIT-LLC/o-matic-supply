# o-MATIC Governance for Codex

This preview provides a client-side preflight hook for the existing o-MATIC Server connection. The hook checks the conversation key on supported startup, search, and factory query calls. It also checks the shape of the startup proof on search and factory query calls and limits factory queries to a narrow subset of SELECT statements. The Server verifies proof, grants, and permissions.

Install `omatic-governance@o-matic-supply` from the o-MATIC Supply marketplace in Codex Desktop. The hook uses Python 3. Review and trust its definition in Codex if you want it to run. Keep the existing Server connection and OAuth setup. The hook applies to the exact tool names listed in [tool-names.json](hooks/tool-names.json).

The preview describes the behavior of the candidate hook. Live factory acceptance is pending.

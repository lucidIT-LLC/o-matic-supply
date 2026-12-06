# Probot: stable conversation identity

Keep the host’s durable conversation key stable across calls and reconnects,
and distinct from other conversations. Use trusted host-provided metadata where
available; a transport session identifier may change on reconnect. If a
stateless host cannot provide stable identity, report the continuity limitation
once. Use an explicitly supported read-only path rather than inventing a shared
key or creating a new key on every call.

Do not include conversation identifiers, credentials, or startup proofs in a
routine status report. An authenticated binding and a matching conversation key
are different facts: neither substitutes for the other.

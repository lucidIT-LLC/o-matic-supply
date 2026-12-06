# o-MATIC Core Crew

This legacy compatibility pack contains Probot and Data. It is not a second Server registration. It uses the
existing [o-MATIC Server connection](../o-matic-server/SETUP.md). For teams
with access to Agency, select Agency to get its full role and workflow set.

The public role skills and agent definitions were moved from the reviewed
standalone package at commit `ced95c4bed06f16c93ec0e35754cd024fb5ae580`. The
agent files are distributed to hosts that support them. Codex loads the
corresponding skills. Use the existing workspace agent in ChatGPT when a
live agent is already configured there.

See the [A2A operating guide](../o-matic-server/A2A.md) to verify the factory,
role, peer route, and same-kernel return.

## Catalog behavior

This is an optional compatibility package. The assembled marketplace includes
the files, but its default catalogs do not register Core Crew or the retired
Agency, Firm, and Studio packs. The four Data specialist skills in this
directory are the canonical copies for this compatibility package.

A host that reads static skill manifests controls whether cached or already
discovered entries appear when a plugin is blocked or disabled. The archived
packs contain no runtime catalog controller for `authBlocked` or uninstall.
Supply leaves host settings and existing installs to the operator. Static
catalog checks verify the assembled Supply listing; they cannot verify the
current contents of a live host picker.

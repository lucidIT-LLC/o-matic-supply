import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../o-matic-server/", import.meta.url);
const copies = ["hooks/preflight.py"];
const proof = "v1.2000." + "a".repeat(32) + "." + "b".repeat(64);

function run(file, server, tool, args, custom, endpoint, configured) {
  const result = spawnSync("python3", [fileURLToPath(new URL(file, root)), "cursor"], {
    input: JSON.stringify({ mcp_server_name: server, tool_name: "MCP:" + tool, tool_input: args, mcp_server_url: endpoint }),
    encoding: "utf8",
    env: { ...process.env, OMATIC_MCP_SERVER_NAME: custom ?? "o-matic-server", OMATIC_MCP_SERVER_URL: configured ?? "", SERVER_URL: "" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.ok(!result.stdout.includes(proof));
  return result.stdout ? JSON.parse(result.stdout) : null;
}

test("Cursor accepts Server-admitted reads without a READY proof for all shipped connector aliases", () => {
  for (const path of copies) {
    for (const alias of ["omatic-server", "o-matic-server", "Omatic-server"]) {
      assert.equal(run(path, alias, "search", { query: "known fact" }), null);
      assert.equal(run(path, alias, "factory_query", { sql: "SELECT 1" }), null);
      assert.equal(run(path, alias, "factory_query",
        { sql: "/* read */ WITH recent AS (SELECT 1) SELECT * FROM recent;" }), null);
      assert.equal(run(path, alias, "kernel_session_get", { conversation_key: "fixture" }), null);
      assert.equal(run(path, alias, "factory_query", { sql: "SELECT 1", startup_proof: "invalid" }).permission, "deny");
      assert.equal(run(path, alias, "factory_query", { sql: "UPDATE fixture SET n=2", conversation_key: "fixture" }).permission, "deny");
      assert.equal(run(path, alias, "factory_query", { sql: "SELECT 1; SELECT 2", conversation_key: "fixture" }).permission, "deny");
      assert.equal(run(path, alias, "kernel_plan_update", { plan_summary: "fixture" }).permission, "deny");
      assert.equal(run(path, alias, "kernel_plan_update", { plan_summary: "fixture", conversation_key: "fixture" }), null);
    }
  }
});

test("Cursor hook preserves configured aliases and does not match unrelated names", () => {
  assert.equal(run(copies[0], "my-factory", "factory_query", { sql: "UPDATE fixture SET n=2" }, "my-factory").permission, "deny");
  assert.equal(run(copies[0], "o-matic-server-copy", "factory_query", { sql: "UPDATE fixture SET n=2" }), null);
});

test("Cursor uses endpoint identity across labels and ships exactly one clean-install registration", () => {
  const write = { sql: "UPDATE fixture SET n=2" };
  assert.equal(run(copies[0], "renamed", "factory_query", write, undefined,
    "https://factory.o-matic.ai:443/mcp/").permission, "deny");
  assert.equal(run(copies[0], "o-matic-server", "factory_query", write, undefined,
    "https://other.example.invalid/mcp"), null);
  assert.equal(run(copies[0], "on-prem alias", "factory_query", write, undefined,
    "https://site.example.invalid/mcp", "https://site.example.invalid/mcp").permission, "deny");
  const read = p => JSON.parse(readFileSync(new URL(p, root), "utf8"));
  for (const path of ["mcp.json"]) {
    assert.deepEqual(Object.keys(read(path).mcpServers), ["o-matic-server"]);
  }
  const catalog = JSON.parse(readFileSync(new URL("../.cursor-plugin/marketplace.json", import.meta.url), "utf8"));
  const connectionEntries = catalog.plugins.filter(p => p.name === "o-matic-server");
  assert.equal(connectionEntries.length, 1);
  assert.equal(connectionEntries[0].source, "./o-matic-server");
  assert.equal(read(".cursor-plugin/plugin.json").mcpServers, "./mcp.json");
  assert.equal(read(".cursor-plugin/plugin.json").hooks, "./hooks/hooks.json");
});

test("the shipped connector and compatibility crew each stay under the 60 kB budget", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  function inventory(directory) {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? inventory(path) : [path];
    });
  }
  for (const pack of ["o-matic-server", "omatic-core-crew"]) {
    const files = inventory(fileURLToPath(new URL("../" + pack, import.meta.url)));
    const bytes = files.reduce((count, path) => count + readFileSync(path).length, 0);
    assert.ok(bytes < 60_000, pack + ": " + bytes);
    for (const file of files.filter(path => /\.(md|json)$/i.test(path))) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /\bfred\b|start the factory|render the card|\b20\.0\.2\b/i, file);
    }
  }
});

import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const projectRoot = mkdtempSync(join(tmpdir(), "omatic-wpf-smoke-"));
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = join(repoRoot, "server", "index.mjs");

mkdirSync(join(projectRoot, ".omatic"), { recursive: true });
writeFileSync(
  join(projectRoot, ".omatic", "wordpress-factory.json"),
  `${JSON.stringify(
    {
      version: 1,
      connector: "wordpress",
      profiles: {
        default: {
          siteUrl: "https://example.com",
          username: "admin",
          credential: { source: "env", env: "OMATIC_SMOKE_APP_PASSWORD" },
          mcpPath: "/wp-json/mcp/mcp-adapter-default-server",
          restApiRoot: "https://example.com/wp-json/",
          mcp: {
            ok: true,
            endpoint: "https://example.com/wp-json/mcp/mcp-adapter-default-server",
            toolCount: 1,
            toolNames: ["mcp-adapter-discover-abilities"],
            capabilityGroups: [],
            requiredCapabilitiesMissing: [],
            tools: [
              {
                name: "mcp-adapter-discover-abilities",
                description: "Example cached tool",
                inputSchema: { type: "object", properties: {} },
              },
            ],
          },
        },
        "client-a": {
          siteUrl: "https://client-a.example",
          username: "admin",
          credential: { source: "env", env: "OMATIC_SMOKE_APP_PASSWORD" },
          mcpPath: "/wp-json/mcp/mcp-adapter-default-server",
          restApiRoot: "https://client-a.example/wp-json/",
          mcp: {
            ok: true,
            endpoint: "https://client-a.example/wp-json/mcp/mcp-adapter-default-server",
            toolCount: 1,
            toolNames: ["mcp-adapter-get-ability-info"],
            capabilityGroups: [],
            requiredCapabilitiesMissing: [],
            tools: [
              {
                name: "mcp-adapter-get-ability-info",
                description: "Client cached tool",
                inputSchema: { type: "object", properties: {} },
              },
            ],
          },
        },
      },
    },
    null,
    2
  )}\n`
);

const child = spawn(process.execPath, [serverPath], {
  cwd: repoRoot,
  env: {
    ...process.env,
    OMATIC_PROJECT_ROOT: projectRoot,
    OMATIC_WORDPRESS_FACTORY_PROFILE: "default",
    OMATIC_SMOKE_APP_PASSWORD: "example-only",
    MCP_PROTOCOL_VERSION: "2025-06-18",
  },
  stdio: ["pipe", "pipe", "pipe"],
});

const lines = [];
let buffer = "";
let stderr = "";

child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  for (;;) {
    const index = buffer.indexOf("\n");
    if (index < 0) break;
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (line) lines.push(JSON.parse(line));
  }
});
child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => {
  stderr += chunk;
});

try {
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  const init = await waitForId(1);
  assert(init.result?.serverInfo?.name === "o-matic-wordpress-connector", "initialize did not return server info");

  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", method: "notifications/unknown" });
  await delay(100);
  assert(!lines.some((line) => line.id === null), "server responded to an unknown notification");

  send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  const listed = await waitForId(2);
  const names = listed.result?.tools?.map((tool) => tool.name) || [];
  assert(names.includes("wordpress_factory_configure"), "builtin configure tool missing");
  const configureSchema = listed.result.tools.find((tool) => tool.name === "wordpress_factory_configure").inputSchema;
  assert(!Object.hasOwn(configureSchema.properties, "application_password"), "raw secret argument must not be advertised");
  assert(configureSchema.properties.application_password_env && configureSchema.properties.application_password_keychain,
    "configure schema must expose only supported secret reference types");
  assert(names.includes("wp__mcp-adapter-discover-abilities"), "cached forwarded tool missing");
  const builtinTools = listed.result?.tools?.filter((tool) => tool.name.startsWith("wordpress_factory_")) || [];
  assert(builtinTools.length === 7, "expected all seven builtin WordPress connector tools");
  for (const tool of builtinTools) {
    assert(tool.annotations && typeof tool.annotations.readOnlyHint === "boolean", `missing annotations on ${tool.name}`);
    assert(typeof tool.annotations.destructiveHint === "boolean", `missing destructiveHint on ${tool.name}`);
    assert(typeof tool.annotations.idempotentHint === "boolean", `missing idempotentHint on ${tool.name}`);
    assert(typeof tool.annotations.openWorldHint === "boolean", `missing openWorldHint on ${tool.name}`);
  }

  send({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "wordpress_factory_activate_profile", arguments: { profile: "client-a" } },
  });
  const activated = await waitForId(3);
  assert(!activated.error, `activate_profile failed: ${JSON.stringify(activated.error)}`);

  send({ jsonrpc: "2.0", id: 4, method: "tools/list", params: {} });
  const clientListed = await waitForId(4);
  const clientNames = clientListed.result?.tools?.map((tool) => tool.name) || [];
  assert(clientNames.includes("wp__mcp-adapter-get-ability-info"), "activated profile cached tool missing");
  assert(!clientNames.includes("wp__mcp-adapter-discover-abilities"), "previous profile cached tool leaked after activation");

  send({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "wordpress_factory_configure", arguments: { site_url: "not-a-url", username: "admin" } },
  });
  const executionError = await waitForId(5);
  assert(executionError.result?.isError === true, "tool execution errors must set isError=true");
  assert(!executionError.error, "tool execution errors must not become JSON-RPC errors");

  send({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "wordpress_factory_status", arguments: [] } });
  const invalidArguments = await waitForId(6);
  assert(invalidArguments.error?.code === -32602, "malformed tools/call arguments must be a protocol error");

  child.kill();
  console.log("mcp smoke ok");
} finally {
  child.kill();
  rmSync(projectRoot, { recursive: true, force: true });
}

function send(payload) {
  child.stdin.write(`${JSON.stringify(payload)}\n`);
}

async function waitForId(id) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const found = lines.find((line) => line.id === id);
    if (found) return found;
    if (child.exitCode !== null) throw new Error(`server exited early with code ${child.exitCode}: ${stderr}`);
    await delay(20);
  }
  throw new Error(`timed out waiting for response id ${id}. stderr: ${stderr}`);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

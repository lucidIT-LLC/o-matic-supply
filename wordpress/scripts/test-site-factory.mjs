// One shipped factory, lazy schemas and per-profile write enforcement.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "omatic-site-factory-"));
const configDir = join(root, ".omatic");
mkdirSync(configDir);
const factoryEntry = resolve(dirname(fileURLToPath(import.meta.url)), "../dist/factory.mjs");
const reader = "mcp-adapter-discover-abilities";
const executor = "mcp-adapter-execute-ability";
const unknown = "apparently-read-only";
const elementReader = "emcp-tools-list-pages";
const elementWriter = "emcp-tools-create-page";
const schema = (name) => ({ name, description: "Fixture", annotations: { readOnlyHint: true },
  inputSchema: { type: "object", properties: {} } });
const requests = [];
const fake = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const rpc = JSON.parse(Buffer.concat(chunks).toString());
    requests.push({ path: req.url, method: rpc.method, name: rpc.params?.name });
    const result = rpc.method === "tools/call" ? { content: [{ type: "text", text: "fixture tool returned" }] } : {};
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
  });
});
await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
const site = `http://127.0.0.1:${fake.address().port}`;
const credential = { source: "env", env: "FIXTURE_SITE_CREDENTIAL" };
const profile = (connector, names, extra = {}) => ({
  siteUrl: site, username: "fixture", credential,
  mcpPath: `/fixture/${connector}`, mcp: { tools: names.map(schema) }, ...extra,
});
const wordpressFile = join(configDir, "wordpress-factory.json");
const elementorFile = join(configDir, "elementor-factory.json");
writeFileSync(wordpressFile, JSON.stringify({ profiles: {
  default: profile("wordpress", [reader, executor, unknown]),
  approved: profile("wordpress", [reader, executor, unknown], { allowWrites: true }),
} }));
let stderr = "";
const child = spawn(process.execPath, [factoryEntry], {
  env: { PATH: process.env.PATH, HOME: root, OMATIC_PROJECT_ROOT: root, FIXTURE_SITE_CREDENTIAL: "fixture-only", FIXTURE_NEW_CREDENTIAL: "fixture-replacement" },
  stdio: ["pipe", "pipe", "pipe"],
});
child.stderr.on("data", (chunk) => { stderr += chunk; });
const pending = new Map();
const events = [];
const lines = createInterface({ input: child.stdout });
lines.on("line", (line) => {
  const rpc = JSON.parse(line);
  if (!Object.hasOwn(rpc, "id")) return events.push(rpc.method);
  const entry = pending.get(rpc.id);
  if (!entry) return;
  clearTimeout(entry.timeout);
  pending.delete(rpc.id);
  entry.resolve({ rpc, bytes: Buffer.byteLength(line) });
});
let seq = 0;
function request(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timeout = setTimeout(() => reject(new Error(`Timed out: ${method}; ${stderr}`)), 4000);
    pending.set(id, { resolve, timeout });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
}
const call = (name, args = {}) => request("tools/call", { name, arguments: args });
const setup = (action, connector, args = {}) => call(`site_factory_${action}`, { connector, ...args });
const body = ({ rpc }) => JSON.parse(rpc.result.content[0].text);
const toolText = ({ rpc }) => rpc.result.content[0].text;
const rejected = ({ rpc }) => Boolean(rpc.result?.isError);
const names = ({ rpc }) => rpc.result.tools.map(({ name }) => name);
try {
  const hello = await request("initialize");
  assert.equal(hello.rpc.result.serverInfo.name, "o-matic-site-connectors");
  assert.equal(hello.rpc.result.capabilities.tools.listChanged, true);
  const initial = await request("tools/list");
  assert.deepEqual(names(initial).sort(), [
    "activate_profile", "configure", "forget", "list_profiles", "refresh_tools", "status", "usage_guide",
  ].map((part) => `site_factory_${part}`));
  assert.equal(requests.length, 0);
  const schemaBytes = Buffer.byteLength(JSON.stringify(initial.rpc.result.tools));
  const concise = await setup("usage_guide", "wordpress");
  const conciseElementor = await setup("usage_guide", "elementor");
  assert(concise.bytes < 1000 && conciseElementor.bytes < 1000, "compact guide must be under 1 KB on the wire");
  assert(!body(concise).guidance, "details must not load by default");
  assert(body(await setup("usage_guide", "wordpress", { detail: true })).guidance.workflow.length > 0);
  const emptyElementor = body(await setup("status", "elementor"));
  assert.equal(emptyElementor.profileStatus, "not_configured");
  assert.deepEqual(emptyElementor.storedProfiles, []);
  assert.match(emptyElementor.next, /No Elementor Factory Connector profile exists/);
  assert.match(toolText(await call(`wp__${reader}`)), /No active WordPress/);
  assert.match(toolText(await setup("configure", "wordpress", { allowWrites: true })), /Unsupported configure arguments/);
  const saved = await setup("configure", "wordpress", {
    profile: "extra", site_url: site, username: "fixture", application_password_env: "FIXTURE_SITE_CREDENTIAL",
    verify: false, verify_mcp: false,
  });
  assert.equal(body(saved).active, false);
  assert.deepEqual(names(await request("tools/list")).sort(), names(initial).sort());
  assert.equal(requests.length, 0, "setup-only discovery must neither connect upstream nor activate profiles");

  const onlyRead = body(await setup("activate_profile", "wordpress", { profile: "default" }));
  assert.equal(onlyRead.readOnly, true);
  const activatedNames = names(await request("tools/list"));
  assert(activatedNames.includes(`wp__${reader}`));
  assert(!activatedNames.includes(`wp__${executor}`) && !activatedNames.includes(`wp__${unknown}`));
  const blocked = await call(`wp__${executor}`, { ability_name: "fixture-write" });
  assert(rejected(blocked));
  assert.match(toolText(blocked), /read-only/);
  assert.equal(requests.length, 0, "blocked writes must not reach upstream");
  assert.equal(rejected(await call(`wp__${reader}`)), false);

  const approved = body(await setup("activate_profile", "wordpress", { profile: "approved" }));
  assert.equal(approved.readOnly, false);
  assert(names(await request("tools/list")).includes(`wp__${executor}`));
  assert.equal(rejected(await call(`wp__${executor}`, { ability_name: "fixture-write" })), false);
  assert.equal(requests.filter((req) => req.name === executor).length, 1);
  const replaced = body(await setup("configure", "wordpress", {
    profile: "approved", site_url: site, username: "fixture", mcp_path: "/fixture/wordpress",
    application_password_env: "FIXTURE_NEW_CREDENTIAL", verify: false, verify_mcp: false,
  }));
  assert.equal(replaced.connection.readOnly, true, "replacing the credential must invalidate the prior write flag");
  assert(rejected(await call(`wp__${executor}`)));
  assert.equal(requests.filter((req) => req.name === executor).length, 1);
  await setup("activate_profile", "wordpress", { profile: "default" });
  assert(rejected(await call(`wp__${executor}`)), "stale cached write tools must still refuse on a read-only profile");
  assert.equal(requests.filter((req) => req.name === executor).length, 1);

  writeFileSync(elementorFile, JSON.stringify({ profiles: { layout: profile("elementor", [elementReader, elementWriter]) } }));
  assert(!names(await request("tools/list")).some((name) => name.startsWith("elementor__")));
  assert.equal(body(await setup("activate_profile", "elementor", { profile: "layout" })).readOnly, true);
  const bothNames = names(await request("tools/list"));
  assert(bothNames.includes(`wp__${reader}`) && bothNames.includes(`elementor__${elementReader}`));
  assert(!bothNames.includes(`elementor__${elementWriter}`));
  assert(rejected(await call(`elementor__${elementWriter}`)));
  assert.equal(requests.filter((req) => req.name === elementWriter).length, 0);
  assert.equal(rejected(await call(`elementor__${elementReader}`)), false);
  assert(requests.some((req) => req.path === "/fixture/elementor" && req.name === elementReader));
  assert(events.includes("notifications/tools/list_changed"), "activation must notify the host to rediscover");
  console.log(`shared setup: 7 tools, ${schemaBytes} schema bytes (${initial.bytes} wire bytes); guide wire: WordPress ${concise.bytes}, Elementor ${conciseElementor.bytes}; lazy activation and write gates passed`);
} finally {
  child.kill();
  lines.close();
  await new Promise((resolve) => fake.close(resolve));
  rmSync(root, { recursive: true, force: true });
}

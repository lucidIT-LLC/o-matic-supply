// Credential custody tests (task #1013, finding F15).
// The factory file must hold a REFERENCE to the Application Password, never the
// value: an env var name, or a macOS Keychain item. Nothing here touches the real
// Keychain: the connector runs through scripts/fixtures/mock-keychain-connector.mjs.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createMacKeychain } from "../server/lib/mcp-connector.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const harness = join(repoRoot, "scripts", "fixtures", "mock-keychain-connector.mjs");
const fixtureSecret = () => Array.from({ length: 6 }, () => randomBytes(2).toString("hex")).join(" ");
const SECRET_ENV = fixtureSecret();
const SECRET_RAW = fixtureSecret();
const SECRET_LEGACY_A = fixtureSecret();
const SECRET_LEGACY_B = fixtureSecret();
let passed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
}

// ---- 1. the Keychain adapter itself, with a mocked execFile ----------------
{
  const calls = [];
  const keychain = createMacKeychain({
    platform: "darwin",
    execFile: (file, args, options) => {
      calls.push({ file, args, options });
      if (args[0] === "find-generic-password") return "value-read\n";
      return "";
    },
  });
  keychain.set({ service: "svc", account: "acct" }, "a value; $(rm -rf /) `x`");
  assert(calls[0].file === "/usr/bin/security", "security(1) must be called by absolute path");
  assert(
    JSON.stringify(calls[0].args) ===
      JSON.stringify(["add-generic-password", "-U", "-s", "svc", "-a", "acct", "-w", "a value; $(rm -rf /) `x`"]),
    "add-generic-password must pass the value as one argv element"
  );
  assert(!calls[0].options?.shell, "execFile must not run through a shell");
  assert(keychain.get({ service: "svc", account: "acct" }) === "value-read", "get must strip exactly one trailing newline");
  assert(
    JSON.stringify(calls[1].args) === JSON.stringify(["find-generic-password", "-s", "svc", "-a", "acct", "-w"]),
    "find-generic-password argv shape"
  );

  const leaky = createMacKeychain({
    platform: "darwin",
    execFile: (file, args) => {
      const error = new Error(`Command failed: ${file} ${args.join(" ")}`);
      error.status = 44;
      error.stderr = args.join(" ");
      throw error;
    },
  });
  let caught;
  try {
    leaky.set({ service: "svc", account: "acct" }, SECRET_RAW);
  } catch (error) {
    caught = error;
  }
  assert(caught && !JSON.stringify({ m: caught.message, s: caught.stack, e: { ...caught } }).includes(SECRET_RAW), "a failed security(1) call must not carry the value in its error");
  assert(caught.keychainStatus === 44, "the exit status must survive sanitizing");

  let linuxError;
  try {
    createMacKeychain({ platform: "linux", execFile: () => "" }).get({ service: "s", account: "a" });
  } catch (error) {
    linuxError = error;
  }
  assert(linuxError && /not available/.test(linuxError.message), "non-macOS hosts must refuse Keychain access");
  passed += 1;
}

// ---- helpers for the connector subprocess ----------------------------------
function makeProject() {
  const root = mkdtempSync(join(tmpdir(), "omatic-wpf-cred-"));
  mkdirSync(join(root, ".omatic"), { recursive: true });
  return { root, factory: join(root, ".omatic", "wordpress-factory.json"), keychainFile: join(root, "mock-keychain.json") };
}

async function runConnector(project, calls, { platform = "darwin", extraEnv = {} } = {}) {
  const child = spawn(process.execPath, [harness], {
    cwd: repoRoot,
    env: {
      PATH: process.env.PATH,
      HOME: project.root,
      OMATIC_PROJECT_ROOT: project.root,
      MOCK_KEYCHAIN_FILE: project.keychainFile,
      MOCK_KEYCHAIN_PLATFORM: platform,
      ...extraEnv,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const results = [];
  let id = 0;
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n`);
  for (const [name, args] of calls) {
    const callId = ++id;
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: callId, method: "tools/call", params: { name, arguments: args } })}\n`);
    results.push(await waitFor(() => parseLines(stdout).find((line) => line.id === callId), () => stderr));
  }
  child.kill();
  return { results, stdout, stderr };
}

function parseLines(text) {
  return text
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

async function waitFor(fn, stderr) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const found = fn();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timed out; stderr: ${stderr()}`);
}

function text(result) {
  return result.result?.content?.[0]?.text || JSON.stringify(result.error || {});
}

function payload(result) {
  return JSON.parse(text(result));
}

function hasPasswordKey(file) {
  return Object.values(JSON.parse(readFileSync(file, "utf8")).profiles || {}).some((p) => "applicationPassword" in p);
}

// ---- 2. configure with application_password_env writes no secret -----------
{
  const project = makeProject();
  try {
    // Configure alone, then read the file before any later load can tidy it.
    const run = await runConnector(
      project,
      [
        [
          "wordpress_factory_configure",
          { site_url: "https://example.com", username: "admin", application_password_env: "CLIENT_APP_PASSWORD", verify: false, verify_mcp: false },
        ],
      ],
      { extraEnv: { CLIENT_APP_PASSWORD: SECRET_ENV } }
    );
    const configured = payload(run.results[0]);
    assert(configured.ok === true, `configure(env) failed: ${text(run.results[0])}`);
    const fileText = readFileSync(project.factory, "utf8");
    assert(!fileText.includes(SECRET_ENV), "configure(env) wrote the secret value to the factory file");
    assert(!hasPasswordKey(project.factory), "configure(env) wrote an applicationPassword key");
    const stored = JSON.parse(fileText).profiles.default;
    assert(stored.credential?.source === "env" && stored.credential.env === "CLIENT_APP_PASSWORD", "configure(env) must store the env var name");
    assert(!existsSync(project.keychainFile) || !readFileSync(project.keychainFile, "utf8").includes("add-generic-password"), "configure(env) must not write the Keychain");
    const statusRun = await runConnector(project, [["wordpress_factory_status", {}]], { extraEnv: { CLIENT_APP_PASSWORD: SECRET_ENV } });
    const status = payload(statusRun.results[0]);
    assert(status.ready === true, `status(env) must be ready: ${text(statusRun.results[0])}`);
    assert(status.connection.credential.storedIn === "environment" && status.connection.credential.set === true, "status must identify the credential type and availability");
    for (const r of [run, statusRun]) {
      assert(!r.stdout.includes(SECRET_ENV) && !r.stderr.includes(SECRET_ENV), "the env secret appeared in connector output");
      assert(!r.stdout.includes("CLIENT_APP_PASSWORD") && !r.stderr.includes("CLIENT_APP_PASSWORD"), "the profile reference appeared in connector output");
    }
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 3. Legacy raw arguments are refused before any file or Keychain work ----
{
  const project = makeProject();
  try {
    const setup = { site_url: "https://example.com", username: "admin", verify: false, verify_mcp: false };
    const run = await runConnector(project, [
      ["wordpress_factory_configure", { ...setup, application_password: SECRET_RAW }],
      ["wordpress_factory_configure", { ...setup, application_password: SECRET_RAW, application_password_env: "CLIENT_APP_PASSWORD" }],
      ["wordpress_factory_configure", { ...setup, application_password_env: SECRET_RAW }],
      ["wordpress_factory_configure", { ...setup, application_password_env: SECRET_RAW.replaceAll(" ", "") }],
      ["wordpress_factory_configure", { ...setup, application_password_env: "CLIENT_APP_PASSWORD", password: SECRET_RAW }],
      ["wordpress_factory_configure", { ...setup, site_url: `https://admin:${encodeURIComponent(SECRET_RAW)}@example.com`, application_password_env: "CLIENT_APP_PASSWORD" }],
      ["wordpress_factory_configure", { ...setup, rest_api_root: `https://admin:${encodeURIComponent(SECRET_RAW)}@example.com/wp-json/`, application_password_env: "CLIENT_APP_PASSWORD" }],
      ["wordpress_factory_configure", { ...setup, application_password_keychain: true, application_password_env: "CLIENT_APP_PASSWORD" }],
      ["wordpress_factory_configure", setup],
    ], { extraEnv: { CLIENT_APP_PASSWORD: SECRET_ENV } });
    for (const result of run.results) assert(result.result?.isError, "raw/unsafe or ambiguous credential inputs must be rejected");
    assert(!existsSync(project.factory) && !existsSync(project.keychainFile), "refused configure must not touch the profile or Keychain");
    for (const value of [SECRET_RAW, encodeURIComponent(SECRET_RAW), SECRET_RAW.replaceAll(" ", "")]) {
      assert(!run.stdout.includes(value) && !run.stderr.includes(value), "the refused raw secret appeared in connector output");
    }
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 4. The Keychain option references an existing scoped item only -------
{
  const project = makeProject();
  try {
    const key = "o-matic.wordpress-connector|client/admin@example.com";
    writeFileSync(project.keychainFile, JSON.stringify({ items: { [key]: SECRET_RAW }, calls: [] }), { mode: 0o600 });
    const run = await runConnector(project, [
      ["wordpress_factory_configure", { profile: "client", site_url: "https://example.com", username: "admin", application_password_keychain: true, verify: false, verify_mcp: false }],
      ["wordpress_factory_configure", { profile: "other", site_url: "https://example.com", username: "admin", application_password_keychain: true, verify: false, verify_mcp: false }],
      ["wordpress_factory_list_profiles", {}],
    ]);
    const configured = payload(run.results[0]);
    assert(configured.ok && configured.passwordSource === "keychain" && !configured.secretWrittenToFile, "existing Keychain item must configure");
    assert(run.results[1].result?.isError && /Provision that item outside/.test(text(run.results[1])), "a missing scoped item must not be created");
    const fileText = readFileSync(project.factory, "utf8");
    assert(!fileText.includes(SECRET_RAW) && !hasPasswordKey(project.factory), "Keychain secret must not be stored in the profile");
    const file = JSON.parse(fileText);
    assert(!file.profiles.other, "missing Keychain reference must not save a profile");
    const ref = file.profiles.client.credential;
    assert(ref.source === "keychain" && `${ref.service}|${ref.account}` === key, "profile must store the scoped reference only");
    const mock = JSON.parse(readFileSync(project.keychainFile, "utf8"));
    assert(mock.calls.length === 2 && mock.calls.every((c) => c.args[0] === "find-generic-password"), "configure may read the existing item but never write to Keychain");
    assert(payload(run.results[2]).profiles.client.credential.storedIn === "macos_keychain", "list_profiles should show the reference type");
    assert(!run.stdout.includes(SECRET_RAW) && !run.stderr.includes(SECRET_RAW), "the stored secret appeared in output");
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 5. Status names saved profiles even when the default is absent -------
{
  const project = makeProject();
  try {
    const credential = { source: "env", env: "CLIENT_APP_PASSWORD" };
    writeFileSync(project.factory, JSON.stringify({
      profiles: {
        "client-sample": { siteUrl: "https://example.com", username: "fixture-editor", credential },
        "another-profile": { siteUrl: "https://elsewhere.example", username: "another-editor", credential: {
          source: "keychain", service: "o-matic.wordpress-connector", account: "another-profile/another-editor@elsewhere.example",
        } },
      },
    }), { mode: 0o600 });
    const before = readFileSync(project.factory, "utf8");
    const run = await runConnector(project, [
      ["wordpress_factory_status", { verify: true, verify_mcp: true }],
      ["wordpress_factory_status", { profile: "client-sample" }],
      ["wordpress_factory_status", {}],
    ], { extraEnv: { CLIENT_APP_PASSWORD: SECRET_ENV } });
    const unselected = payload(run.results[0]);
    assert(unselected.profile === "default" && !unselected.configured && !unselected.ready && unselected.profileStatus === "selection_required", "an absent default must be distinguished from no saved profiles");
    assert(JSON.stringify(unselected.storedProfiles) === '["another-profile","client-sample"]' && typeof unselected.next === "string", "status must name saved profiles and explain selection");
    assert(!unselected.verify && !unselected.mcp && !existsSync(project.keychainFile), "unselected profiles must not be resolved or probed");
    const selected = payload(run.results[1]);
    assert(selected.profile === "client-sample" && selected.profileStatus === "ready" && selected.ready, "explicit named status must still work");
    assert(payload(run.results[2]).profile === "default" && readFileSync(project.factory, "utf8") === before, "status must not switch or rewrite profiles");
    assert(!run.stdout.includes(SECRET_ENV) && !run.stderr.includes(SECRET_ENV), "status must never reveal a stored credential");
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 6. a legacy plaintext file migrates on load, silently -----------------
{
  const project = makeProject();
  try {
    writeFileSync(
      project.factory,
      JSON.stringify({
        version: 1,
        connector: "wordpress",
        profiles: {
          default: { siteUrl: "https://a.example", username: "admin", applicationPassword: SECRET_LEGACY_A, mcpPath: "/wp-json/mcp/x" },
          clientb: { siteUrl: "https://b.example", username: "editor", applicationPassword: SECRET_LEGACY_B, mcpPath: "/wp-json/mcp/x" },
        },
      }),
      { mode: 0o600 }
    );
    const run = await runConnector(project, [
      ["wordpress_factory_status", { profile: "clientb" }],
      ["wordpress_factory_list_profiles", {}],
    ]);
    const status = payload(run.results[0]);
    assert(status.ready === true, `migrated profile must resolve: ${text(run.results[0])}`);
    assert(
      JSON.stringify(status.credentialMigration?.migratedToKeychain?.sort()) === JSON.stringify(["clientb", "default"]),
      `status must report both profiles migrated: ${text(run.results[0])}`
    );
    const fileText = readFileSync(project.factory, "utf8");
    assert(!hasPasswordKey(project.factory), "legacy file still has an applicationPassword key after load");
    assert(!fileText.includes(SECRET_LEGACY_A) && !fileText.includes(SECRET_LEGACY_B), "legacy secret still in the factory file");
    const leftovers = readdirSync(join(project.root, ".omatic")).filter((f) => f.endsWith(".tmp"));
    assert(leftovers.length === 0, "atomic rewrite left a temp file behind");
    const mock = JSON.parse(readFileSync(project.keychainFile, "utf8"));
    assert(mock.items["o-matic.wordpress-connector|default/admin@a.example"] === SECRET_LEGACY_A, "legacy A not in Keychain");
    assert(mock.items["o-matic.wordpress-connector|clientb/editor@b.example"] === SECRET_LEGACY_B, "legacy B not in Keychain");
    for (const secret of [SECRET_LEGACY_A, SECRET_LEGACY_B]) {
      assert(!run.stdout.includes(secret) && !run.stderr.includes(secret), "a legacy secret appeared in connector output");
    }
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 7. a missing Keychain item gives a clear error ------------------------
{
  const project = makeProject();
  try {
    writeFileSync(
      project.factory,
      JSON.stringify({
        version: 1,
        profiles: {
          default: {
            siteUrl: "https://example.com",
            username: "admin",
            credential: { source: "keychain", service: "o-matic.wordpress-connector", account: "default/admin@example.com" },
          },
        },
      })
    );
    const run = await runConnector(project, [["wordpress_factory_status", {}]]);
    const status = payload(run.results[0]);
    assert(status.ready === false, "a profile whose Keychain item is gone must not be ready");
    assert(/Keychain item was not found/.test(status.credentialError || ""), "missing item error must name the setup problem");
    assert(!run.stdout.includes("default/admin@example.com") && !run.stderr.includes("default/admin@example.com"),
      "missing item error must not reveal the scoped Keychain reference");
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 8. non-macOS: env only, and the error says so --------------------------
{
  const project = makeProject();
  try {
    const run = await runConnector(
      project,
      [
        ["wordpress_factory_configure", { site_url: "https://example.com", username: "admin", application_password: SECRET_RAW, verify: false, verify_mcp: false }],
        ["wordpress_factory_configure", { site_url: "https://example.com", username: "admin", application_password_env: "UNSET_VAR", verify: false, verify_mcp: false }],
        ["wordpress_factory_configure", { site_url: "https://example.com", username: "admin", application_password_keychain: true, verify: false, verify_mcp: false }],
      ],
      { platform: "linux" }
    );
    assert(run.results[0].result?.isError === true && /environment variable/.test(text(run.results[0])), "non-macOS raw password must be refused with an env hint");
    assert(run.results[1].result?.isError === true && /environment variables are the only credential source/.test(text(run.results[1])), "non-macOS unset env must say env only");
    assert(run.results[2].result?.isError === true && /environment variables are the only credential source/.test(text(run.results[2])), "non-macOS Keychain reference must be refused");
    assert(!existsSync(project.factory), "a refused configure must not write the factory file");
    assert(!run.stdout.includes(SECRET_RAW) && !run.stderr.includes(SECRET_RAW), "refused raw secret appeared in output");
    passed += 1;
  } finally {
    rmSync(project.root, { recursive: true, force: true });
  }
}

// ---- 9. Optional live diagnostics do not echo credential material --------
{
  const project = makeProject();
  const authEncoding = Buffer.from(`fixture-editor:${SECRET_ENV}`).toString("base64");
  const fixture = createServer((req, res) => {
    if (req.method === "HEAD") return res.end();
    if (req.method === "POST") {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const rpc = JSON.parse(Buffer.concat(chunks).toString());
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id,
          error: { code: -32603, message: `Fixture verification error: ${SECRET_ENV}; ${authEncoding}` } }));
      });
      return;
    }
    if (req.url.startsWith("/wp-json/wp/v2/users/me")) {
      res.statusCode = 401;
      return res.end(`Fixture verification error: ${SECRET_ENV}; ${authEncoding}`);
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ namespaces: ["wp/v2"] }));
  });
  await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
  try {
    const localUrl = `http://127.0.0.1:${fixture.address().port}`;
    writeFileSync(project.factory, JSON.stringify({
      profiles: { sample: {
        siteUrl: localUrl, username: "fixture-editor", restApiRoot: `${localUrl}/wp-json/`,
        credential: { source: "env", env: "CLIENT_APP_PASSWORD" },
      } },
    }), { mode: 0o600 });
    const run = await runConnector(project, [
      ["wordpress_factory_status", { profile: "sample", verify: true, verify_mcp: true }],
      ["wordpress_factory_configure", {
        profile: "setup", site_url: localUrl, username: "fixture-editor",
        rest_api_root: `${localUrl}/wp-json/`, application_password_env: "CLIENT_APP_PASSWORD",
        verify: false, verify_mcp: true,
      }],
    ], { extraEnv: { CLIENT_APP_PASSWORD: SECRET_ENV } });
    const status = payload(run.results[0]);
    assert(status.ready && status.verify?.ok === false && /401/.test(status.verify.error), "REST status should report the failure without its body");
    assert(status.mcp?.ok === false && /\[redacted\]/.test(status.mcp.error), "MCP status should keep the useful error with credential data redacted");
    assert(run.results[1].result?.isError && /\[redacted\]/.test(text(run.results[1])), "configure errors must not echo credentials either");
    assert(!run.stdout.includes(SECRET_ENV) && !run.stderr.includes(SECRET_ENV)
      && !run.stdout.includes(authEncoding) && !run.stderr.includes(authEncoding), "verification output leaked credential material");
    assert(!JSON.parse(readFileSync(project.factory)).profiles.setup, "failed verification must not save the profile");
    passed += 1;
  } finally {
    await new Promise((resolve) => fixture.close(resolve));
    rmSync(project.root, { recursive: true, force: true });
  }
}

console.log(`credential tests ok (${passed}/9)`);

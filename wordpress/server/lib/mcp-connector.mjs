import { createInterface } from "node:readline";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const DEFAULT_PROFILE = "default";
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";
const TOOL_CACHE_MS = 10000;
const DEFAULT_TOOL_CALLS_PER_MINUTE = 120;
const DEFAULT_RESPONSE_BODY_LIMIT_BYTES = 2 * 1024 * 1024;
const SECURITY_BIN = "/usr/bin/security";
const KEYCHAIN_ITEM_NOT_FOUND = 44; // security(1) exit status for errSecItemNotFound, measured on macOS 27.2.

// macOS Keychain access through security(1). execFileSync never spawns a
// shell, so the password travels as one argv element and is never parsed.
// Every failure is rethrown as a NEW error carrying only the exit status: the
// original error's message quotes the full command line (the password
// included) and its stdout is the password on a successful read.
export function createMacKeychain({ execFile = execFileSync, platform = process.platform, securityPath = SECURITY_BIN } = {}) {
  const available = platform === "darwin";
  function run(args) {
    if (!available) throw keychainError(`the macOS Keychain is not available on this host (platform ${platform})`, null);
    try {
      return execFile(securityPath, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000, windowsHide: true });
    } catch (error) {
      const status = typeof error?.status === "number" ? error.status : null;
      throw keychainError(status === null ? "security(1) could not be run" : `security(1) exited ${status}`, status);
    }
  }
  return {
    available,
    platform,
    get({ service, account }) {
      const out = String(run(["find-generic-password", "-s", service, "-a", account, "-w"]));
      return out.endsWith("\n") ? out.slice(0, -1) : out;
    },
    set({ service, account }, value) {
      run(["add-generic-password", "-U", "-s", service, "-a", account, "-w", String(value)]);
    },
  };
}

function keychainError(message, status) {
  const error = new Error(message);
  error.keychainStatus = status;
  return error;
}

const SETUP_TOOLS = new Set(["configure", "status", "forget", "list_profiles", "activate_profile", "refresh_tools", "usage_guide"]);
const SHARED_TOOL_BASE = "site_factory";
const READ_TOOLS = {
  // Exact names from the WordPress MCP Adapter. execute-ability is never read-only.
  wordpress: new Set([
    "mcp-adapter-discover-abilities", "mcp-adapter-get-ability-info",
    "mcp_adapter_discover_abilities", "mcp_adapter_get_ability_info",
    "mcp-adapter/discover-abilities", "mcp-adapter/get-ability-info",
  ]),
  elementor: new Set([
    "emcp-tools-detect-elementor-version", "emcp-tools-list-widgets",
    "emcp-tools-get-widget-schema", "emcp-tools-get-container-schema",
    "emcp-tools-list-pages", "emcp-tools-get-page-structure",
    "emcp-tools-get-element-settings", "emcp-tools-export-page",
    "emcp-tools-list-templates", "emcp-tools-list-changes",
  ]),
};

export function createConnectorServer(options) {
  const shared = Array.isArray(options);
  const runtimes = (shared ? options : [options]).map((entry) => createConnectorRuntime(entry, shared));
  if (process.argv.includes("--self-test")) {
    for (const runtime of runtimes) runtime.selfTest();
    process.exit(0);
  }
  const pendingChanges = new Set();
  const sharedTools = shared ? sharedBuiltinTools(runtimes.map(({ config }) => config.connectorName)) : [];
  async function route(message) {
    if (!shared) return runtimes[0].route(message);
    if (message.id === undefined) return null;
    if (message.method === "initialize") {
      return { jsonrpc: "2.0", id: message.id, result: {
        protocolVersion: message.params?.protocolVersion || DEFAULT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "o-matic-site-connectors", version: runtimes[0].config.version },
        instructions: "WordPress and Elementor share site_factory setup. Activate a saved profile before using its site tools. Profiles are read-only unless the operator explicitly enabled writes.",
      } };
    }
    if (message.method === "tools/list") {
      const lists = await Promise.all(runtimes.map((runtime) => runtime.discoverForwardedTools()));
      return { jsonrpc: "2.0", id: message.id, result: {
        tools: [...sharedTools, ...lists.flatMap(({ tools }) => tools)],
        _meta: { connectors: Object.fromEntries(runtimes.map(({ config }, index) => [config.connectorName, lists[index].meta])) },
      } };
    }
    if (message.method === "tools/call") {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (typeof name !== "string" || !isRecord(args)) return invalidToolCall(message.id, "A tool name and argument object are required.");
      if (name.startsWith(`${SHARED_TOOL_BASE}_`)) {
        const action = name.slice(SHARED_TOOL_BASE.length + 1);
        if (!SETUP_TOOLS.has(action)) return invalidToolCall(message.id, "Unknown site setup tool.");
        const runtime = runtimes.find(({ config }) => config.connectorName === args.connector);
        if (!runtime) return invalidToolCall(message.id, "Choose the wordpress or elementor connector.");
        const { connector, ...forwardedArgs } = args;
        const result = await runtime.route({ ...message, params: {
          name: `${runtime.config.toolBase}_${action}`, arguments: forwardedArgs,
        } });
        if (result && !result.error && !result.result?.isError && ["configure", "activate_profile", "forget", "refresh_tools"].includes(action)) {
          pendingChanges.add(message.id);
        }
        return result;
      }
      const runtime = runtimes.find(({ config }) => name.startsWith(config.forwardPrefix));
      if (runtime) return runtime.route(message);
      return invalidToolCall(message.id, "Unknown site tool. Use the names returned by tools/list.");
    }
    return runtimes[0].route(message);  // ping, notifications, protocol refusal
  }

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const raw = line.trim();
    if (!raw) return;
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      writeJson({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } });
      return;
    }
    try {
      const response = await route(message);
      if (response) writeJson(response);
      if (pendingChanges.delete(message.id)) writeJson({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
    } catch (error) {
      if (message.id === undefined) return;
      writeJson({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32603, message: safeErrorMessage(error) } });
    }
  });
}

function sharedBuiltinTools(connectorNames) {
  return createBuiltinTools({
    displayName: "Site Connector",
    upstreamLabel: "WordPress or Elementor",
    toolBase: SHARED_TOOL_BASE,
    defaultMcpPath: "the connector's default",
    factoryFileName: "<connector>-factory.json",
    verifyMcpOnConfigure: true,
  }).map((tool) => ({
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        connector: { type: "string", enum: connectorNames, description: "Which site connector this action targets." },
        ...tool.inputSchema.properties,
      },
      required: ["connector", ...(tool.inputSchema.required || [])],
    },
  }));
}

function createConnectorRuntime(options, shared) {
  const config = normalizeOptions(options);
  if (shared) config.toolBase = SHARED_TOOL_BASE;
  const requestTimeoutMs = parseTimeoutMs(envValue(config.env.timeoutMs), 15000);
  const toolCallsPerMinute = parsePositiveInteger(envValue(config.env.toolCallsPerMinute), DEFAULT_TOOL_CALLS_PER_MINUTE);
  const responseBodyLimitBytes = parsePositiveInteger(envValue(config.env.responseBodyLimitBytes), DEFAULT_RESPONSE_BODY_LIMIT_BYTES);
  const upstreamProtocolVersion = envValue("MCP_PROTOCOL_VERSION") || DEFAULT_PROTOCOL_VERSION;
  const builtinTools = createBuiltinTools(config);
  const initialName = envValue(config.env.profile);
  const state = {
    initialized: false,
    sessionId: "",
    upstreamInitializedKey: "",
    toolCache: null,
    toolCallTimes: [],
    profile: initialName ? cleanProfileName(initialName) : DEFAULT_PROFILE,
    selected: initialName ? { name: cleanProfileName(initialName), configPath: null } : null,
    secretCache: new Map(),
    migrationNotes: new Map(),
  };
  const keychain = config.keychain || createMacKeychain();
  return { config, route, discoverForwardedTools, selfTest: () => runSelfTest(config, state) };

  async function route(message) {
    if (message.id === undefined && message.method !== "notifications/initialized") return null;
    if (message.method === "initialize") return initialize(message);
    if (message.method === "notifications/initialized") return null;
    if (message.method === "ping") return { jsonrpc: "2.0", id: message.id, result: {} };
    if (message.method === "tools/list") return listTools(message);
    if (message.method === "tools/call") return callTool(message);
    if (message.id === undefined) return null;

    return {
      jsonrpc: "2.0",
      id: message.id ?? null,
      error: { code: -32601, message: `Unsupported method: ${message.method}` },
    };
  }

  function initialize(message) {
    state.initialized = true;
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: protocolVersion(message),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: config.serverName, version: config.version },
        instructions: connectorInstructions(config),
      },
    };
  }

  async function discoverForwardedTools() {
    const active = loadActiveConfig({ allowMissing: true });
    const meta = {};
    let tools = [];
    if (active.profile) {
      try {
        const secret = secretFor(active.profile);
        tools = maskCredential((await getUpstreamTools(active.profile)).filter((tool) =>
          canUseSiteTool(active.profile, tool.name.slice(config.forwardPrefix.length))), secret, active.profile.username);
        meta.status = "active";
        meta.profile = active.name;
        meta.readOnly = active.profile.allowWrites !== true;
      } catch (error) {
        meta.status = "discovery_failed";
        meta.profile = active.name;
        meta.reason = sanitizeProfileError(error, active.profile);
      }
    } else {
      meta.status = "inactive";
      meta.next = `Use ${config.toolBase}_status, then explicitly activate a saved profile.`;
    }
    return { tools, meta };
  }

  async function listTools(message) {
    const { tools, meta } = await discoverForwardedTools();
    return { jsonrpc: "2.0", id: message.id, result: { tools: [...builtinTools, ...tools], _meta: meta } };
  }

  function canUseSiteTool(profile, name) {
    return profile.allowWrites === true || Boolean(READ_TOOLS[config.connectorName]?.has(name));
  }

  function sanitizeProfileError(error, profile) {
    let secret;
    try { secret = secretFor(profile); } catch { /* The credential itself failed to resolve. */ }
    return safeErrorMessage(maskCredential(error?.message, secret, profile.username));
  }

  async function callTool(message) {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};

    if (typeof name !== "string" || !name.trim()) return invalidToolCall(message.id, "tools/call requires a non-empty string params.name.");
    if (!isRecord(args)) return invalidToolCall(message.id, "tools/call params.arguments must be an object when provided.");

    if (!consumeToolCall()) {
      return toolErrorResult(message.id, `Tool-call rate limit reached (${toolCallsPerMinute} calls per minute). Wait and retry.`);
    }

    try {
      if (name === `${config.toolBase}_configure`) return textResult(message.id, await configureProfile(args));
      if (name === `${config.toolBase}_status`) return textResult(message.id, await statusProfile(args));
      if (name === `${config.toolBase}_forget`) return textResult(message.id, forgetProfile(args));
      if (name === `${config.toolBase}_list_profiles`) return textResult(message.id, listProfiles(args));
      if (name === `${config.toolBase}_activate_profile`) return textResult(message.id, activateProfile(args));
      if (name === `${config.toolBase}_refresh_tools`) return textResult(message.id, await refreshTools(args));
      if (name === `${config.toolBase}_usage_guide`) return textResult(message.id, usageGuide(args));

      if (!name.startsWith(config.forwardPrefix)) {
        return invalidToolCall(message.id, `Unknown tool "${name}". ${config.upstreamLabel} tools use the ${config.forwardPrefix} prefix.`);
      }

      const active = loadActiveConfig({ allowMissing: false });
      const upstreamName = name.slice(config.forwardPrefix.length);
      if (!canUseSiteTool(active.profile, upstreamName)) {
        return toolErrorResult(message.id, "This profile is read-only. The operator must explicitly enable writes for this saved profile before running this operation.");
      }
      try {
        const secret = secretFor(active.profile);
        await ensureUpstreamInitialized(active.profile);
        const forwarded = maskCredential(await forwardToUpstreamMcp(active.profile, {
          jsonrpc: "2.0",
          id: message.id,
          method: "tools/call",
          params: {
            ...message.params,
            name: upstreamName,
          },
        }), secret, active.profile.username);
        if (forwarded?.error) return toolErrorResult(message.id, safeErrorMessage(forwarded.error.message));
        if (!forwarded?.result) return toolErrorResult(message.id, `${config.upstreamLabel} returned no tool result.`);
        return { ...forwarded, id: message.id };
      } catch (error) {
        return toolErrorResult(message.id, sanitizeProfileError(error, active.profile));
      }
    } catch (error) {
      return toolErrorResult(message.id, safeErrorMessage(error));
    }
  }

  function consumeToolCall() {
    const cutoff = Date.now() - 60_000;
    state.toolCallTimes = state.toolCallTimes.filter((timestamp) => timestamp > cutoff);
    if (state.toolCallTimes.length >= toolCallsPerMinute) return false;
    state.toolCallTimes.push(Date.now());
    return true;
  }

  async function configureProfile(args) {
    // The host may ignore additionalProperties; refuse legacy raw secret
    // arguments before touching the Keychain, the profile file, or the site.
    if (Object.hasOwn(args, "application_password")) {
      throw new Error("Raw Application Passwords are not accepted. Use application_password_env (an environment variable name) or reference a pre-provisioned macOS Keychain item.");
    }
    const fields = builtinTools.find(({ name }) => name === `${config.toolBase}_configure`).inputSchema.properties;
    if (Object.keys(args).some((key) => !Object.hasOwn(fields, key))) {
      throw new Error("Unsupported configure arguments. Use the published fields and a secret reference.");
    }
    const profileName = cleanProfileName(args.profile || state.profile);
    const siteUrl = requireCredentialFreeUrl(normalizeSiteUrl(requiredString(args.site_url, "site_url")));
    const restApiRoot = normalizeOptionalUrl(args.rest_api_root);
    if (restApiRoot) requireCredentialFreeUrl(restApiRoot);
    const username = requiredString(args.username, "username");
    const credential = resolveCredentialReference(args, { profileName, siteUrl, username });
    // An unrecognized string could be the password itself, not an env name.
    // Do not repeat a new credential reference in the setup error.
    const secret = credential.source === "env" ? envValue(credential.env) : secretFor({ credential });
    if (!secret) throw new Error(`The referenced environment variable is unset or a placeholder.${envOnlyHint()}`);
    const mcpPath = normalizePath(args.mcp_path || config.defaultMcpPath, config.defaultMcpPath);
    const verify = args.verify !== false;
    const verifyMcp = args.verify_mcp ?? config.verifyMcpOnConfigure;
    const configPath = resolveConfigPath(args.factory_root);
    const now = new Date().toISOString();
    // Keep only the reference in the profile, even during verification.
    const profile = {
      siteUrl,
      username,
      credential,
      mcpPath,
      restApiRoot,
      createdAt: now,
      updatedAt: now,
    };

    try {
      if (verify) {
        const verification = maskCredential(await verifyWordPressRest(profile), secret, username);
        profile.restApiRoot = verification.restApiRoot;
        profile.wordpressVersion = verification.wordpressVersion || null;
        profile.lastVerifiedAt = now;
      }
      if (verifyMcp && !profile.restApiRoot) {
        const discovery = await discoverRestApi(profile);
        profile.restApiRoot = discovery.restApiRoot;
        profile.wordpressVersion = extractWordPressVersion(discovery.index);
      }
      if (verifyMcp) {
        const mcpVerification = maskCredential(await verifyMcpSurface(profile), secret, username);
        if (mcpVerification.requiredCapabilitiesMissing.length) {
          throw new Error(
            `${config.upstreamLabel} is reachable, but required capabilities are missing: ${mcpVerification.requiredCapabilitiesMissing.join(", ")}.`
          );
        }
        profile.mcp = {
          verifiedAt: now,
          ...mcpVerification,
        };
      }
    } catch (error) {
      throw new Error(maskCredential(error?.message || "Credential verification failed.", secret, username));
    }

    const file = loadFactoryInfo(configPath);
    const existing = file.profiles?.[profileName];
    file.version = 1;
    file.connector = config.connectorName;
    file.profiles = file.profiles || {};
    file.profiles[profileName] = storedProfile({
      ...profile,
      ...(existing?.allowWrites === true && sameWriteTarget(existing, profile) ? { allowWrites: true } : {}),
      createdAt: existing?.createdAt || now,
    });
    persistFactoryInfo(configPath, file);
    ensureFactoryInfoGitignore(configPath);
    resetUpstreamCache();

    return JSON.stringify(
      {
        ok: true,
        saved: true,
        active: state.selected?.name === profileName
          && (state.selected.configPath || resolveConfigPath()) === configPath,
        configPath,
        profile: profileName,
        verify,
        verifyMcp,
        passwordSource: credential.source === "env" ? `env:${credential.env}` : credential.source,
        secretWrittenToFile: false,
        connection: redactProfile(file.profiles[profileName]),
        ...migrationReport(configPath),
      },
      null,
      2
    );
  }

  async function statusProfile(args) {
    const profileName = cleanProfileName(args.profile || state.profile);
    const configPath = selectedConfigPath(args.factory_root);
    const file = loadFactoryInfo(configPath);
    const env = args.profile ? null : envProfile();
    const profile = env || file.profiles?.[profileName];
    const source = env ? "environment" : "factory_info";
    const storedProfiles = Object.keys(file.profiles || {}).sort();
    const activeProfile = env ? "environment" : state.selected && (state.selected.configPath || resolveConfigPath()) === configPath
      && Object.hasOwn(file.profiles || {}, state.selected.name) ? state.selected.name : null;
    let credentialError = null;
    let secret = null;
    if (profile) {
      try {
        secret = secretFor(profile);
      } catch (error) {
        credentialError = safeErrorMessage(error);
      }
    }
    const ready = Boolean(profile && hasRequiredProfile(profile) && !credentialError);
    const profileStatus = ready ? "ready" : profile ? "profile_not_ready"
      : storedProfiles.length ? "selection_required" : "not_configured";
    const payload = {
      ok: Boolean(profile),
      configured: Boolean(profile),
      ready,
      profileStatus,
      storedProfiles,
      activeProfile,
      readOnly: profile ? profile.allowWrites !== true : null,
      ...(profileStatus === "selection_required" ? {
        next: `Pass profile to ${config.toolBase}_status to inspect a stored profile, or use ${config.toolBase}_activate_profile to select it.`,
      } : profileStatus === "not_configured" ? {
        next: `No ${config.displayName} profile exists. Configure one with ${config.toolBase}_configure.`,
      } : {}),
      source: profile ? source : null,
      configPath,
      profile: profileName,
      connector: config.connectorName,
      connection: profile ? redactProfile(profile) : null,
      ...(credentialError ? { credentialError } : {}),
      ...migrationReport(configPath),
    };

    if (profile && args.verify === true) {
      try {
        payload.verify = maskCredential(await verifyWordPressRest(profile), secret, profile.username);
      } catch (error) {
        payload.verify = { ok: false, error: safeErrorMessage(maskCredential(error?.message, secret, profile.username)) };
      }
    }
    if (profile && args.verify_mcp === true) {
      try {
        payload.mcp = maskCredential(await verifyMcpSurface(profile), secret, profile.username);
      } catch (error) {
        payload.mcp = { ok: false, error: safeErrorMessage(maskCredential(error?.message, secret, profile.username)) };
      } finally {
        resetUpstreamCache();
      }
    }

    return JSON.stringify(payload, null, 2);
  }

  function forgetProfile(args) {
    const profileName = cleanProfileName(args.profile || state.profile);
    const configPath = resolveConfigPath(args.factory_root);
    const file = loadFactoryInfo(configPath);
    const removedProfile = file.profiles?.[profileName];
    const existed = Boolean(removedProfile);
    if (existed) {
      delete file.profiles[profileName];
      persistFactoryInfo(configPath, file);
      if (state.selected?.name === profileName && selectedConfigPath() === configPath) {
        state.selected = null;
        state.profile = DEFAULT_PROFILE;
      }
    }
    resetUpstreamCache();
    // The Keychain item is left in place on purpose: another project's profile
    // can reference the same item, and deleting a credential is not undoable.
    const keychainItemRetained =
      removedProfile?.credential?.source === "keychain"
        ? { service: removedProfile.credential.service, account: removedProfile.credential.account }
        : undefined;
    return JSON.stringify({ ok: true, removed: existed, configPath, profile: profileName, keychainItemRetained }, null, 2);
  }

  function listProfiles(args) {
    const configPath = resolveConfigPath(args.factory_root);
    const file = loadFactoryInfo(configPath);
    const profiles = Object.fromEntries(
      Object.entries(file.profiles || {}).map(([name, profile]) => [name, redactProfile(profile)])
    );
    return JSON.stringify({ ok: true, configPath, connector: config.connectorName, profiles, ...migrationReport(configPath) }, null, 2);
  }

  function activateProfile(args) {
    const profileName = cleanProfileName(args.profile);
    const configPath = resolveConfigPath(args.factory_root);
    const env = envProfile();
    if (env) {
      throw new Error(`Environment configuration is active for ${config.displayName}; unset ${config.env.siteUrl} before switching stored profiles.`);
    }
    const file = loadFactoryInfo(configPath);
    const profile = file.profiles?.[profileName];
    if (!profile) throw new Error(`${config.displayName} profile "${profileName}" was not found at ${configPath}.`);
    requiredProfile(profile);
    secretFor(profile);
    state.profile = profileName;
    state.selected = { name: profileName, configPath };
    resetUpstreamCache();
    return JSON.stringify({
      ok: true, activeProfile: state.profile, configPath, readOnly: profile.allowWrites !== true,
      connection: redactProfile(profile),
    }, null, 2);
  }

  async function refreshTools(args) {
    const profileName = cleanProfileName(args.profile || state.profile);
    const configPath = resolveConfigPath(args.factory_root);
    const env = envProfile();
    const file = loadFactoryInfo(configPath);
    const profile = env || file.profiles?.[profileName];
    if (!profile) throw new Error(`${config.displayName} profile "${profileName}" was not found at ${configPath}.`);
    let mcp;
    try {
      mcp = maskCredential(await verifyMcpSurface(profile), secretFor(profile), profile.username);
    } catch (error) {
      throw new Error(sanitizeProfileError(error, profile));
    }
    if (mcp.requiredCapabilitiesMissing.length) {
      throw new Error(
        `${config.upstreamLabel} is reachable, but required capabilities are missing: ${mcp.requiredCapabilitiesMissing.join(", ")}.`
      );
    }
    if (!env) {
      file.profiles[profileName] = storedProfile({
        ...profile,
        mcp: {
          verifiedAt: new Date().toISOString(),
          ...mcp,
        },
        updatedAt: new Date().toISOString(),
      });
      persistFactoryInfo(configPath, file);
    }
    resetUpstreamCache();
    return JSON.stringify(
      {
        ok: true,
        cached: !env,
        profile: profileName,
        configPath,
        mcp: summarizeStoredMcp(mcp),
      },
      null,
      2
    );
  }

  function usageGuide(args) {
    if (args.detail !== true && args.include_profile !== true) {
      return JSON.stringify({
        connector: config.connectorName,
        prefix: config.forwardPrefix,
        setup: `Use ${config.toolBase}_status to find profiles, then ${config.toolBase}_activate_profile to open one. Re-read tools/list if needed.`,
        writePolicy: "Read-only unless the operator enabled writes on this saved profile. Never send secret values.",
        detail: "Pass detail: true for the full guide and redacted profile status.",
      });
    }
    const includeStoredProfile = args.include_profile !== false;
    const configPath = selectedConfigPath(args.factory_root);
    const file = loadFactoryInfo(configPath);
    const profileName = cleanProfileName(args.profile || state.profile);
    const profile = includeStoredProfile ? file.profiles?.[profileName] : null;
    return JSON.stringify(
      {
        connector: config.connectorName,
        serverName: config.serverName,
        upstreamLabel: config.upstreamLabel,
        forwardedToolPrefix: config.forwardPrefix,
        setupTool: `${config.toolBase}_configure`,
        statusTool: `${config.toolBase}_status`,
        usageGuideTool: `${config.toolBase}_usage_guide`,
        listProfilesTool: `${config.toolBase}_list_profiles`,
        activateProfileTool: `${config.toolBase}_activate_profile`,
        refreshToolsTool: `${config.toolBase}_refresh_tools`,
        statusProfile: profile ? redactProfile(profile) : null,
        guidance: config.toolUseGuide,
      },
      null,
      2
    );
  }

  function selectedConfigPath(factoryRoot) {
    return !factoryRoot && state.selected?.configPath ? state.selected.configPath : resolveConfigPath(factoryRoot);
  }

  function loadActiveConfig({ allowMissing }) {
    const env = envProfile();
    if (env) return { profile: env, source: "environment", name: "environment" };
    const selected = state.selected;
    const profile = selected && loadFactoryInfo(selectedConfigPath()).profiles?.[selected.name];
    if (!profile && !allowMissing) {
      throw new Error(`No active ${config.displayName} profile. Use ${config.toolBase}_activate_profile to select an existing profile.`);
    }
    return { profile, source: profile ? "factory_info" : null, name: profile ? selected.name : null };
  }

  function envProfile() {
    const siteUrl = firstEnvValue(config.env.siteUrl, ...config.env.siteUrlFallbacks);
    if (!siteUrl) return null;
    const passwordEnv = firstEnvName(config.env.appPassword, ...config.env.appPasswordFallbacks);
    return {
      siteUrl: normalizeSiteUrl(siteUrl),
      username: firstEnvValue(config.env.username, ...config.env.usernameFallbacks),
      credential: passwordEnv ? { source: "env", env: passwordEnv } : null,
      mcpPath: normalizePath(envValue(config.env.mcpPath) || config.defaultMcpPath, config.defaultMcpPath),
      restApiRoot: normalizeOptionalUrl(envValue(config.env.restApiRoot)),
      createdAt: null,
      updatedAt: null,
    };
  }

  function resolveCredentialReference(args, { profileName, siteUrl, username }) {
    const useEnv = Object.hasOwn(args, "application_password_env");
    const useKeychain = Object.hasOwn(args, "application_password_keychain");
    if (useEnv === useKeychain) {
      throw new Error(`Supply exactly one secret reference: application_password_env or application_password_keychain.${envOnlyHint()}`);
    }
    if (useEnv) {
      const envName = typeof args.application_password_env === "string" ? args.application_password_env.trim() : "";
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(envName)) {
        throw new Error("application_password_env must be an environment variable NAME, not a value.");
      }
      return { source: "env", env: envName };
    }
    if (args.application_password_keychain !== true) {
      throw new Error("application_password_keychain must be true to reference an existing, profile-scoped Keychain item.");
    }
    if (!keychain.available) {
      throw new Error(`The Keychain reference is not available. Use application_password_env.${envOnlyHint()}`);
    }
    return keychainReference(profileName, siteUrl, username);
  }

  function envOnlyHint() {
    return keychain.available ? "" : ` This host (platform ${keychain.platform}) has no macOS Keychain; environment variables are the only credential source here.`;
  }

  function keychainReference(profileName, siteUrl, username) {
    return {
      source: "keychain",
      service: `o-matic.${config.connectorName}-connector`,
      account: `${profileName}/${username}@${new URL(siteUrl).host}`,
    };
  }

  function refKey(ref) {
    return `${ref.service}\u0000${ref.account}`;
  }

  function storeInKeychain(ref, value) {
    keychain.set(ref, value);
    let readBack;
    try {
      readBack = keychain.get(ref);
    } catch (error) {
      throw new Error(`The Keychain write for service "${ref.service}", account "${ref.account}" could not be read back (${error.message}).`);
    }
    if (readBack !== value) {
      throw new Error(`The Keychain item for service "${ref.service}", account "${ref.account}" did not read back identically; nothing was saved.`);
    }
    state.secretCache.set(refKey(ref), value);
  }

  // Resolve a profile's Application Password at use time. Stored profiles hold
  // a reference only; the value lives in the environment or the Keychain.
  function secretFor(profile) {
    const ref = profile?.credential;
    if (!ref) {
      // Legacy plaintext that could not be migrated (no Keychain on this host).
      if (profile?.applicationPassword) return profile.applicationPassword;
      throw new Error(`${config.displayName} Application Password is missing: the profile holds no credential reference. Set ${config.env.appPassword} or call ${config.toolBase}_configure with application_password_env.${envOnlyHint()}`);
    }
    if (ref.source === "env") {
      const value = envValue(ref.env);
      if (!value) {
        throw new Error(`Application Password environment variable "${ref.env}" is not set in this connector's environment.${envOnlyHint()}`);
      }
      return value;
    }
    if (ref.source === "keychain") {
      if (!keychain.available) {
        throw new Error(
          `This profile's Application Password is in a macOS Keychain item (service "${ref.service}", account "${ref.account}"), but this host (platform ${keychain.platform}) has no Keychain; only environment variables resolve here. Reconfigure with application_password_env.`
        );
      }
      const key = refKey(ref);
      if (state.secretCache.has(key)) return state.secretCache.get(key);
      let value;
      try {
        value = keychain.get(ref);
      } catch (error) {
        if (error.keychainStatus === KEYCHAIN_ITEM_NOT_FOUND) {
          throw new Error(
            `Keychain item not found: service "${ref.service}", account "${ref.account}". Provision that item outside the connector, or configure with application_password_env.`
          );
        }
        throw new Error(`Keychain read failed for service "${ref.service}", account "${ref.account}" (${error.message}). Is the login keychain unlocked?`);
      }
      if (!value) throw new Error(`Keychain item for service "${ref.service}", account "${ref.account}" is empty.`);
      state.secretCache.set(key, value);
      return value;
    }
    throw new Error(`Unknown credential source "${String(ref.source)}" in ${config.displayName} profile.`);
  }

  function hasRequiredProfile(profile) {
    return Boolean(profile?.siteUrl && profile?.username && (profile?.credential || profile?.applicationPassword));
  }

  function authHeader(profile) {
    return `Basic ${Buffer.from(`${profile.username}:${secretFor(profile)}`).toString("base64")}`;
  }

  // What may be written to disk: everything except a secret value.
  function storedProfile(profile) {
    const { applicationPassword, ...rest } = profile;
    if (!rest.credential) throw new Error("Refusing to save a profile without a credential reference.");
    return rest;
  }

  function loadFactoryInfo(configPath) {
    const file = readFactoryInfo(configPath, { allowMissing: true });
    migrateLegacySecrets(configPath, file);
    return file;
  }

  function persistFactoryInfo(configPath, file) {
    for (const profile of Object.values(file.profiles || {})) {
      if (isRecord(profile) && profile.credential) delete profile.applicationPassword;
    }
    writeFactoryInfo(configPath, file);
  }

  // A profile written before 1.3.5 holds its Application Password in plaintext.
  // Move each value into the Keychain, confirm it reads back, then rewrite the
  // file atomically with the reference. The value is never printed or logged.
  function migrateLegacySecrets(configPath, file) {
    const legacy = Object.entries(file.profiles || {}).filter(
      ([, profile]) => isRecord(profile) && typeof profile.applicationPassword === "string" && profile.applicationPassword
    );
    if (!legacy.length) return;
    const note = { migrated: [], failed: [], blocked: null, at: new Date().toISOString() };
    let changed = false;
    for (const [name, profile] of legacy) {
      if (profile.credential) {
        // Reference already present: the plaintext copy is redundant once the reference resolves.
        try {
          secretFor({ credential: profile.credential });
          delete profile.applicationPassword;
          changed = true;
          note.migrated.push(name);
        } catch (error) {
          note.failed.push({ profile: name, error: safeErrorMessage(error) });
        }
        continue;
      }
      if (/^\[.*redacted.*\]$/i.test(profile.applicationPassword)) continue;
      if (!keychain.available) {
        note.blocked = `Plaintext Application Passwords remain in ${configPath}: this host (platform ${keychain.platform}) has no macOS Keychain. Move each into an environment variable and reconfigure with application_password_env.`;
        continue;
      }
      if (!profile.siteUrl || !profile.username) {
        note.failed.push({ profile: name, error: "profile has no siteUrl or username to name a Keychain item" });
        continue;
      }
      try {
        const ref = keychainReference(name, profile.siteUrl, profile.username);
        storeInKeychain(ref, profile.applicationPassword);
        profile.credential = ref;
        profile.credentialMigratedAt = note.at;
        delete profile.applicationPassword;
        changed = true;
        note.migrated.push(name);
      } catch (error) {
        note.failed.push({ profile: name, error: safeErrorMessage(error) });
      }
    }
    if (changed) writeFactoryInfo(configPath, file);
    state.migrationNotes.set(configPath, note);
  }

  function migrationReport(configPath) {
    const note = state.migrationNotes.get(configPath);
    if (!note) return {};
    return {
      credentialMigration: {
        migratedToKeychain: note.migrated,
        failed: note.failed,
        blocked: note.blocked,
        at: note.at,
      },
    };
  }

  function describeCredential(profile) {
    const ref = profile?.credential;
    if (ref?.source === "env") return { storedIn: "environment", env: ref.env, set: Boolean(envValue(ref.env)) };
    if (ref?.source === "keychain") return { storedIn: "macos_keychain", service: ref.service, account: ref.account };
    if (profile?.applicationPassword) return { storedIn: "factory_file_plaintext", migrationPending: true };
    return { storedIn: null };
  }

  async function getUpstreamTools(profile) {
    const now = Date.now();
    const key = profileKey(profile);
    const storedTools = storedForwardedTools(profile, config.forwardPrefix);
    if (storedTools.length) {
      state.toolCache = { createdAt: now, key, tools: storedTools, source: "stored_mcp_cache" };
      return storedTools;
    }
    if (state.toolCache && state.toolCache.key === key && now - state.toolCache.createdAt < TOOL_CACHE_MS) return state.toolCache.tools;

    const tools = (await listUpstreamTools(profile, `tools-${now}`)).map((tool) => ({
      ...tool,
      name: `${config.forwardPrefix}${tool.name}`,
      description: `[${config.upstreamLabel}] ${tool.description || tool.name}`,
    }));
    state.toolCache = { createdAt: now, key, tools, source: "live_discovery" };
    return tools;
  }

  async function listUpstreamTools(profile, id = `tools-${Date.now()}`) {
    await ensureUpstreamInitialized(profile);
    const response = await forwardToUpstreamMcp(profile, {
      jsonrpc: "2.0",
      id,
      method: "tools/list",
      params: {},
    });
    if (response.error) throw new Error(response.error.message || JSON.stringify(response.error));
    return response.result?.tools || [];
  }

  async function verifyMcpSurface(profile) {
    resetUpstreamCache();
    const tools = await listUpstreamTools(profile, `verify-tools-${Date.now()}`);
    const summary = summarizeMcpSurface(tools, config.capabilityGroups);
    return {
      ok: true,
      endpoint: buildMcpUrl(profile).toString(),
      tools: sanitizeToolsForStorage(tools),
      ...summary,
    };
  }

  async function ensureUpstreamInitialized(profile) {
    const key = profileKey(profile);
    if (state.upstreamInitializedKey === key) return;
    const response = await forwardToUpstreamMcp(profile, {
      jsonrpc: "2.0",
      id: `init-${Date.now()}`,
      method: "initialize",
      params: {
        protocolVersion: upstreamProtocolVersion,
        capabilities: {},
        clientInfo: { name: config.serverName, version: config.version },
      },
    });
    if (response.error) throw new Error(response.error.message || JSON.stringify(response.error));
    state.upstreamInitializedKey = key;
    await forwardToUpstreamMcp(profile, { jsonrpc: "2.0", method: "notifications/initialized" }).catch(() => {});
  }

  async function verifyWordPressRest(profile) {
    requiredProfile(profile);
    const discovery = await discoverRestApi(profile);
    if (!Array.isArray(discovery.index?.namespaces) || !discovery.index.namespaces.includes("wp/v2")) {
      throw new Error(`WordPress REST API root found, but wp/v2 is not advertised at ${discovery.restApiRoot}.`);
    }
    const url = buildRestApiUrl(discovery.restApiRoot, "wp/v2/users/me?context=edit");
    const result = await httpJson(url, {
      headers: {
        Authorization: authHeader(profile),
        Accept: "application/json",
      },
    });
    return {
      ok: true,
      siteUrl: profile.siteUrl,
      restApiRoot: discovery.restApiRoot,
      discoveryMethod: discovery.method,
      wordpressVersion: extractWordPressVersion(discovery.index),
      username: result?.slug || result?.username || profile.username,
      userId: result?.id || null,
      roles: Array.isArray(result?.roles) ? result.roles : undefined,
    };
  }

  async function forwardToUpstreamMcp(profile, payload, retry = true) {
    requiredProfile(profile);
    const url = buildMcpUrl(profile);
    const response = await httpJsonRpc(url, payload, profile);

    if (response.httpStatus === 404 && retry) {
      const hadSession = Boolean(state.sessionId);
      state.sessionId = "";
      state.upstreamInitializedKey = "";
      const discovered = await discoverRestApi(profile).catch(() => null);
      if (discovered?.restApiRoot && discovered.restApiRoot !== profile.restApiRoot) {
        return forwardToUpstreamMcp({ ...profile, restApiRoot: discovered.restApiRoot }, payload, false);
      }
      if (hadSession) return forwardToUpstreamMcp(profile, payload, false);
    }

    if (response.sessionId) state.sessionId = response.sessionId;
    return response.body;
  }

  function httpJsonRpc(url, payload, profile) {
    return new Promise((resolve, reject) => {
      const body = JSON.stringify(payload);
      const req = rawRequest(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: authHeader(profile),
          "Content-Length": Buffer.byteLength(body),
          "MCP-Protocol-Version": upstreamProtocolVersion,
          ...(state.sessionId ? { "Mcp-Session-Id": state.sessionId } : {}),
        },
        onResponse: (res, text) => {
          const sessionId = headerValue(res.headers["mcp-session-id"]);
          if (res.statusCode < 200 || res.statusCode > 299) {
            resolve({
              httpStatus: res.statusCode,
              sessionId,
              body: {
                jsonrpc: "2.0",
                id: payload.id ?? null,
                error: { code: -32603, message: `${config.upstreamLabel} endpoint returned HTTP ${res.statusCode}.` },
              },
            });
            return;
          }
          try {
            resolve({ httpStatus: res.statusCode, sessionId, body: parseMcpResponse(text) });
          } catch (error) {
            reject(error);
          }
        },
        onError: reject,
      });
      req.write(body);
      req.end();
    });
  }

  function httpJson(url, options = {}) {
    return new Promise((resolve, reject) => {
      const req = rawRequest(url, {
        method: options.method || "GET",
        headers: options.headers || {},
        onResponse: (res, text) => {
          if (res.statusCode < 200 || res.statusCode > 299) {
            // Never include an arbitrary response body from an authenticated
            // request. A site can echo authorization data in an error page.
            const detail = options.headers?.Authorization ? "" : `: ${text.slice(0, 500)}`;
            reject(new Error(`WordPress REST HTTP ${res.statusCode}${detail}`));
            return;
          }
          try {
            resolve(text.trim() ? JSON.parse(text) : {});
          } catch (error) {
            reject(error);
          }
        },
        onError: reject,
      });
      req.end();
    });
  }

  function httpText(url, options = {}) {
    return new Promise((resolve, reject) => {
      const req = rawRequest(url, {
        method: options.method || "GET",
        headers: options.headers || {},
        onResponse: (res, text) => {
          resolve({ statusCode: res.statusCode, headers: res.headers, text });
        },
        onError: reject,
      });
      req.end();
    });
  }

  async function discoverRestApi(profile) {
    const candidates = [];
    if (profile.restApiRoot) candidates.push({ url: new URL(profile.restApiRoot), method: "configured_root" });

    try {
      const head = await httpText(new URL(profile.siteUrl), { method: "HEAD" });
      const linkedRoot = apiRootFromLinkHeader(head.headers.link);
      if (linkedRoot) candidates.push({ url: new URL(linkedRoot), method: "link_header" });
    } catch {
      // Discovery continues with conventional roots below.
    }

    candidates.push({ url: new URL("/wp-json/", profile.siteUrl), method: "wp_json" });
    const restRoute = new URL("/", profile.siteUrl);
    restRoute.searchParams.set("rest_route", "/");
    candidates.push({ url: restRoute, method: "rest_route" });

    const errors = [];
    for (const candidate of uniqueUrlCandidates(candidates)) {
      try {
        const index = await httpJson(candidate.url, { headers: { Accept: "application/json" } });
        if (index && typeof index === "object") {
          return {
            restApiRoot: normalizeRestApiRoot(candidate.url.toString()),
            method: candidate.method,
            index,
          };
        }
      } catch (error) {
        errors.push(`${candidate.method}: ${error.message}`);
      }
    }
    throw new Error(`Unable to discover WordPress REST API root. Tried wp-json and rest_route forms. ${errors.join("; ")}`);
  }

  function buildMcpUrl(profile) {
    const mcpPath = profile.mcpPath || config.defaultMcpPath;
    if (/^https?:\/\//i.test(mcpPath)) return new URL(mcpPath);
    if (!profile.restApiRoot) return new URL(mcpPath, profile.siteUrl);
    return buildRestApiUrl(profile.restApiRoot, restRouteFromEndpointPath(mcpPath));
  }

  function rawRequest(url, { method, headers, onResponse, onError }) {
    const isHttps = url.protocol === "https:";
    const transport = isHttps ? httpsRequest : httpRequest;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      (onError || (() => {}))(error);
    };
    const req = transport(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers,
        rejectUnauthorized: !isLoopbackHost(url.hostname),
      },
      (res) => {
        let text = "";
        let bytes = 0;
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          bytes += Buffer.byteLength(chunk);
          if (bytes > responseBodyLimitBytes) {
            const error = new Error(`Response body exceeded ${responseBodyLimitBytes} bytes.`);
            fail(error);
            req.destroy(error);
            return;
          }
          text += chunk;
        });
        res.on("end", () => {
          if (settled) return;
          settled = true;
          onResponse(res, text);
        });
      }
    );
    req.on("error", fail);
    req.setTimeout(requestTimeoutMs, () => req.destroy(new Error(`Request timeout after ${requestTimeoutMs}ms`)));
    return req;
  }

  function resetUpstreamCache() {
    state.sessionId = "";
    state.upstreamInitializedKey = "";
    state.toolCache = null;
  }

  function resolveConfigPath(factoryRoot) {
    const configPath = envValue(config.env.configPath);
    if (configPath) return resolve(configPath);
    const root = resolveConnectorConfigRoot(factoryRoot);
    return join(root, ".omatic", config.factoryFileName);
  }

  function ensureFactoryInfoGitignore(configPath) {
    const ignorePath = join(dirname(configPath), ".gitignore");
    const entries = [config.factoryFileName, `${config.factoryFileName}.*.tmp`];
    let existing = "";
    try {
      existing = readFileSync(ignorePath, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const lines = new Set(existing.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
    let changed = false;
    for (const entry of entries) {
      if (!lines.has(entry)) {
        lines.add(entry);
        changed = true;
      }
    }
    if (changed) writeFileSync(ignorePath, `${[...lines].join("\n")}\n`, { mode: 0o644 });
  }

  function protocolVersion(message) {
    return message.params?.protocolVersion || envValue("MCP_PROTOCOL_VERSION") || DEFAULT_PROTOCOL_VERSION;
  }

  function requiredProfile(profile) {
    if (!hasRequiredProfile(profile)) {
      if (!profile?.siteUrl) throw new Error(`${config.displayName} site URL is missing.`);
      if (!profile?.username) throw new Error(`${config.displayName} username is missing.`);
      if (!profile?.credential && !profile?.applicationPassword) throw new Error(`WordPress Application Password is missing.${envOnlyHint()}`);
    }
  }

  function redactProfile(profile) {
    return {
      siteUrl: profile.siteUrl,
      username: profile.username,
      applicationPassword: profile.credential || profile.applicationPassword ? "[stored-redacted]" : "",
      credential: describeCredential(profile),
      mcpPath: profile.mcpPath || config.defaultMcpPath,
      restApiRoot: profile.restApiRoot || null,
      readOnly: profile.allowWrites !== true,
      wordpressVersion: profile.wordpressVersion || null,
      lastVerifiedAt: profile.lastVerifiedAt || null,
      mcp: profile.mcp ? summarizeStoredMcp(profile.mcp) : null,
      createdAt: profile.createdAt || null,
      updatedAt: profile.updatedAt || null,
    };
  }
}

function createBuiltinTools(config) {
  return [
    {
      name: `${config.toolBase}_configure`,
      title: `Configure ${config.displayName}`,
      description: `Store this project's ${config.displayName} connection in factory information. Requires a WordPress site URL, username, and a secret reference. Never submit an Application Password in a tool call.`,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: {
        type: "object",
        properties: {
          site_url: {
            type: "string",
            description: "WordPress site URL, for example https://example.com.",
          },
          username: {
            type: "string",
            description: "WordPress username for the Application Password.",
          },
          application_password_env: {
            type: "string",
            pattern: "^[A-Za-z_][A-Za-z0-9_]*$",
            description: "Name of an existing environment variable containing the Application Password. Never supply its value.",
          },
          application_password_keychain: {
            type: "boolean",
            const: true,
            description: "macOS only: select an existing, operator-provisioned Keychain item for this profile, username and host. This tool cannot create or overwrite the item.",
          },
          mcp_path: {
            type: "string",
            description: `${config.upstreamLabel} endpoint path. Default: ${config.defaultMcpPath}`,
          },
          rest_api_root: {
            type: "string",
            description:
              "Optional discovered WordPress REST API root. Use only when auto-discovery is blocked, for example https://example.com/wp-json/ or https://example.com/?rest_route=/.",
          },
          profile: {
            type: "string",
            description: `Factory connection profile name. Default: ${DEFAULT_PROFILE}`,
          },
          factory_root: {
            type: "string",
            description: `Project root where .omatic/${config.factoryFileName} should be stored. Defaults to OMATIC_PROJECT_ROOT or nearest .omatic root.`,
          },
          verify: {
            type: "boolean",
            description: "Verify the WordPress REST API credentials before saving. Default: true.",
          },
          verify_mcp: {
            type: "boolean",
            description: `${config.upstreamLabel} tools/list check before saving. Default: ${config.verifyMcpOnConfigure ? "true" : "false"}.`,
          },
        },
        required: ["site_url", "username"],
        additionalProperties: false,
        oneOf: [
          { required: ["application_password_env"] },
          { required: ["application_password_keychain"] },
        ],
      },
    },
    {
      name: `${config.toolBase}_status`,
      title: `${config.displayName} Status`,
      description: `Show saved profile names, the selected ${config.displayName} profile, redacted configuration, and optional live checks. Does not switch profiles.`,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          profile: { type: "string", description: `Profile name. Default: ${DEFAULT_PROFILE}` },
          factory_root: { type: "string", description: "Project root to inspect." },
          verify: { type: "boolean", description: "Run a live REST API credential check. Default: false." },
          verify_mcp: { type: "boolean", description: `Run a live ${config.upstreamLabel} tools/list capability check. Default: false.` },
        },
      },
    },
    {
      name: `${config.toolBase}_forget`,
      title: `Forget ${config.displayName} Profile`,
      description: `Remove a stored ${config.displayName} profile from local factory information.`,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          profile: { type: "string", description: `Profile name. Default: ${DEFAULT_PROFILE}` },
          factory_root: { type: "string", description: `Project root containing .omatic/${config.factoryFileName}.` },
        },
      },
    },
    {
      name: `${config.toolBase}_list_profiles`,
      title: `List ${config.displayName} Profiles`,
      description: `List stored ${config.displayName} connection profiles with secrets redacted.`,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          factory_root: { type: "string", description: `Project root containing .omatic/${config.factoryFileName}.` },
        },
      },
    },
    {
      name: `${config.toolBase}_activate_profile`,
      title: `Activate ${config.displayName} Profile`,
      description: `Switch this connector process to a stored ${config.displayName} profile for forwarded tool calls.`,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          profile: { type: "string", description: `Stored profile name to activate. Default: ${DEFAULT_PROFILE}` },
          factory_root: { type: "string", description: `Project root containing .omatic/${config.factoryFileName}.` },
        },
      },
    },
    {
      name: `${config.toolBase}_refresh_tools`,
      title: `Refresh ${config.displayName} Tool Cache`,
      description: `Run a live ${config.upstreamLabel} tools/list check and cache the forwarded tool schemas in local factory information when using stored profiles.`,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          profile: { type: "string", description: `Profile name. Default: ${DEFAULT_PROFILE}` },
          factory_root: { type: "string", description: `Project root containing .omatic/${config.factoryFileName}.` },
        },
      },
    },
    {
      name: `${config.toolBase}_usage_guide`,
      title: `${config.displayName} Usage Guide`,
      description: `Read this before using forwarded ${config.upstreamLabel} tools. Explains setup, prefixes, discovery, and safe tool-selection patterns for this connector.`,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          profile: { type: "string", description: `Profile name. Default: ${DEFAULT_PROFILE}` },
          factory_root: { type: "string", description: `Project root containing .omatic/${config.factoryFileName}.` },
          detail: {
            type: "boolean",
            description: "Include the full guide and redacted profile details. Default: false.",
          },
        },
      },
    },
  ];
}

function normalizeOptions(options) {
  const env = options.env || {};
  return {
    ...options,
    defaultMcpPath: normalizePath(options.defaultMcpPath, "/wp-json/mcp"),
    verifyMcpOnConfigure: options.verifyMcpOnConfigure === true,
    capabilityGroups: options.capabilityGroups || [],
    toolUseGuide: options.toolUseGuide || defaultToolUseGuide(options),
    env: {
      configPath: env.configPath,
      profile: env.profile,
      siteUrl: env.siteUrl,
      siteUrlFallbacks: env.siteUrlFallbacks || [],
      username: env.username,
      usernameFallbacks: env.usernameFallbacks || [],
      appPassword: env.appPassword,
      appPasswordFallbacks: env.appPasswordFallbacks || [],
      mcpPath: env.mcpPath,
      restApiRoot: env.restApiRoot,
      timeoutMs: env.timeoutMs,
      toolCallsPerMinute: env.toolCallsPerMinute,
      responseBodyLimitBytes: env.responseBodyLimitBytes,
    },
  };
}

function connectorInstructions(config) {
  const guideTool = `${config.toolBase}_usage_guide`;
  return [
    config.instructions,
    `Activate a saved profile to see ${config.forwardPrefix} tools. Read-only by default. Use ${guideTool} only when you need guidance.`,
  ].join("\n");
}

function defaultToolUseGuide(options) {
  return {
    summary: `${options.upstreamLabel || "Upstream MCP"} tools are discovered from the live target site and forwarded through this stdio MCP connector.`,
    rules: [
      `Call ${options.toolBase}_status before using site tools if the connection may be stale.`,
      `Call ${options.toolBase}_usage_guide when you need to know how this connector expects tools to be used.`,
      `Only call forwarded tools with the ${options.forwardPrefix} prefix.`,
      "Inspect tool names and schemas from tools/list instead of guessing parameters.",
      "For write actions, confirm the target site, post/page/resource id, and intended status before invoking mutating tools.",
    ],
  };
}

function summarizeMcpSurface(tools, capabilityGroups = []) {
  const toolNames = tools.map((tool) => tool.name).filter(Boolean).sort();
  const groups = capabilityGroups.map((group) => {
    const matchedTools = toolNames.filter((name) =>
      (group.any || []).some((pattern) => toolNameMatches(name, pattern))
    );
    return {
      id: group.id,
      label: group.label || group.id,
      required: group.required === true,
      available: matchedTools.length > 0,
      matchedTools,
    };
  });
  return {
    toolCount: toolNames.length,
    toolNames,
    capabilityGroups: groups,
    requiredCapabilitiesMissing: groups
      .filter((group) => group.required && !group.available)
      .map((group) => group.id),
  };
}

function sanitizeToolsForStorage(tools) {
  return tools
    .filter((tool) => tool?.name)
    .map((tool) => ({
      name: String(tool.name),
      title: tool.title ? String(tool.title) : undefined,
      description: tool.description ? String(tool.description) : undefined,
      inputSchema: tool.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema : { type: "object" },
      annotations: tool.annotations && typeof tool.annotations === "object" ? tool.annotations : undefined,
    }));
}

function storedForwardedTools(profile, forwardPrefix) {
  const tools = Array.isArray(profile?.mcp?.tools) ? profile.mcp.tools : [];
  return sanitizeToolsForStorage(tools).map((tool) => ({
    ...tool,
    name: `${forwardPrefix}${tool.name}`,
    description: tool.description || tool.name,
  }));
}

function summarizeStoredMcp(mcp) {
  if (!mcp) return null;
  return {
    ok: mcp.ok === true,
    endpoint: mcp.endpoint || null,
    verifiedAt: mcp.verifiedAt || null,
    toolCount: Number.isFinite(Number(mcp.toolCount)) ? Number(mcp.toolCount) : Array.isArray(mcp.tools) ? mcp.tools.length : 0,
    toolNames: Array.isArray(mcp.toolNames) ? mcp.toolNames : Array.isArray(mcp.tools) ? mcp.tools.map((tool) => tool.name).filter(Boolean) : [],
    capabilityGroups: Array.isArray(mcp.capabilityGroups) ? mcp.capabilityGroups : [],
    requiredCapabilitiesMissing: Array.isArray(mcp.requiredCapabilitiesMissing) ? mcp.requiredCapabilitiesMissing : [],
  };
}

function profileKey(profile) {
  return [profile?.siteUrl || "", profile?.username || "", profile?.mcpPath || "", profile?.restApiRoot || ""].join("|");
}

function toolNameMatches(name, pattern) {
  if (pattern instanceof RegExp) return pattern.test(name);
  const clean = String(pattern || "");
  return name === clean || name.includes(clean);
}

function buildRestApiUrl(restApiRoot, routePath) {
  const root = new URL(restApiRoot);
  const [pathPart, queryPart = ""] = String(routePath || "").split("?");
  const route = `/${pathPart.replace(/^\/+/, "")}`;
  if (root.searchParams.has("rest_route")) {
    root.searchParams.set("rest_route", route);
    const routeParams = new URLSearchParams(queryPart);
    for (const [key, value] of routeParams.entries()) root.searchParams.set(key, value);
    return root;
  }
  return new URL(route.replace(/^\/+/, ""), ensureTrailingSlash(root.toString()));
}

function restRouteFromEndpointPath(endpointPath) {
  const clean = String(endpointPath || "").trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  return clean.replace(/^\/?wp-json\/?/i, "").replace(/^\/+/, "");
}

function apiRootFromLinkHeader(value) {
  const links = Array.isArray(value) ? value.join(",") : String(value || "");
  for (const part of links.split(",")) {
    const match = part.match(/<([^>]+)>;\s*rel="?https:\/\/api\.w\.org\/?"?/i);
    if (match) return match[1];
  }
  return "";
}

function uniqueUrlCandidates(candidates) {
  const seen = new Set();
  return candidates.filter((candidate) => {
    const key = candidate.url.toString();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeRestApiRoot(value) {
  const root = new URL(value);
  if (root.searchParams.has("rest_route")) {
    root.searchParams.set("rest_route", "/");
    return root.toString();
  }
  return ensureTrailingSlash(root.toString());
}

function normalizeOptionalUrl(value) {
  const clean = String(value || "").trim();
  return clean ? normalizeRestApiRoot(clean) : null;
}

function ensureTrailingSlash(value) {
  return String(value || "").endsWith("/") ? String(value) : `${value}/`;
}

function extractWordPressVersion(index) {
  const generator = String(index?.generator || "");
  const match = generator.match(/[?&]v=([0-9][0-9A-Za-z_.-]*)/);
  return match ? match[1] : null;
}

function parseMcpResponse(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return { jsonrpc: "2.0", result: {} };
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return JSON.parse(trimmed);

  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter((line) => line && line !== "[DONE]");
  if (!dataLines.length) throw new Error(`No JSON-RPC payload found in MCP response: ${trimmed.slice(0, 500)}`);
  return JSON.parse(dataLines[dataLines.length - 1]);
}

function readFactoryInfo(configPath, { allowMissing }) {
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8"));
    return { version: 1, profiles: {}, ...parsed };
  } catch (error) {
    if (allowMissing && error.code === "ENOENT") return { version: 1, profiles: {} };
    throw error;
  }
}

function writeFactoryInfo(configPath, data) {
  mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 });
  const tmpPath = `${configPath}.${process.pid}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmpPath, configPath);
  try {
    statSync(configPath);
  } catch {
    // Rename succeeded on normal filesystems; this is a defensive no-op.
  }
}

// WordPress/Elementor connector config lookup: find the project folder whose
// .omatic/ holds this connector's own profile file (wordpress-factory.json or
// elementor-factory.json). It locates connector configuration only; it does not
// identify, select or start a factory. Factory identity comes from the o-MATIC
// Server's startup packet, never from a folder (decision #334).
//
// Order: an explicit factory_root argument or OMATIC_PROJECT_ROOT/PROJECT_ROOT;
// then the host's workspace variable; then the nearest ancestor of cwd that has
// an .omatic/ directory; then cwd.
function resolveConnectorConfigRoot(factoryRoot) {
  const explicit = factoryRoot || envValue("OMATIC_PROJECT_ROOT") || envValue("PROJECT_ROOT") || "";
  if (explicit) return resolve(explicit);

  const hostWorkspace = hostWorkspaceRoot();
  if (hostWorkspace) return resolve(hostWorkspace);

  return nearestAncestorWithConnectorConfig(process.cwd()) || process.cwd();
}

// Codex starts the connector with cwd set to the plugin install directory and
// does not set OMATIC_PROJECT_ROOT; it exports the workspace path instead.
// Without this, a zero-config Codex project walks up from the plugin directory,
// finds no .omatic/, and reports unconfigured while its profile file sits in the
// workspace. envValue treats an unsubstituted "${VAR}" literal as unset.
function hostWorkspaceRoot() {
  return envValue("CODEX_WORKSPACE") || envValue("CODEX_PROJECT_ROOT") || envValue("CODEX_WORKSPACE_ROOT") || "";
}

function nearestAncestorWithConnectorConfig(start) {
  let current = start;
  for (;;) {
    try {
      if (statSync(join(current, ".omatic")).isDirectory()) return current;
    } catch {
      // Keep walking up.
    }
    const parent = dirname(current);
    if (parent === current) return "";
    current = parent;
  }
}

function textResult(id, text) {
  return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: false } };
}

function toolErrorResult(id, text) {
  return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: true } };
}

function invalidToolCall(id, message) {
  return { jsonrpc: "2.0", id, error: { code: -32602, message } };
}

// A site's verification response can echo authentication material. Do not
// persist or report the resolved secret or its Basic authorization encoding.
function maskCredential(value, secret, username) {
  if (!secret) return value;
  const variants = [...new Set([secret, encodeURIComponent(secret), Buffer.from(`${username}:${secret}`).toString("base64")])]
    .sort((a, b) => b.length - a.length);
  function redact(item) {
    if (typeof item === "string") {
      for (const variant of variants) item = item.replaceAll(variant, "[redacted]");
    } else if (Array.isArray(item)) {
      return item.map(redact);
    } else if (isRecord(item)) {
      return Object.fromEntries(Object.entries(item).map(([key, entry]) => [redact(key), redact(entry)]));
    }
    return item;
  }
  return redact(value);
}

function safeErrorMessage(error) {
  const message = String(error?.message || error || "Tool execution failed.").replace(/[\r\n]+/g, " ").trim();
  return message.slice(0, 500) || "Tool execution failed.";
}

function writeJson(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}


function requiredString(value, name) {
  const clean = String(value || "").trim();
  if (!clean) throw new Error(`${name} is required.`);
  return clean;
}

function sameWriteTarget(before, after) {
  return before.siteUrl === after.siteUrl && before.username === after.username
    && before.mcpPath === after.mcpPath && (before.restApiRoot || null) === (after.restApiRoot || null)
    && JSON.stringify(before.credential) === JSON.stringify(after.credential);
}

function requireCredentialFreeUrl(value) {
  const url = new URL(value);
  if (url.username || url.password) throw new Error("URLs must not contain credentials. Use an Application Password reference.");
  return value;
}

function normalizeSiteUrl(value) {
  const clean = requiredString(value, "site_url").replace(/\/+$/, "");
  const url = new URL(clean);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("site_url must use http or https.");
  if (url.protocol !== "https:" && !isLoopbackHost(url.hostname)) {
    throw new Error("site_url must use https unless it is a local development host.");
  }
  return url.toString().replace(/\/+$/, "");
}

function normalizePath(value, fallback) {
  const clean = String(value || "").trim();
  if (!clean) return fallback;
  return clean.startsWith("/") ? clean : `/${clean}`;
}

function cleanProfileName(value) {
  const clean = String(value || DEFAULT_PROFILE).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  return clean || DEFAULT_PROFILE;
}

function headerValue(value) {
  return Array.isArray(value) ? value[0] : value || "";
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host.startsWith("127.") || host === "::1" || host === "[::1]";
}

function firstEnvName(...names) {
  for (const name of names) {
    if (envValue(name)) return name;
  }
  return "";
}

function firstEnvValue(...names) {
  for (const name of names) {
    const value = envValue(name);
    if (value) return value;
  }
  return "";
}

function envValue(name) {
  if (!name) return "";
  const value = process.env[name];
  if (!value) return "";
  if (/^\$\{[^}]+\}$/.test(value)) return "";
  return value;
}

function parseTimeoutMs(value, fallback) {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePositiveInteger(value, fallback) {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runSelfTest(config) {
  assert(normalizePath("wp-json/mcp", config.defaultMcpPath) === "/wp-json/mcp", "normalizePath should add leading slash");
  assert(
    buildRestApiUrl("https://example.com/wp-json/", "wp/v2/users/me").toString() ===
      "https://example.com/wp-json/wp/v2/users/me",
    "pretty permalink REST URL build failed"
  );
  assert(
    buildRestApiUrl("https://example.com/?rest_route=/", "wp/v2/users/me?context=edit").toString() ===
      "https://example.com/?rest_route=%2Fwp%2Fv2%2Fusers%2Fme&context=edit",
    "rest_route REST URL build failed"
  );
  assert(
    restRouteFromEndpointPath("/wp-json/mcp/mcp-adapter-default-server") === "mcp/mcp-adapter-default-server",
    "REST endpoint path normalization failed"
  );
  assert(
    apiRootFromLinkHeader('<https://example.com/wp-json/>; rel="https://api.w.org/"') ===
      "https://example.com/wp-json/",
    "REST Link header parsing failed"
  );
  assert(isLoopbackHost("localhost"), "localhost should be treated as loopback");
  assert(isLoopbackHost("127.10.20.30"), "127/8 should be treated as loopback");
  assert(!isLoopbackHost("example.dev"), ".dev must not disable TLS verification");
  assert(!isLoopbackHost("printer.local"), ".local must not disable TLS verification");
  assert(cleanProfileName("Client A!") === "client-a-", "cleanProfileName should normalize profile names");
  assert(
    storedForwardedTools(
      {
        mcp: {
          tools: [{ name: "example_tool", description: "Example", inputSchema: { type: "object", properties: {} } }],
        },
      },
      "wp__"
    )[0].name === "wp__example_tool",
    "stored forwarded tool prefixing failed"
  );
  process.env[config.env.siteUrl] = `\${${config.env.siteUrl}}`;
  assert(firstEnvValue(config.env.siteUrl) === "", "placeholder env values should be ignored");
  delete process.env[config.env.siteUrl];
  process.env[config.env.timeoutMs] = `\${${config.env.timeoutMs}}`;
  assert(parseTimeoutMs(envValue(config.env.timeoutMs), 15000) === 15000, "placeholder timeout should fall back");
  delete process.env[config.env.timeoutMs];
  process.env.TEST_CONNECTOR_APP_PASSWORD = "secret-from-env";
  assert(envValue("TEST_CONNECTOR_APP_PASSWORD") === "secret-from-env", "env password lookup failed");
  delete process.env.TEST_CONNECTOR_APP_PASSWORD;
  assert(parseMcpResponse('data: {"jsonrpc":"2.0","result":{"ok":true}}').result.ok === true, "SSE parser failed");

  const redacted = {
    siteUrl: "https://example.com",
    username: "admin",
    credential: { source: "env", env: "TEST_CONNECTOR_APP_PASSWORD" },
    mcpPath: config.defaultMcpPath,
  };
  const tmpRoot = join(process.cwd(), `.tmp-self-test-${config.connectorName}`);
  const configPath = join(tmpRoot, ".omatic", config.factoryFileName);
  writeFactoryInfo(configPath, { version: 1, profiles: { default: redacted } });
  const roundTrip = readFactoryInfo(configPath, { allowMissing: false });
  assert(roundTrip.profiles.default.siteUrl === "https://example.com", "factory info write/read failed");
  rmSync(tmpRoot, { recursive: true, force: true });
  process.stdout.write("self-test ok\n");
}

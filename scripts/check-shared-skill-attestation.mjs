// Shared procedure skills have no persona to attest. This offline verifier
// gives an explicitly declared, static skill pack its own publication proof.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, normalize } from "node:path";

const directory = (path) => lstatSync(path).isDirectory();
const regular = (path) => lstatSync(path).isFile();
const keysAre = (value, fields) => value !== null && typeof value === "object" &&
  !Array.isArray(value) && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const semver = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const hash = /^[a-f0-9]{64}$/;
const mdPath = /^(?:SKILL\.md|reference\/[a-z][a-z0-9-]*\.md)$/;
const type = "role-neutral-shared-skills";
const hostSources = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json",
  ".cursor-plugin/plugin.json", "plugin.json"];

function jsonFile(path) {
  if (!regular(path)) throw new Error("not a regular file");
  return JSON.parse(readFileSync(path, "utf8"));
}

function skillFiles(path, rel = "") {
  if (!directory(path)) throw new Error("skill directory is missing or is not a real directory");
  const files = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    const prefix = rel + entry.name;
    if (entry.isDirectory() && prefix === "reference") files.push(...skillFiles(child, prefix + "/"));
    else if (entry.isFile() && mdPath.test(prefix)) files.push(prefix);
    else throw new Error("only pinned Markdown procedure files may be packaged in a shared skill");
  }
  return files.sort();
}

function validateFrontMatter(path, skill, version) {
  const content = readFileSync(path, "utf8");
  const block = content.match(/^---\n([^]*?)\n---(?:\n|$)/)?.[1];
  if (!block) throw new Error("missing shared skill metadata");
  const fields = Object.create(null);
  for (const line of block.split("\n")) {
    const pair = line.match(/^([a-z]+):[ \t]+(\S.*?)\s*$/);
    if (!pair || Object.hasOwn(fields, pair[1])) throw new Error("invalid or duplicate shared skill metadata");
    fields[pair[1]] = pair[2];
  }
  // Identity, grants and executable hooks do not belong in this class.
  if (!keysAre(fields, ["name", "description", "version"])) {
    throw new Error("shared skill metadata may only declare name, description and version");
  }
  if (fields.name !== skill || fields.version !== version) throw new Error("skill metadata does not match pinned name/version");
}

export function verifySharedSkillAttestations(root) {
  const claimed = new Set(), seen = new Set(), paths = new Set();
  const certified = new Set(), findings = [], errors = [];
  const registry = join(root, "shared-skill-attestation.json");
  const attestations = new Map();
  if (existsSync(registry)) {
    try {
      const data = jsonFile(registry);
      if (!keysAre(data, ["schema", "skills"]) || data.schema !== 1 || !Array.isArray(data.skills)) {
        throw new Error("invalid shared skill attestation schema");
      }
      for (const entry of data.skills) {
        if (!keysAre(entry, ["pack", "skill", "path", "version", "review_status", "files"]) ||
            typeof entry.pack !== "string" || !slug.test(entry.pack) ||
            typeof entry.skill !== "string" || !slug.test(entry.skill) ||
            entry.path !== "skills/" + entry.skill ||
            typeof entry.version !== "string" || !semver.test(entry.version)) {
          throw new Error("invalid shared skill attestation record");
        }
        const key = entry.pack + "/" + entry.path;
        if (attestations.has(key)) throw new Error("duplicate shared skill attestation path");
        attestations.set(key, entry);
      }
    } catch (err) { errors.push("shared-skill-attestation.json: " + err.message); }
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !slug.test(entry.name)) continue;
    const folder = join(root, entry.name);
    const manifest = join(folder, "shared-skills.json");
    if (!existsSync(manifest)) continue;
    try {
      const spec = jsonFile(manifest);
      if (!keysAre(spec, ["schema", "type", "skills"]) || spec.schema !== 1 ||
          spec.type !== type || !Array.isArray(spec.skills) || !spec.skills.length) {
        throw new Error("invalid role-neutral shared skill manifest");
      }
      const allowedRoot = new Set(["README.md", "LICENSE.md", "plugin.json", "shared-skills.json",
        "skills", ".claude-plugin", ".codex-plugin", ".cursor-plugin"]);
      for (const file of readdirSync(folder, { withFileTypes: true })) {
        if (!allowedRoot.has(file.name) || file.isSymbolicLink()) {
          throw new Error("shared skill pack may not ship agents, hooks, MCP or executable material");
        }
      }
      for (const hostSource of hostSources) {
        const hostPath = join(folder, hostSource);
        if (hostSource.includes("/")) {
          const hostDir = join(folder, hostSource.split("/")[0]);
          if (!existsSync(hostDir)) continue;
          if (!directory(hostDir) || readdirSync(hostDir).join() !== "plugin.json") {
            throw new Error("shared skill pack host directory may contain only plugin.json");
          }
        } else if (!existsSync(hostPath)) {
          continue;
        }
        const plugin = jsonFile(hostPath);
        if (plugin.name !== entry.name || plugin.skills !== "./skills/" ||
            Object.keys(plugin).some((key) => !["$schema", "name", "displayName", "version",
              "description", "author", "license", "skills"].includes(key))) {
          throw new Error("co-located plugin must load only the declared skills");
        }
      }
      if (!directory(join(folder, "skills"))) throw new Error("missing static shared skills directory");
      const declared = new Set();
      for (const expected of spec.skills) {
        if (!keysAre(expected, ["name", "path", "version"]) ||
            typeof expected.name !== "string" || !slug.test(expected.name) ||
            expected.path !== "skills/" + expected.name ||
            typeof expected.version !== "string" || !semver.test(expected.version)) {
          throw new Error("invalid shared skill declaration; require canonical path and pinned version");
        }
        const key = entry.name + "/" + expected.path;
        if (seen.has(expected.name) || paths.has(key)) throw new Error("duplicate shared skill name or path");
        seen.add(expected.name);
        paths.add(key);
        declared.add(expected.name);
        const disk = join(folder, expected.path);
        const skillPath = normalize(join(disk, "SKILL.md"));
        claimed.add(skillPath);
        try {
          const verified = attestations.get(key);
          if (!verified || verified.version !== expected.version || verified.skill !== expected.name) {
            throw new Error("missing or mismatched shared skill attestation");
          }
          attestations.delete(key);
          const files = skillFiles(disk);
          if (!files.includes("SKILL.md") || !keysAre(verified.files, files)) {
            throw new Error("attestation must pin every packaged skill file exactly once");
          }
          for (const file of files) {
            const expectedHash = verified.files[file];
            const measured = createHash("sha256").update(readFileSync(join(disk, file))).digest("hex");
            if (typeof expectedHash !== "string" || !hash.test(expectedHash) || expectedHash !== measured) {
              throw new Error("shared skill content checksum mismatch: " + file);
            }
          }
          validateFrontMatter(skillPath, expected.name, expected.version);
          if (verified.review_status !== "published") throw new Error("shared skill publication review is incomplete");
          certified.add(skillPath);
          findings.push(`${key}: shared skill certified (${expected.version})`);
        } catch (err) { errors.push(key + ": " + err.message); }
      }
      if (readdirSync(join(folder, "skills")).some((name) => !declared.has(name))) {
        throw new Error("undeclared content in a shared skill pack");
      }
    } catch (err) { errors.push(entry.name + ": " + err.message); }
  }
  for (const key of attestations.keys()) errors.push(key + ": attestation does not match a declared shared skill");
  return { claimed, certified, findings, errors };
}

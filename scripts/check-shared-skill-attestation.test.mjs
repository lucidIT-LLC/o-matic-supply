import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { verifySharedSkillAttestations as verify } from "./check-shared-skill-attestation.mjs";

const pack = "shared-fixture";
const path = "skills/operations";
const body = "---\nname: operations\ndescription: Generic procedure.\nversion: 1.0.0\n---\n";
const reference = "# Procedure\n";
const digest = (text) => createHash("sha256").update(text).digest("hex");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "shared-attestation-test-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const skill = join(root, pack, path);
  mkdirSync(join(skill, "reference"), { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), body);
  writeFileSync(join(skill, "reference/check.md"), reference);
  const declaration = { schema: 1, type: "role-neutral-shared-skills",
    skills: [{ name: "operations", path, version: "1.0.0" }] };
  const manifest = (value) => writeFileSync(join(root, pack, "shared-skills.json"), JSON.stringify(value));
  manifest(declaration);
  const attest = { pack, skill: "operations", path, version: "1.0.0", review_status: "published",
    files: { "SKILL.md": digest(body), "reference/check.md": digest(reference) } };
  const registry = join(root, "shared-skill-attestation.json");
  const writeRegistry = (...entries) => writeFileSync(registry, JSON.stringify({ schema: 1, skills: entries }));
  writeRegistry(attest);
  return { root, skill, registry, attest, declaration, manifest, writeRegistry };
}

test("an explicitly declared role-neutral skill with a published complete attestation passes", (t) => {
  const { root, skill } = fixture(t);
  const result = verify(root);
  assert.deepEqual(result.errors, []);
  assert.deepEqual([...result.certified], [join(skill, "SKILL.md")]);
});

test("draft or missing attestation fails closed", (t) => {
  const { root, registry, attest, writeRegistry } = fixture(t);
  writeRegistry({ ...attest, review_status: "draft" });
  assert.match(verify(root).errors.join(), /publication review is incomplete/);
  rmSync(registry);
  assert.match(verify(root).errors.join(), /missing or mismatched/);
});

test("changed content or missing digest fails, including supplemental procedures", (t) => {
  const { root, skill, attest, writeRegistry } = fixture(t);
  writeFileSync(join(skill, "reference/check.md"), "# Unreviewed change\n");
  assert.match(verify(root).errors.join(), /checksum mismatch/);
  writeRegistry({ ...attest, files: { "SKILL.md": digest(body) } });
  assert.match(verify(root).errors.join(), /pin every packaged skill file/);
});

test("a duplicate attestation path or a version mismatch fails", (t) => {
  const { root, attest, writeRegistry } = fixture(t);
  writeRegistry(attest, attest);
  assert.match(verify(root).errors.join(), /duplicate shared skill attestation path/);
  writeRegistry({ ...attest, version: "2.0.0" });
  assert.match(verify(root).errors.join(), /missing or mismatched/);
});

test("persona metadata, unlisted files, executable files and symlinks fail", (t) => {
  const { root, skill, attest, writeRegistry } = fixture(t);
  const bad = body.replace("version:", "agent: fixture\nversion:");
  writeFileSync(join(skill, "SKILL.md"), bad);
  writeRegistry({ ...attest, files: { ...attest.files, "SKILL.md": digest(bad) } });
  assert.match(verify(root).errors.join(), /metadata may only declare/);
  writeFileSync(join(skill, "script.js"), "");
  assert.match(verify(root).errors.join(), /only pinned Markdown/);
  rmSync(join(skill, "script.js"));
  symlinkSync(join(skill, "SKILL.md"), join(skill, "reference/linked.md"));
  assert.match(verify(root).errors.join(), /only pinned Markdown/);
});

test("missing opt-in does not claim the skill from the persona verifier", (t) => {
  const { root } = fixture(t);
  rmSync(join(root, pack, "shared-skills.json"));
  const actual = verify(root);
  assert.equal(actual.claimed.size, 0);
  assert.match(actual.errors.join(), /does not match a declared shared skill/);
});

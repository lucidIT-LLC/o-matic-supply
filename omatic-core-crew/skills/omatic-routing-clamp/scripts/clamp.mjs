#!/usr/bin/env node
// Self-check CLI for the o-MATIC routing clamp. Exit 0 allow, 2 refuse, 3 flag.
// Reads only the files named on the command line. Prints one JSON line.
//
//   node clamp.mjs check --caller probot --lane carver --roster roster.json
//   node clamp.mjs check --caller carver --lane carver --roster roster.json \
//        --delegation delegation.json [--kernel <kernel_session_id>]
//   node clamp.mjs target --target scout --roster roster.json
import { readFileSync } from "node:fs";
import { evaluateDelegateTarget, evaluateSpecialistWork } from "./routing-clamp.mjs";

const EXIT = { allow: 0, refuse: 2, flag: 3 };

function parse(argv) {
  const [mode, ...rest] = argv;
  const opts = { mode };
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i];
    if (key === "--operator-direct") { opts.operatorDirect = true; continue; }
    if (!key.startsWith("--") || i + 1 >= rest.length) throw new Error(`bad argument ${key}`);
    opts[key.slice(2)] = rest[++i];
  }
  return opts;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function main(argv) {
  let result;
  try {
    const o = parse(argv);
    const roster = o.roster ? readJson(o.roster) : null;
    if (o.mode === "target") {
      result = evaluateDelegateTarget(o.target, roster);
    } else if (o.mode === "check") {
      result = evaluateSpecialistWork({
        callerRole: o.caller, workLane: o.lane, roster,
        delegation: o.delegation ? readJson(o.delegation) : null,
        kernelSessionId: o.kernel ?? null, operatorDirect: Boolean(o.operatorDirect),
      });
    } else {
      throw new Error("mode must be check or target");
    }
  } catch (err) {
    result = { decision: "refuse", reason_code: "clamp_input_error", detail: String(err?.message ?? err) };
  }
  process.stdout.write(JSON.stringify(result) + "\n");
  return EXIT[result.decision] ?? 2;
}

process.exitCode = main(process.argv.slice(2));

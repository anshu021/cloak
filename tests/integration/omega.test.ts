import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capture } from "../support/process.ts";
import { root } from "../../src/paths.ts";
import { newRun } from "../../src/omega/checkpoint.ts";

test("the installed Omega runner restores its graph checkpoint in a fresh process", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cloak-omega-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(root, "src"), join(dir, "src"), { recursive: true });
  assert.ok(
    existsSync(join(root, "node_modules/@future-agi/omega-core")),
    "Install the root npm dependencies first",
  );
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  mkdirSync(join(dir, ".omega"));
  const state = newRun(
    {
      project: "integration-test",
      revision: "0".repeat(40),
      host: "https://sonarcloud.io",
      organization: "test",
      candidate: "",
    },
    0,
    1,
  );
  writeFileSync(join(dir, ".omega/checkpoint.json"), JSON.stringify(state));
  const handler = [
    "import {runSteps} from './src/omega/workflow.ts'",
    "import {loadRun} from './src/omega/checkpoint.ts'",
    "import {appendFileSync} from 'node:fs'",
    "const run=loadRun()",
    "const actions=[1,2,3,4,5].map(n=>async()=>{appendFileSync('effects.log',String(n));return {}})",
    "await runSteps(run,actions,Number(process.argv[2]))",
  ].join(";\n");
  writeFileSync(join(dir, "check.ts"), handler);
  const killed = capture(process.execPath, ["check.ts", "3"], dir);
  assert.equal(killed.status, 1, killed.stderr);
  const interrupted = JSON.parse(
    readFileSync(join(dir, ".omega/checkpoint.json"), "utf8"),
  );
  assert.equal(interrupted.next, 3);
  assert.ok(interrupted.omega);
  assert.match(killed.stdout, /PROCESS TERMINATED/);
  const resumed = capture(process.execPath, ["check.ts", "0"], dir);
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(readFileSync(join(dir, "effects.log"), "utf8"), "12345");
});

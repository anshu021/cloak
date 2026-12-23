// Exercise the real CLI against SonarQube without taking the overnight writer lock.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "cloak-recovery-"));
execFileSync("git", ["clone", "--quiet", "--local", "--no-hardlinks", root, dir]);
symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
const read = name => readFileSync(join(dir, name), "utf8");
const checkpoint = () => JSON.parse(read(".omega/checkpoint.json"));
const env = { ...process.env, CLOAK_TIRION_LIMIT: "0" };
for (const name of ["SLACK_WEBHOOK_URL", "DISCORD_WEBHOOK_URL", "SONAR_SCAN_TOKEN", "CLOAK_LOCKED"]) {
  delete env[name];
}
function patrol(...args) {
  const result = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "index.ts", ...args],
    { cwd: dir, stdio: "inherit", env });
  if (result.error) throw result.error;
  return result.status;
}
console.log("Live SonarQube inspection in a separate clone of HEAD. Patching and delivery disabled.");
console.log("Demo directory:", dir);
const exit = patrol("--run", "--kill-at-step", "3");
assert.equal(exit, 1, "Expected an intentional stop at step 3");
const stopped = checkpoint();
assert.equal(stopped.next, 3);
assert.ok(stopped.omega);
assert.equal(stopped.completed.length, 2);
const events = () => read("runs/night-shift.log").trim().split("\n").map(JSON.parse)
  .filter(row => row.run === stopped.id);
assert.equal(events().at(-1).message, "PROCESS TERMINATED FOR PULL-THE-PLUG TEST");
console.log("Exit 1 confirmed. Saved Omega checkpoint at step 3 for", stopped.id);
console.log("Main gate:", stopped.ctx.triage.mainGate, "| Patch:", stopped.ctx.patch.detail);
if (process.stdin.isTTY && !process.argv.includes("--auto")) {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await input.question("Press Enter to resume in a new process with --resume. ");
  } finally {
    input.close();
  }
}
assert.equal(patrol("--resume"), 0);
const finished = checkpoint();
assert.equal(finished.id, stopped.id);
assert.equal(finished.phase, "complete");
assert.deepEqual(finished.completed.slice(0, 2), stopped.completed);
const log = events();
const restart = log.findIndex(row => row.message === "RESTORING FROM CHECKPOINT AT STEP 3");
assert.ok(restart > 0);
assert.equal(log[restart + 1].message, "START Run tests");
assert.deepEqual(log.filter(row => row.message.startsWith("START ")).map(row => row.step), [1, 2, 3, 4, 5]);
console.log("Recovered at step 3. Each workflow step entered once.");
console.log("Tests:", finished.ctx.tests.state, "| Candidate gate:", finished.ctx.gate.state);
console.log("Handover saved for", finished.id);

// Read-only check for the isolated December 23 integration test. No model, scans or writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
const json = name => JSON.parse(read(name));
const project = "anshu021_cloak-candidate";
const base = json("baseline.json"), after = json("verified.json"), patch = json("patch.json");
const issue = base.triage.selected;
const origin = "https://sonarcloud.io";
async function query(endpoint, params) {
  const url = new URL("/api/" + endpoint, origin);
  url.search = new URLSearchParams(params);
  const headers = process.env.SONAR_TOKEN ? { Authorization: "Bearer " + process.env.SONAR_TOKEN } : {};
  const res = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw Error("Sonar " + endpoint + " returned HTTP " + res.status);
  return res.json();
}
async function verify() {
  console.log("Cloak  |  Controlled integration test  |  " + project);
  assert.equal(base.project, project);
  assert.equal(after.project, project);
  assert.equal(issue.key, "AaKi-HTUnc3eHZ52ULEs");
  assert.equal(issue.key, json("tirion-intent.json").issue);
  assert.equal(json("tirion-intent.json").base, base.revision);
  assert.equal(patch.state, "prepared");
  assert.equal(patch.sha, after.revision);
  assert.equal(json("scan-intent.json").sha, patch.sha);
  assert.equal(json("scan-intent.json").project, project);
  assert.equal(json("tests.json").state, "passed");
  const events = read("controlled-run.jsonl").trim().split("\n").map(JSON.parse);
  const dashboard = json("../../frontend/verified-repair.json");
  assert.equal(dashboard.project, project);
  assert.equal(dashboard.runId, events[0].run);
  assert.deepEqual(dashboard.events, events.map(({ time, step, message }) => ({ time, step, message })));
  assert.deepEqual(dashboard.issue, issue);
  assert.equal(dashboard.baseline.analysis, base.gate.analysisId);
  assert.equal(dashboard.baseline.commit, base.revision);
  assert.equal(dashboard.baseline.open, base.triage.issueTotal);
  assert.equal(dashboard.baseline.gate, base.gate.state);
  assert.equal(dashboard.candidate.analysis, after.id);
  assert.equal(dashboard.candidate.commit, after.revision);
  assert.equal(dashboard.candidate.open, after.after.issueTotal);
  assert.equal(dashboard.candidate.status, after.records[0].status);
  assert.equal(dashboard.candidate.resolution, after.records[0].resolution);
  assert.equal(dashboard.candidate.gate, after.after.mainGate);
  assert.deepEqual(dashboard.tests.results, read("test-results.txt").split("\n")
    .filter(line => line.startsWith("✔ ")).map(line => line.slice(2)));
  assert.equal(dashboard.tests.passed, 19);
  assert.equal(dashboard.tests.total, 19);
  assert.equal(dashboard.tests.failed, 0);
  assert.deepEqual(dashboard.negativeControl, {total:19, passed:18, failed:1, gate:"SKIPPED"});
  const diff = read("tirion-change.diff").split("\n");
  assert.ok(diff.includes("-" + dashboard.patch.removed));
  assert.ok(diff.includes("+" + dashboard.patch.added));
  assert.equal(new Set(events.map(x => x.run)).size, 1);
  assert.equal(patch.branch, "cloak/" + events[0].run + "-1");
  assert.deepEqual(events.filter(x => x.message.startsWith("START ")).map(x => x.step), [1,2,3,4,5]);
  const interrupted = events.findIndex(x => x.message === "PROCESS TERMINATED FOR PULL-THE-PLUG TEST");
  assert.ok(interrupted > 0);
  assert.equal(events[interrupted+1].message, "RESTORING FROM CHECKPOINT AT STEP 3");
  assert.equal(events[interrupted+2].message, "START Run tests");
  assert.match(read("test-results.txt"), /ℹ pass 19\nℹ fail 0\n/);
  assert.match(read("negative-control.txt"), /ℹ pass 18\nℹ fail 1\n/);
  assert.match(read("negative-control.txt"), /state: 'SKIPPED'/);
  console.log("Local   " + issue.rule + "   " + issue.file + "   " + issue.key);
  console.log(read("tirion-change.diff").split("\n").filter(l => /^[+-]  /.test(l)).join("\n"));
  console.log("Local   Restarted at step 3. Each step started once. 19/19 tests passed.");
  console.log("Local   Separate broken change failed one test. Scan skipped.");
  console.log("Local   Dashboard matches the recorded repair evidence.");
  if (process.argv.includes("--offline")) return;
  const blob = execFileSync("git", ["rev-parse", "3060c94:src/preflight.ts"], {cwd:new URL(".",import.meta.url),encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  assert.ok(read("tirion-development.txt").includes(blob));
  console.log("Git     Preflight source matches the saved Tirion comparison for 3060c94.");
  const [history, current, gate] = await Promise.all([
    query("project_analyses/search", { project, ps:100 }),
    query("issues/search", { componentKeys:project, issues:issue.key }),
    query("qualitygates/project_status", { analysisId:after.id }),
  ]);
  for (const [id,revision] of [[base.gate.analysisId,base.revision],[after.id,after.revision]]) {
    const item = history.analyses.find(a => a.key === id);
    assert.ok(item, "Analysis missing from the last 100 results: " + id);
    assert.equal(item.revision,revision);
  }
  const resolved = current.issues.find(i => i.key === issue.key);
  assert.ok(resolved,"Original issue not returned by Sonar");
  assert.equal(resolved.component,project + ":" + issue.file);
  assert.equal(resolved.rule,issue.rule);
  assert.equal(resolved.status,"CLOSED");
  assert.equal(resolved.resolution,"FIXED");
  assert.equal(gate.projectStatus.status,"OK");
  console.log("Sonar   Commits " + base.revision.slice(0,7) + " → " + after.revision.slice(0,7));
  console.log("Sonar   Candidate analysis " + after.id + "   Gate " + gate.projectStatus.status);
  console.log("Sonar   " + resolved.key + "   " + resolved.status + " / " + resolved.resolution);
}
verify().catch(e => {
  console.error("Verification incomplete. " + e.message);
  process.exitCode = 1;
});

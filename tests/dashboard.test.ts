import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { workspacePaths } from "../src/paths.ts";
import { newRun } from "../src/omega/checkpoint.ts";
import { save } from "../src/io.ts";
import type { LogLine } from "../src/types.ts";
import { snapshot, type Patrol, type Snapshot } from "../frontend/status.ts";
import {
  duration,
  eventRole,
  findings,
  gateLabel,
  heartbeat,
  outcome,
  progress,
  projectName,
  recentEvents,
  sonarLink,
  stage,
} from "../frontend/patrol.ts";

// Use the installed React tree even when the candidate runs from a nested Git worktree.
const frontend = new URL(
  "../../frontend/package.json",
  import.meta.resolve("typescript/package.json"),
);
const react = createRequire(frontend);
const { createElement } = react("react");
const { renderToStaticMarkup } = react("react-dom/server");

// Node's native TypeScript loader does not parse JSX. Compile the view only for these render tests.
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id === "react" || id === "react/jsx-runtime")
      return next(id, { ...ctx, parentURL: frontend.href });
    return next(id);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url);
    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        inlineSourceMap: true,
        inlineSources: true,
      },
    });
    return { source: outputText, format: "module", shortCircuit: true };
  },
});
const { DashboardView } = await import(
  new URL("../frontend/Dashboard.tsx", import.meta.url).href
);
hooks.deregister();

const start = Date.parse("2026-12-19T22:00:00Z");
const iso = (seconds: number) => new Date(start + seconds * 1000).toISOString();
function sample(): Patrol {
  return {
    id: "abc",
    project: "org_cloak",
    candidate: "org_candidate",
    organization: "org",
    hostname: "https://sonarcloud.io",
    revision: "123456789",
    cycle: 1,
    completed: [1, 2, 3, 4, 5].map(iso),
    next: 6,
    phase: "waiting",
    started: start,
    until: start + 21600000,
    nextPoll: start + 905000,
    interval: 900000,
    error: undefined,
    issues: 0,
    hotspots: 0,
    selected: undefined,
    mainGate: "OK",
    metrics: {
      coverage: "80.0",
      duplicated_lines_density: "0.0",
      ncloc: "2374",
    },
    patch: { state: "skipped", detail: "No eligible issue" },
    tests: { state: "skipped", detail: "No prepared candidate" },
    gate: { state: "SKIPPED", detail: "No patch" },
    delivery: [],
    report: "# Observations",
    history: [],
  };
}
function log(message: string, seconds = 60, step = 6): LogLine {
  return { run: "abc", cycle: 1, step, message, time: iso(seconds) };
}
function render(
  run: Patrol | null,
  initialTab = "Overview",
  logs: LogLine[] = [log(heartbeat)],
  link = "Live feed",
  auto = true,
) {
  const data: Snapshot = run ? { run, logs } : { run: null, logs: [] };
  const feed = { data, auto, link, at: start + 60000, busy: false };
  return renderToStaticMarkup(
    createElement(DashboardView, { feed, now: start + 91000, initialTab }),
  ) as string;
}

test("a complete check does not finish a six-hour shift or imply tests ran", () => {
  const run = sample();
  const view = progress(run, [log(heartbeat)], start + 90000);
  assert.equal(view.percent, 0.4);
  assert.equal(view.poll, 815000);
  assert.equal(duration(view.elapsed), "00:01:30");
  assert.equal(duration(view.remaining), "05:58:30");
  assert.equal(duration(65000, true), "01:05");
  assert.equal(duration(100 * 3600000), "100:00:00");
  assert.equal(duration(-10), "00:00:00");
  const html = render(run, "Overview", [
    log("DONE Run tests", 3, 3),
    log(heartbeat),
  ]);
  for (const text of [
    "org_cloak",
    "org_candidate",
    "1234567",
    "Monitoring",
    "06:00:00",
    "00:01:31",
    "Next check in 13:34",
    "80.0%",
    "No patch to test",
    "Run tests · skipped",
    "5/5 recorded",
    "Saved at",
  ])
    assert.ok(html.includes(text), text);
  assert.equal(html.match(/>Skipped</g)?.length, 3);
  assert.equal(stage(run, 2, false).label, "Skipped");
  assert.equal(stage(run, 3, false).label, "Skipped");
  assert.equal(gateLabel(run.mainGate), "Passed");
  assert.equal(projectName(run), "cloak");
  assert.match(sonarLink(run, true), /org_candidate$/);
  assert.match(
    sonarLink({ ...run, hostname: "javascript:bad", project: "a&org=b" }),
    /^https:\/\/sonarcloud.io\/dashboard\?id=a%26org%3Db$/,
  );
});

test("single runs advance by recorded steps, stopped timers freeze, completed shifts use the finish event", () => {
  const run: Patrol = {
    ...sample(),
    phase: "running",
    until: start,
    next: 3,
    completed: [iso(1), iso(2)],
    patch: {
      state: "prepared",
      branch: "fix/demo",
      sha: "aa",
      detail: "ready",
    },
    tests: undefined,
    gate: undefined,
    report: undefined,
  };
  const active = progress(run, [], start + 4000);
  assert.equal(active.percent, 40);
  assert.match(active.description, /test suite/);
  assert.match(render(run), /Step 3 of 5/);
  assert.match(render(run), /Queued/);
  assert.match(render(run, "Morning report"), /report pending/);
  const crash = log("PROCESS TERMINATED FOR PULL-THE-PLUG TEST", 3, 3);
  assert.match(render(run, "Overview", [crash]), /Interrupted/);
  assert.equal(progress(run, [crash], start + 600000).elapsed, 3000);
  const resume = log("RESTORING FROM CHECKPOINT AT STEP 3", 8, 3);
  assert.equal(progress(run, [crash, resume], start + 9000).halted, false);
  assert.equal(eventRole(resume), "Omega");
  assert.equal(stage(run, 2, true).label, "Stopped");
  assert.match(
    render({ ...run, error: "Failed to read tests" }),
    /Needs attention/,
  );
  const complete: Patrol = { ...sample(), phase: "complete" };
  const done = progress(
    complete,
    [log("Patrol completed", 21604)],
    start + 86400000,
  );
  assert.equal(done.elapsed, 21604000);
  assert.equal(done.percent, 100);
  assert.equal(done.remaining, 0);
  assert.match(
    render(complete, "Overview", [log("Patrol completed", 21604)]),
    /Patrol complete/,
  );
  assert.equal(
    progress(sample(), [log(heartbeat)], start + 200000).status,
    "Heartbeat overdue",
  );
  assert.match(
    render(sample(), "Overview", [], "Offline"),
    /Connection interrupted/,
  );
  assert.match(
    render(sample(), "Overview", [], "Live feed", false),
    /Feed paused/,
  );
  assert.match(render(null), /Waiting for a patrol/);
  assert.match(render(null, "Overview", [], "Offline"), /Dashboard offline/);
  assert.match(
    render(null, "Overview", [], "Connecting"),
    /Connecting to Cloak/,
  );
});

test("selected issue, tests and actual candidate analysis stay distinct from main", () => {
  const run = sample();
  run.issues = 1;
  run.selected = {
    key: "A",
    file: "src/main.ts",
    line: 27,
    severity: "MAJOR",
    rule: "ts:123",
    message: "Avoid <script>",
  };
  run.patch = {
    state: "prepared",
    branch: "fix/demo",
    sha: "abcd",
    detail: "ready",
  };
  run.tests = { state: "passed", detail: "All good" };
  run.gate = { state: "OK", detail: "Passed gate", analysisId: "analysis-1" };
  run.delivery = ["slack: delivered"];
  const html = render(run);
  assert.ok(
    html.includes("analysis-1") &&
      html.includes("fix/demo") &&
      html.includes("src/main.ts:27"),
  );
  assert.match(html, /Avoid &lt;script&gt;/);
  assert.match(html, /ready for review/);
  const report = render(run, "Morning report");
  assert.match(report, /morning-handover.md/);
  assert.match(report, /slack: delivered/);
  assert.match(report, /analysis-1/);
  assert.match(
    sonarLink(
      { ...run, candidate: "", hostname: "https://sonarqube.us" },
      true,
    ),
    /sonarqube.us.*branch=fix%2Fdemo/,
  );
  assert.equal(
    projectName({ ...run, project: "cloak-service" }),
    "cloak-service",
  );
  run.tests = { state: "failed", detail: "Timeout" };
  run.gate = { state: "SKIPPED", detail: "No scan" };
  assert.match(render(run), /Candidate tests failed/);
  assert.equal(stage(run, 3, false).detail, "Tests failed");
  assert.equal(stage(run, 2, false).tone, "bad");
  run.tests = { state: "passed", detail: "OK" };
  run.gate.state = "UNKNOWN";
  assert.match(outcome(run), /uncertain/);
  assert.equal(stage(run, 3, false).tone, "warning");
  run.gate.state = "ERROR";
  assert.equal(stage(run, 3, false).tone, "bad");
  assert.match(outcome(run), /no passing/);
  run.patch.state = "review";
  run.gate.state = "SKIPPED";
  assert.match(outcome(run), /maintainer/);
  assert.equal(stage(run, 1, false).label, "Review");
  run.patch.state = "skipped";
  assert.equal(outcome(run), "ready");
  run.delivery = ["discord: uncertain"];
  assert.equal(stage(run, 4, false).label, "Review");
  run.hotspots = 1;
  assert.match(outcome(run), /human review/);
  assert.match(findings(run), /1 code smell and 1 hotspot$/);
  run.mainGate = "ERROR";
  assert.match(outcome(run), /main quality gate/);
  assert.equal(gateLabel("SKIPPED"), "Skipped");
  assert.equal(gateLabel("NONE"), "No result");
});

test("activity preserves handoffs and recovery while the preview collapses repetitive heartbeats", () => {
  const logs = [
    log("START Triage issues", 1, 1),
    log("DONE Triage issues", 2, 1),
    log("DONE Run tests", 4, 3),
    log(heartbeat),
    log(heartbeat, 120),
  ];
  assert.deepEqual(recentEvents(logs), [logs[4], logs[2], logs[1]]);
  const html = render(sample(), "Activity log", logs);
  for (const text of [
    "Inspector",
    "Gatekeeper",
    "System",
    "Hide heartbeats",
    "Search events",
    "All cycles",
  ])
    assert.ok(html.includes(text), text);
  assert.match(
    render(sample(), "Activity log", []),
    /Waiting for the first event/,
  );
});

test("snapshot isolates runs, excludes private workflow state and keeps previous handover separate during a new cycle", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cloak-dashboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const paths = workspacePaths(dir);
  assert.equal(snapshot(paths).run, null);
  const run = newRun(
    {
      host: "https://sonarcloud.io",
      organization: "org",
      project: "app",
      candidate: "other",
      revision: "abc1234",
    },
    6,
    15,
  );
  run.omega = { hidden: "sensitive" };
  run.ctx.report = "# Cycle one evidence";
  save(join(paths.evidenceDir(run.id, 1), "cycle.json"), run);
  run.cycle = 2;
  run.ctx = {};
  save(paths.checkpointFile, run);
  writeFileSync(
    paths.logFile,
    [log("another run"), { ...log("actual run"), run: run.id }]
      .map((l) => JSON.stringify(l))
      .join("\n"),
  );
  const data = snapshot(paths);
  assert.equal(data.logs.length, 1);
  assert.doesNotMatch(JSON.stringify(data), /sensitive|another run/);
  assert.equal(data.run?.report, undefined);
  assert.equal(data.run?.history.at(-1)?.cycle, 1);
  assert.match(render(data.run, "Morning report"), /Cycle one evidence/);
  assert.match(render(data.run), /Step 1 of 5/);
});

test("shift totals preserve earlier failed tests and successful patches across quiet cycles", () => {
  const run = sample();
  run.cycle = 3;
  const prior = sample();
  prior.patch = { state: "prepared", detail: "fix", branch: "demo/fix" };
  prior.tests = { state: "failed", detail: "Test failed" };
  run.history = [
    prior,
    {
      ...prior,
      cycle: 2,
      tests: { state: "passed", detail: "ok" },
      gate: { state: "OK", detail: "verified" },
    },
  ];
  const html = render(run, "Morning report");
  assert.match(html, /Review problems in cycle 1/);
  assert.match(html, /Patches ready for review from cycle 2/);
  assert.match(html, /Checks recorded<\/dt><dd>3/);
  assert.match(html, /Test suites run<\/dt><dd>2/);
  assert.match(html, /Cycle 3 · Latest/);
  run.cycle = 4;
  assert.match(render(run, "Morning report"), /Showing 3 of 4/);
  const logs = [log("START Triage issues", 0, 1), log("START Run tests", 2, 3)];
  const live: Patrol = {
    ...sample(),
    phase: "running",
    next: 3,
    completed: [iso(1), iso(2)],
  };
  assert.equal(progress(live, logs, start + 8000).stepMs, 6000);
  assert.match(render(live, "Overview", logs), /Cycle time 01:31/);
  assert.equal(progress(sample(), logs, start + 90000).cycleMs, 5000);
});

test("archived proof stays separate from live results and works without a checkpoint", () => {
  const overview = render(sample());
  assert.match(overview, /href="#repair"/);
  assert.match(overview, /Controlled test/);
  assert.match(overview, /No patch to test/);
  assert.equal(overview.match(/>Skipped</g)?.length, 3);
  assert.match(render(null), /href="#repair"/);
  for (const live of [null, sample()]) {
    const page = render(live, "Verified repair");
    assert.match(page, /Recorded run/);
    assert.match(page, /Controlled integration test/);
    assert.match(page, /19\/19 tests passed/);
    assert.match(page, /Math.trunc\(percent\)/);
    assert.match(page, /CLOSED \/ FIXED/);
    assert.match(page, /Omega resumed at step 3/);
    assert.match(page, /Gatekeeper skipped the SonarQube scan/);
    assert.match(page, /controlled repair preserves whole percentages/);
    assert.match(
      page,
      /sonarcloud.io\/project\/issues\?id=anshu021_cloak-candidate/,
    );
    assert.doesNotMatch(
      page,
      /org_cloak|Waiting for a patrol|Live feed|Shift progress/,
    );
    const data = /href="data:application\/json;charset=utf-8,([^"]+)"/.exec(
      page,
    );
    assert.ok(data);
    const raw = decodeURIComponent(data[1]);
    const record = JSON.parse(raw);
    assert.equal(record.issue.key, "AaKi-HTUnc3eHZ52ULEs");
    assert.equal(record.tests.passed, record.tests.results.length);
    assert.equal(record.tests.failed, 0);
    assert.equal(record.negativeControl.gate, "SKIPPED");
    assert.equal(
      record.candidate.commit,
      "37dd325aa580fe1ebc46ea82a23e52d7abeacff5",
    );
    assert.equal(
      record.candidate.analysis,
      "56750a76-2045-4626-9143-0af03530bb6b",
    );
    assert.ok(page.includes("analysisId=" + record.candidate.analysis));
    assert.deepEqual(
      record.events
        .filter((e: LogLine) => e.message.startsWith("START "))
        .map((e: LogLine) => e.step),
      [1, 2, 3, 4, 5],
    );
    assert.doesNotMatch(
      raw,
      /SONAR_TOKEN|Bearer |\.omega\/|\/home\/|\/tmp\/|sess_/,
    );
  }
});

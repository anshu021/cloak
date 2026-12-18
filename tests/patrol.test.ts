import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capture } from "./support/process.ts";
import { Sonar } from "../src/sonar/client.ts";
import { selectIssue } from "../src/agents/inspector.ts";
import { digest, deliver } from "../src/agents/reporter.ts";
import { loadRun, newRun, performStep } from "../src/omega/checkpoint.ts";
import { save } from "../src/io.ts";
import { tail } from "../frontend/status.ts";

function fresh() {
  return newRun(
    {
      host: "https://sonarcloud.io",
      project: "cloak",
      candidate: "",
      organization: "example",
      revision: "a".repeat(40),
    },
    0,
    15,
  );
}
function tmp(t: { after: (cb: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "cloak-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("Sonar data uses independent issue and hotspot APIs, pagination, and authenticated reads", async () => {
  const routes: string[] = [];
  const sonar = new Sonar(
    "https://sonarcloud.io",
    "cloak",
    "example",
    "local-test-token",
    async (input, init) => {
      const u = new URL(String(input));
      routes.push(u.pathname);
      assert.equal(
        new Headers(init?.headers).get("Authorization"),
        "Bearer local-test-token",
      );
      const record = {
        key: "k",
        rule: "ts:S",
        severity: "MAJOR",
        component: "cloak:src/meter.ts",
        message: "Reduce duplication",
      };
      if (u.pathname.endsWith("/issues/search")) {
        assert.equal(u.searchParams.get("resolved"), "false");
        return Response.json({
          paging: { total: 2 },
          issues: [{ ...record, key: u.searchParams.get("p") }],
        });
      }
      if (u.pathname.endsWith("/hotspots/search"))
        return Response.json({
          paging: { total: 1 },
          hotspots: [{ key: "h" }],
        });
      if (u.pathname.endsWith("/measures/component"))
        return Response.json({
          component: { measures: [{ metric: "coverage", value: "80" }] },
        });
      return Response.json({ projectStatus: { status: "OK" } });
    },
  );
  const out = await sonar.inspect();
  assert.equal(out.issues.length, 2);
  assert.equal(out.issues[0].file, "src/meter.ts");
  assert.deepEqual(out.hotspots, ["h"]);
  assert.equal(out.metrics.coverage, "80");
  assert.equal(out.mainGate, "OK");
  assert.equal(routes.length, 5);
});
test("candidate gate is read by exact analysis id and preserves a failing result", async () => {
  const sonar = new Sonar(
    "https://sonarcloud.io",
    "p",
    "org",
    "x",
    async (input) => {
      const u = new URL(String(input));
      if (u.pathname.endsWith("/ce/task"))
        return Response.json({
          task: { status: "SUCCESS", analysisId: "an7", componentKey: "p" },
        });
      assert.equal(u.searchParams.get("analysisId"), "an7");
      assert.equal(u.searchParams.has("projectKey"), false);
      return Response.json({ projectStatus: { status: "ERROR" } });
    },
  );
  assert.equal((await sonar.gateForTask("t", "p")).state, "ERROR");
  await assert.rejects(
    () => sonar.gateForTask("t", "different"),
    /another project/,
  );
});
test("maintainability selection excludes traversal, attempted issues and unsupported paths", () => {
  const seed = {
    key: "a",
    rule: "r",
    file: "src/a.ts",
    message: "m",
    severity: "MINOR",
  };
  assert.equal(
    selectIssue(
      [
        seed,
        { ...seed, key: "b", severity: "BLOCKER" },
        { ...seed, key: "outside", file: "src/../.env", severity: "BLOCKER" },
      ],
      [],
    )?.key,
    "b",
  );
  assert.equal(selectIssue([seed], ["a"]), undefined);
});
test("each of five plug-test boundaries exits 1 and resumes without repeating completed work", (t) => {
  const dir = tmp(t);
  const cp = new URL("../src/omega/checkpoint.ts", import.meta.url).href;
  const io = new URL("../src/io.ts", import.meta.url).href;
  for (let kill = 1; kill <= 5; kill++) {
    const state = join(dir, "state-" + kill),
      effects = state + ".log";
    save(state, fresh());
    const script = [
      "import {loadRun,performStep} from " + JSON.stringify(cp),
      "import {save} from " + JSON.stringify(io),
      "import {appendFileSync} from 'node:fs'",
      "const r=loadRun(" + JSON.stringify(state) + ")",
      "for(let n=1;n<=5;n++)await performStep(r,n,async()=>{appendFileSync(" +
        JSON.stringify(effects) +
        ",String(n));return {}},r=>save(" +
        JSON.stringify(state) +
        ",r),console.log,Number(process.argv[1]))",
    ].join(";\n");
    const killed = capture(
      process.execPath,
      ["--input-type=module", "-e", script, String(kill)],
      dir,
    );
    assert.equal(killed.status, 1, killed.stderr);
    assert.match(
      killed.stdout,
      /PROCESS TERMINATED FOR PULL-THE-PLUG TEST/,
      killed.stderr,
    );
    assert.equal(loadRun(state)?.next, kill);
    const resumed = capture(
      process.execPath,
      ["--input-type=module", "-e", script, "0"],
      dir,
    );
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(readFileSync(effects, "utf8"), "12345");
    assert.equal(loadRun(state)?.next, 6);
  }
});
test("failed step leaves the checkpoint on the current step", async (t) => {
  const dir = tmp(t),
    file = join(dir, "checkpoint.json"),
    r = fresh();
  save(file, r);
  await assert.rejects(
    () =>
      performStep(
        r,
        1,
        async () => {
          throw Error("network");
        },
        (r) => save(file, r),
        () => {},
      ),
    /network/,
  );
  assert.equal(loadRun(file)?.next, 1);
  writeFileSync(file, "{}");
  assert.throws(() => loadRun(file), /Invalid patrol checkpoint/);
});
test("lost webhook acknowledgement is recorded and never automatically resubmitted", async (t) => {
  const receipt = join(tmp(t), "webhook.json");
  let calls = 0;
  const send = async () => {
    calls++;
    throw Error("lost acknowledgement");
  };
  const url = "https://hooks.slack.com/services/example";
  assert.equal(
    await deliver("slack", url, "digest", receipt, send),
    "slack: uncertain",
  );
  assert.equal(
    await deliver("slack", url, "digest", receipt, send),
    "slack: uncertain",
  );
  assert.equal(calls, 1);
});
test("log tail tolerates an unfinished last write; handover distinguishes two gates", (t) => {
  const file = join(tmp(t), "log");
  appendFileSync(file, '{"message":"started"}\n{"message":"done"}\n{"mes');
  assert.deepEqual(
    tail(file).map((l) => l.message),
    ["started", "done"],
  );
  const r = fresh();
  r.ctx = {
    triage: {
      issues: [],
      issueTotal: 1,
      hotspots: ["hotspot-x"],
      hotspotTotal: 1,
      mainGate: "OK",
      metrics: {},
    },
    gate: { state: "ERROR", detail: "policy" },
  };
  assert.match(digest(r), /Main quality gate: OK/);
  assert.match(digest(r), /Candidate gate: ERROR/);
  assert.match(digest(r), /hotspot-x/);
});

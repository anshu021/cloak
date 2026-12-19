import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { capture } from "./support/process.ts";
import { root } from "../src/paths.ts";
import { newRun } from "../src/omega/checkpoint.ts";

test("local patch, test and scanner adapters preserve main and reuse external receipts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cloak-adapters-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(root, "src"), join(dir, "src"), { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      type: "module",
      scripts: {
        test: "node --experimental-test-isolation=none --test sample.test.mjs",
      },
    }),
  );
  writeFileSync(join(dir, ".gitignore"), ".omega/\nruns/\n");
  writeFileSync(join(dir, "src/meter.ts"), "export const meter = 1;\n");
  writeFileSync(
    join(dir, "sample.test.mjs"),
    "import assert from 'node:assert/strict';import {meter} from './src/meter.ts';assert.equal(meter,1);",
  );
  const git = (...args: string[]) => {
    const r = capture("git", args, dir);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("add", ".");
  git(
    "-c",
    "user.name=Cloak test",
    "-c",
    "user.email=test@localhost",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "fixture",
  );
  const run = newRun(
    {
      project: "p",
      host: "https://sonarqube.us",
      organization: "org",
      candidate: "",
      revision: git("rev-parse", "HEAD"),
    },
    0,
    15,
  );
  run.ctx.triage = {
    issueTotal: 1,
    hotspotTotal: 0,
    metrics: {},
    hotspots: [],
    issues: [],
    mainGate: "OK",
    selected: {
      key: "x",
      rule: "test",
      file: "src/meter.ts",
      severity: "MINOR",
      message: 'fixture with quotes "; should be one argument',
    },
  };
  const evidence = join(dir, "runs", run.id, "1");
  mkdirSync(evidence, { recursive: true });
  const bin = join(dir, ".omega", "test-bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "package.json"), '{"type":"commonjs"}');
  const fake = (name: string, s: string) =>
    writeFileSync(join(bin, name), "#!/usr/bin/env node\n" + s, {
      mode: 0o755,
    });
  fake(
    "tirion",
    [
      "const fs = require('node:fs');",
      "if (process.argv[2] === '--version') process.exit(0);",
      "if (process.argv[2] !== '--prompt' || process.env.SONAR_TOKEN) process.exit(3);",
      "const option = name => process.argv[process.argv.indexOf(name) + 1];",
      "if (option('--max-model-requests') !== '6' || option('--max-output-tokens') !== '2048') process.exit(4);",
      "if (!process.argv.includes('--no-subagents')) process.exit(5);",
      "fs.appendFileSync('src/meter.ts', '// Reviewed\\n');",
      "fs.appendFileSync(" +
        JSON.stringify(join(evidence, "tirion.calls")) +
        ", '1');",
      "if (process.argv[3].includes('simulate cutoff')) process.exit(1);",
    ].join("\n"),
  );
  fake(
    "sonar-scanner",
    [
      "const fs = require('node:fs');",
      "if (process.argv[2] === '--version') process.exit(0);",
      "if (!process.argv.includes('-Dsonar.region=us')) process.exit(2);",
      "const meta = process.argv.find(arg => arg.startsWith('-Dsonar.scanner.metadataFilePath=')).split('=')[1];",
      "fs.writeFileSync(meta, 'ceTaskId=demo-task\\n');",
      "fs.appendFileSync(" +
        JSON.stringify(join(evidence, "scanner.calls")) +
        ", '1');",
    ].join("\n"),
  );
  const previous = process.env.PATH,
    oldToken = process.env.SONAR_TOKEN,
    oldLimit = process.env.CLOAK_TIRION_LIMIT;
  process.env.PATH = bin + ":" + previous;
  process.env.SONAR_TOKEN = "fixture";
  delete process.env.CLOAK_TIRION_LIMIT;
  try {
    const { fix } = await import(join(dir, "src/agents/fixer.ts"));
    const { testCandidate, verify } = await import(
      join(dir, "src/agents/gatekeeper.ts")
    );
    run.ctx.patch = await fix(run);
    assert.equal(run.ctx.patch?.state, "prepared");
    assert.equal((await fix(run)).sha, run.ctx.patch?.sha);
    assert.equal(git("rev-parse", "HEAD"), run.revision);
    assert.equal(git("branch", "--show-current"), "main");
    run.ctx.tests = await testCandidate(run);
    assert.equal(run.ctx.tests?.state, "passed");
    const sonar = {
      gateForTask: async (id: string, p: string) => {
        assert.equal(id, "demo-task");
        assert.equal(p, "p");
        return { state: "OK", analysisId: "demo-analysis", detail: "fixture" };
      },
    };
    assert.equal((await verify(run, sonar)).analysisId, "demo-analysis");
    await verify(run, sonar);
    rmSync(join(evidence, "report-task.txt"));
    assert.equal((await verify(run, sonar)).state, "UNKNOWN");
    rmSync(join(evidence, "patch.json"));
    assert.equal((await fix(run)).state, "review");
    assert.equal(readFileSync(join(evidence, "tirion.calls"), "utf8"), "1");
    assert.equal(readFileSync(join(evidence, "scanner.calls"), "utf8"), "1");

    const usage = join(dir, ".omega", "tirion-attempts.json");
    const nextCycle = { ...run, cycle: 2 };
    const nextRun = {
      ...run,
      id: randomUUID(),
      ctx: { triage: run.ctx.triage },
    };
    assert.match((await fix(nextRun)).detail, /five-hour limit/);
    writeFileSync(
      usage,
      JSON.stringify([{ run: run.id, started: Date.now() - 6 * 3600000 }]),
    );
    assert.match(
      (await fix(nextCycle)).detail,
      /limit reached for this patrol/,
    );
    process.env.CLOAK_TIRION_LIMIT = "0";
    assert.equal((await fix(nextRun)).state, "skipped");
    delete process.env.CLOAK_TIRION_LIMIT;
    nextRun.ctx.triage!.selected!.message = "simulate cutoff";
    const stopped = await fix(nextRun);
    assert.equal(stopped.state, "review");
    assert.match(stopped.detail, /Tirion exited 1/);
    assert.equal(git("rev-parse", stopped.branch!), run.revision);
    assert.equal(
      (await testCandidate({ ...nextRun, ctx: { patch: stopped } })).state,
      "skipped",
    );
    assert.equal((await fix({ ...nextRun, cycle: 2 })).state, "skipped");
    assert.equal(readFileSync(join(evidence, "tirion.calls"), "utf8"), "11");
  } finally {
    if (oldLimit === undefined) delete process.env.CLOAK_TIRION_LIMIT;
    else process.env.CLOAK_TIRION_LIMIT = oldLimit;
    process.env.PATH = previous;
    if (oldToken === undefined) delete process.env.SONAR_TOKEN;
    else process.env.SONAR_TOKEN = oldToken;
  }
});

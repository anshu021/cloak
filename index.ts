import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { checkpointFile, evidenceDir, root, stateDir } from "./src/paths.ts";
import { loadRun, newRun } from "./src/omega/checkpoint.ts";
import { log, save } from "./src/io.ts";
import { git } from "./src/process.ts";
import { Sonar } from "./src/sonar/client.ts";
import type { Run } from "./src/types.ts";
const { values } = parseArgs({
  options: {
    run: { type: "boolean" },
    resume: { type: "boolean" },
    "kill-at-step": { type: "string" },
    hours: { type: "string" },
    "interval-minutes": { type: "string" },
    help: { type: "boolean" },
  },
});
if (values.help || (!values.run && !values.resume)) {
  console.log(
    "Cloak • npm run patrol -- --run [--hours 6 --interval-minutes 15] [--kill-at-step 1..5]\nResume: npm run patrol -- --resume",
  );
  process.exit(values.help ? 0 : 2);
}
if (values.run && values.resume) throw Error("Choose --run or --resume");
function numeric(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  const n = Number(value ?? fallback);
  if (!Number.isFinite(n) || n < min || n > max)
    throw Error("Invalid numeric flag: " + value);
  return n;
}
const kill =
  values["kill-at-step"] === undefined
    ? undefined
    : numeric(values["kill-at-step"], 1, 1, 5);
if (kill !== undefined && !Number.isInteger(kill))
  throw Error("Kill step must be an integer 1..5");
const hours = numeric(values.hours, 0, 0, 168),
  interval = numeric(values["interval-minutes"], 15, 1, 360);
mkdirSync(stateDir, { recursive: true, mode: 0o700 });
// flock holds the writer lock across exec and releases it on abrupt process death.
if (process.env.CLOAK_LOCKED !== "1") {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (pair): pair is [string, string] => typeof pair[1] === "string",
    ),
  );
  process.execve!(
    "/usr/bin/flock",
    [
      "flock",
      "-n",
      "-E",
      "75",
      "-F",
      join(stateDir, "writer.lock"),
      process.execPath,
      ...process.execArgv,
      ...process.argv.slice(1),
    ],
    { ...env, CLOAK_LOCKED: "1" },
  );
}
let run: Run | undefined;
try {
  const host = process.env.SONAR_HOST_URL || "https://sonarcloud.io",
    project = process.env.SONAR_PROJECT_KEY || "",
    organization = process.env.SONAR_ORGANIZATION || "",
    candidate = process.env.SONAR_CANDIDATE_PROJECT_KEY || "";
  if (candidate && candidate === project)
    throw Error("Use a separate candidate project key or a named branch");
  const sonar = new Sonar(
    host,
    project,
    organization,
    process.env.SONAR_TOKEN || "",
  );
  if (
    realpathSync(await git(["rev-parse", "--show-toplevel"], root)) !==
    realpathSync(root)
  )
    throw Error("Initialize a dedicated Git repository in cloak");
  const saved = loadRun();
  if (values.resume && !saved) throw Error("No checkpoint to resume");
  if (saved && (saved.phase !== "complete" || values.resume)) {
    if (
      saved.project !== project ||
      saved.host !== host ||
      saved.candidate !== candidate ||
      saved.organization !== organization
    )
      throw Error("Sonar settings differ from the saved run");
    run = saved;
    log(run, "RESTORING FROM CHECKPOINT AT STEP " + run.next);
    if (run.phase === "complete") {
      console.log("Patrol already completed");
      process.exit(0);
    }
  } else {
    const revision = await git(["rev-parse", "--verify", "HEAD"], root);
    run = newRun(
      { host, project, organization, candidate, revision },
      hours,
      interval,
    );
    save(checkpointFile, run);
    log(run, "Patrol started");
  }
  const { cycle } = await import("./src/omega/workflow.ts");
  while (true) {
    if (run.phase === "waiting") {
      while (Date.now() < run.nextPoll) {
        await sleep(Math.min(60_000, run.nextPoll - Date.now()));
        log(run, "Monitoring window active");
      }
      run.cycle++;
      run.next = 1;
      run.completed = [];
      run.ctx = {};
      delete run.omega;
      run.phase = "running";
      save(checkpointFile, run);
    }
    if (run.next <= 5) await cycle(run, sonar, kill);
    save(join(evidenceDir(run.id, run.cycle), "cycle.json"), run);
    if (Date.now() >= run.until) {
      run.phase = "complete";
      save(checkpointFile, run);
      log(run, "Patrol completed");
      break;
    }
    run.phase = "waiting";
    run.nextPoll = Math.min(Date.now() + run.interval, run.until);
    save(checkpointFile, run);
  }
} catch (error) {
  const msg = error instanceof Error ? error.message : "Patrol failed";
  if (run) {
    run.lastError = msg.slice(0, 600);
    save(checkpointFile, run);
    log(run, "ERROR " + run.lastError);
  }
  console.error(msg);
  process.exitCode = 1;
}

import type { AgentWorkflowCheckpoint } from "@future-agi/omega-core";
import { randomUUID } from "node:crypto";
import { checkpointFile } from "../paths.ts";
import { read, save } from "../io.ts";
import type { Run, Context } from "../types.ts";
import { steps } from "../types.ts";
export function newRun(
  settings: Pick<
    Run,
    "project" | "host" | "organization" | "candidate" | "revision"
  >,
  hours: number,
  intervalMinutes: number,
): Run {
  const started = Date.now();
  return {
    version: 1,
    id: randomUUID(),
    ...settings,
    started,
    until: started + hours * 3_600_000,
    interval: intervalMinutes * 60_000,
    cycle: 1,
    next: 1,
    phase: "running",
    nextPoll: 0,
    seen: [],
    ctx: {},
    completed: [],
  };
}
export function loadRun(file = checkpointFile) {
  const r = read<Run>(file);
  if (
    r &&
    (r.version !== 1 ||
      !Number.isInteger(r.next) ||
      r.next < 1 ||
      r.next > 6 ||
      !/^[0-9a-f-]{36}$/.test(r.id) ||
      !Number.isSafeInteger(r.cycle) ||
      r.cycle < 1 ||
      !r.ctx ||
      !Array.isArray(r.completed) ||
      !Array.isArray(r.seen) ||
      !["running", "waiting", "complete"].includes(r.phase) ||
      r.completed.length !== r.next - 1)
  )
    throw Error("Invalid patrol checkpoint. Preserve the file for recovery.");
  return r;
}
export function saveOmega(run: Run, checkpoint: AgentWorkflowCheckpoint) {
  run.omega = checkpoint;
  save(checkpointFile, run);
}
export async function performStep(
  run: Run,
  n: number,
  action: () => Promise<Partial<Context>>,
  persist: (r: Run) => void,
  record: (s: string) => void,
  killAt?: number,
) {
  if (n < run.next) return;
  if (n !== run.next || n < 1 || n > steps.length)
    throw Error("Unexpected workflow step " + n);
  if (killAt === n) {
    record("PROCESS TERMINATED FOR PULL-THE-PLUG TEST");
    process.exit(1);
  }
  record("START " + steps[n - 1]);
  const context = await action();
  Object.assign(run.ctx, context);
  if (
    n === 2 &&
    run.ctx.patch?.state !== "skipped" &&
    run.ctx.triage?.selected &&
    !run.seen.includes(run.ctx.triage.selected.key)
  )
    run.seen.push(run.ctx.triage.selected.key);
  run.completed.push(new Date().toISOString());
  run.next++;
  delete run.lastError;
  persist(run);
  record("DONE " + steps[n - 1]);
}

import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { read } from "../src/io.ts";
import { workspace } from "../src/paths.ts";
import type { LogLine, Run } from "../src/types.ts";
export function tail(file: string, max = 100): LogLine[] {
  if (!existsSync(file)) return [];
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const buffer = Buffer.alloc(Math.min(size, 262144)),
      start = size - buffer.length;
    const count = readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.subarray(0, count).toString().split("\n");
    if (start) lines.shift();
    return lines
      .filter(Boolean)
      .slice(-max)
      .flatMap((line) => {
        try {
          const x = JSON.parse(line);
          return typeof x.message === "string" ? [x as LogLine] : [];
        } catch {
          return [];
        }
      });
  } finally {
    closeSync(fd);
  }
}
// Only project display fields leave the server. Omega state stays on disk.
function results(run: Run) {
  const { triage, patch, tests, gate, report, delivery } = run.ctx;
  return {
    cycle: run.cycle,
    completed: run.completed,
    issues: triage?.issueTotal,
    hotspots: triage?.hotspotTotal,
    selected: triage?.selected,
    mainGate: triage?.mainGate,
    metrics: triage?.metrics,
    patch,
    tests,
    gate,
    report,
    delivery,
  };
}

// Completed cycle files never change during a patrol. Don't re-read every
// checkpoint on each browser poll or send every cumulative Markdown report.
const archive = new Map<string, Results>();
function previousCycle(
  file: string,
  id: string,
  n: number,
  includeReport: boolean,
) {
  const cached = archive.get(file);
  if (cached && !includeReport) return cached;
  try {
    const saved = read<Run>(file);
    if (saved?.id !== id || saved.cycle !== n || !saved.ctx.report) return;
    const result = results(saved);
    archive.set(file, { ...result, report: undefined });
    if (archive.size > 100) archive.delete(archive.keys().next().value!);
    return includeReport ? result : archive.get(file);
  } catch {
    // Damaged history must not prevent viewing the active checkpoint.
    return undefined;
  }
}
function history(run: Run, paths: typeof workspace) {
  const prior: Results[] = [];
  if (!Number.isSafeInteger(run.cycle)) return prior;
  const start = Math.max(1, run.cycle - 100);
  for (let n = start; n < run.cycle; n++) {
    const file = join(paths.evidenceDir(run.id, n), "cycle.json");
    const result = previousCycle(
      file,
      run.id,
      n,
      !run.ctx.report && n === run.cycle - 1,
    );
    if (result) prior.push(result);
  }
  return prior;
}

export function snapshot(paths = workspace) {
  const run = read<Run>(paths.checkpointFile);
  if (!run) return { run: null, logs: [] };
  const logs = tail(paths.logFile, 1200).filter((l) => l.run === run.id);
  return {
    run: {
      id: run.id,
      phase: run.phase,
      started: run.started,
      until: run.until,
      interval: run.interval,
      nextPoll: run.nextPoll,
      next: run.next,
      error: run.lastError,
      organization: run.organization,
      project: run.project,
      candidate: run.candidate,
      revision: run.revision,
      hostname: run.host,
      ...results(run),
      history: history(run, paths),
    },
    logs,
  };
}
export type Snapshot = ReturnType<typeof snapshot>;
export type Patrol = NonNullable<Snapshot["run"]>;
export type Results = ReturnType<typeof results>;

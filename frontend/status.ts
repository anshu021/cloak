import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { read } from "../src/io.ts";
import { checkpointFile, logFile, evidenceDir } from "../src/paths.ts";
import type { LogLine, Run } from "../src/types.ts";
export function tail(file: string, max = 100): LogLine[] {
  if (!existsSync(file)) return [];
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const buffer = Buffer.alloc(Math.min(size, 65536)),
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
export function snapshot() {
  const run = read<Run>(checkpointFile);
  const logs = tail(logFile);
  if (!run) return { run: null, logs: [] };
  const last =
    run.cycle > 1 && !run.ctx.report
      ? read<Run>(join(evidenceDir(run.id, run.cycle - 1), "cycle.json"))
      : undefined;
  const { triage, patch, tests, gate } = run.ctx;
  return {
    run: {
      id: run.id,
      phase: run.phase,
      started: run.started,
      cycle: run.cycle,
      next: run.next,
      completed: run.completed,
      error: run.lastError,
      project: run.project,
      revision: run.revision,
      hostname: run.host,
      issues: triage?.issueTotal,
      hotspots: triage?.hotspotTotal,
      mainGate: triage?.mainGate,
      metrics: triage?.metrics,
      patch,
      tests,
      gate,
      report: run.ctx.report ?? last?.ctx.report,
      delivery: run.ctx.delivery ?? last?.ctx.delivery,
    },
    logs: logs.filter((l) => l.run === run.id),
  };
}
export type Snapshot = ReturnType<typeof snapshot>;

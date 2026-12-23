import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { steps } from "../src/types.ts";

const sixHours = 6 * 3_600_000;
const start = "Patrol started";
const finish = "Patrol completed";
const expected = steps.flatMap(name => ["START " + name, "DONE " + name]);

// Keep the original lines, including their timestamps, for the selected patrol.
export function inspectLog(text, runId) {
  const records = text.split("\n").filter(Boolean).map(line => ({ line, row: JSON.parse(line) }));
  const id = runId ?? records.findLast(({ row }) => row.message === start)?.row.run;
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw Error("No valid patrol ID");
  const selected = records.filter(({ row }) => row.run === id);
  if (selected[0]?.row.message !== start) throw Error("Missing patrol start");
  const first = Date.parse(selected[0].row.time);
  let previous = first, gap = 0, cycles = 0, index = 0, heartbeats = 0;
  let complete = false;
  for (const { row } of selected) {
    const { time, cycle, step, message } = row;
    const current = Date.parse(time);
    if (!Number.isFinite(current) || current < previous) throw Error("Invalid event time or order");
    gap = Math.max(gap, current - previous);
    previous = current;
    if (complete) throw Error("Unexpected events after completion");
    if (message === start && row === selected[0].row && cycle === 1 && step === 1) continue;
    if (message === finish || message === "Monitoring window active") {
      if (index || !cycles || cycle !== cycles || step !== 6) throw Error("Incomplete cycle at " + time);
      if (message === finish) complete = true;
      else heartbeats++;
      continue;
    }
    if (cycle !== cycles + 1 || step !== Math.floor(index / 2) + 1) throw Error("Unexpected step at " + time);
    if (message === "Reporter local model unavailable. Recording measured results only." ||
        message === "Inspector local model unavailable. Recording measured results only.") continue;
    if (message !== expected[index]) throw Error("Unexpected event at " + time + ". Review the original log.");
    if (++index === expected.length) {
      cycles++;
      index = 0;
    }
  }
  const elapsed = previous - first;
  const ready = complete && elapsed >= sixHours && gap <= 120_000 && cycles >= 2 && heartbeats > 0;
  return { id, first, last: previous, elapsed, gap, cycles, heartbeats, complete, ready,
    original: selected.map(record => record.line + "\n").join("") };
}

async function main() {
  const { values } = parseArgs({ options: {
    file: { type: "string", default: "runs/night-shift.log" },
    run: { type: "string" }, wait: { type: "boolean" }, export: { type: "boolean" },
  } });
  let id = values.run, last = 0;
  for (;;) {
    const text = readFileSync(values.file, "utf8");
    const result = inspectLog(text, id);
    id = result.id;
    if (last !== result.last) {
      last = result.last;
      console.log(id, result.complete ? "Finished" : "In progress");
      console.log(new Date(result.first).toISOString(), "→", new Date(last).toISOString());
      console.log(Math.floor(result.elapsed / 1000), "of 21600 seconds |", result.cycles, "handovers |",
        result.heartbeats, "heartbeats | longest gap", Math.ceil(result.gap / 1000), "s");
    }
    if (result.gap > 120_000) throw Error("Gap over two minutes. Inspect the original log before sharing.");
    if (result.complete) {
      if (!result.ready) throw Error("Insufficient duration, repeated cycles or heartbeat evidence");
      console.log("PASS · Six hours with ordered workflow events and regular heartbeats.");
      if (values.export || values.wait) {
        const dir = join("runs", "submission", id);
        mkdirSync(dir, { recursive: true });
        const file = join(dir, "night-shift.log");
        try {
          writeFileSync(file, result.original, { flag: "wx", mode: 0o600 });
        } catch (error) {
          if (error.code !== "EEXIST" || readFileSync(file, "utf8") !== result.original) throw error;
        }
        console.log("Saved", file);
      }
      return;
    }
    if (!values.wait) {
      console.log("No completed six-hour log yet. Use --wait to export on completion.");
      process.exitCode = 2;
      return;
    }
    if (Date.now() - last > 120_000) throw Error("No recent events. Check the patrol terminal.");
    await sleep(2000);
  }
}
if (import.meta.main) main().catch(error => { console.error(error.message); process.exitCode = 1; });

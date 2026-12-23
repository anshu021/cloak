import type { LogLine } from "../src/types.ts";
import { steps } from "../src/types.ts";
import type { Patrol, Results } from "./status.ts";

export const roles = [
  "Inspector",
  "Fixer",
  "Gatekeeper",
  "Gatekeeper",
  "Reporter",
];
export const heartbeat = "Monitoring window active";
const interrupted = "PROCESS TERMINATED FOR PULL-THE-PLUG TEST";
const two = (value: number) => String(value).padStart(2, "0");
export const clock = (value: number | string) => {
  const date = new Date(value);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(two)
    .join(":");
};
export function duration(ms: number, compact = false) {
  const seconds = Math.floor(Math.max(ms, 0) / 1000);
  const h = Math.floor(seconds / 3600);
  return [
    ...(compact && !h ? [] : [h]),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map(two)
    .join(":");
}
export function stamp(value: number) {
  const date = new Date(value);
  return (
    date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) +
    " · " +
    clock(value)
  );
}
export function projectName(run: Patrol) {
  const prefix = run.organization + "_";
  return run.project.startsWith(prefix)
    ? run.project.slice(prefix.length)
    : run.project;
}

export function sonarLink(run: Patrol, candidate = false) {
  const host =
    run.hostname === "https://sonarqube.us"
      ? run.hostname
      : "https://sonarcloud.io";
  const params = new URLSearchParams({
    id: (candidate && run.candidate) || run.project,
  });
  if (candidate && !run.candidate && run.patch?.branch)
    params.set("branch", run.patch.branch);
  return host + "/dashboard?" + params;
}

export function findings(result: Results) {
  if (result.issues == null) return "Waiting for SonarQube";
  const { issues, hotspots } = result;
  return (
    issues +
    " code smell" +
    (issues === 1 ? "" : "s") +
    " and " +
    hotspots +
    " hotspot" +
    (hotspots === 1 ? "" : "s")
  );
}

const ongoing = [
  "Inspector is checking SonarQube for code smells and security hotspots.",
  "Fixer is checking whether Tirion can prepare a patch in an isolated branch.",
  "Gatekeeper is checking the patch with the project’s test suite.",
  "Gatekeeper is verifying the candidate analysis with SonarQube.",
  "Reporter is saving the morning handover and delivery receipts.",
];
export function outcome(result: Results) {
  if (result.tests?.state === "failed")
    return "Candidate tests failed. Review the test log before retrying.";
  const gate = result.gate?.state;
  if (gate === "UNKNOWN")
    return "The scan result is uncertain. Reconcile the SonarQube task before retrying.";
  if (gate === "ERROR" || gate === "NONE")
    return "The candidate has no passing quality gate. Review its scan.";
  if (result.patch?.state === "review")
    return "The patch needs a maintainer to review the Tirion output.";
  if (result.mainGate && result.mainGate !== "OK")
    return "Check the main quality gate in SonarQube.";
  if (result.hotspots)
    return "Security hotspots need human review in SonarQube.";
  if (result.tests?.state === "passed" && gate === "OK")
    return "Tests and the candidate gate passed. The patch is ready for review.";
  if (result.patch?.state === "skipped" && result.selected)
    return result.patch.detail;
  if (result.tests?.state === "skipped")
    return result.issues === 0
      ? "No open code smells. No patch to test or scan this cycle."
      : "No eligible patch this cycle. Tests and the candidate scan were skipped.";
  return "Check the workflow below for the latest recorded results.";
}

function currentAction(run: Patrol, stopped: boolean, overdue: boolean) {
  if (stopped)
    return {
      status: "Interrupted",
      description:
        "Pull-the-plug test stopped the patrol before step " +
        run.next +
        ". The checkpoint is saved.",
    };
  if (run.error) return { status: "Needs attention", description: run.error };
  if (overdue)
    return {
      status: "Heartbeat overdue",
      description:
        "No recent heartbeat. Check the patrol terminal before resuming.",
    };
  if (run.phase === "running")
    return {
      status: steps[run.next - 1] ?? "Saving cycle",
      description:
        ongoing[run.next - 1] ?? "Saving the cycle’s results to disk.",
    };
  return {
    status: run.phase === "complete" ? "Patrol complete" : "Monitoring",
    description: outcome(run),
  };
}

function cycleTiming(run: Patrol, logs: LogLine[], observed: number) {
  const cycleStart = logs.find(
    (l) => l.cycle === run.cycle && l.message === "START Triage issues",
  );
  const cycleEnd = run.completed[4] ? Date.parse(run.completed[4]) : observed;
  const stepStart = logs.findLast(
    (l) =>
      l.cycle === run.cycle &&
      l.step === run.next &&
      l.message.startsWith("START "),
  );
  return {
    cycleMs: cycleStart ? cycleEnd - Date.parse(cycleStart.time) : undefined,
    stepMs: stepStart ? observed - Date.parse(stepStart.time) : undefined,
  };
}

export function progress(run: Patrol, logs: LogLine[], now: number) {
  const last = logs.at(-1);
  const finished = run.phase === "complete";
  const stopped = last?.message === interrupted && !finished;
  const lastAt =
    Date.parse(last?.time ?? run.completed.at(-1) ?? "") || run.started;
  const waiting = run.phase === "waiting";
  // The CLI sends a heartbeat every minute while waiting between cycles.
  const overdue =
    waiting && (now - lastAt > 130_000 || now - run.nextPoll > 15_000);
  const halted = Boolean(run.error || stopped || overdue);
  const completion = logs.findLast((l) => l.message === "Patrol completed");
  const finishAt =
    Date.parse(completion?.time ?? run.completed.at(-1) ?? "") || lastAt;
  const end = finished ? finishAt : undefined;
  const observed = end ?? (halted ? lastAt : now);
  const elapsed = Math.max(0, observed - run.started);
  const total = run.until - run.started;
  const scheduled = total > 0;
  const fraction = scheduled
    ? elapsed / total
    : run.completed.length / steps.length;
  const percent = Math.floor(Math.min(1, fraction) * 1000) / 10;
  return {
    ...currentAction(run, stopped, overdue),
    ...cycleTiming(run, logs, observed),
    elapsed,
    end,
    scheduled,
    total,
    remaining: Math.max(0, total - elapsed),
    percent,
    poll: Math.max(0, run.nextPoll - now),
    halted,
    finished,
    waiting,
    lastAt,
  };
}

export type Progress = ReturnType<typeof progress>;
export type Tone = "good" | "quiet" | "bad" | "warning" | "active";
type Stage = { label: string; tone: Tone; detail: string };
export function gateLabel(gate?: string) {
  if (gate === "OK") return "Passed";
  if (gate === "ERROR") return "Failed";
  if (gate === "NONE") return "No result";
  if (gate === "SKIPPED") return "Skipped";
  return gate ?? "Pending";
}
function completedStep(run: Results, index: number): Stage {
  const { patch, tests, gate } = run;
  const done = (detail: string, label = "Done"): Stage => ({
    detail,
    label,
    tone: "good",
  });
  const skipped = (detail: string): Stage => ({
    detail,
    label: "Skipped",
    tone: "quiet",
  });
  if (index === 0) return done(findings(run));
  if (index === 1) {
    if (patch?.state === "prepared")
      return done("Tirion prepared a local patch", "Prepared");
    if (patch?.state === "review")
      return {
        detail: "Inspect the Tirion output",
        label: "Review",
        tone: "warning",
      };
    return skipped(
      run.selected
        ? (patch?.detail ?? "Patch unavailable")
        : "No eligible issue for Tirion",
    );
  }
  if (index === 2) {
    if (tests?.state === "passed")
      return done("Candidate test suite passed", "Passed");
    if (tests?.state === "failed")
      return { detail: tests.detail, label: "Failed", tone: "bad" };
    return skipped("No patch to test");
  }
  if (index === 3) {
    if (gate?.state === "SKIPPED")
      return skipped(
        tests?.state === "failed" ? "Tests failed" : "No patch to scan",
      );
    if (gate?.state === "OK")
      return done("Candidate quality gate passed", "Passed");
    return {
      detail: "Review the candidate scan",
      label: gateLabel(gate?.state),
      tone: gate?.state === "ERROR" ? "bad" : "warning",
    };
  }
  if (run.delivery?.some((item) => !item.endsWith(": delivered")))
    return {
      label: "Review",
      tone: "warning",
      detail: "Check webhook delivery",
    };
  return done("Morning report saved", "Saved");
}

export function stage(run: Patrol, index: number, halted: boolean): Stage {
  if (index < run.completed.length) return completedStep(run, index);
  if (index + 1 !== run.next)
    return {
      label: "Queued",
      tone: "quiet",
      detail: "Waiting for the previous step",
    };
  if (halted)
    return { label: "Stopped", tone: "bad", detail: "Check the last event" };
  return { label: "Running", tone: "active", detail: "In progress" };
}

export function eventRole(event: LogLine) {
  if (/^(START |DONE |Inspector |Reporter )/.test(event.message))
    return roles[event.step - 1] ?? "System";
  if (event.message.startsWith("RESTORING") || event.message === interrupted)
    return "Omega";
  return "System";
}

export function recentEvents(logs: LogLine[]) {
  const latest = logs.at(-1);
  return logs
    .filter(
      (l) =>
        l === latest ||
        (l.message !== heartbeat && !l.message.startsWith("START ")),
    )
    .slice(-4)
    .reverse();
}

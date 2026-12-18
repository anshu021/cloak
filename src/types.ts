export const steps = [
  "Triage issues",
  "Prepare patch",
  "Run tests",
  "Verify quality gate",
  "Dispatch handover",
] as const;
export type Issue = {
  key: string;
  rule: string;
  file: string;
  line?: number;
  severity: string;
  message: string;
};
export type Triage = {
  issues: Issue[];
  issueTotal: number;
  hotspotTotal: number;
  hotspots: string[];
  metrics: Record<string, string>;
  mainGate: string;
  selected?: Issue;
  note?: string;
};
export type Patch = {
  state: "prepared" | "skipped" | "review";
  detail: string;
  branch?: string;
  sha?: string;
};
export type TestResult = {
  state: "passed" | "failed" | "skipped";
  detail: string;
};
export type Gate = { state: string; detail: string; analysisId?: string };
export type Context = {
  triage?: Triage;
  patch?: Patch;
  tests?: TestResult;
  gate?: Gate;
  report?: string;
  delivery?: string[];
};
export type Run = {
  version: 1;
  id: string;
  project: string;
  host: string;
  organization: string;
  candidate: string;
  revision: string;
  started: number;
  until: number;
  interval: number;
  cycle: number;
  next: number;
  phase: "running" | "waiting" | "complete";
  nextPoll: number;
  seen: string[];
  ctx: Context;
  completed: string[];
  omega?: unknown;
  lastError?: string;
};
export type LogLine = {
  time: string;
  run: string;
  cycle: number;
  step: number;
  message: string;
};

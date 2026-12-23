import type { LogLine } from "../src/types.ts";
import type { Patrol, Results } from "./status.ts";
import { Icon, type SymbolName } from "./Icon.tsx";
import { RepairBanner } from "./Repair.tsx";
import {
  clock,
  duration,
  stamp,
  roles,
  gateLabel,
  stage,
  recentEvents,
  sonarLink,
  heartbeat,
  type Progress,
  type Tone,
} from "./patrol.ts";

type OverviewProps = {
  run: Patrol;
  logs: LogLine[];
  shift: Progress;
  openActivity: () => void;
};
function nextAction(run: Patrol, shift: Progress) {
  if (shift.halted) return "Last event at " + clock(shift.lastAt);
  if (shift.end !== undefined) return "Finished at " + clock(shift.end);
  if (shift.waiting)
    return shift.poll
      ? "Next check in " + duration(shift.poll, true)
      : "Next check due";
  if (run.next > 5) return "Saving cycle " + run.cycle;
  return "Cycle " + run.cycle + " · Step " + run.next + " of 5";
}
function deadline(run: Patrol, shift: Progress) {
  if (shift.end !== undefined) return ["Finished", stamp(shift.end)];
  if (shift.scheduled) return ["Ends", stamp(run.until)];
  return ["Recorded", run.completed.length + "/5 steps"];
}
export function Shift({ run, shift }: { run: Patrol; shift: Progress }) {
  const {
    finished,
    halted,
    status,
    description,
    elapsed,
    scheduled,
    total,
    remaining,
    percent,
  } = shift;
  const [endLabel, endTime] = deadline(run, shift);
  const label = scheduled ? "Shift progress" : "Cycle progress";
  return (
    <section className="shift" aria-label={label}>
      <div className="watch" aria-hidden="true" />
      <div className="shift-head">
        <span className={"state " + (halted ? "warning" : "good")}>
          {finished ? <Icon name="check" /> : <span className="dot" />}
          {status}
        </span>
        <span className="next">
          <Icon name="clock" size={15} />
          {nextAction(run, shift)}
        </span>
      </div>
      <div className="timer">
        <strong>{duration(elapsed)}</strong>
        {scheduled && <span className="total">/ {duration(total)}</span>}
        <span className="elapsed-label">elapsed</span>
      </div>
      <p className="explanation" role={halted ? "alert" : "status"}>
        {description}
      </p>
      <div
        className="track"
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="fill" style={{ width: percent + "%" }} />
      </div>
      <div className="time-axis">
        <span>
          Started <b>{clock(run.started)}</b>
        </span>
        <span className="percentage">
          <b>{percent}%</b> {scheduled ? "of shift" : "of cycle"}
          {scheduled && !finished && !halted && (
            <span>
              {" "}
              ·{" "}
              {remaining > 0
                ? duration(remaining) + " left"
                : "Finishing final check"}
            </span>
          )}
        </span>
        <span>
          {endLabel} <b>{endTime}</b>
        </span>
      </div>
    </section>
  );
}

const titles = [
  "Inspect issues",
  "Prepare patch",
  "Run tests",
  "Verify candidate gate",
  "Write handover",
];
const symbols: SymbolName[] = ["inspect", "fix", "test", "shield", "file"];
export function IssueDetail({ result }: { result: Results }) {
  const issue = result.selected;
  if (!issue) return null;
  return (
    <div className="issue">
      <b>
        {issue.severity} · {issue.rule}
      </b>{" "}
      · {issue.file}
      {issue.line && ":" + issue.line}
      <p>{issue.message}</p>
    </div>
  );
}
export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const symbol = {
    good: "check",
    quiet: "minus",
    bad: "alert",
    warning: "alert",
    active: "pulse",
  } as const;
  return (
    <span className={"badge " + tone}>
      <Icon name={symbol[tone]} size={14} />
      {label}
    </span>
  );
}

function StepEvidence({ run, index }: { run: Patrol; index: number }) {
  const details = [
    "Inspector reads main-branch issues, security hotspots, project metrics and the quality gate from SonarQube.",
    run.patch?.detail ??
      "Tirion prepares one eligible change on a separate local branch.",
    run.tests?.detail ??
      "Gatekeeper runs the project’s test suite on the prepared candidate.",
    run.gate?.detail ??
      "Gatekeeper matches the submitted scan to its SonarQube analysis ID.",
    run.delivery?.join(" · ") ||
      (run.report
        ? "The report is saved locally."
        : "Reporter will save the findings and review items."),
  ];
  return (
    <div className="evidence">
      {details[index]}
      {index === 0 && <IssueDetail result={run} />}
      {index === 1 && run.patch?.branch && (
        <code>
          {run.patch.branch} {run.patch.sha?.slice(0, 10)}
        </code>
      )}
      {index === 2 && run.tests && run.tests.state !== "skipped" && (
        <code>
          runs/{run.id}/{run.cycle}/tests.log
        </code>
      )}
      {index === 3 && (
        <div>
          <a
            className="inline-link"
            href={sonarLink(run, true)}
            target="_blank"
            rel="noreferrer"
          >
            {run.candidate || run.patch?.branch || run.project}{" "}
            <Icon name="external" size={14} />
          </a>
          {run.gate?.analysisId && <code>Analysis {run.gate.analysisId}</code>}
        </div>
      )}
    </div>
  );
}
function Workflow({ run, shift }: Pick<OverviewProps, "run" | "shift">) {
  return (
    <section className="panel workflow">
      <div className="panel-title">
        <h2>
          <Icon name="workflow" size={19} />
          Agent workflow
        </h2>
        <span className="cycle">
          Cycle {run.cycle} <span>·</span> {run.completed.length}/5 recorded
        </span>
      </div>
      <ol key={run.id + run.cycle}>
        {titles.map((title, i) => {
          const result = stage(run, i, shift.halted);
          const time = run.completed[i];
          const runningTime =
            result.tone === "active" && shift.stepMs != null
              ? duration(shift.stepMs, true)
              : "—";
          return (
            <li key={title} className={result.tone}>
              <details>
                <summary>
                  <span className="node">
                    <Icon name={symbols[i]} size={19} />
                  </span>
                  <div className="step-copy">
                    <h3>{title}</h3>
                    <p>
                      <span>{roles[i]}</span> · {result.detail}
                    </p>
                  </div>
                  <Badge {...result} />
                  <time dateTime={time}>
                    {time ? clock(time) : runningTime}
                  </time>
                  <Icon name="down" size={15} />
                </summary>
                <StepEvidence run={run} index={i} />
              </details>
            </li>
          );
        })}
      </ol>
      <div className="checkpoint">
        <Icon name="save" size={16} />
        Omega checkpoint
        {shift.cycleMs != null && (
          <small>Cycle time {duration(shift.cycleMs, true)}</small>
        )}
        <span>
          {run.completed.length
            ? "Saved at " + clock(run.completed.at(-1)!)
            : "Cycle " + run.cycle + " started"}
        </span>
      </div>
    </section>
  );
}
export function SonarPanel({ result, run }: { result: Results; run: Patrol }) {
  const gate = result.mainGate;
  const attention = gate ? "warning" : "quiet";
  const metric = (name: string) =>
    result.metrics?.[name] == null ? "—" : result.metrics[name] + "%";
  const cells = [
    ["Code smells", result.issues],
    ["Hotspots", result.hotspots],
    ["Coverage", metric("coverage")],
    ["Duplication", metric("duplicated_lines_density")],
  ];
  return (
    <section className="panel sonar">
      <div className="panel-title">
        <h2>
          <Icon name="sonar" size={19} />
          <a
            className="inline-link"
            href={sonarLink(run)}
            target="_blank"
            rel="noreferrer"
          >
            SonarQube <Icon name="external" size={15} />
          </a>
        </h2>
        <div className="gate">
          Main gate{" "}
          <Badge
            label={gateLabel(gate)}
            tone={gate === "OK" ? "good" : attention}
          />
        </div>
      </div>
      <dl className="metrics">
        {cells.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function readable(log: LogLine, run: Patrol) {
  if (log.message === heartbeat) return "Monitoring for new issues";
  if (log.cycle !== run.cycle || !log.message.startsWith("DONE "))
    return log.message;
  const row = stage(run, log.step - 1, false);
  return titles[log.step - 1] + " · " + row.label.toLowerCase();
}
export function Overview({ run, logs, shift, openActivity }: OverviewProps) {
  return (
    <>
      <Shift run={run} shift={shift} />
      <RepairBanner />
      <div className="columns">
        <Workflow run={run} shift={shift} />
        <div className="sidebar">
          <SonarPanel result={run} run={run} />
          <section className="panel recent">
            <div className="panel-title">
              <h2>
                <Icon name="pulse" size={19} />
                Recent activity
              </h2>
              <button className="inline-link" onClick={openActivity}>
                View log <Icon name="arrow" size={15} />
              </button>
            </div>
            <ul>
              {recentEvents(logs).map((l) => (
                <li key={l.time + l.message}>
                  <time dateTime={l.time}>{clock(l.time)}</time>
                  <span>{readable(l, run)}</span>
                </li>
              ))}
            </ul>
            {!logs.length && (
              <p className="empty">Waiting for the first event.</p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

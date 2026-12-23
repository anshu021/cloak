import { useState } from "react";
import type { LogLine } from "../src/types.ts";
import type { Patrol, Results } from "./status.ts";
import { Icon } from "./Icon.tsx";
import {
  clock,
  eventRole,
  gateLabel,
  heartbeat,
  outcome,
  stamp,
} from "./patrol.ts";
import { IssueDetail, SonarPanel } from "./Overview.tsx";

export function Activity({ logs }: { logs: LogLine[] }) {
  const [filter, setFilter] = useState("");
  const [cycle, setCycle] = useState("");
  const [hide, setHide] = useState(false);
  const entries = logs
    .filter((l) => !cycle || String(l.cycle) === cycle)
    .filter((l) => !hide || l.message !== heartbeat)
    .filter((l) =>
      (eventRole(l) + " " + l.message)
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
    )
    .reverse();
  return (
    <section className="panel log">
      <div className="panel-title">
        <h2>
          <Icon name="pulse" size={20} />
          Activity log
        </h2>
        <span className="cycle">
          {entries.length} of {logs.length} recent events
        </span>
      </div>
      <div className="filters">
        <label className="search">
          <Icon name="inspect" />
          <input
            aria-label="Search events"
            placeholder="Search by agent or event"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter by cycle"
          value={cycle}
          onChange={(e) => setCycle(e.target.value)}
        >
          <option value="">All cycles</option>
          {Array.from(new Set(logs.map((l) => l.cycle)))
            .reverse()
            .map((n) => (
              <option key={n} value={n}>
                Cycle {n}
              </option>
            ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={hide}
            onChange={(e) => setHide(e.target.checked)}
          />
          Hide heartbeats
        </label>
      </div>
      <ul>
        {entries.map((l) => (
          <li
            key={l.time + l.message}
            className={
              l.message.startsWith("ERROR") ||
              l.message.startsWith("PROCESS TERMINATED")
                ? "failure"
                : ""
            }
          >
            <time dateTime={l.time} title={stamp(Date.parse(l.time))}>
              {clock(l.time)}
            </time>
            <span>Cycle {l.cycle}</span>
            <b>{eventRole(l)}</b>
            <p>{l.message}</p>
          </li>
        ))}
      </ul>
      {!entries.length && (
        <p className="empty">
          {logs.length
            ? "No events match these filters."
            : "Waiting for the first event."}
        </p>
      )}
      <div className="log-foot">
        Newest first · Times are local · Full history in{" "}
        <code>runs/night-shift.log</code>
      </div>
    </section>
  );
}

function Totals({ checks }: { checks: Results[] }) {
  const latest = checks.at(-1)!;
  const failed = checks.filter(
    (c) =>
      c.tests?.state === "failed" ||
      (c.gate && !["OK", "SKIPPED"].includes(c.gate.state)) ||
      c.patch?.state === "review" ||
      c.delivery?.some((item) => !item.endsWith(": delivered")),
  );
  const ready = checks.filter(
    (c) => c.tests?.state === "passed" && c.gate?.state === "OK",
  );
  const cells = [
    ["Checks recorded", checks.length],
    [
      "Patches prepared",
      checks.filter((c) => c.patch?.state === "prepared").length,
    ],
    [
      "Test suites run",
      checks.filter(
        (c) => c.tests?.state === "passed" || c.tests?.state === "failed",
      ).length,
    ],
    ["Ready for review", ready.length],
  ];
  return (
    <>
      <dl className="metrics totals">
        {cells.map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      {latest.cycle > checks.length && (
        <p className="attention">
          Showing {checks.length} of {latest.cycle} cycles with available
          evidence. The dashboard keeps the latest 100 earlier cycles.
        </p>
      )}
      {failed.length > 0 && (
        <p className="attention">
          Review problems in {failed.map((c) => "cycle " + c.cycle).join(", ")}.
        </p>
      )}
      {ready.length > 0 && (
        <p className="ready">
          Patches ready for review from{" "}
          {ready.map((c) => "cycle " + c.cycle).join(", ")}.
        </p>
      )}
    </>
  );
}

export function Report({ run }: { run: Patrol }) {
  const [selected, setSelected] = useState("");
  const latest = run.report ? run : run.history.at(-1);
  if (!latest?.report)
    return (
      <section className="panel placeholder">
        <Icon name="file" size={34} />
        <h2>Morning report pending</h2>
        <p>
          Reporter saves the first handover in step 5, after the candidate gate
          decision.
        </p>
      </section>
    );
  const checks = run.report ? [...run.history, run] : run.history;
  const result = checks.find((c) => String(c.cycle) === selected) ?? latest;
  const { patch, tests, gate, delivery } = result;
  const report = latest.report;
  const rows = [
    ["Patch", patch?.state],
    ["Test suite", tests?.state],
    ["Candidate gate", gateLabel(gate?.state)],
    ["Branch", patch?.branch],
    ["Commit", patch?.sha],
    ["Analysis ID", gate?.analysisId],
  ];
  const saved = result.completed.at(-1);
  return (
    <div className="report">
      <section className="panel">
        <div className="panel-title">
          <h2>
            <Icon name="file" size={19} />
            Morning report
          </h2>
          <a
            className="button"
            href={
              "data:text/markdown;charset=utf-8," + encodeURIComponent(report)
            }
            download="morning-handover.md"
          >
            <Icon name="download" />
            Full report<span>.md</span>
          </a>
        </div>
        <Totals checks={checks} />
        <div className="brief">
          <div className="select-cycle">
            <select
              aria-label="View results for cycle"
              value={result === latest ? "" : selected}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Cycle {latest.cycle} · Latest</option>
              {checks
                .slice(0, -1)
                .reverse()
                .map((c) => (
                  <option key={c.cycle} value={c.cycle}>
                    Cycle {c.cycle}
                  </option>
                ))}
            </select>
            {saved && <span>Saved {stamp(Date.parse(saved))}</span>}
          </div>
          <h3>{outcome(result)}</h3>
          <IssueDetail result={result} />
          <p>
            {delivery?.join(" · ") || "Saved locally"} · No automatic merge or
            deployment
          </p>
        </div>
      </section>
      <div className="columns">
        <section className="panel">
          <div className="panel-title">
            <h2>
              <Icon name="branch" />
              Candidate results
            </h2>
          </div>
          <dl className="facts">
            {rows.map(
              ([key, value]) =>
                value && (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
          <div className="reasons">
            {[patch, tests, gate].map(
              (item, i) =>
                item && (
                  <p key={rows[i][0]}>
                    <b>{rows[i][0]}</b> · {item.detail}
                  </p>
                ),
            )}
          </div>
        </section>
        <div className="sidebar">
          <SonarPanel run={run} result={result} />
          <section className="panel">
            <div className="panel-title">
              <h2>
                <Icon name="save" />
                Run evidence
              </h2>
            </div>
            <dl className="facts">
              <div>
                <dt>Project</dt>
                <dd>{run.project}</dd>
              </div>
              <div>
                <dt>Revision</dt>
                <dd>{run.revision.slice(0, 12)}</dd>
              </div>
              <div>
                <dt>Report folder</dt>
                <dd>
                  runs/{run.id}/{result.cycle}/
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
      <details className="panel raw">
        <summary>
          Full handover and earlier cycles <Icon name="down" />
        </summary>
        <pre>{report}</pre>
      </details>
    </div>
  );
}

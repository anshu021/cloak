import { useEffect, useState } from "react";
import type { Snapshot } from "./status";
import { steps } from "../src/types";
type Tab = "Overview" | "Activity" | "Handover";
const fmt = (d: string | number) =>
  new Date(d).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
const roles = ["Inspector", "Fixer", "Gatekeeper", "Gatekeeper", "Reporter"];
export function Dashboard() {
  const [data, setData] = useState<Snapshot>({ run: null, logs: [] });
  const [tab, setTab] = useState<Tab>("Overview");
  const [auto, setAuto] = useState(true),
    [tick, setTick] = useState(0),
    [filter, setFilter] = useState("");
  const [link, setLink] = useState<"connecting" | "live" | "offline">(
    "connecting",
  );
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch("/api/patrol", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw Error("Unavailable");
        const value = (await response.json()) as Snapshot;
        if (!controller.signal.aborted) {
          setData(value);
          setLink("live");
        }
      } catch {
        if (!controller.signal.aborted) setLink("offline");
      }
      if (auto && !controller.signal.aborted) timer = setTimeout(refresh, 2500);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [auto, tick]);
  const run = data.run,
    done = run?.completed.length ?? 0;
  const status =
    link === "offline"
      ? "Connection interrupted"
      : run?.error
        ? "Needs attention"
        : run?.phase === "complete"
          ? "Completed"
          : run?.phase === "waiting"
            ? "Monitoring"
            : run
              ? "On patrol"
              : "Awaiting patrol";
  const entries = data.logs.filter((e) =>
    e.message.toLowerCase().includes(filter.toLowerCase()),
  );
  const visibleLogs = tab === "Activity" ? entries : data.logs.slice(-4);
  const tiles = [
    ["Code smells", run?.issues],
    ["Security hotspots", run?.hotspots],
    [
      "Test coverage",
      run?.metrics?.coverage === undefined
        ? undefined
        : run.metrics.coverage + "%",
    ],
    ["Main quality gate", run?.mainGate],
  ];
  return (
    <div className="shell">
      <header>
        <div className="brand">
          <span className="wordmark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Cloak
        </div>
        <span className="projectname">sonar-sre-night-patrol</span>
        <span className="signal" role="status">
          <i className={link === "live" && auto ? "online" : ""} />
          {link === "live"
            ? auto
              ? "Live feed"
              : "Feed paused"
            : link === "offline"
              ? "Offline"
              : "Connecting"}
        </span>
      </header>
      <main>
        <div className="headline">
          <div className="title-block">
            <h1>Night patrol</h1>
            <p className="patrol-state">{status}</p>
          </div>
          <div className="plot" aria-hidden="true">
            <div className="range-rings">
              {steps.map((step, i) => (
                <i key={step} className={i < done ? "filled" : ""} />
              ))}
            </div>
          </div>
        </div>
        <nav aria-label="Dashboard views">
          {(["Overview", "Activity", "Handover"] as const).map((t) => (
            <button
              key={t}
              aria-current={tab === t ? "page" : undefined}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </nav>
        {run?.error && (
          <div role="alert" className="alert">
            {run.error}
          </div>
        )}
        {tab === "Overview" && (
          <>
            <div className="metrics">
              {tiles.map(([label, value]) => (
                <article key={String(label)}>
                  <p>{label}</p>
                  <strong className={value == null ? "pending-value" : ""}>
                    {value ?? "—"}
                  </strong>
                </article>
              ))}
            </div>
            <div className="panels">
              <section className="panel pipeline">
                <div className="panelhead">
                  <h2>Agent workflow</h2>
                  <span className="progress">
                    <span className="progress-segments" aria-hidden="true">
                      {steps.map((step, i) => (
                        <i key={step} className={i < done ? "filled" : ""} />
                      ))}
                    </span>
                    {done}/{steps.length} complete
                  </span>
                </div>
                <ol>
                  {steps.map((s, i) => {
                    const active = Boolean(
                      run &&
                        run.phase === "running" &&
                        !run.error &&
                        run.next === i + 1,
                    );
                    return (
                      <li
                        key={s}
                        className={active ? "active" : i < done ? "done" : ""}
                      >
                        <span className="node" aria-hidden="true">
                          {i < done ? "✓" : i + 1}
                        </span>
                        <div>
                          <b>{s}</b>
                          <p>{roles[i]}</p>
                        </div>
                        <small>
                          {i < done ? (
                            <time
                              dateTime={run!.completed[i]}
                              aria-label={
                                "Completed at " + fmt(run!.completed[i])
                              }
                            >
                              {fmt(run!.completed[i])}
                            </time>
                          ) : active ? (
                            "In progress"
                          ) : (
                            "Queued"
                          )}
                        </small>
                      </li>
                    );
                  })}
                </ol>
              </section>
              <section className="panel">
                <div className="panelhead">
                  <h2>Patrol details</h2>
                </div>
                <dl>
                  {[
                    ["Project", run?.project],
                    ["Started", run ? fmt(run.started) : undefined],
                    ["Cycle", run?.cycle],
                    ["Base revision", run?.revision.slice(0, 10)],
                    ["Patch", run?.patch?.state],
                    ["Tests", run?.tests?.state],
                    ["Candidate gate", run?.gate?.state],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd className={v == null ? "pending-value" : ""}>
                        {v ?? "—"}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          </>
        )}
        {tab !== "Handover" && (
          <section className="panel journal">
            <div className="panelhead">
              <h2>{tab === "Activity" ? "Activity log" : "Latest activity"}</h2>
              <div className="buttons">
                <button onClick={() => setAuto((on) => !on)}>
                  {auto ? "Pause feed" : "Resume feed"}
                </button>
                <button onClick={() => setTick((t) => t + 1)}>Refresh</button>
              </div>
            </div>
            {tab === "Activity" && (
              <label className="filter">
                Filter events
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Search messages"
                />
              </label>
            )}
            {visibleLogs.length ? (
              <ul>
                {visibleLogs
                  .slice()
                  .reverse()
                  .map((l, i) => (
                    <li key={i}>
                      <time dateTime={l.time}>{fmt(l.time)}</time>
                      <span>{l.message}</span>
                    </li>
                  ))}
              </ul>
            ) : (
              <div className="empty">
                {data.logs.length ? (
                  "No events match your search."
                ) : link === "offline" ? (
                  "The feed is offline. Refresh to reconnect."
                ) : !run && link === "live" ? (
                  <>
                    Start a patrol from your terminal to see events here.
                    <code>npm run patrol -- --run</code>
                  </>
                ) : (
                  "Waiting for the first event."
                )}
              </div>
            )}
          </section>
        )}
        {tab === "Handover" && (
          <section className="panel">
            <div className="panelhead">
              <h2>Morning handover</h2>
              {run?.report && (
                <a
                  download="morning-handover.md"
                  href={
                    "data:text/markdown;charset=utf-8," +
                    encodeURIComponent(run.report)
                  }
                >
                  Download report ↓
                </a>
              )}
            </div>
            {run?.report ? (
              <>
                <pre>{run.report}</pre>
                <p className="delivery">
                  {run.delivery?.join(" · ") || "Saved locally"}
                </p>
              </>
            ) : (
              <p className="empty">
                The Reporter publishes the digest after the quality gate step.
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

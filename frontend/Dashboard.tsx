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
const icons = ["◎", "⌁", "▤", "◇", "▧"];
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
  const tiles = [
    ["Open smells", run?.issues],
    ["Security hotspots", run?.hotspots],
    [
      "Coverage",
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
          <span className="sigil" aria-hidden="true">
            ◒
          </span>
          Cloak<span className="slash">/</span>
          <span className="projectname">Night Patrol</span>
        </div>
        <div className="signal">
          <i className={link === "live" ? "online" : ""} />
          {link === "live" ? (auto ? "Live feed" : "Feed paused") : link}
        </div>
      </header>
      <main>
        <div className="headline">
          <div>
            <p className="eyebrow">OPERATIONS CONSOLE</p>
            <h1>
              Night patrol<span>.</span>
            </h1>
          </div>
          <span className="status">
            <i />
            {status}
          </span>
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
            <div className="grid metrics gap-3">
              {tiles.map(([label, value]) => (
                <article key={String(label)}>
                  <p>{label}</p>
                  <strong>{value ?? "—"}</strong>
                </article>
              ))}
            </div>
            <div className="panels">
              <section className="panel pipeline">
                <div className="panelhead">
                  <h2>Agent workflow</h2>
                  <small>{done} / 5 STEPS</small>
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
                          {i < done ? "✓" : icons[i]}
                        </span>
                        <div>
                          <b>{s}</b>
                          <p>{roles[i]}</p>
                        </div>
                        <small>
                          {i < done
                            ? fmt(run!.completed[i])
                            : active
                              ? "ACTIVE"
                              : "QUEUED"}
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
                      <dd>{v ?? "—"}</dd>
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
                <button onClick={() => setAuto(!auto)}>
                  {auto ? "Pause feed" : "Resume feed"}
                </button>
                <button onClick={() => setTick((t) => t + 1)}>Refresh</button>
              </div>
            </div>
            {tab === "Activity" && (
              <label>
                Filter events{" "}
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Search messages"
                />
              </label>
            )}
            {(tab === "Activity" ? entries : data.logs.slice(-4)).length ? (
              <ul>
                {(tab === "Activity" ? entries : data.logs.slice(-4))
                  .slice()
                  .reverse()
                  .map((l, i) => (
                    <li key={i}>
                      <time>{fmt(l.time)}</time>
                      <span>{l.message}</span>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="empty">
                {data.logs.length
                  ? "No matching events."
                  : "No events recorded. Start a patrol to see timestamped activity here."}
              </p>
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
                <p className="empty">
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

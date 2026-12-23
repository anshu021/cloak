import { useState, useEffect, useRef } from "react";
import type { Snapshot, Patrol } from "./status.ts";
import { Icon, type SymbolName } from "./Icon.tsx";
import { Overview } from "./Overview.tsx";
import { Activity, Report } from "./Journal.tsx";
import { RepairBanner, VerifiedRepair } from "./Repair.tsx";
import { clock, duration, progress, projectName, stamp } from "./patrol.ts";

const tabs = [
  "Overview",
  "Activity log",
  "Morning report",
  "Verified repair",
] as const;
type Tab = (typeof tabs)[number];
const tabIcons: SymbolName[] = ["grid", "pulse", "file", "shield"];
const routes: Record<Tab, string> = {
  Overview: "#overview",
  "Activity log": "#activity",
  "Morning report": "#report",
  "Verified repair": "#repair",
};
function currentTab(): Tab {
  if (typeof window === "undefined") return "Overview";
  return tabs.find((t) => routes[t] === window.location.hash) ?? "Overview";
}
function navigate(tab: Tab) {
  window.location.hash = routes[tab];
}
type Connection = "Connecting" | "Live feed" | "Offline";
type Feed = {
  data: Snapshot;
  link: Connection;
  auto: boolean;
  at: number;
  busy: boolean;
  toggle: () => void;
  refresh: () => void;
};
function useFeed(): Feed {
  const [data, setData] = useState<Snapshot>({ run: null, logs: [] });
  const [auto, setAuto] = useState(true);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [link, setLink] = useState<Connection>("Connecting");
  useEffect(() => {
    if (!auto && !tick) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const timeout = new AbortController();
      const limit = setTimeout(() => timeout.abort(), 8000);
      setBusy(true);
      try {
        const response = await fetch("/api/patrol", {
          signal: AbortSignal.any([controller.signal, timeout.signal]),
          cache: "no-store",
        });
        if (!response.ok) throw Error("Unavailable");
        const value = (await response.json()) as Snapshot;
        if (!controller.signal.aborted) {
          setData(value);
          setAt(Date.now());
          setLink("Live feed");
        }
      } catch {
        if (!controller.signal.aborted) setLink("Offline");
      } finally {
        clearTimeout(limit);
        if (!controller.signal.aborted) setBusy(false);
      }
      if (auto && !controller.signal.aborted) timer = setTimeout(refresh, 2500);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [auto, tick]);
  return {
    data,
    link,
    auto,
    at,
    busy,
    toggle: () => {
      setTick(0);
      setBusy(false);
      setAuto((on) => !on);
    },
    refresh: () => setTick((t) => t + 1),
  };
}

function Project({ run }: { run: Patrol }) {
  const modal = useRef<HTMLDialogElement>(null);
  const facts = [
    ["Organization", run.organization],
    ["Main project", run.project],
    ["Candidate project", run.candidate || "Separate branch on main project"],
    ["Base revision", run.revision],
    ["Patrol ID", run.id],
    ["Started", stamp(run.started)],
    [
      "Scheduled end",
      run.until > run.started ? stamp(run.until) : "After one cycle",
    ],
    [
      "Check interval",
      run.until > run.started
        ? duration(run.interval) + " after each cycle"
        : "Single check",
    ],
    ["Next check", run.phase === "waiting" ? stamp(run.nextPoll) : "—"],
    ["Lines of code", run.metrics?.ncloc],
    ["Checkpoint", ".omega/checkpoint.json"],
  ];
  return (
    <div className="project">
      <div className="identity">
        <Icon name="repo" size={25} />
        <h1>
          <span>{run.organization}</span>
          <i>/</i>
          {projectName(run)}
        </h1>
      </div>
      <div className="revision">
        <span title="SonarQube main project">
          <Icon name="branch" size={14} />
          main
        </span>
        <span title="Base revision">
          <Icon name="commit" size={16} />
          {run.revision.slice(0, 7)}
        </span>
      </div>
      <button
        className="button"
        onClick={() => modal.current?.showModal()}
        aria-label="Run details"
        aria-haspopup="dialog"
      >
        <Icon name="info" />
        <span>Run details</span>
      </button>
      <dialog ref={modal} aria-labelledby="details-heading">
        <div className="panel-title">
          <h2 id="details-heading">Run details</h2>
          <button
            className="square"
            aria-label="Close run details"
            onClick={() => modal.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <dl className="facts">
          {facts.map(
            ([label, value]) =>
              value && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
      </dialog>
    </div>
  );
}

function Header({
  feed,
  tab,
  select,
}: {
  feed: Feed;
  tab: Tab;
  select: (value: Tab) => void;
}) {
  const { auto, link, busy, toggle, refresh } = feed;
  const pauseLabel = auto ? "Pause feed" : "Resume feed";
  return (
    <header>
      <div className="wrap top">
        <div className="brand">
          <img src="/mark.svg" alt="" width="34" height="34" />
          Cloak
        </div>
        <nav aria-label="Dashboard views">
          {tabs.map((t, i) => (
            <button
              key={t}
              disabled={
                !feed.data.run &&
                (t === "Activity log" || t === "Morning report")
              }
              aria-current={tab === t ? "page" : undefined}
              onClick={() => select(t)}
            >
              <Icon name={tabIcons[i]} size={16} />
              {t}
            </button>
          ))}
        </nav>
        {tab === "Verified repair" ? (
          <div className="controls recorded">
            <Icon name="clock" size={15} />
            Recorded run
          </div>
        ) : (
          <div className="controls">
            <div
              className={
                "connection " + (auto && link === "Live feed" ? "online" : "")
              }
              role="status"
            >
              <span className="dot" />
              {!auto && link !== "Offline" ? "Feed paused" : link}
            </div>
            <button
              className="square"
              aria-label={pauseLabel}
              title={pauseLabel + " · Dashboard only"}
              onClick={toggle}
            >
              <Icon name={auto ? "pause" : "play"} size={16} />
            </button>
            <button
              className="square"
              aria-label="Refresh"
              title="Refresh now"
              disabled={busy}
              onClick={refresh}
            >
              <Icon name="refresh" size={16} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

function Empty({ link }: { link: Connection }) {
  const ready = link === "Live feed";
  const titles: Record<Connection, string> = {
    "Live feed": "Waiting for a patrol",
    Offline: "Dashboard offline",
    Connecting: "Connecting to Cloak…",
  };
  return (
    <section className="shift blank">
      <div className="watch" aria-hidden="true" />
      <div className="eyebrow">
        <Icon name="moon" />
        Night patrol
      </div>
      <h1>{titles[link]}</h1>
      {ready && (
        <>
          <p>
            Start the patrol in a separate terminal from the project folder.
          </p>
          <code>npm run patrol -- --run --hours 6 --interval-minutes 15</code>
        </>
      )}
    </section>
  );
}

export function DashboardView({
  feed,
  now,
  initialTab,
}: {
  feed: Feed;
  now: number;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab ?? currentTab);
  useEffect(() => {
    const update = () => {
      setTab(currentTab());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const {
    data: { run, logs },
    auto,
    link,
    at,
  } = feed;
  const frozen = !auto || link === "Offline";
  return (
    <>
      <Header feed={feed} tab={tab} select={navigate} />
      <main className="wrap">
        {frozen && tab !== "Verified repair" && (
          <div className="notice" role="status">
            <Icon name="alert" />
            {link === "Offline"
              ? "Connection interrupted. Refresh to reconnect."
              : "Feed paused. This only pauses dashboard updates."}
            {at > 0 && " Showing data from " + clock(at) + "."}
          </div>
        )}
        {tab === "Verified repair" ? (
          <VerifiedRepair />
        ) : run ? (
          <>
            <Project run={run} />
            {tab === "Overview" && (
              <Overview
                run={run}
                logs={logs}
                shift={progress(run, logs, frozen ? at : now)}
                openActivity={() => navigate("Activity log")}
              />
            )}
            {tab === "Activity log" && <Activity key={run.id} logs={logs} />}
            {tab === "Morning report" && <Report key={run.id} run={run} />}
          </>
        ) : (
          <>
            <Empty link={link} />
            <RepairBanner />
          </>
        )}
      </main>
    </>
  );
}
export function Dashboard() {
  const feed = useFeed();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <DashboardView feed={feed} now={now} />;
}

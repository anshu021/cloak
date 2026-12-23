import proof from "./verified-repair.json" with { type: "json" };
import { Icon, type SymbolName } from "./Icon.tsx";

const { baseline, candidate, issue, patch, tests, events, negativeControl } =
  proof;
const date = new Date(events[0].time).toLocaleDateString("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const issueUrl =
  "https://sonarcloud.io/project/issues?" +
  new URLSearchParams({
    id: proof.project,
    issues: issue.key,
    open: issue.key,
  });
const download =
  "data:application/json;charset=utf-8," +
  encodeURIComponent(JSON.stringify(proof, null, 2));
const testCount = tests.passed + "/" + tests.total;
const restored = events.find((e) =>
  e.message.startsWith("RESTORING FROM CHECKPOINT"),
)!;
const journey: [SymbolName, string, string][] = [
  ["inspect", "DONE Triage issues", "SonarQube flagged " + issue.rule],
  [
    "fix",
    "DONE Prepare patch",
    "Tirion’s fix saved as " + candidate.commit.slice(0, 7),
  ],
  ["pause", "PROCESS TERMINATED", "Process stopped before tests"],
  [
    "refresh",
    "RESTORING FROM CHECKPOINT",
    "Omega resumed at step " + restored.step,
  ],
  ["test", "DONE Run tests", testCount + " tests passed"],
  ["shield", "DONE Verify quality gate", "Candidate passed the quality gate"],
  ["file", "DONE Dispatch handover", "Morning report saved"],
];

export function RepairBanner() {
  return (
    <a className="repair-banner panel" href="#repair">
      <span className="repair-emblem">
        <Icon name="shield" size={24} />
      </span>
      <span className="repair-copy">
        <strong>Verified repair</strong>
        <span>Controlled test · {date}</span>
      </span>
      <span className="repair-results">
        <span>
          <Icon name="fix" />
          Tirion fixed {issue.rule.split(":")[1]}
        </span>
        <span>
          <Icon name="test" />
          {testCount} tests passed
        </span>
        <span>
          <Icon name="sonar" />
          SonarQube closed the issue
        </span>
      </span>
      <span className="repair-link">
        View repair <Icon name="arrow" size={16} />
      </span>
    </a>
  );
}

function RepairTimeline() {
  return (
    <section className="panel repair-timeline">
      <div className="panel-title">
        <h2>
          <Icon name="workflow" />
          Omega workflow
        </h2>
        <span>UTC</span>
      </div>
      <ol>
        {journey.map(([icon, prefix, label]) => {
          const entry = events.find((e) => e.message.startsWith(prefix))!;
          return (
            <li key={prefix} className={icon === "pause" ? "interruption" : ""}>
              <span className="node">
                <Icon name={icon} size={16} />
              </span>
              <span>{label}</span>
              <time dateTime={entry.time}>{entry.time.slice(11, 19)}</time>
            </li>
          );
        })}
      </ol>
      <details>
        <summary>
          Full event log <Icon name="down" size={15} />
        </summary>
        <pre>
          {events
            .map((e) => e.time.slice(11, 23) + "  " + e.message)
            .join("\n")}
        </pre>
      </details>
    </section>
  );
}

function RepairDiff() {
  return (
    <section className="panel repair-code">
      <div className="panel-title">
        <h2>
          <Icon name="fix" />
          Tirion patch
        </h2>
        <code title={issue.key}>{issue.rule}</code>
      </div>
      <div className="repair-body">
        <div className="repair-file">
          <code>
            {issue.file}:{issue.line}
          </code>
          <code title={candidate.commit}>
            <Icon name="commit" size={15} />
            {candidate.commit.slice(0, 7)}
          </code>
        </div>
        <div className="repair-diff" aria-label="Tirion code change">
          <del>
            <span>−</span>
            <code>{patch.removed}</code>
          </del>
          <ins>
            <span>+</span>
            <code>{patch.added}</code>
          </ins>
        </div>
        <p>
          Tirion replaced bitwise truncation with <code>Math.trunc</code> and
          kept the existing fallback of zero for <code>NaN</code>.
        </p>
      </div>
    </section>
  );
}

function Verification() {
  return (
    <section className="panel">
      <div className="panel-title">
        <h2>
          <Icon name="sonar" />
          SonarQube verification
        </h2>
        <a
          className="inline-link"
          href={issueUrl}
          target="_blank"
          rel="noreferrer"
          title={issue.key}
        >
          View issue <Icon name="external" size={15} />
        </a>
      </div>
      <div className="repair-body">
        <p>
          Both scans passed the gate. The second scan marked the original issue{" "}
          <b>
            {candidate.status} / {candidate.resolution}
          </b>
          .
        </p>
        <table className="repair-table">
          <caption className="sr-only">
            Recorded SonarQube analyses for {proof.project}
          </caption>
          <thead>
            <tr>
              <th>Scan</th>
              <th>Commit</th>
              <th>Open issues</th>
              <th>Analysis</th>
            </tr>
          </thead>
          <tbody>
            {[baseline, candidate].map((scan, i) => (
              <tr key={scan.analysis}>
                <th scope="row">{i === 0 ? "Before" : "After"}</th>
                <td>
                  <code title={scan.commit}>{scan.commit.slice(0, 7)}</code>
                </td>
                <td>{scan.open}</td>
                <td>
                  <a
                    className="inline-link"
                    target="_blank"
                    rel="noreferrer"
                    title={scan.analysis}
                    href={
                      "https://sonarcloud.io/api/qualitygates/project_status?analysisId=" +
                      scan.analysis
                    }
                  >
                    <code>{scan.analysis.slice(0, 8)}</code>
                    <Icon name="external" size={13} />
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function VerifiedRepair() {
  return (
    <article className="repair-page">
      <div className="repair-heading">
        <div>
          <div className="eyebrow">
            <Icon name="shield" />
            Controlled integration test · {date}
          </div>
          <h1>Tirion fixed a SonarQube issue</h1>
          <p>
            Recorded on an isolated copy of Cloak in{" "}
            <code>{proof.project}</code>. The live patrol runs separately.
          </p>
        </div>
        <a
          className="button"
          download="cloak-verified-repair.json"
          href={download}
        >
          <Icon name="download" size={16} />
          Download evidence
        </a>
      </div>
      <div className="columns">
        <div className="repair-stack">
          <RepairDiff />
          <Verification />
          <details className="panel repair-tests">
            <summary>
              <Icon name="test" /> Candidate test results
              <span className="badge good">{testCount} passed</span>
              <Icon name="down" size={15} />
            </summary>
            <ol>
              {tests.results.map((result) => (
                <li key={result}>
                  <Icon name="check" size={15} />
                  {result}
                </li>
              ))}
            </ol>
          </details>
        </div>
        <div className="repair-stack">
          <RepairTimeline />
          <section className="panel repair-body repair-control">
            <h2>
              <Icon name="shield" />
              Failed tests blocked a scan
            </h2>
            <p>
              In a separate local check, an incorrect patch failed{" "}
              {negativeControl.failed} of {negativeControl.total} tests.
              Gatekeeper skipped the SonarQube scan.
            </p>
          </section>
        </div>
      </div>
    </article>
  );
}

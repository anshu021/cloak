import type { Sonar } from "../sonar/client.ts";
import type { Issue, Run } from "../types.ts";
export const safeSource = (file: string) =>
  /^src\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.tsx?$/.test(file);
const severity = ["BLOCKER", "CRITICAL", "MAJOR", "MINOR", "INFO"];
export function selectIssue(issues: Issue[], seen: string[]) {
  return issues
    .filter((i) => safeSource(i.file) && !seen.includes(i.key))
    .sort((a, b) => {
      const rank = (v: string) =>
        severity.includes(v) ? severity.indexOf(v) : severity.length;
      return rank(a.severity) - rank(b.severity) || a.key.localeCompare(b.key);
    })[0];
}
export async function inspect(sonar: Sonar, run: Run) {
  const data = await sonar.inspect();
  data.selected = selectIssue(data.issues, run.seen);
  // Keep the report and checkpoints small even when the Cloud search is large.
  data.issues = data.issues.slice(0, 30);
  data.hotspots = data.hotspots.slice(0, 30);
  return data;
}

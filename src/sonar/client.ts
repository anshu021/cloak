import { setTimeout as sleep } from "node:timers/promises";
import type { Issue, Triage } from "../types.ts";
type Params = Record<string, string | number>;
type Page<T> = { paging: { total: number }; issues?: T[]; hotspots?: T[] };
export const sonarOrigins = ["https://sonarcloud.io", "https://sonarqube.us"];
export class Sonar {
  host: string;
  project: string;
  organization: string;
  private token: string;
  private request: typeof fetch;
  constructor(
    host: string,
    project: string,
    organization: string,
    token: string,
    request = fetch,
  ) {
    if (!sonarOrigins.includes(host))
      throw Error("Choose a supported SonarQube Cloud origin");
    if (!project || !organization || !token)
      throw Error("Set SONAR_PROJECT_KEY, SONAR_ORGANIZATION and SONAR_TOKEN");
    this.host = host;
    this.project = project;
    this.organization = organization;
    this.token = token;
    this.request = request;
  }
  async get<T>(path: string, params: Params): Promise<T> {
    const url = new URL("/api/" + path, this.host);
    for (const [key, value] of Object.entries(params))
      url.searchParams.set(key, String(value));
    for (let attempt = 0; ; attempt++) {
      const response = await this.request(url, {
        headers: { Authorization: "Bearer " + this.token },
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return (await response.json()) as T;
      if (attempt >= 2 || ![429, 502, 503, 504].includes(response.status))
        throw Error("Sonar " + path + " returned HTTP " + response.status);
      const delay = Number(response.headers.get("retry-after")) || 2 ** attempt;
      await sleep(Math.min(30, delay) * 1000);
    }
  }
  private async page<T>(
    path: string,
    key: "issues" | "hotspots",
    params: Params,
  ) {
    const rows: T[] = [];
    let total = 0;
    for (let p = 1; p <= 100; p++) {
      const page = await this.get<Page<T>>(path, { ...params, ps: 100, p });
      total = page.paging.total;
      const batch = page[key];
      if (!Array.isArray(batch)) throw Error("Unexpected Sonar listing");
      rows.push(...batch);
      if (!batch.length || rows.length >= total) break;
    }
    return { rows, total };
  }
  async inspect(): Promise<Triage> {
    const [issues, hotspots, measures, gate] = await Promise.all([
      this.page<{
        key: string;
        rule: string;
        component: string;
        line?: number;
        severity: string;
        message: string;
      }>("issues/search", "issues", {
        componentKeys: this.project,
        resolved: "false",
        types: "CODE_SMELL",
      }),
      this.page<{ key: string }>("hotspots/search", "hotspots", {
        projectKey: this.project,
        status: "TO_REVIEW",
      }),
      this.get<{
        component: { measures: Array<{ metric: string; value?: string }> };
      }>("measures/component", {
        component: this.project,
        metricKeys: "coverage,duplicated_lines_density,ncloc",
      }),
      this.get<{ projectStatus: { status: string } }>(
        "qualitygates/project_status",
        { projectKey: this.project },
      ),
    ]);
    const prefix = this.project + ":";
    const list: Issue[] = issues.rows
      .filter((i) => i.component.startsWith(prefix))
      .map((i) => ({
        key: i.key,
        rule: i.rule,
        file: i.component.slice(prefix.length),
        line: i.line,
        severity: i.severity,
        message: i.message,
      }));
    return {
      issues: list,
      issueTotal: issues.total,
      hotspotTotal: hotspots.total,
      hotspots: hotspots.rows.map((h) => h.key),
      mainGate: gate.projectStatus.status,
      metrics: Object.fromEntries(
        measures.component.measures
          .filter((m) => m.value !== undefined)
          .map((m) => [m.metric, m.value!]),
      ),
    };
  }
  async gateForTask(taskId: string, project: string) {
    const deadline = Date.now() + 15 * 60_000;
    do {
      const { task } = await this.get<{
        task: { status: string; analysisId?: string; componentKey?: string };
      }>("ce/task", { id: taskId });
      if (task.componentKey && task.componentKey !== project)
        throw Error("Scanner task belongs to another project");
      if (task.status === "SUCCESS" && task.analysisId) {
        const { projectStatus } = await this.get<{
          projectStatus: { status: string };
        }>("qualitygates/project_status", { analysisId: task.analysisId });
        return {
          state: projectStatus.status,
          analysisId: task.analysisId,
          detail: "Candidate analysis " + task.analysisId,
        };
      }
      if (!["PENDING", "IN_PROGRESS"].includes(task.status))
        return { state: "ERROR", detail: "Compute Engine task " + task.status };
      await sleep(5000);
    } while (Date.now() < deadline);
    throw Error("Compute Engine still pending. Resume to poll the same task.");
  }
}

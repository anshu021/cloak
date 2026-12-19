import { join } from "node:path";
import { evidenceDir } from "../paths.ts";
import type { Run } from "../types.ts";
import { atomicText, read, save } from "../io.ts";

export function digest(run: Run) {
  const { triage, patch, tests, gate } = run.ctx;
  return [
    "# Morning handover",
    "",
    "Patrol " + run.id + " · cycle " + run.cycle,
    "Base revision: " + run.revision,
    "",
    "## Findings",
    (triage?.issueTotal ?? 0) +
      " open code smells and " +
      (triage?.hotspotTotal ?? 0) +
      " security hotspots awaiting human review.",
    "Main quality gate: " + (triage?.mainGate ?? "UNKNOWN"),
    "Selected issue: " + (triage?.selected?.key ?? "none"),
    "",
    "## Candidate evidence",
    "Patch: " + (patch?.state ?? "unknown") + " — " + (patch?.detail ?? ""),
    "Branch: " + (patch?.branch ?? "none"),
    "Commit: " + (patch?.sha ?? "none"),
    "Tests: " + (tests?.state ?? "unknown"),
    "Candidate gate: " +
      (gate?.state ?? "UNKNOWN") +
      " — " +
      (gate?.detail ?? ""),
    "Analysis ID: " + (gate?.analysisId ?? "none"),
    "",
    "## Review",
    ...(triage?.hotspots ?? []).map((k) => "- Hotspot " + k),
    gate?.state === "OK" && tests?.state === "passed"
      ? "Candidate is ready for a maintainer to review."
      : "Inspect the evidence and pending review items.",
    ...(triage?.note ? ["", "Inspector note: " + triage.note] : []),
  ].join("\n");
}
type Delivery = {
  state: "sending" | "delivered" | "uncertain" | "rejected";
  detail: string;
};
export async function deliver(
  channel: "slack" | "discord",
  raw: string,
  message: string,
  file: string,
  request = fetch,
) {
  const old = read<Delivery>(file);
  if (old)
    return channel + ": " + (old.state === "sending" ? "uncertain" : old.state);
  const url = new URL(raw);
  const allowed =
    channel === "slack"
      ? url.hostname === "hooks.slack.com" &&
        url.pathname.startsWith("/services/")
      : url.hostname === "discord.com" &&
        url.pathname.startsWith("/api/webhooks/");
  if (
    !allowed ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port
  )
    throw Error("Invalid " + channel + " webhook destination");
  save(file, { state: "sending", detail: "Delivery started" });
  let result: Delivery;
  try {
    const text = message.slice(0, 1800);
    const res = await request(url, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify(
        channel === "slack"
          ? { text, mrkdwn: false, unfurl_links: false, unfurl_media: false }
          : { content: text, allowed_mentions: { parse: [] } },
      ),
    });
    result = {
      state: res.ok ? "delivered" : "rejected",
      detail: "HTTP " + res.status,
    };
  } catch {
    result = { state: "uncertain", detail: "No acknowledgement" };
  }
  save(file, result);
  return channel + ": " + result.state;
}
export async function report(run: Run, note = "") {
  const dir = evidenceDir(run.id, run.cycle);
  const history: string[] = [];
  for (let n = 1; n < run.cycle; n++) {
    const past = read<Run>(join(evidenceDir(run.id, n), "cycle.json"));
    if (!past) {
      history.push("Cycle " + n + " — evidence unavailable");
      continue;
    }
    history.push(
      [
        "Cycle " + n,
        past.ctx.triage?.selected?.key ?? "no selected issue",
        past.ctx.patch?.branch ?? "no branch",
        past.ctx.patch?.detail ?? "no patch details",
        "tests " + past.ctx.tests?.state,
        "gate " + past.ctx.gate?.state,
      ].join(" · "),
    );
  }
  const content =
    digest(run) +
    (note ? "\n\nReporter follow-up: " + note : "") +
    (history.length
      ? "\n\n## Earlier patrol cycles\n" + history.join("\n")
      : "");
  atomicText(join(dir, "morning-handover.md"), content + "\n");
  const delivery: string[] = [];
  for (const channel of ["slack", "discord"] as const) {
    const url = process.env[channel.toUpperCase() + "_WEBHOOK_URL"];
    if (url)
      delivery.push(
        await deliver(channel, url, content, join(dir, channel + ".json")),
      );
  }
  return { report: content, delivery };
}

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Gate, Run, TestResult } from "../types.ts";
import { workspace } from "../paths.ts";
import { read, save } from "../io.ts";
import { command, git } from "../process.ts";
import type { Sonar } from "../sonar/client.ts";
import { location } from "./fixer.ts";
async function candidate(run: Run, paths: typeof workspace) {
  const { tree } = location(run, paths);
  if (
    (await git(["rev-parse", "HEAD"], tree)) !== run.ctx.patch?.sha ||
    (await git(["status", "--porcelain"], tree))
  )
    throw Error("Candidate revision or worktree changed since patch creation");
  return tree;
}
export async function testCandidate(
  run: Run,
  paths = workspace,
): Promise<TestResult> {
  if (run.ctx.patch?.state !== "prepared")
    return { state: "skipped", detail: "No prepared candidate" };
  const dir = paths.evidenceDir(run.id, run.cycle);
  const file = join(dir, "tests.json");
  const previous = read<TestResult>(file);
  if (previous) return previous;
  const tree = await candidate(run, paths);
  const manifest = JSON.parse(readFileSync(join(tree, "package.json"), "utf8"));
  const args = manifest.scripts?.["test:coverage"]
    ? ["run", "test:coverage"]
    : ["test"];
  const result = await command("npm", args, tree, {
    timeout: 600_000,
    output: join(dir, "tests.log"),
  });
  const tests: TestResult = {
    state: result.code === 0 ? "passed" : "failed",
    detail: result.timedOut ? "Test timeout" : "npm test exited " + result.code,
  };
  save(file, tests);
  return tests;
}
export async function verify(
  run: Run,
  sonar: Pick<Sonar, "gateForTask">,
  paths = workspace,
): Promise<Gate> {
  if (run.ctx.tests?.state !== "passed")
    return {
      state: "SKIPPED",
      detail: "Candidate tests did not pass or no patch was available",
    };
  const { branch } = location(run, paths);
  const tree = await candidate(run, paths);
  const dir = paths.evidenceDir(run.id, run.cycle);
  const metadata = join(dir, "report-task.txt");
  const intent = join(dir, "scan-intent.json");
  const project = run.candidate || run.project;
  if (!existsSync(metadata)) {
    if (existsSync(intent))
      return {
        state: "UNKNOWN",
        detail:
          "Interrupted scanner submission. Reconcile its server task and local metadata before a rescan.",
      };
    const args = [
      "-Dsonar.organization=" + run.organization,
      "-Dsonar.projectKey=" + project,
      "-Dsonar.scm.revision=" + run.ctx.patch!.sha,
      "-Dsonar.scanner.metadataFilePath=" + metadata,
    ];
    if (run.host === "https://sonarqube.us") args.push("-Dsonar.region=us");
    if (!run.candidate) args.push("-Dsonar.branch.name=" + branch);
    if ((await command("sonar-scanner", ["--version"], tree)).code !== 0)
      throw Error("SonarScanner CLI is unavailable");
    save(intent, { project, branch, sha: run.ctx.patch!.sha });
    const res = await command("sonar-scanner", args, tree, {
      timeout: 900_000,
      output: join(dir, "scanner.log"),
      env: {
        SONAR_HOST_URL: run.host,
        SONAR_TOKEN: process.env.SONAR_SCAN_TOKEN || process.env.SONAR_TOKEN!,
      },
    });
    if (res.code && !existsSync(metadata))
      return {
        state: "ERROR",
        detail:
          "Scanner exited " +
          res.code +
          ". See scanner.log and the branch-plan instructions.",
      };
  }
  const id = /^ceTaskId=([^\s]+)$/m.exec(readFileSync(metadata, "utf8"))?.[1];
  if (!id)
    return { state: "UNKNOWN", detail: "Scanner metadata missing a task ID" };
  return await sonar.gateForTask(id, project);
}

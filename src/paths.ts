import { fileURLToPath } from "node:url";
import { join } from "node:path";

export function workspacePaths(root: string) {
  const stateDir = join(root, ".omega");
  const runDir = join(root, "runs");
  return {
    root,
    stateDir,
    runDir,
    checkpointFile: join(stateDir, "checkpoint.json"),
    logFile: join(runDir, "night-shift.log"),
    evidenceDir(id: string, cycle: number) {
      if (
        !/^[0-9a-f-]{36}$/.test(id) ||
        !Number.isSafeInteger(cycle) ||
        cycle < 1
      )
        throw Error("Invalid run identity");
      return join(runDir, id, String(cycle));
    },
  };
}

export const workspace = workspacePaths(
  fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, ""),
);
export const { root, stateDir, runDir, checkpointFile, logFile, evidenceDir } =
  workspace;

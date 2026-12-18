import { fileURLToPath } from "node:url";
import { join } from "node:path";
export const root = fileURLToPath(new URL("../", import.meta.url)).replace(
  /\/$/,
  "",
);
export const stateDir = join(root, ".omega");
export const runDir = join(root, "runs");
export const checkpointFile = join(stateDir, "checkpoint.json");
export const logFile = join(runDir, "night-shift.log");
export function evidenceDir(id: string, cycle: number) {
  if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(cycle) || cycle < 1)
    throw Error("Invalid run identity");
  return join(runDir, id, String(cycle));
}

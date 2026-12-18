import {
  closeSync,
  openSync,
  readFileSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
export function capture(bin: string, args: string[], cwd: string) {
  const dir = mkdtempSync(join(tmpdir(), "cloak-child-")),
    out = join(dir, "out"),
    err = join(dir, "err");
  const outFd = openSync(out, "w"),
    errFd = openSync(err, "w");
  try {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(bin, args, {
      cwd,
      env,
      timeout: 30000,
      stdio: ["ignore", outFd, errFd],
    });
    if (result.error) throw result.error;
    return {
      status: result.status,
      stdout: readFileSync(out, "utf8"),
      stderr: readFileSync(err, "utf8"),
    };
  } finally {
    closeSync(outFd);
    closeSync(errFd);
    rmSync(dir, { recursive: true, force: true });
  }
}

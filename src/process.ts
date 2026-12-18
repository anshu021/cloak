import { spawn } from "node:child_process";
import {
  openSync,
  closeSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export function childEnv(extra: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    "PATH",
    "HOME",
    "LANG",
    "TMPDIR",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_CACHE_HOME",
    "SSL_CERT_FILE",
    "JAVA_HOME",
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { ...env, ...extra };
}
export async function command(
  file: string,
  args: string[],
  cwd: string,
  options: {
    timeout?: number;
    output?: string;
    env?: Record<string, string>;
  } = {},
) {
  const scratch = options.output
    ? undefined
    : mkdtempSync(join(tmpdir(), "cloak-cmd-"));
  const stdoutFile = options.output ?? join(scratch!, "stdout");
  const stderrFile = options.output ?? join(scratch!, "stderr");
  const out = openSync(stdoutFile, "a", 0o600),
    err = openSync(stderrFile, "a", 0o600);
  try {
    const child = spawn(file, args, {
      cwd,
      env: childEnv(options.env),
      detached: true,
      shell: false,
      stdio: ["ignore", out, err],
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already exited */
        }
      }
    }, options.timeout ?? 60_000);
    try {
      const code = await new Promise<number>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (n) => resolve(n ?? 1));
      });
      if (
        scratch &&
        (statSync(stdoutFile).size > 1_048_576 ||
          statSync(stderrFile).size > 1_048_576)
      )
        throw Error("Command output exceeds the capture limit");
      return {
        code,
        stdout: scratch ? readFileSync(stdoutFile, "utf8").trimEnd() : "",
        stderr: scratch ? readFileSync(stderrFile, "utf8").trimEnd() : "",
        timedOut,
      };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    closeSync(out);
    closeSync(err);
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}
export async function git(args: string[], cwd: string) {
  const result = await command("git", args, cwd);
  if (result.code !== 0)
    throw Error("git " + args[0] + " failed: " + result.stderr.slice(-400));
  return result.stdout;
}

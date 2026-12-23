import { accessSync, constants, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { command, git } from "./process.ts";
import { root, stateDir } from "./paths.ts";
import { Sonar } from "./sonar/client.ts";

type Result = { name: string; state: "PASS" | "FAIL" | "WARN"; detail: string };
type Dependencies = {
  run?: typeof command;
  git?: typeof git;
  sonar?: (host: string, project: string, organization: string, token: string) => Pick<Sonar, "inspect">;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  nodeVersion?: string;
};

export async function preflight(deps: Dependencies = {}) {
  const run = deps.run ?? command;
  const gitCmd = deps.git ?? git;
  const env = deps.env ?? process.env;
  const cwd = deps.cwd ?? root;
  const results: Result[] = [];
  const add = (name: string, state: Result["state"], detail: string) => results.push({ name, state, detail });
  const checkCommand = async (name: string, binary: string, args: string[]) => {
    try {
      const result = await run(binary, args, cwd, { timeout: 10_000 });
      if (result.code === 0) {
        const scannerVersion = binary === "sonar-scanner"
          ? /SonarScanner CLI\s+(\d+\.\d+\.\d+\.\d+)/i.exec(result.stdout)?.[1]
          : undefined;
        const version = scannerVersion ?? /\bv?\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?\b/.exec(result.stdout)?.[0];
        add(name, "PASS", version ? `Available (${version})` : "Available");
      } else add(name, "FAIL", `${binary} exited ${result.code}. Install it and ensure it is on PATH.`);
    } catch {
      add(name, "FAIL", `${binary} is unavailable. Install it and ensure it is on PATH.`);
    }
  };
  const safeJson = (text: string): unknown => {
    try { return JSON.parse(text); } catch { return undefined; }
  };
  const findString = (value: unknown, keys: string[], depth = 0): string | undefined => {
    if (!value || typeof value !== "object" || depth > 6) return undefined;
    for (const [key, item] of Object.entries(value)) {
      if (keys.includes(key) && typeof item === "string" && item.trim()) return item.trim();
      const nested = findString(item, keys, depth + 1);
      if (nested) return nested;
    }
    return undefined;
  };
  const checkTirionConfiguration = async () => {
    try {
      const roleResult = await run("tirion", ["config", "show", "roles.build", "--json"], cwd, { timeout: 10_000 });
      if (roleResult.code !== 0) throw Error("role config unavailable");
      const role = safeJson(roleResult.stdout);
      const model = findString(role, ["model", "model_profile", "modelProfile", "profile"]) ??
        (role && typeof role === "object" && "data" in role && role.data && typeof role.data === "object" && "value" in role.data && typeof role.data.value === "string" ? role.data.value : undefined);
      if (!model || model === "—") {
        add("Tirion authentication and model", "FAIL", "No Build model selected. Open Tirion, enter /config active-models and assign a saved model profile to Build. Then rerun npm run preflight.");
        return;
      }
      if (!/^[\w.-]+$/.test(model)) throw Error("unsupported model profile name");
      // Tirion treats unquoted dots as TOML key separators.
      const modelKey = model.includes(".") ? JSON.stringify(model) : model;
      const profileResult = await run("tirion", ["config", "show", `model_profiles.${modelKey}.provider_profile`, "--json"], cwd, { timeout: 10_000 });
      if (profileResult.code !== 0) throw Error("provider profile unavailable");
      const profile = safeJson(profileResult.stdout);
      const provider = typeof profile === "string" ? profile :
        findString(profile, ["provider", "provider_id", "providerId"]) ??
        (profile && typeof profile === "object" && "data" in profile && profile.data && typeof profile.data === "object" && "value" in profile.data && typeof profile.data.value === "string" ? profile.data.value : undefined);
      if (!provider || !/^[\w.-]+$/.test(provider)) throw Error("active provider is not configured");
      const authResult = await run("tirion", ["auth", "status", provider, "--json"], cwd, { timeout: 10_000 });
      if (authResult.code !== 0) throw Error("provider authentication unavailable");
      const auth = safeJson(authResult.stdout);
      const authData = auth && typeof auth === "object" && "data" in auth ? auth.data : auth;
      const statusRows = authData && typeof authData === "object" && "statuses" in authData && Array.isArray(authData.statuses) ? authData.statuses : [];
      const providerStatus = statusRows.find((entry: unknown) => entry && typeof entry === "object" && "provider" in entry && entry.provider === provider) as { status?: unknown; authenticated?: unknown } | undefined;
      const positive = /^(authenticated|authorized|ready|active|connected|valid|ok)$/i;
      const authenticated = !!(authData && typeof authData === "object" && (
        ("authenticated" in authData && authData.authenticated === true) ||
        ("is_authenticated" in authData && authData.is_authenticated === true) ||
        ("status" in authData && typeof authData.status === "string" && positive.test(authData.status))
      )) || providerStatus?.authenticated === true ||
        (typeof providerStatus?.status === "string" && positive.test(providerStatus.status));
      if (!authenticated) throw Error("provider is not authenticated");
      add("Tirion authentication and model", "PASS", "Build model and provider profile are configured; active provider authentication is valid. Sensitive configuration was not displayed.");
    } catch {
      add("Tirion authentication and model", "FAIL", "Could not verify the configured build model, provider profile, or provider authentication. In Tirion, select a build model, configure its provider profile, and authenticate that provider; rerun preflight. Details are suppressed.");
    }
  };
  const sonarFailure = (error: unknown) => {
    const parts: string[] = [];
    let current: unknown = error;
    for (let depth = 0; depth < 4 && current; depth++) {
      if (current instanceof Error) {
        parts.push(current.name, current.message);
        const code = (current as Error & { code?: unknown }).code;
        if (typeof code === "string") parts.push(code);
        current = current.cause;
      } else {
        if (typeof current === "object") {
          const cause = current as { code?: unknown; message?: unknown; cause?: unknown };
          if (typeof cause.code === "string") parts.push(cause.code);
          if (typeof cause.message === "string") parts.push(cause.message);
          current = cause.cause;
        } else {
          parts.push(String(current));
          break;
        }
      }
    }
    const message = parts.join(" ");
    if (/ENOTFOUND|EAI_AGAIN|DNS|getaddrinfo/i.test(message)) return "DNS lookup failed. Check the SonarQube host name and DNS/network connectivity.";
    if (/TimeoutError|ETIMEDOUT|timed?\s*out|AbortError|UND_ERR_CONNECT_TIMEOUT/i.test(message)) return "SonarQube connection timed out. Check network access, host availability, and proxy settings.";
    if (/HTTP 401|unauthori[sz]ed|invalid token|authentication/i.test(message)) return "SonarQube authentication failed. Verify SONAR_TOKEN and that it has not expired.";
    if (/HTTP 403|forbidden|insufficient permission/i.test(message)) return "SonarQube denied access. Grant the token permission to browse this project and read its analysis.";
    if (/HTTP 404|project.*(not found|does not exist|unknown)|unknown project/i.test(message)) return "SonarQube project is unavailable. Verify SONAR_PROJECT_KEY, organization, and that the project exists on this host.";
    return "SonarQube API request failed. Verify host, project and organization settings, token permissions, and network access; sensitive response details are suppressed.";
  };
  const nodeVersion = deps.nodeVersion ?? process.versions.node;
  const nodeMajor = Number(/^v?(\d+)/.exec(nodeVersion)?.[1]);
  add("Node.js", nodeMajor >= 24 && (nodeMajor > 24 || Number(nodeVersion.match(/^v?\d+\.(\d+)/)?.[1]) >= 4)
    ? "PASS" : "FAIL", nodeMajor >= 24 ? `Node ${nodeVersion}` : `Node ${nodeVersion}; install Node.js 24.4 or newer in the 24.x line.`);
  await checkCommand("Git CLI", "git", ["--version"]);
  try {
    const top = await gitCmd(["rev-parse", "--show-toplevel"], cwd);
    const head = await gitCmd(["rev-parse", "--verify", "HEAD"], cwd);
    if (top !== cwd || !/^[0-9a-f]{40,64}$/i.test(head)) throw Error();
    add("Git repository", "PASS", `Committed HEAD ${head.slice(0, 12)}`);
  } catch {
    add("Git repository", "FAIL", "Run preflight inside the Cloak Git checkout with at least one commit (git init, then commit the project). ");
  }
  await checkCommand("Tirion CLI", "tirion", ["--version"]);
  await checkTirionConfiguration();
  await checkCommand("SonarScanner CLI", "sonar-scanner", ["--version"]);

  const host = env.SONAR_HOST_URL || "https://sonarcloud.io";
  const project = env.SONAR_PROJECT_KEY || "";
  const organization = env.SONAR_ORGANIZATION || "";
  const token = env.SONAR_TOKEN || "";
  const missing = [!project && "SONAR_PROJECT_KEY", !organization && "SONAR_ORGANIZATION", !token && "SONAR_TOKEN"].filter(Boolean);
  add("SonarQube configuration", missing.length ? "FAIL" : "PASS", missing.length ? `Set required variables: ${missing.join(", ")}.` : `Required project settings present for ${host}.`);
  let mainGate: string | undefined;
  if (!missing.length) {
    try {
      const makeSonar = deps.sonar ?? ((h, p, o, t) => new Sonar(h, p, o, t));
      const triage = await makeSonar(host, project, organization, token).inspect();
      mainGate = triage.mainGate;
      add("SonarQube API and project", "PASS", `Project accessible; main Quality Gate is ${mainGate}.`);
      add("Main Quality Gate", mainGate === "OK" ? "PASS" : "WARN", `Current status: ${mainGate}. Review the project in SonarQube if it is not OK.`);
    } catch (error) {
      add("SonarQube API and project", "FAIL", sonarFailure(error));
      add("Main Quality Gate", "WARN", "Unavailable because project access could not be verified.");
    }
  } else {
    add("SonarQube API and project", "FAIL", "Set the required SonarQube variables before checking connectivity.");
    add("Main Quality Gate", "WARN", "Unavailable until SonarQube access is configured.");
  }
  const candidate = env.SONAR_CANDIDATE_PROJECT_KEY || "";
  if (candidate && candidate === project) add("Candidate analysis", "FAIL", "SONAR_CANDIDATE_PROJECT_KEY must differ from SONAR_PROJECT_KEY; alternatively enable branch analysis and leave it empty.");
  else add("Candidate analysis", candidate ? "PASS" : "WARN", candidate ? "Separate candidate project configured; ensure it is in the same organization." : "Using branch analysis; verify branch analysis is enabled for this SonarQube project.");

  try {
    const omegaPresent = ["@future-agi/omega-core", "@future-agi/omega-sdk", "@future-agi/omega-memory"].every((name) => { try { import.meta.resolve(name); return true; } catch { return false; } });
    if (!omegaPresent) throw Error();
    add("Omega dependencies", "PASS", "Core, SDK, and memory packages resolve.");
  } catch {
    add("Omega dependencies", "FAIL", "Omega packages are missing; run npm ci in the Cloak repository.");
  }
  try {
    const dir = existsSync(stateDir) ? stateDir : join(root, ".");
    if (existsSync(stateDir) && !statSync(stateDir).isDirectory()) throw Error();
    accessSync(dir, constants.R_OK | constants.W_OK | constants.X_OK);
    add("Checkpoint directory", "PASS", existsSync(stateDir) ? ".omega is accessible; existing checkpoint and evidence were not opened or changed." : ".omega can be created by the patrol; no files were created.");
  } catch {
    add("Checkpoint directory", "FAIL", "Ensure the repository or .omega directory is accessible and writable by the current user.");
  }
  const ollama = await run("ollama", ["--version"], cwd, { timeout: 5000 }).catch(() => undefined);
  add("Optional Ollama", ollama?.code === 0 ? "PASS" : "WARN", ollama?.code === 0 ? "Ollama CLI available; no model request was made." : "Ollama unavailable; local commentary will be omitted. Install/start Ollama only if local notes are desired.");
  for (const key of ["SLACK_WEBHOOK_URL", "DISCORD_WEBHOOK_URL"]) {
    const value = env[key];
    const configured = !value || (() => { try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password && !u.port && (key.startsWith("SLACK") ? u.hostname === "hooks.slack.com" && u.pathname.startsWith("/services/") : u.hostname === "discord.com" && u.pathname.startsWith("/api/webhooks/")); } catch { return false; } })();
    add(`Optional ${key}`, configured ? "PASS" : "WARN", !value ? "Not configured; delivery remains local." : configured ? "Destination format is valid; no message was sent." : "Destination format is invalid; check the webhook URL without sharing it.");
  }
  for (const result of results) console.log(`${result.state.padEnd(4)} ${result.name}: ${result.detail}`);
  const failures = results.filter((r) => r.state === "FAIL").length;
  console.log(`\nPreflight: ${failures ? `${failures} mandatory check(s) failed` : "mandatory checks passed"}.`);
  return failures ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  preflight().then((code) => { process.exitCode = code; }).catch(() => {
    console.error("FAIL Preflight: unexpected error. Review local configuration and permissions.");
    process.exitCode = 1;
  });
}


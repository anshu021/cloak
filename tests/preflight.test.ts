import { test } from "node:test";
import assert from "node:assert/strict";
import { preflight } from "../src/preflight.ts";

test("preflight reports checks without model or scanner execution", async () => {
  const commands: string[] = [];
  const gitCalls: string[] = [];
  const lines: string[] = [];
  const old = console.log;
  console.log = (line?: unknown) => { lines.push(String(line)); };
  try {
    const code = await preflight({
      cwd: "/cloak",
      nodeVersion: "v24.4.0",
      env: { SONAR_PROJECT_KEY: "project", SONAR_ORGANIZATION: "org", SONAR_TOKEN: "hidden" },
      run: (async (bin: string, args: string[]) => {
        commands.push(`${bin} ${args.join(" ")}`);
        const call = args.join(" ");
        const stdout = call === "config show roles.build --json" ? '{"model":"configured-model"}'
          : call === "config show model_profiles.configured-model.provider_profile --json" ? '{"provider":"configured-provider"}'
          : call === "auth status configured-provider --json" ? '{"authenticated":true}'
          : bin === "sonar-scanner" ? "INFO: 2026-12-19T10:00:00Z\\nINFO: SonarScanner CLI 7.2.1.5079\\n"
          : bin === "git" ? "git version 2" : `${bin} v1`;
        return { code: 0, stdout, stderr: "", timedOut: false };
      }) as never,
      git: (async (args: string[]) => {
        gitCalls.push(args.join(" "));
        return args[1] === "--show-toplevel" ? "/cloak" : "a".repeat(40);
      }) as never,
      sonar: (() => ({ inspect: async () => ({ mainGate: "OK" }) })) as never,
    });
    assert.equal(code, 0);
    assert.ok(lines.some((line) => line.startsWith("PASS Node.js")));
    assert.ok(lines.some((line) => line.startsWith("PASS Main Quality Gate")));
    assert.ok(lines.some((line) => line.startsWith("PASS Tirion authentication")));
    assert.ok(lines.some((line) => line.includes("7.2.1.5079")));
    assert.ok(!lines.join("\n").includes("hidden"));
    assert.ok(commands.every((call) => !call.includes("--prompt")));
    assert.ok(commands.includes("sonar-scanner --version"));
    assert.ok(commands.every((call) => !call.includes("-Dsonar.")));
    assert.ok(gitCalls.some((call) => call.includes("--verify HEAD")));
  } finally {
    console.log = old;
  }
});

test("mandatory configuration and failed external checks return failure with remediation", async () => {
  const lines: string[] = [];
  const old = console.log;
  console.log = (line?: unknown) => { lines.push(String(line)); };
  try {
    const code = await preflight({
      cwd: "/not-a-repo",
      nodeVersion: "v20.0.0",
      env: {},
      run: (async () => { throw Error("not installed"); }) as never,
      git: (async () => { throw Error("not a repository"); }) as never,
    });
    assert.equal(code, 1);
    assert.ok(lines.some((line) => line.startsWith("FAIL Node.js")));
    assert.ok(lines.some((line) => line.includes("SONAR_PROJECT_KEY")));
    assert.ok(lines.some((line) => line.includes("Install it")));
  } finally {
    console.log = old;
  }
});

test("Sonar API errors are safely summarized and candidate collisions fail", async () => {
  const lines: string[] = [];
  const old = console.log;
  console.log = (line?: unknown) => { lines.push(String(line)); };
  try {
    const code = await preflight({
      cwd: "/cloak",
      nodeVersion: "v24.4.0",
      env: { SONAR_PROJECT_KEY: "p", SONAR_CANDIDATE_PROJECT_KEY: "p", SONAR_ORGANIZATION: "o", SONAR_TOKEN: "secret" },
      run: (async () => ({ code: 0, stdout: "ok", stderr: "", timedOut: false })) as never,
      git: (async (args: string[]) => args[1] === "--show-toplevel" ? "/cloak" : "b".repeat(40)) as never,
      sonar: (() => ({ inspect: async () => { throw Error("secret response"); } })) as never,
    });
    assert.equal(code, 1);
    assert.ok(lines.some((line) => line.startsWith("FAIL Candidate analysis")));
    assert.ok(lines.some((line) => line.startsWith("FAIL SonarQube API")));
    assert.ok(!lines.join("\n").includes("secret"));
  } finally {
    console.log = old;
  }
});

test("Tirion checks dynamically resolve the build model provider and hide auth output", async () => {
  const lines: string[] = [];
  const calls: string[][] = [];
  const old = console.log;
  console.log = (line?: unknown) => { lines.push(String(line)); };
  try {
    const code = await preflight({
      cwd: "/cloak", nodeVersion: "v24.4.0",
      env: { SONAR_PROJECT_KEY: "p", SONAR_ORGANIZATION: "o", SONAR_TOKEN: "secret" },
      run: (async (bin: string, args: string[]) => {
        calls.push([bin, ...args]);
        if (args.join(" ") === "config show roles.build --json") return { code: 0, stdout: JSON.stringify({ data: { value: "custom-model" } }), stderr: "", timedOut: false };
        if (args.join(" ") === "config show model_profiles.custom-model.provider_profile --json") return { code: 0, stdout: JSON.stringify({ data: { value: "enterprise-provider" } }), stderr: "", timedOut: false };
        if (args.join(" ") === "auth status enterprise-provider --json") return { code: 0, stdout: JSON.stringify({ data: { statuses: [{ provider: "enterprise-provider", status: "authenticated", account_id: "private-account", token: "private-token" }] } }), stderr: "", timedOut: false };
        const stdout = bin === "sonar-scanner" ? "INFO: 2026-12-19T10:00:00Z\nINFO: SonarScanner CLI 7.2.1.5079\n" : `${bin} v1.2.3`;
        return { code: 0, stdout, stderr: "", timedOut: false };
      }) as never,
      git: (async (args: string[]) => args[1] === "--show-toplevel" ? "/cloak" : "c".repeat(40)) as never,
      sonar: (() => ({ inspect: async () => ({ mainGate: "OK" }) })) as never,
    });
    assert.equal(code, 0);
    assert.ok(calls.some((args) => args.join(" ") === "tirion config show model_profiles.custom-model.provider_profile --json"));
    assert.ok(calls.some((args) => args.join(" ") === "tirion auth status enterprise-provider --json"));
    assert.ok(lines.some((line) => line.startsWith("PASS Tirion authentication")));
    assert.ok(lines.some((line) => line.includes("SonarScanner CLI") && line.includes("7.2.1.5079")));
    assert.ok(!lines.join("\n").includes("private-token"));
    assert.ok(!lines.join("\n").includes("private-account"));
  } finally { console.log = old; }
});

test("Sonar connectivity failures provide safe categorized remediation", async () => {
  const cases = [
    ["getaddrinfo ENOTFOUND sonar.example", /DNS lookup failed/],
    ["TimeoutError: request timed out", /timed out/],
    ["Sonar issues returned HTTP 401", /authentication failed/],
    ["Sonar issues returned HTTP 403", /denied access/],
    ["Sonar issues returned HTTP 404", /project is unavailable/],
  ] as const;
  const old = console.log;
  for (const [reason, expected] of cases) {
    const lines: string[] = [];
    console.log = (line?: unknown) => { lines.push(String(line)); };
    try {
      const code = await preflight({
        cwd: "/cloak", nodeVersion: "v24.4.0",
        env: { SONAR_PROJECT_KEY: "p", SONAR_ORGANIZATION: "o", SONAR_TOKEN: "secret" },
        run: (async (bin: string, args: string[]) => {
          if (bin === "tirion" && args.includes("--json")) return { code: 0, stdout: args.includes("roles.build") ? '{"data":{"value":"m"}}' : args.includes("provider_profile") ? '{"data":{"value":"p"}}' : '{"data":{"statuses":[{"provider":"p","status":"authenticated"}]}}', stderr: "", timedOut: false };
          return { code: 0, stdout: "ok", stderr: "", timedOut: false };
        }) as never,
        git: (async (args: string[]) => args[1] === "--show-toplevel" ? "/cloak" : "d".repeat(40)) as never,
        sonar: (() => ({ inspect: async () => { throw Error(reason + " private detail"); } })) as never,
      });
      assert.equal(code, 1);
      assert.ok(lines.some((line) => expected.test(line)), `${reason}: ${lines.join("\n")}`);
      assert.ok(!lines.join("\n").includes("private detail"));
    } finally { console.log = old; }
  }
});

type CheckOptions = {
  replies?: Record<string, string | number>;
  failure?: Error;
  webhooks?: NodeJS.ProcessEnv;
};

async function readiness(options: CheckOptions = {}) {
  const lines: string[] = [];
  const calls: string[] = [];
  const original = console.log;
  const replies: Record<string, string | number> = {
    "config show roles.build --json": JSON.stringify({ data: { value: "build" } }),
    "config show model_profiles.build.provider_profile --json": JSON.stringify({ data: { value: "chatgpt" } }),
    "auth status chatgpt --json": JSON.stringify({ data: { statuses: [{ provider: "chatgpt", status: "ok" }] } }),
    ...options.replies,
  };
  console.log = (text: string) => lines.push(text);
  try {
    const code = await preflight({
      env: {
        SONAR_ORGANIZATION: "org", SONAR_TOKEN: "private-value",
        SONAR_PROJECT_KEY: "main", SONAR_CANDIDATE_PROJECT_KEY: "candidate",
        ...options.webhooks,
      },
      git: async (args, cwd) => args.includes("--show-toplevel") ? cwd : "a".repeat(40),
      run: async (bin, args) => {
        const key = args.join(" ");
        calls.push(bin + " " + key);
        const reply = key === "--version" ? "1.2.3" : replies[key];
        const code = typeof reply === "string" ? 0 : reply ?? 1;
        return { code, stdout: typeof reply === "string" ? reply : "", stderr: "private-value", timedOut: false };
      },
      sonar: () => ({
        async inspect() {
          if (options.failure) throw options.failure;
          return { mainGate: "ERROR", issues: [], hotspots: [], issueTotal: 0, hotspotTotal: 0, metrics: {} };
        },
      }),
    });
    const output = lines.join("\n");
    assert.doesNotMatch(output, /private-value/);
    return { code, calls, output };
  } finally {
    console.log = original;
  }
}

test("preflight looks up dotted Tirion model names as a single TOML key", async () => {
  const lookup = 'config show model_profiles."gpt-6.3-astra".provider_profile --json';
  const result = await readiness({ replies: {
    "config show roles.build --json": JSON.stringify({ data: { value: "gpt-6.3-astra" } }),
    [lookup]: JSON.stringify({ data: { value: "chatgpt" } }),
  } });
  assert.equal(result.code, 0);
  assert.ok(result.calls.includes("tirion " + lookup));
  assert.ok(result.calls.includes("tirion auth status chatgpt --json"));
});

test("unset Tirion Build role reports how to select a model before checking auth", async () => {
  const result = await readiness({ replies: {
    "config show roles.build --json": JSON.stringify({ data: { value: "—" } }),
  } });
  assert.equal(result.code, 1);
  assert.match(result.output, /FAIL Tirion authentication.*\/config active-models/);
  assert.ok(!result.calls.some(call => call.startsWith("tirion auth")));
});

test("preflight handles real OAuth status, isolated candidate scans and optional webhooks", async () => {
  const result = await readiness({ webhooks: {
    SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/private-value",
    DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/private-value",
  } });
  assert.equal(result.code, 0);
  assert.match(result.output, /PASS Tirion authentication/);
  assert.match(result.output, /PASS Candidate analysis/);
  assert.match(result.output, /WARN Main Quality Gate.*ERROR/);
  assert.match(result.output, /PASS Optional SLACK_WEBHOOK_URL.*valid/);
  assert.match(result.output, /PASS Optional DISCORD_WEBHOOK_URL.*valid/);
  assert.ok(result.calls.every(call => !call.includes("--prompt")));
});

test("preflight warns about malformed or untrusted webhook URLs without contacting them", async () => {
  const result = await readiness({ webhooks: {
    SLACK_WEBHOOK_URL: "https://example.org/services/private-value",
    DISCORD_WEBHOOK_URL: "private-value",
  } });
  assert.equal(result.code, 0);
  assert.match(result.output, /WARN Optional SLACK_WEBHOOK_URL/);
  assert.match(result.output, /WARN Optional DISCORD_WEBHOOK_URL/);
});

test("preflight rejects broken configuration and credentials for a different Tirion provider", async () => {
  const role = "config show roles.build --json";
  const profile = "config show model_profiles.build.provider_profile --json";
  const auth = "auth status chatgpt --json";
  const cases: [string, string | number][] = [
    [role, 1], [role, "invalid-json"], [profile, 1], [profile, '"../invalid"'],
    [auth, 1], [auth, '{"data":{"statuses":[{"provider":"other","status":"ok"}]}}'],
    [auth, '{"data":{"statuses":[{"provider":"chatgpt","status":"expired"}]}}'],
  ];
  for (const [command, reply] of cases) {
    const { code, calls, output } = await readiness({ replies: { [command]: reply } });
    assert.equal(code, 1);
    assert.match(output, /FAIL Tirion authentication/);
    assert.equal(calls.filter(call => call.startsWith("tirion ")).at(-1), "tirion " + command);
  }
});

test("preflight separates nested DNS and timeout causes without leaking request details", async () => {
  const dns = new Error("private-value", { cause: { code: "EAI_AGAIN" } });
  const timeout = new Error("private-value", { cause: Object.assign(new Error("connect"), { code: "ETIMEDOUT" }) });
  assert.match((await readiness({ failure: dns })).output, /DNS lookup failed/);
  assert.match((await readiness({ failure: timeout })).output, /connection timed out/);
});

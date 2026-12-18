# Cloak · Sonar SRE Night Patrol

**sonar-sre-night-patrol** is a local TypeScript patrol for one authorized Git repository. It inspects SonarQube Cloud, delegates a maintainability fix to headless Tirion, tests the candidate in a separate worktree, submits a candidate scan and writes a morning handover. Security hotspots go into the human-review queue. A maintainer decides whether to publish or merge each branch.

## Start here

Use Linux with Git, `/usr/bin/flock`, Node 24.4 or a newer 24.x LTS patch, and npm. The runner expects this directory to be its own Git root with a committed baseline. The dashboard and adapter tests can run before cloud setup.

```sh
npm install
npm --prefix frontend install
cp .env.example .env
npm test
npm run test:omega
npm run typecheck
npm run build
npm run dashboard
```

The dashboard opens on the loopback address Vite prints. Its empty state is intentional. It polls a read-only local endpoint every 2.5 seconds for checkpoint state and the last 100 events. The activity tab supports filtering and pausing live updates. The handover tab displays the latest available report and offers a Markdown download. To serve a built dashboard locally with the same API, use `npm run dashboard:serve`. A static file host alone cannot read the laptop's patrol evidence.

The package manifests pin the direct dependencies. Generate and commit both npm lockfiles on your first networked install, then use `npm ci` and `npm --prefix frontend ci` for reproducible clean installs.

## Connect the tools

1. Register a solo or team entry on WeMakeDevs and create a public, licensed GitHub repository when ready to publish. Review the files before the first commit, including any evidence that will be public. [Event and registration](https://www.wemakedevs.org/hackathons/nightshift)
2. Import this repository into SonarQube Cloud with GitHub. Set `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`, `SONAR_HOST_URL` and `SONAR_TOKEN` in the local `.env`. Use the origin for your project's region. The reading credential needs access to issues, hotspots, metrics and task status. The scanner needs Execute Analysis permission. A separate `SONAR_SCAN_TOKEN` can be supplied for it. Configure CI-based analysis when using the included GitHub Actions scan. In GitHub, put the read/scan credential for CI in the `SONAR_TOKEN` Actions secret and the organization, project key and optional host in Actions variables. Run the initial main analysis so triage has real data. [SonarQube Cloud](https://www.sonarsource.com/products/sonarqube/cloud/signup-free/) · [Cloud Web API](https://docs.sonarsource.com/sonarqube-cloud/appendices/web-api/)
3. Install the **Tirion CLI** and **SonarScanner CLI** on PATH. Open Tirion, select the local Ollama provider and Build model, and connect its Vortex integration to the event project with `/config vortex`. Verify `tirion --version` and `sonar-scanner --version`. The fixer invokes `tirion --prompt` using an argument array, limits the editing scope to one source path, bounds its runtime, and records the transcript in the run directory. [Tirion headless mode](https://www.tirioncode.com/docs/automation/) · [Vortex](https://www.tirioncode.com/docs/vortex/) · [SonarScanner](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/scanners/sonarscanner-cli)
4. Start Ollama and pull a local tool-capable model that fits your machine. Set `OMEGA_LOCAL_MODEL=ollama:<installed-tag>` and select the same model in Tirion. Test one edit before scheduling the night shift. Omega's Inspector and Reporter use the SDK, the Fixer uses Tirion, and measured checks supply the gate verdict. If specialist commentary times out, the report records its absence. A paid model subscription is unnecessary for this setup. [Tirion local models](https://www.tirioncode.com/docs/local-models/) · [Omega installation](https://docs.futureagi.com/docs/omega/get-started/installation/)
5. Choose how to scan **local candidate branches**. With branch analysis enabled, leave `SONAR_CANDIDATE_PROJECT_KEY` empty. For a plan with main-only analysis, create a separate public candidate-analysis project in the same organization and set its key. Candidate scans will update that project's main analysis. The submission project's main gate comes from its own analysis. Keep the event gate unchanged. An unsupported scan is recorded as an error. [Sonar branch analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/branch-analysis/branch-analysis/)
6. Optional delivery uses `SLACK_WEBHOOK_URL` and/or `DISCORD_WEBHOOK_URL`. Setting a destination opts in to sending that cycle's digest there. Omit both for local-only reports. Credentials belong in the ignored `.env` file.

## Run a patrol

```sh
npm run patrol -- --run
npm run patrol -- --run --kill-at-step 3
npm run patrol -- --resume
npm run patrol -- --run --hours 6 --interval-minutes 15
```

A bare run completes one five-step cycle. Run the crash exercise and the overnight evidence run separately. An incomplete checkpoint takes precedence over a fresh start. `--resume` on a completed patrol reports completion. A new `--run` after completion starts a new run ID. The writer lock exits with code 75 if another patrol is active. Keep the laptop awake and connected to power throughout a six-hour scheduled run.

The crash flag takes a step number from 1 to 5. Immediately before that step it logs `PROCESS TERMINATED FOR PULL-THE-PLUG TEST` and exits 1. Restart without the flag. The log includes `RESTORING FROM CHECKPOINT AT STEP X`. Each overnight cycle fetches fresh Sonar data and can select a previously unattempted issue. Polling deadlines are persisted. A final observation runs at or after the monitoring deadline. The heartbeat and real operation timestamps make interruptions visible.

## The five steps

| Step | Implementation | Evidence |
| --- | --- | --- |
| 1 · Inspector | Query unresolved code smells and hotspots awaiting review, main branch quality gate and measures. Page results, select an unattempted source issue by severity, and ask the local Inspector for a brief explanation. | Issue key, file, rule, open counts, hotspot IDs, measures and main gate |
| 2 · Fixer | Create a local `cloak/<run>-<cycle>` worktree from the saved Git revision. Launch Tirion with a literal prompt argument. Validate a single-file change before creating a local commit. | Branch, commit, exit status, transcript or human-review reason |
| 3 · Gatekeeper | Run the committed test suite in the clean candidate worktree using `npm run test:coverage` when available, otherwise `npm test`. The supplied adapter suite uses Node built-ins and system Git. | Test process outcome and full output |
| 4 · Gatekeeper | Submit the tested commit with SonarScanner. Read its Compute Engine task ID, wait for completion and fetch the gate using that exact analysis ID. | Scanner task, candidate analysis ID and gate result |
| 5 · Reporter | Build a digest from evidence, add the local Reporter's follow-up and prior cycle summaries, then deliver to enabled destinations. | Markdown, dashboard data and per-channel delivery receipts |

The candidate branch stays local. A passing gate marks a patch for human review. A failed test prevents candidate scan submission. Empty triage still produces a handover with the observed main gate and skipped candidate steps. Neither the dashboard nor a successful CLI exit substitutes for a passing main quality gate.

## Recovery and artifacts

- `.omega/checkpoint.json` stores the next step, completed timestamps, context, scheduling state and Omega graph checkpoint. Writes use a temporary file, file sync, rename and directory sync. The named workflow uses core tool steps and awaits checkpoint events. A local completion receipt also covers the small gap before the runtime emits its graph checkpoint. [Omega crash recovery recipe](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow)
- `.omega/agent-memory.json` holds the SDK agents' memory. Run/cycle identity keys the handover memory record. Keep the adjacent store key private. [Omega memory](https://docs.futureagi.com/docs/omega/memory/stores)
- `runs/night-shift.log` is newline-delimited JSON with UTC timestamp, run ID, cycle, step and message. `runs/<id>/<cycle>/` contains the patch receipt, transcripts, scanner metadata, tests, report and archived cycle state. The log begins empty.
- A crash **between completed steps** resumes at the next step. A read or interrupted test in the current step can run again. External calls use intent and receipt files. An interrupted Tirion call without a final receipt leaves the branch for inspection. A scanner task ID is reused for polling. A missing acknowledgement after a webhook send is marked uncertain. Inspect the remote state before recovering an uncertain delivery or scan.
- Maintainability patches are restricted to existing TypeScript source files under `src/`. Review the transcript and worktree after a failed or out-of-scope edit. Hotspots stay in the report for manual triage. Protect tokens, memory keys, transcripts and webhook URLs when selecting evidence for publication.
- The included CI collects actual Node test coverage as `coverage/lcov.info` and supplies it to the main Sonar analysis.
- The candidate worktree is pinned to the starting revision. Start a new run after merging changes to patrol a new base. For busy projects, scope the source set and polling interval to the machine and available Sonar quota.

## Verification and submission

`npm test` exercises Cloud API responses, pagination, gate correlation, five actual subprocess exits and resumptions, webhook acknowledgement loss, log parsing, and a disposable Git repository with fixture Tirion/scanner executables. `npm run test:omega` additionally runs the installed Omega graph, interrupts it, then resumes it in a fresh process. Fixture runs belong to automated tests and cannot be submitted as live evidence.

For entry, record authentic development with Tirion, the agents executing on Omega, the crash and restart, the main project's passing quality gate, and a genuine uninterrupted run of at least six hours. Include a public repo and license, a SonarQube link, reviewed log, feedback form and a demo video of at most three minutes. The event deadline is December 23, 2026 at 11:59 PM IST. [Official rules](https://www.wemakedevs.org/hackathons/nightshift/rules)

**Tool disclosure.** Codex authored the initial scaffold and adapter tests. The repository integrates headless Tirion for actual patch generation. Document subsequent Tirion-authored implementation and retain its authentic development evidence. Local test fixtures, generated text and planned integrations are distinct from an actual Tirion build session or an event-compliant overnight run.

# Cloak · Sonar SRE Night Patrol

**sonar-sre-night-patrol** is a local TypeScript patrol for one authorized Git repository. It inspects SonarQube Cloud, delegates a maintainability fix to headless Tirion, tests the candidate in a separate worktree, submits a candidate scan and writes a morning handover. Security hotspots go into the human-review queue. A maintainer decides whether to publish or merge each branch.

[Main SonarQube gate](https://sonarcloud.io/dashboard?id=anshu021_cloak) · [GitHub checks](https://github.com/anshu021/cloak/actions/workflows/checks.yml) · [Tirion development](docs/repair/tirion-development.txt) · [Repair evidence](docs/repair/README.md) · [Morning handover](docs/repair/morning-handover.md)

### Try it in two minutes

From a clone of this repository, use Node.js 24.4 or a newer 24.x release. The recorded repair needs no credentials.

```sh
npm run verify:repair -- --offline
npm --prefix frontend ci
npm run dashboard
```

Open **Verified repair** on the local dashboard. For independent verification, run `npm run verify:repair` from a full clone. It checks the Git history and queries SonarQube for both revisions, the exact candidate gate and the original issue's resolution. Supply a read token in the ignored `.env` if required.

## See a verified repair

On December 23, 2026, Tirion fixed [SonarQube issue S7767](https://sonarcloud.io/project/issues?id=anshu021_cloak-candidate&issues=AaKi-HTUnc3eHZ52ULEs&open=AaKi-HTUnc3eHZ52ULEs) in a controlled integration test. We introduced a test-only percentage helper in an isolated copy of Cloak and ran the existing Omega workflow against the candidate project. The process stopped after the patch. Omega resumed at step 3, all 19 tests passed, and SonarQube closed the issue as **FIXED** on local commit `37dd325`. Both scans passed the quality gate, so we checked the issue's resolution separately.

Open **Verified repair** in the dashboard or follow [the local repair link](http://127.0.0.1:5173/#repair) after starting Vite. Expand **Candidate test results** and **Full event log** to inspect the recorded run. The [downloadable evidence](frontend/verified-repair.json) ships with the dashboard and works without a patrol checkpoint. The live overview and overnight log count only their own patrol activity.

![Cloak showing Tirion's patch, the before and after SonarQube analyses, and Omega resuming before tests](docs/verified-repair.png)

## Open the dashboard

1. In VS Code, choose **File → Open Folder**, select the Cloak project, then choose **Terminal → New Terminal**. The terminal opens in that folder.
2. Run this command to start the dashboard.

   ```sh
   npm run dashboard
   ```

3. Keep that terminal open. Open the **Local** address it prints in your browser, usually `http://127.0.0.1:5173`. A new workspace shows **Waiting for a patrol**. If a patrol is already running, open the dashboard in a separate terminal and it will pick up the existing checkpoint.

The dashboard is read-only and runs locally without an account or API key. **Pause feed** freezes the display. Press **Ctrl+C** in the dashboard terminal to stop the viewer. The patrol keeps running in its own terminal.

- **Overview** shows the main SonarQube project, base revision, elapsed time, time remaining and next check. Open **Run details** for the full main and candidate keys. Times use the browser’s local timezone.
- **Agent workflow** shows one check. Expand a step to inspect the decision. A recorded step can be skipped. For example, when no patch was prepared, no candidate tests or scan ran. The shift percentage tracks time. A single check without a scheduled duration uses the fraction of steps recorded.
- **Activity log** shows the latest events in this patrol, up to 1,200 entries from the last 256 KiB. Search by agent or filter by cycle. Hide heartbeats to see handoffs and checkpoint recovery. The full log stays in `runs/night-shift.log`.
- **Morning report** totals the available completed checks from the current and up to 100 previous cycles. Choose a cycle for its test and gate evidence. **Full report** downloads the latest saved Markdown handover, including earlier cycle summaries.

**Starting from a fresh copy on another computer?** Open a terminal in its Cloak folder. Install Node.js 24.4 or a newer 24.x release with npm, then run `npm --prefix frontend ci` once before `npm run dashboard`. [Download Node.js](https://nodejs.org/en/download)

## Configure SonarQube Cloud for your own fork

1. Create a GitHub fork and enable GitHub Actions for it.
2. Sign in to **SonarQube Cloud** with GitHub, grant its GitHub App access to the Cloak repository, and import the project. Choose **GitHub Actions** as the analysis method. If automatic analysis is enabled, turn it off in the Sonar project under **Administration → Analysis Method**. The repository already contains the scan workflow. [SonarQube Cloud onboarding](https://docs.sonarsource.com/sonarqube-cloud/getting-started/github)
3. Copy the **organization key** and **project key** shown by SonarQube Cloud. Create a Sonar token with **Execute Analysis** permission for that project. In the GitHub repository open **Settings → Secrets and variables → Actions** and add the values below. Use the Sonar token only in the secret field. [Sonar analysis parameters](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/analysis-parameters/parameters-not-settable-in-ui)

   | GitHub tab | Name | Value |
   | --- | --- | --- |
   | Secrets | `SONAR_TOKEN` | The token generated by SonarQube Cloud |
   | Variables | `SONAR_ORGANIZATION` | Organization key from SonarQube Cloud |
   | Variables | `SONAR_PROJECT_KEY` | Project key from SonarQube Cloud |
   | Variables | `SONAR_HOST_URL` | For a US project, enter `https://sonarqube.us`. The default is the EU service at `https://sonarcloud.io`. |

4. In GitHub open **Actions → Cloak checks → Run workflow**, select **main**, and run it. The first push can occur before the keys exist. Run the workflow again after step 3 in that case. The **verify** job installs the locked dependencies, runs the tests and builds the dashboard. The **main-quality-gate** job sends the source and test coverage to SonarQube and waits for its verdict.
5. Open the project's **Overview** in SonarQube Cloud. Confirm that the latest analysis is for the commit on `main`, then read its quality gate and findings. A failed gate gives you findings to work on. The GitHub-hosted scan runs independently of the local patrol and requires no scanner installation on your laptop.

## Run the live patrol on your machine

From a fresh checkout, run `npm ci` and `npm --prefix frontend ci` in the project folder. Copy `.env.example` to `.env`, then enter the same SonarQube host and project keys. Set `SONAR_TOKEN` to a credential that can read issues, hotspots, metrics and analysis results. For patch scans, it also needs Execute Analysis permission, or you can supply a separate `SONAR_SCAN_TOKEN`. The local runner reads this file. GitHub Actions reads its own settings.

1. Install **SonarScanner CLI** so you can run `sonar-scanner --version` in the terminal. You can keep the provider you already chose in Tirion for patch generation. Check `tirion --version`, then open Tirion and enter `/config vortex` to connect it to the event project. [Tirion headless mode](https://www.tirioncode.com/docs/automation/) · [Vortex](https://www.tirioncode.com/docs/vortex/) · [SonarScanner](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/scanners/sonarscanner-cli)
2. If you want AI-written Inspector and Reporter notes, install Ollama, start it and run `ollama pull qwen3:1.7b` for the configured default model. The report still includes measured findings and test results if local commentary is unavailable. Test one edit with Tirion before scheduling the night shift. [Download Ollama](https://ollama.com/download) · [Omega installation](https://docs.futureagi.com/docs/omega/get-started/installation/)
3. Choose how to scan **local candidate branches**. With branch analysis enabled, leave `SONAR_CANDIDATE_PROJECT_KEY` empty. For a plan with main-only analysis, create a separate public candidate-analysis project in the same organization and set its key. Candidate scans will update that project's main analysis. The submission project's main gate comes from its own analysis. Keep the event gate unchanged. An unsupported scan is recorded as an error. [Sonar branch analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/branch-analysis/branch-analysis/)
4. Optional delivery uses `SLACK_WEBHOOK_URL` and/or `DISCORD_WEBHOOK_URL`. Setting a destination opts in to sending that cycle's digest there. Omit both for local-only reports. Credentials belong in the ignored `.env` file.

## Check integration readiness

Run the read-only preflight before a supervised patrol:

```sh
npm run preflight
```

It checks Node.js, Git, Tirion and SonarScanner availability, required Sonar settings, Sonar project/API access and the current main Quality Gate. It also checks candidate-analysis configuration, Omega package resolution, and access to the checkpoint directory. Optional Ollama and webhook settings are reported as PASS/WARN; optional integrations are never mandatory. Any mandatory FAIL returns exit code 1 with remediation guidance.

Preflight does not start Tirion or Ollama model work, send prompts, run a Sonar scan, send webhooks, create `.omega`, or alter checkpoints or patrol evidence. It reads the Tirion build-role model and provider-profile configuration, then checks authentication status for that dynamically selected provider; it reports only whether the check passed and never prints the configuration or authentication response. SonarQube failures are classified into DNS, timeout, authentication, permission, and unavailable-project guidance without displaying sensitive response details.

## Demonstrate crash recovery during a live patrol

After preflight, run `npm run demo:recovery` in another terminal. This command clones the local committed HEAD into a temporary directory, reads live SonarQube data and exits the child process before step 3. Press Enter to resume in a fresh process. The script checks that the patrol ID and first two completion timestamps were preserved and that each step started exactly once. It prints the directory containing its own log and checkpoint. Use `-- --auto` for noninteractive verification.

This exercise disables patch attempts and webhook delivery. Tests and candidate scanning are skipped when there is no patch. The [recorded repair](docs/repair/README.md) shows a separate run that exercised both. The overnight patrol keeps its own writer lock and checkpoint.

## Run a patrol

```sh
npm run patrol -- --run
npm run patrol -- --run --kill-at-step 3
npm run patrol -- --resume
npm run patrol -- --run --hours 6 --interval-minutes 15
```

A bare run completes one five-step cycle. Run the crash exercise and the overnight evidence run separately. An incomplete checkpoint takes precedence over a fresh start. `--resume` on a completed patrol reports completion. A new `--run` after completion starts a new run ID. The writer lock exits with code 75 if another patrol is active. Keep the laptop awake and connected to power throughout a six-hour scheduled run.

### Verify the overnight log

Run `npm run verify:shift` to see elapsed time between logged events, handovers, heartbeats and the longest gap for the latest run. Use `-- --run <patrol-id>` to select an earlier run. A check in progress returns exit code 2.

Run `npm run verify:shift -- --wait` in a second terminal to watch the current run and export its original lines to `runs/submission/<patrol-id>/night-shift.log` after completion. Use `-- --export` for an already completed run. The exporter requires six hours, multiple complete cycles in order, heartbeats and no gaps over two minutes. The gap limit is a conservative local check. Review any interruptions or unusually long steps in the source log. To check a shared file, run `npm run verify:shift -- --file /path/to/night-shift.log`.

### Limit Tirion usage

By default Cloak allows one Tirion patch attempt per patrol and one in any rolling five hours in this checkout. Both limits use `CLOAK_TIRION_LIMIT` in `.env`. Set it to `0` to monitor and report with patching disabled. A six-hour patrol with the default limit gets at most one attempt across the whole run. An empty triage costs no attempt.

Each attempt requests a maximum of six model requests per turn, 2,048 output tokens per reply, and disables subagents. Input tokens and account usage vary. These limits apply only to the Fixer. Other sessions and services share your provider allowance independently. Tirion's API key option uses separate billing. [Tirion providers](https://www.tirioncode.com/docs/providers/)

Cloak records attempts in `.omega/tirion-attempts.json` before launch, including failed or interrupted attempts. Keep this file across restarts. If the allowance is exhausted, monitoring continues and the handover explains the skipped patch. A nonzero Tirion exit leaves any partial edits in the isolated worktree for review. Run a supervised test before leaving the patrol unattended.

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

The live runner uses Linux, Git, `/usr/bin/flock` (prevents two patrols running at once), and a committed starting point in the Cloak repository. For a full local check, run `npm test`, `npm run test:omega`, `npm run typecheck`, then `npm run build`. To view that build locally, run `npm run dashboard:serve`.

`npm test` exercises Cloud API responses, pagination, gate correlation, five actual subprocess exits and resumptions, webhook acknowledgement loss, log parsing, and a disposable Git repository with fixture Tirion/scanner executables. `npm run test:omega` additionally runs the installed Omega graph, interrupts it, then resumes it in a fresh process. Fixture runs belong to automated tests and cannot be submitted as live evidence.

For entry, record authentic development with Tirion, the agents executing on Omega, the crash and restart, the main project's passing quality gate, and a genuine uninterrupted run of at least six hours. Include a public repo and license, a SonarQube link, reviewed log, feedback form and a demo video of at most three minutes. The event deadline is December 23, 2026 at 11:59 PM IST. [Official rules](https://www.wemakedevs.org/hackathons/nightshift/rules)

**Tool disclosure.** Tirion built the [preflight checker](https://github.com/anshu021/cloak/blob/3060c9407b1e7781ddd9455e0808900749e3561c/src/preflight.ts), contributed preflight tests and generated the patch in the controlled repair. Codex authored the initial scaffold and adapter tests, updated the preflight lookup, built the dashboard and its tests, ran the isolated verification and added the recovery and evidence scripts.

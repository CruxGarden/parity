# Parity

**One feature. Multiple codebases. See which clients actually pass.**

[![Test Parity](https://github.com/CruxGarden/parity/actions/workflows/test.yml/badge.svg)](https://github.com/CruxGarden/parity/actions/workflows/test.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Parity is a CLI for developers and AI coding agents working on the same product
across platforms. Write the acceptance criteria once. Give each client its own
implementation and test command. Parity runs those commands, compares the
observed behavior with the spec, and shows where the clients diverge.

## Try the alpha

With Node.js 22 or newer, run the demo from the tagged release in a temporary
directory. The demo breaks one client's handling of line breaks, finds the
regression and verifies the fix.

```sh
npx --yes --package=@cruxgarden/parity@0.1.0-alpha.2 parity demo
```

Install [Parity from npm](https://www.npmjs.com/package/@cruxgarden/parity) in your own project and start the setup wizard.

```sh
npm install --save-dev --save-exact @cruxgarden/parity@0.1.0-alpha.2
npx parity init
```

The [GitHub prerelease](https://github.com/CruxGarden/parity/releases/tag/v0.1.0-alpha.2) includes the package and checksum.
See [project setup](#set-up-your-own-project) for unattended use.
The bundled `crux-build` command is optional.

## Explore the web dashboard

From this checkout, run `node ../bin/parity.js dashboard` inside `example/`
for a plan-only preview. For results, run these commands from a trusted
project with the dashboard version of Parity installed. Save the report
outside the working tree so it does not change the recorded Git status.

```sh
npx parity check --json > ../checks.json
npx parity dashboard --report ../checks.json --name "My project"
```

Open the printed file URL in a browser. The page works offline and needs
no server. Add `--out ../coverage.html` to keep it at a new path instead of
a temporary location. Regenerate after new checks. Failed checks still
produce a useful JSON report. The dashboard itself never executes runners.

- Choose a summary count to filter acceptance criteria. **Done** means
  every target passed. **In progress** means some targets passed.
  **Remaining** has no passes. **Needs attention** takes priority for
  failed checks, runner errors or missing required setup.
- Expand a feature, search its title, goal, test, environment or criterion,
  and choose a test level. Each cell counts passed checks against all
  planned checks. Select it for expectations, observations, environments
  and a command to rerun that suite. Pairs include both directions.
- A partially verified criterion says nothing about who is working on it.
  A filtered report leaves other targets unverified. A clean matching Git
  revision provides context, not authentication. Use trusted reports.
  Review the page before sharing. The HTML embeds the plan, expected values
  and test observations. It omits runner commands and stderr.

### Work locally

Run `parity dashboard --serve` in a trusted checkout. Open the private
loopback URL printed in the terminal. Anyone with the URL on this computer
can add a feature and use the actions you enable. Keep it private and stop
the server with Ctrl+C when finished.

**Add feature** saves a new `parity/features/<id>.json` without overwriting
an existing file. Enter one observable outcome per line. Leave the required
platforms unchecked to start with a plan. Checking a platform makes the
gate fail until the criterion has an expected value and a passing runner.
Pair checks cover every direction between the selected platforms.
Review the file with Git. The offline dashboard downloads the same JSON
for you to save in the project.

### Launch a client and capture screenshots

You can give Parity a local command for each configured target. Keep
machine-specific paths outside Git. For example, a local
`parity.local.json` for a desktop executable that supports screenshots
could look like this.

```json
{
  "desktop": {
    "start": ["/path/to/my-app"],
    "capture": ["/path/to/my-app", "--screenshots"]
  }
}
```

```sh
parity start --target desktop
parity capture --target desktop --out ../new-frames
parity dashboard --serve --local parity.local.json --screenshots ../new-frames
```

Review command files before using them. The dashboard only enables launch
and capture with an explicit `--local FILE`. The two CLI commands default to
`parity.local.json` and also accept `--local FILE`. Use an executable and
separate arguments, with no shell expansion. Start runs in the project
root. Use a foreground process so Stop can terminate that child.

Capture runs the project's screenshot command inside a fresh output folder.
Write PNGs there using the working directory or `PARITY_SCREENSHOTS`. Use
`PARITY_ROOT` for the project path. The dashboard allows two minutes per
capture and prints the output folder in the terminal. Capture only test
data you can share. Parity never records your entire desktop on its own.
Use `--screenshots DIR` in either mode to include up to 32 PNGs totaling
32 MiB. Offline HTML includes the images. Screenshots provide visual
context and never change a test result.

## Using Parity with an orchestrator

Parity describes the work and verifies the result. A person, an agent or an
external orchestrator decides who does it, when to start and when to retry.
Agent sessions, scheduling and supervision belong to the caller.

For example, a coordinator can read `parity dispatch --feature drafts`,
wait for the shared expectations to be agreed, then give the phone and desktop
tasks to separate developers or agents. Each task includes its dependencies,
edit scope and verification command. After combining the changes, run
`parity check --feature drafts --strict --json` to see the result for each
criterion. A developer working alone can follow the same steps with
`parity tasks` and the human-readable checks.

## Build across projects

The package still installs the original `parity` command. The new
`crux-build` command coordinates existing build systems and Parity checks.
A project owns its own SDK, dependencies and test commands. Humans and
agents can inspect the same jobs. No AI provider is required.

Add `crux-build.json` to a trusted workspace. Project paths are relative
to that file. This example assumes a second checkout at `../api`.

```json
{
  "version": 1,
  "projects": {"home": ".", "api": "../api"},
  "jobs": [
    {"id":"runtime","project":"api","paths":["src/"],"command":["npm","run","build:local"]},
    {"id":"check","project":"home","paths":["tests/"],"needs":["runtime"],"command":["npm","test"]}
  ]
}
```

- `crux-build plan check` lists the prerequisites in execution order.
- `crux-build dispatch check` emits versioned JSON with checkout paths, Git
  revisions, dirty state, suggested edit scopes, dependencies and replay commands.
  A missing checkout has no revision. Dispatch never starts agents.
- `crux-build run check --json` executes the dependency closure sequentially,
  once per job. An unsuccessful job blocks its descendants. Independent jobs
  still run. The report includes exit status, duration and the last 5,000
  output characters for each command. Protect it as you would build logs.
- Omit the job names to select everything. Exit 0 indicates success, 1 a job
  failure and 2 an invocation or configuration error.

Only run reviewed manifests. Paths are coordination hints. Jobs have the
caller's permissions and inherit its environment. An app integrating this
tool should display the resolved commands and checkouts before launch.
Read-only inspection and explicit execution must stay separate.

## See Parity in 30 seconds

Use Node.js 22 or newer. The demo needs no packages, AI account or mobile SDK.

```sh
git clone https://github.com/CruxGarden/parity.git
cd parity
npm run demo
```

The demo introduces a bug in a temporary project. The phone drops line breaks
from a draft while the desktop preserves them.

```text
AC-drafts-1 phone    FAIL
AC-drafts-1 desktop  PASS
AC-drafts-2 phone    PASS
AC-drafts-2 desktop  PASS
```

Parity narrows the failure to the phone and shows the exact command to retest.
The demo then restores the working implementation and runs both clients again.
It never edits your project.

## From a feature to a checked change

| What you want to do | Command |
| --- | --- |
| Explore a saved check in a browser | `parity dashboard --report checks.json` |
| See requirements across clients | `parity plan` |
| Pick a task yourself | `parity tasks --feature drafts --role phone` |
| Export assignments for coding agents | `parity dispatch --feature drafts` |
| Check the phone implementation | `parity check --target phone` |
| Require every planned case to pass | `parity check --strict` |

A passing logic check only proves logic. Parity tracks UI, device and
client-to-client checks separately. Two chat apps can each preserve a draft
without either proving that a message can cross from one to the other.

[Crux Garden Home](https://github.com/CruxGarden/crux-garden/pull/9) is the
first integration. A shared lighting spec covers a Qt desktop app, a React
component, a Swift model and a Kotlin model. Desktop checks click through the
real Qt settings picker. The adapters live with the product.

## Test a local package

From the clone, run `npm ci`, `npm test` and `npm pack`. In a new
directory, install the resulting tarball and try the bundled example.

```sh
npm install --no-save /absolute/path/to/cruxgarden-parity-0.1.0-alpha.2.tgz
npx --no-install parity init --example
npx --no-install parity plan
npx --no-install parity tasks --feature drafts --role phone
npx --no-install parity check --strict
```

Change the phone implementation in `phone/probe.mjs` to remove line breaks.
Repeat the last command. Only the phone's multiline check should fail.
No AI service, login, mobile SDK, or Git repository is needed for the example.

## Set up your own project

In a new or existing project root, run `parity init` in a terminal. Choose the
clients, their folders and one or more features. Enter one observable outcome
per feature. Review the proposed layout before confirming. A blank confirmation
cancels setup. Defaults are desktop, web, iOS and Android. You can also start
with a single client or use custom names.

For unattended setup, preview the files and scopes first.

```sh
parity init --target desktop=apps/home --target web --target ios --target android \
  --feature "drafts=Keep line breaks." --feature settings --dry-run --json
```

Remove `--dry-run` to write. Repeat `--target` and `--feature` as needed.
Names use lowercase letters, digits and hyphens, starting with a letter.
Each owner gets a separate directory relative to the project root. Use forward
slashes. Existing sources stay in place. Setup creates missing directories and
refuses existing `parity.json` or `parity/`, linked paths and overlapping scopes.
Use your usual framework tools to create the applications.

The generated `parity.json` assigns the clients, shared fixtures in
`parity/fixtures/` and integration work in `parity/integration/`. Each feature
starts with one planned logic criterion. Run `parity plan` to see the gaps
and `parity dispatch --feature drafts` to inspect the assignments. The first
`parity check --strict` will fail until you provide evidence.

For the drafts example, set `expected` to `"a\nb"` and `require` to `"all"`
on the first criterion in `parity/features/drafts.json`. Register each client's
test command in `parity.json`. Have each command save and reload that draft
through its client and return the observed value under the generated test key
`drafts`. Run `parity check --feature drafts --strict` again.

For compatibility, bare `parity init` with non-terminal stdin still installs
the bundled demo. Use explicit targets for automation, `--interactive` to pipe
wizard answers, or `--example` for the demo.

## Connect your tests

Run from the project root. See [the example configuration](example/parity.json)
and [feature](example/parity/features/drafts.json). After a local install, prefix
the commands below with `npx --no-install` or put `node_modules/.bin` on PATH.

- Define clients and their owners in `parity.json`. Use one owner for shared
  sources. End directory scopes with a slash. Keep write scopes disjoint.
- Describe a feature in `parity/features/<name>.json`. Give each criterion an
  ID like `AC-drafts-1`, a test key, a human expectation and, when available,
  an independent non-null JSON value in `expected`.
- Set `require` to `"all"`, a list of required targets, or `[]` for planned work.
  Levels are `logic`, `ui`, `device` and `pair`. Pair checks cover each ordered
  pair of distinct clients. Quote directions in the shell, e.g. `'phone->desktop'`.
- Register a command per feature, level and target. Each command runs once per
  check invocation with the project root as its working directory. It receives
  JSON on stdin with `feature`, `level`, `target` and `tests`. Write a single JSON
  object of test keys to observed values to stdout, with logs on stderr.
  Exit zero for valid observations. Only run checks in trusted projects.
- `parity check --target phone --level logic --json` runs a subset.
  A missing required test, bad result, runner failure or zero passes fails
  the check. Planned gaps are visible and fail under `--strict`. A filtered
  result covers only the selected checks. Exit codes are 0 for success,
  1 for a failed check or scope violation and 2 for configuration or usage errors.

## Coordinate people and agents

`parity tasks --feature drafts` shows the work in dependency order.
`parity dispatch --feature drafts` prints the same assignments as JSON.
Dispatch hands off data to your chosen orchestrator. It never launches agents.
Each task includes allowed paths, a verification command, dependencies and a
Git base when available. Start from a clean commit, agree on expectations first,
then regenerate tasks at the agreed revision before parallel client work.

Run `parity review --feature drafts --role phone --base FULL_COMMIT_SHA` from
the Git root to compare changed paths with the original scope. This checks
tracked and non-ignored untracked paths. It does not sandbox workers or assess
the quality of changes. Review the diff and rerun the full checks after integration.

The test adapters decide what evidence they actually exercise. A logic probe
cannot prove a screen works or a device is supported. Review adapter code and
expectations alongside the results.

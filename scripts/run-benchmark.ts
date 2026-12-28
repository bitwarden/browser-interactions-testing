import { spawnSync } from "child_process";
import {
  isStressCategory,
  StressCategory,
  CUSTOM,
  stressTag,
} from "../abstractions/stress";

// Maps `pnpm run benchmark:<stress>` onto a Playwright project (the CDP capture
// mode) and a `--grep` tag (the stress category). The tags come from the shared
// `stress` module the specs tag themselves from, so the two cannot drift.
//
// Modifiers are passed as script args (`pnpm run benchmark:taxing --snapshot`);
// pnpm forwards everything after the script name unchanged. `--cpu` and
// `--snapshot` are bare booleans. `--runs` takes a value in either the
// `--runs=20` or `--runs 20` form.

const stress = process.argv[2];
if (!isStressCategory(stress)) {
  console.error(
    `Usage: benchmark <${Object.values(StressCategory).join("|")}> [--cpu | --snapshot] [--runs=<n>]`,
  );
  process.exit(1);
}

// pnpm forwards a `--` separator to the script literally (unlike npm, which
// consumes it), so drop it to keep `pnpm run benchmark:taxing -- --cpu` working.
const args = process.argv.slice(3).filter((a) => a !== "--");
const wants = (flag: string): boolean => args.includes(`--${flag}`);

// A valued flag, accepted as `--flag value` or `--flag=value`.
const flagValue = (flag: string): string | undefined => {
  const eq = args.find((a) => a.startsWith(`--${flag}=`));
  if (eq) {
    return eq.slice(flag.length + 3);
  }
  const idx = args.indexOf(`--${flag}`);
  const next = idx === -1 ? undefined : args[idx + 1];
  return next && !next.startsWith("--") ? next : undefined;
};

const cpu = wants("cpu");
const snapshot = wants("snapshot");
if (cpu && snapshot) {
  console.error("Choose one of --cpu or --snapshot, not both.");
  process.exit(1);
}
const project = snapshot ? "snapshot" : cpu ? "cpu" : "default";

// A benchmark runs 10 times by default, or once for a snapshot. --runs=<n>
// overrides both. Reject a malformed or valueless count rather than silently
// defaulting, so a bare `--runs` with no value fails loudly instead of passing
// unnoticed.
const runsAttempted = args.some(
  (a) => a === "--runs" || a.startsWith("--runs="),
);
const runsRaw = flagValue("runs");
let runs: number;
if (runsRaw !== undefined) {
  const parsed = Number.parseInt(runsRaw, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    console.error(
      `Invalid --runs value "${runsRaw}". Use --runs=<positive integer>, e.g. --runs=20.`,
    );
    process.exit(1);
  }
  runs = parsed;
} else if (runsAttempted) {
  console.error("--runs needs a value: --runs=<n> or --runs <n>.");
  process.exit(1);
} else {
  runs = snapshot ? 1 : 10;
}

// A FRAME_DROP_OVERRIDE point carries the custom tag and replaces the level
// table, so target it directly rather than the stress category.
const grepTag = process.env.FRAME_DROP_OVERRIDE
  ? stressTag(CUSTOM)
  : stressTag(stress);

function run(command: string, commandArgs: string[], env?: NodeJS.ProcessEnv) {
  const result = spawnSync(command, commandArgs, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (result.error) {
    console.error(`Failed to run ${command}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.signal) {
    console.error(`${command} was terminated by signal ${result.signal}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("pnpm", [
  "exec",
  "rimraf",
  "benchmarks-out",
  "test-summary/perf",
  "test-summary/perf-summary.csv",
  "test-summary/impact",
  "test-summary/impact-summary.csv",
]);
run("pnpm", ["exec", "tsc", "--incremental", "-p", "benchmarks/tsconfig.json"]);
run(
  "pnpm",
  [
    "exec",
    "playwright",
    "test",
    "--config=playwright.benchmark.config.ts",
    `--project=${project}`,
    `--grep=${grepTag}`,
  ],
  { NODE_EXTRA_CA_CERTS: "ssl.crt", BENCHMARK_RUNS: String(runs) },
);

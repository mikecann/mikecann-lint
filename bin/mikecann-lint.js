#!/usr/bin/env node
// mikecann-lint init     set an app up: install, eslint.config.mjs, a lint script
//                        (--baseline also records today's problems as exempt)
// mikecann-lint changed  lint only the files this checkout has changed; the
//                        Threadbear turn-end hook runs this
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const CONFIGS = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts", "eslint.config.cts"];
// --pass-on-unpruned-suppressions: fixing an old exempt problem shouldn't fail
// lint ("suppressions left that do not occur anymore"); prune whenever.
const LINT_SCRIPT = "eslint . --max-warnings 0 --pass-on-unpruned-suppressions";
const CONFIG_FILE = `import mikecannLint from "mikecann-lint";

export default await mikecannLint({ root: import.meta.dirname });
`;

const [command, ...args] = process.argv.slice(2);
const cwd = fs.realpathSync(process.cwd());

// Untrimmed: a NUL-separated (-z) path may start with a space.
function git(...gitArgs) {
  try {
    return execFileSync("git", gitArgs, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return "";
  }
}

function packageManager() {
  if (fs.existsSync(path.join(cwd, "bun.lock")) || fs.existsSync(path.join(cwd, "bun.lockb"))) return "bun";
  if (fs.existsSync(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  return "npm";
}

function eslintBin() {
  const bin = path.join(cwd, "node_modules", ".bin", "eslint");
  return fs.existsSync(bin) ? bin : null;
}

function init() {
  const pkgPath = path.join(cwd, "package.json");
  if (!fs.existsSync(pkgPath)) {
    console.error("mikecann-lint: run this in an app's folder (no package.json here).");
    process.exit(1);
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const missing = ["eslint", "mikecann-lint"].filter((name) => !deps[name]);
  if (missing.length) {
    const pm = packageManager();
    // pnpm's `add` has no --dev (it reads it as -d -e -v); -D works for pnpm and bun.
    const add = pm === "npm" ? ["install", "--save-dev"] : ["add", "-D"];
    console.log(`Installing ${missing.join(", ")} with ${pm}`);
    const run = spawnSync(pm, [...add, ...missing.map((n) => (n === "eslint" ? "eslint@^10" : n))], { cwd, stdio: "inherit" });
    if (run.error) console.error(`mikecann-lint: couldn't run ${pm}: ${run.error.message}`);
    if (run.status !== 0) process.exit(run.status ?? 1);
  }

  const existing = CONFIGS.find((f) => fs.existsSync(path.join(cwd, f)));
  // A config that doesn't use the pack yet: the app adds it by hand, so a
  // baseline now would record the old config's problems, not the pack's.
  const needsPack = Boolean(existing) && !fs.readFileSync(path.join(cwd, existing), "utf8").includes("mikecann-lint");
  if (needsPack)
    console.log(
      `${existing} already exists. Add mikecann-lint to it:\n\n` +
        `  import mikecannLint from "mikecann-lint";\n  export default [...(await mikecannLint({ root: import.meta.dirname })), /* the app's own blocks */];\n\n` +
        `Take typescript-eslint, the Convex plugin and react-hooks from it too (import { tseslint, convexPlugin, reactHooks } from "mikecann-lint") rather than importing them yourself, so they all get its TypeScript 6.\n`,
    );
  else if (!existing) {
    fs.writeFileSync(path.join(cwd, "eslint.config.mjs"), CONFIG_FILE);
    console.log("Wrote eslint.config.mjs");
  }

  const fresh = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  fresh.scripts ??= {};
  if (!fresh.scripts.lint) {
    fresh.scripts.lint = LINT_SCRIPT;
    fs.writeFileSync(pkgPath, JSON.stringify(fresh, null, 2) + "\n");
    console.log(`Added "lint": "${LINT_SCRIPT}"`);
  } else if (!fresh.scripts.lint.includes("eslint")) console.log(`Note: the lint script doesn't run eslint: ${fresh.scripts.lint}`);

  if (args.includes("--baseline")) {
    if (needsPack) {
      console.error(`mikecann-lint: no baseline yet. Add mikecann-lint to ${existing} as above, then run: npx eslint . --suppress-all --max-warnings 0`);
      process.exit(1);
    }
    const eslint = eslintBin();
    if (!eslint) {
      console.error("mikecann-lint: eslint isn't installed here.");
      process.exit(1);
    }
    console.log("Recording today's problems in eslint-suppressions.json, so only new code has to pass");
    // Parse errors and warnings can't be recorded, so they still fail lint.
    const run = spawnSync(eslint, [".", "--suppress-all", "--max-warnings", "0"], { cwd, stdio: "inherit" });
    if (run.status !== 0) {
      console.error("mikecann-lint: eslint found problems it couldn't record (above). Fix them, or list files no tsconfig includes in `untyped`.");
      process.exit(run.status ?? 1);
    }
  }
}

// What this checkout changed: uncommitted and untracked files, plus commits
// not yet on the main branch (or not pushed, when it is the main branch).
// Paths come NUL-separated and from the repo's top, so names git would quote
// and apps in a subfolder of their repo both work.
// Untracked files touched since the last commit. One left lying about from
// before it (an old scratch test) isn't this work's, and failed Port Geo's
// turn-end lint four times in a row (Nov 2026).
function untrackedSinceHead() {
  const since = Number(git("log", "-1", "--format=%ct").trim()) * 1000 || 0;
  const top = git("rev-parse", "--show-toplevel").replace(/\n$/, "") || cwd;
  return git("ls-files", "-z", "--full-name", "--others", "--exclude-standard")
    .split("\0")
    .filter((file) => {
      try {
        return file && fs.statSync(path.join(top, file)).mtimeMs > since;
      } catch {
        return false;
      }
    })
    .join("\0");
}

function changedFiles() {
  const base =
    ["origin/HEAD", "origin/main", "origin/master", "main", "master"]
      .map((ref) => git("merge-base", "HEAD", ref).trim())
      .find(Boolean) ?? "";
  const lists = [
    git("diff", "-z", "--no-relative", "--name-only", "--diff-filter=ACMR", "HEAD"),
    untrackedSinceHead(),
    base ? git("diff", "-z", "--no-relative", "--name-only", "--diff-filter=ACMR", base, "HEAD") : "",
  ];
  const top = fs.realpathSync(git("rev-parse", "--show-toplevel").replace(/\n$/, "") || cwd);
  const files = new Set();
  for (const line of lists.join("\0").split("\0")) {
    if (!CODE.test(line)) continue;
    const abs = path.join(top, line);
    if (!abs.startsWith(cwd + path.sep) || !fs.existsSync(abs)) continue;
    files.add(path.relative(cwd, abs));
  }
  return [...files];
}

function changed() {
  const eslint = eslintBin();
  if (!eslint || !CONFIGS.some((f) => fs.existsSync(path.join(cwd, f)))) return;
  const files = changedFiles();
  if (!files.length) return;
  // A fixed old problem leaves its exemption stale, which doesn't fail (the
  // lint script `init` writes passes on it too).
  const run = spawnSync(eslint, ["--max-warnings", "0", "--no-warn-ignored", "--pass-on-unpruned-suppressions", "--", ...files], {
    cwd,
    stdio: "inherit",
  });
  process.exit(run.status ?? 1);
}

if (command === "init") init();
else if (command === "changed") changed();
else {
  console.log("Usage: mikecann-lint init [--baseline] | mikecann-lint changed");
  process.exit(command ? 1 : 0);
}

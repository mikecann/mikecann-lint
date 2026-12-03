// The CLI against throwaway apps, with fake eslint and package managers that
// record how they were called.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BIN = path.join(import.meta.dirname, "..", "bin", "mikecann-lint.js");

function fakeBin(dir, name, exitCode = 0) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/${name}-args"\nexit ${exitCode}\n`);
  fs.chmodSync(file, 0o755);
}

function argsOf(dir, name) {
  const file = path.join(dir, `${name}-args`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").slice(0, -1) : null;
}

// An app with eslint and mikecann-lint already listed, so init skips installing.
function app(dir, { config = "", eslintExit = 0, deps = { eslint: "^10", "mikecann-lint": "^0.4" } } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "app", devDependencies: deps }));
  fakeBin(path.join(dir, "node_modules", ".bin"), "eslint", eslintExit);
  if (config) fs.writeFileSync(path.join(dir, "eslint.config.mjs"), config);
  return dir;
}

function run(cwd, args, env = {}) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
}

function tmp() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikecann-lint-cli-")));
}

function git(cwd, ...args) {
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, stdio: "ignore" });
}

function repo(dir) {
  git(dir, "init", "-q");
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "init");
}

const linted = (dir) => {
  const args = argsOf(path.join(dir, "node_modules", ".bin"), "eslint") ?? [];
  return args.slice(args.indexOf("--") + 1);
};

describe("changed", () => {
  it("lints a new file whose name git quotes", () => {
    const dir = app(tmp(), { config: "export default [];\n" });
    repo(dir);
    fs.writeFileSync(path.join(dir, "café.ts"), "export {};\n");
    run(dir, ["changed"]);
    assert.deepEqual(linted(dir), ["café.ts"]);
  });

  it("lints a new file in an app that sits in a subfolder of its repo", () => {
    const top = tmp();
    const web = app(path.join(top, "apps", "web"), { config: "export default [];\n" });
    repo(top);
    fs.writeFileSync(path.join(web, "new.ts"), "export {};\n");
    run(web, ["changed"]);
    assert.deepEqual(linted(web), ["new.ts"]);
  });

  it("lints a new file whose name starts with a space", () => {
    const dir = app(tmp(), { config: "export default [];\n" });
    repo(dir);
    fs.writeFileSync(path.join(dir, " a.ts"), "export {};\n");
    run(dir, ["changed"]);
    assert.deepEqual(linted(dir), [" a.ts"]);
  });

  it("passes files after --, so a name starting with - isn't read as an option", () => {
    const dir = app(tmp(), { config: "export default [];\n" });
    repo(dir);
    fs.writeFileSync(path.join(dir, "-x.ts"), "export {};\n");
    run(dir, ["changed"]);
    assert.deepEqual(linted(dir), ["-x.ts"]);
  });

  it("doesn't fail on exemptions the change made stale, as the lint script doesn't", () => {
    const dir = app(tmp(), { config: "export default [];\n" });
    repo(dir);
    fs.writeFileSync(path.join(dir, "a.ts"), "export {};\n");
    run(dir, ["changed"]);
    assert.ok(argsOf(path.join(dir, "node_modules", ".bin"), "eslint").includes("--pass-on-unpruned-suppressions"));
  });

  it("leaves out an untracked file nobody has touched since the last commit", () => {
    const dir = app(tmp(), { config: "export default [];\n" });
    fs.writeFileSync(path.join(dir, "old.ts"), "export {};\n");
    const longAgo = new Date(Date.now() - 3_600_000);
    fs.utimesSync(path.join(dir, "old.ts"), longAgo, longAgo);
    fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
    git(dir, "init", "-q");
    git(dir, "add", ".gitignore", "package.json", "eslint.config.mjs");
    git(dir, "commit", "-qm", "init");
    fs.writeFileSync(path.join(dir, "new.ts"), "export {};\n");
    run(dir, ["changed"]);
    assert.deepEqual(linted(dir), ["new.ts"]);
  });

  it("finds an eslint.config.cts", () => {
    const dir = app(tmp());
    fs.writeFileSync(path.join(dir, "eslint.config.cts"), "export = [];\n");
    repo(dir);
    fs.writeFileSync(path.join(dir, "a.ts"), "export {};\n");
    run(dir, ["changed"]);
    assert.deepEqual(linted(dir), ["a.ts"]);
  });
});

describe("init", () => {
  it("installs dev dependencies with pnpm's own flag", () => {
    const dir = app(tmp(), { deps: {} });
    fs.writeFileSync(path.join(dir, "pnpm-lock.yaml"), "");
    const bin = path.join(dir, "fake-path");
    fakeBin(bin, "pnpm");
    run(dir, ["init"], { PATH: `${bin}:${process.env.PATH}` });
    assert.deepEqual(argsOf(bin, "pnpm").slice(0, 2), ["add", "-D"]);
  });

  it("doesn't record a baseline against an existing config that doesn't use the pack yet", () => {
    const dir = app(tmp(), { config: "export default [];\n" });
    const result = run(dir, ["init", "--baseline"]);
    assert.equal(argsOf(path.join(dir, "node_modules", ".bin"), "eslint"), null);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /--suppress-all/);
  });

  it("writes a lint script that doesn't fail on stale exemptions", () => {
    const dir = app(tmp(), { config: 'import mikecannLint from "mikecann-lint";\nexport default await mikecannLint({ root: import.meta.dirname });\n' });
    run(dir, ["init"]);
    const { scripts } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    assert.match(scripts.lint, /--pass-on-unpruned-suppressions/);
  });

  it("records a baseline when the existing config already uses the pack", () => {
    const dir = app(tmp(), { config: 'import mikecannLint from "mikecann-lint";\nexport default await mikecannLint({ root: import.meta.dirname });\n' });
    const result = run(dir, ["init", "--baseline"]);
    assert.equal(result.status, 0);
    assert.ok(argsOf(path.join(dir, "node_modules", ".bin"), "eslint").includes("--suppress-all"));
    assert.doesNotMatch(result.stdout, /already exists/);
  });

  it("fails when the baseline run leaves problems it couldn't record", () => {
    const dir = app(tmp(), { eslintExit: 1 });
    const result = run(dir, ["init", "--baseline"]);
    assert.notEqual(result.status, 0);
  });
});

// The config as a whole: the typed rules run where the pack has types, stay
// off where it doesn't (rather than erroring), and the untyped ones run on
// every TypeScript file.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ESLint } from "eslint";
import mikecannLint from "../index.js";

const fixture = path.join(import.meta.dirname, "fixture");
const eslint = new ESLint({
  cwd: fixture,
  overrideConfigFile: true,
  overrideConfig: await mikecannLint({ root: fixture, react: false, convex: false, untyped: ["scripts/**"] }),
});

async function lint(file, code) {
  const [result] = await eslint.lintText(code, { filePath: path.join(fixture, file) });
  return result.messages.map((m) => m.ruleId ?? m.message);
}

const FLOATING = `async function save() {}\nexport function go() { save(); }\n`;
const MISUSED = `async function ready() { return true; }\nexport function go() { if (ready()) return 1; return 0; }\n`;
const SWITCH = `type Shape = { kind: "circle" } | { kind: "square" };\nexport function area(s: Shape) { switch (s.kind) { case "circle": return 1; } }\n`;

describe("typed rules", () => {
  it("flag a promise nobody awaits", async () => {
    assert.deepEqual(await lint("file.tsx", FLOATING), ["@typescript-eslint/no-floating-promises"]);
  });
  it("pass a promise that's awaited, caught or voided", async () => {
    const code = `async function save() {}\nexport async function go() { await save(); save().catch(() => {}); void save(); }\n`;
    assert.deepEqual(await lint("file.tsx", code), []);
  });
  it("flag a promise tested for truthiness", async () => {
    assert.deepEqual(await lint("file.tsx", MISUSED), ["@typescript-eslint/no-misused-promises"]);
  });
  it("flag a switch missing a case of its union", async () => {
    assert.deepEqual(await lint("file.tsx", SWITCH), ["@typescript-eslint/switch-exhaustiveness-check"]);
  });
  it("count a default as handling the rest", async () => {
    const code = `type Shape = { kind: "circle" } | { kind: "square" };\nexport function area(s: Shape) { switch (s.kind) { case "circle": return 1; default: return 0; } }\n`;
    assert.deepEqual(await lint("file.tsx", code), []);
  });
  it("don't ask for a default on a switch over a plain string", async () => {
    const code = `export function f(s: string) { switch (s) { case "a": return 1; } return 0; }\n`;
    assert.deepEqual(await lint("file.tsx", code), []);
  });
  it("stay off, without erroring, in tests, tool configs and untyped files", async () => {
    for (const file of ["file.test.ts", "vite.config.ts", "scripts/tool.ts"]) {
      assert.deepEqual(await lint(file, FLOATING + MISUSED.replace("go", "go2")), [], file);
    }
  });
});

describe("no-unused-vars", () => {
  it("flags unused imports, locals and parameters, typed or not", async () => {
    const code = `import { a } from "./x";\nexport function f(x: number) { const y = 1; return 2; }\n`;
    for (const file of ["file.tsx", "file.test.ts", "scripts/tool.ts"]) {
      assert.deepEqual(await lint(file, code), Array(3).fill("@typescript-eslint/no-unused-vars"), file);
    }
  });
  it("lets a leading _ and rest siblings through", async () => {
    const code = `export function f(_x: number, o: { a: 1; b: 2 }) { const { a: _a, ...rest } = o; const [_first, second] = [1, 2]; try { return [rest, second]; } catch (_e) { return []; } }\n`;
    assert.deepEqual(await lint("file.tsx", code), []);
  });
});

describe("what's skipped", () => {
  it("skips every kind of declaration file", async () => {
    for (const file of ["types.d.ts", "types.d.mts", "types.d.cts"]) {
      const [result] = await eslint.lintText("export declare const x: number;\n", { filePath: path.join(fixture, file), warnIgnored: true });
      assert.match(result.messages[0]?.message ?? "", /ignore/, file);
    }
  });
});

const react = new ESLint({
  cwd: fixture,
  overrideConfigFile: true,
  overrideConfig: await mikecannLint({ root: fixture, react: true, convex: true, notReact: ["server/**"] }),
});

describe("component rules", () => {
  const rulesFor = async (file) => Object.keys((await react.calculateConfigForFile(path.join(fixture, file))).rules ?? {});

  it("run on components", async () => {
    const rules = await rulesFor("file.tsx");
    assert.ok(rules.includes("mikecann-lint/click-shows-progress"));
    assert.ok(rules.includes("mikecann-lint/no-render-wait-timer"));
    assert.ok(rules.includes("mikecann-lint/no-eyebrow"));
    assert.ok(rules.includes("mikecann-lint/no-em-dash-in-ui"));
  });
  it("stay off in tests, Convex functions and notReact files", async () => {
    for (const file of ["file.test.tsx", "convex/email.tsx", "server/page.tsx"]) {
      const rules = await rulesFor(file);
      assert.ok(!rules.includes("mikecann-lint/click-shows-progress"), file);
      assert.ok(!rules.includes("mikecann-lint/no-render-wait-timer"), file);
      assert.ok(!rules.includes("mikecann-lint/no-eyebrow"), file);
    }
  });
});

describe("Convex rules", () => {
  const rulesFor = async (file) => Object.keys((await react.calculateConfigForFile(path.join(fixture, file))).rules ?? {});
  it("check capped reads in Convex functions, not tests", async () => {
    assert.ok((await rulesFor("convex/rows.ts")).includes("mikecann-lint/no-filter-after-take"));
    assert.ok(!(await rulesFor("convex/rows.test.ts")).includes("mikecann-lint/no-filter-after-take"));
  });
  it("leave lifecycle fields alone when the app doesn't use the state machines library", async () => {
    assert.ok(!(await rulesFor("convex/schema.ts")).includes("mikecann-lint/status-on-state-machine"));
  });
});

import { describe, it } from "node:test";
import path from "node:path";
import { RuleTester } from "eslint";
import { useTypeScript6 } from "../typescript6.js";
import plugin from "../plugin.js";

useTypeScript6();
const { default: tseslint } = await import("typescript-eslint");

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const fixture = path.join(import.meta.dirname, "fixture");
const typed = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: fixture, ecmaFeatures: { jsx: true } },
  },
});
const untyped = new RuleTester({
  languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
});
const tsx = path.join(fixture, "file.tsx");
const testFile = path.join(fixture, "file.test.ts");
const { rules } = plugin;

typed.run("click-shows-progress", rules["click-shows-progress"], {
  valid: [
    // Disabled while it works.
    { filename: tsx, code: `async function save() {}\nconst x = <button disabled={false} onClick={save}>Save</button>;` },
    { filename: tsx, code: `async function save() {}\nconst x = <button aria-busy={true} onClick={async () => { await save(); }}>Save</button>;` },
    // Synchronous work.
    { filename: tsx, code: `function open() {}\nconst x = <button onClick={open}>Open</button>;` },
    { filename: tsx, code: `function open() {}\nconst x = <button onClick={() => open()}>Open</button>;` },
    // A spread may carry disabled; can't tell, so leave it.
    { filename: tsx, code: `async function save() {}\nconst p = {};\nconst x = <button {...p} onClick={save}>Save</button>;` },
    // A component whose prop takes a promise awaits it and shows its own progress.
    {
      filename: tsx,
      code: `function AsyncButton(props: { onClick?: () => Promise<void>; children: string }) { return null; }\nasync function save() {}\nconst x = <AsyncButton onClick={save}>Save</AsyncButton>;`,
    },
    // Other events.
    { filename: tsx, code: `async function save() {}\nconst x = <form onSubmit={save} />;` },
    // Busy props from React Aria and HeroUI.
    { filename: tsx, code: `declare function Button(p: { onPress?: () => void; isDisabled?: boolean; children?: string }): null;\nasync function save() {}\ndeclare const busy: boolean;\nconst x = <Button isDisabled={busy} onPress={() => void save()}>Save</Button>;` },
    // The left of ?? or || is always a function, so the async right side never runs.
    { filename: tsx, code: `declare const save: () => void;\ndeclare const other: () => Promise<void>;\nconst x = <button onClick={save ?? other}>Save</button>;` },
    { filename: tsx, code: `declare const save: () => void;\ndeclare const other: () => Promise<void>;\nconst x = <button onClick={save || other}>Save</button>;` },
    { filename: tsx, code: `function F<T extends () => void>(save: T, other: () => Promise<void>) { return <button onClick={save ?? other}>Save</button>; }` },
    { filename: tsx, code: `declare function Button(p: { onPress?: () => void; isPending?: boolean; children?: string }): null;\nasync function save() {}\ndeclare const busy: boolean;\nconst x = <Button isPending={busy} onPress={() => void save()}>Save</Button>;` },
    // Client-side navigation shows itself (react-router's navigate returns void | Promise<void>).
    { filename: tsx, code: `interface NavigateFunction { (to: string): void | Promise<void>; (delta: number): void | Promise<void> }\ndeclare const navigate: NavigateFunction;\nconst x = <button onClick={() => navigate("/x")}>Go</button>;` },
  ],
  invalid: [
    { filename: tsx, code: `async function save() {}\nconst x = <button onClick={save}>Save</button>;`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `async function save() {}\nconst x = <button onClick={async () => { await save(); }}>Save</button>;`, errors: [{ messageId: "progress" }] },
    // Throwing the promise away doesn't make the wait go away.
    { filename: tsx, code: `async function save() {}\nconst x = <button onClick={() => void save()}>Save</button>;`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `async function save() {}\nconst x = <button onClick={() => { save(); }}>Save</button>;`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `const api = { save: async () => {} };\nconst x = <Pressable onPress={api.save} />;\nfunction Pressable(p: { onPress?: () => void }) { return null; }`, errors: [{ messageId: "progress" }] },
    // An optional async prop, an optional call, or a handler picked by a condition.
    { filename: tsx, code: `function A({ onSave }: { onSave?: () => Promise<void> }) { return <button onClick={onSave}>Save</button>; }`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `function A({ onSave }: { onSave?: () => Promise<void> }) { return <button onClick={() => void onSave?.()}>Save</button>; }`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `async function save() {}\ndeclare const ok: boolean;\nconst x = <button onClick={ok ? save : undefined}>Save</button>;`, errors: [{ messageId: "progress" }] },
    // A component that awaits its handler can't wait for a promise the handler threw away.
    { filename: tsx, code: `function AsyncButton(props: { onClick?: () => void | Promise<void>; children: string }) { return null; }\nasync function save() {}\nconst x = <AsyncButton onClick={() => void save()}>Save</AsyncButton>;`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `function AsyncButton(props: { onClick?: () => void | Promise<void>; children: string }) { return null; }\nasync function save() {}\ndeclare const ok: boolean;\nconst x = <AsyncButton onClick={ok ? () => void save() : undefined}>Save</AsyncButton>;`, errors: [{ messageId: "progress" }] },
    // The handler on the left of ?? or ||, and an optional member.
    { filename: tsx, code: `function A({ onSave }: { onSave?: () => Promise<void> }) { return <button onClick={onSave ?? (() => {})}>Save</button>; }`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `declare const api: { save: () => Promise<void> } | undefined;\nconst x = <button onClick={api?.save}>Save</button>;`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `declare const save: (() => void) | undefined;\ndeclare const other: () => Promise<void>;\nconst x = <button onClick={save ?? other}>Save</button>;`, errors: [{ messageId: "progress" }] },
    { filename: tsx, code: `type Missing = undefined;\ndeclare const save: Missing;\ndeclare const other: () => Promise<void>;\nconst x = <button onClick={save ?? other}>Save</button>;`, errors: [{ messageId: "progress" }] },
  ],
});

untyped.run("click-shows-progress without types", rules["click-shows-progress"], {
  valid: [{ code: `const x = <button onClick={save}>Save</button>;` }, { code: `const x = <button onClick={() => onClose?.()}>Close</button>;` }],
  invalid: [
    { code: `const x = <button onClick={async () => { await save(); }}>Save</button>;`, errors: [{ messageId: "progress" }] },
    { code: `const x = <button onClick={() => void save()}>Save</button>;`, errors: [{ messageId: "progress" }] },
  ],
});

untyped.run("no-render-wait-timer", rules["no-render-wait-timer"], {
  valid: [
    { code: `setTimeout(() => setCopied(false), 1500);` },
    { code: `window.setTimeout(close, 300);` },
    { code: `setTimeout(tick, delayMs);` },
    // Can't tell the delay of spread arguments.
    { code: `setTimeout(...args);` },
  ],
  invalid: [
    { code: `setTimeout(() => input.focus(), 50);`, errors: [{ messageId: "timer", data: { ms: "50" } }] },
    { code: `window.setTimeout(() => scroll(), 0);`, errors: [{ messageId: "timer" }] },
    { code: `setTimeout(() => setPhase("done"));`, errors: [{ messageId: "timer", data: { ms: "0" } }] },
    { code: `setTimeout(measure, 100);`, errors: [{ messageId: "timer" }] },
  ],
});

const box = `declare const box: { current: HTMLDivElement | null };\n`;
typed.run("effect-returns-cleanup-only", rules["effect-returns-cleanup-only"], {
  valid: [
    // A concise arrow that returns a cleanup arrow.
    { filename: tsx, code: `${box}useEffect(() => () => box.current?.blur(), []);` },
    // A block body returns nothing.
    { filename: tsx, code: `${box}useEffect(() => { box.current?.scrollTo({ top: 0 }); }, []);` },
    // A call typed as returning a cleanup, or nothing.
    { filename: tsx, code: `declare const store: { subscribe(cb: () => void): () => void };\nuseEffect(() => store.subscribe(() => {}), []);` },
    { filename: tsx, code: `declare function maybe(): (() => void) | undefined;\nuseLayoutEffect(() => maybe(), []);` },
    { filename: tsx, code: `declare const stop: () => void;\nuseEffect(() => stop, [stop]);` },
    // Returns in a block body: a cleanup, nothing, or inside a nested function.
    { filename: tsx, code: `declare const store: { subscribe(cb: () => void): () => void };\nuseEffect(() => { const off = store.subscribe(() => {}); return off; }, []);` },
    { filename: tsx, code: `${box}useEffect(() => { if (!box.current) return; return () => box.current?.blur(); }, []);` },
    { filename: tsx, code: `useEffect(() => { const pick = (xs: number[]) => xs.find((x) => x > 1); return () => pick([]); }, []);` },
    // Not an effect.
    { filename: tsx, code: `${box}useMemo(() => box.current?.scrollTo({ top: 0 }), []);` },
    // React's own EffectCallback returns void | Destructor.
    { filename: tsx, code: `declare const effect: () => void | (() => void);\nuseEffect(() => effect(), [effect]);` },
    { filename: tsx, code: `declare const effect: () => void | (() => void);\nuseEffect(() => { return effect(); }, [effect]);` },
    // A type parameter whose constraint is a cleanup or nothing.
    { filename: tsx, code: `function useSetup<T extends (() => void) | undefined>(setup: () => T) { useEffect(() => setup(), [setup]); }` },
    { filename: tsx, code: `function useAny<T>(setup: () => T) { useEffect(() => setup(), [setup]); }` },
    // ?? and || that only ever give a cleanup or nothing; a branch of unknown type beside a cleanup.
    { filename: tsx, code: `declare function maybe(): (() => void) | undefined;\nuseEffect(() => maybe() ?? undefined, []);` },
    { filename: tsx, code: `declare function maybe(): (() => void) | undefined;\ndeclare const stop: () => void;\nuseEffect(() => maybe() || stop, []);` },
    { filename: tsx, code: `declare function mystery(): any;\ndeclare const stop: () => void;\ndeclare const on: boolean;\nuseEffect(() => (on ? mystery() : stop), [on]);` },
    // The left only ever hands on to the cleanup: an enum member that's 0, an alias of undefined.
    { filename: tsx, code: `enum Mode { Off = 0, On = 1 }\ndeclare const stop: () => void;\nuseEffect(() => Mode.Off || stop, []);` },
    { filename: tsx, code: `type Nil = undefined;\ndeclare const nil: Nil;\ndeclare const stop: () => void;\nuseEffect(() => nil ?? stop, []);` },
  ],
  invalid: [
    // Earshot, 25 Nov 2026.
    {
      filename: tsx,
      code: `${box}useEffect(() => box.current?.scrollTo({ top: 0 }), [box]);`,
      output: `${box}useEffect(() => { box.current?.scrollTo({ top: 0 }); }, [box]);`,
      errors: [{ messageId: "concise" }],
    },
    {
      filename: tsx,
      code: `declare const setOpen: (open: boolean) => void;\nReact.useEffect(() => setOpen(false), []);`,
      output: `declare const setOpen: (open: boolean) => void;\nReact.useEffect(() => { setOpen(false); }, []);`,
      errors: [{ messageId: "concise" }],
    },
    {
      filename: tsx,
      code: `${box}useLayoutEffect(() => (box.current!.scrollTop = 0), []);`,
      output: `${box}useLayoutEffect(() => { (box.current!.scrollTop = 0); }, []);`,
      errors: [{ messageId: "concise" }],
    },
    { filename: tsx, code: `${box}useEffect(() => { return box.current?.scrollIntoView(); }, []);`, errors: [{ messageId: "returned" }] },
    { filename: tsx, code: `declare function load(): Promise<void>;\nuseEffect(() => { return load(); }, []);`, errors: [{ messageId: "returned" }] },
    { filename: tsx, code: `declare function load(): Promise<void>;\nuseEffect(async () => { await load(); }, []);`, errors: [{ messageId: "async" }] },
    // Sometimes a cleanup, sometimes false: reported, but braces would drop the cleanup, so no fix.
    {
      filename: tsx,
      code: `declare const store: { subscribe(cb: () => void): () => void };\ndeclare const on: boolean;\nuseEffect(() => on && store.subscribe(() => {}), [on]);`,
      output: null,
      errors: [{ messageId: "mixed" }],
    },
    {
      filename: tsx,
      code: `declare const store: { subscribe(cb: () => void): () => void };\ndeclare const on: boolean;\nuseEffect(() => { return on ? store.subscribe(() => {}) : null; }, [on]);`,
      errors: [{ messageId: "returnedMixed" }],
    },
    // One branch is a cleanup, the other a scroll call (a Promise in Chrome).
    // The same through ?? and ||, which TypeScript types as React's void | cleanup.
    { filename: tsx, code: `${box}declare function maybe(): (() => void) | undefined;\nuseEffect(() => maybe() ?? box.current?.scrollTo({ top: 0 }), []);`, output: null, errors: [{ messageId: "mixed" }] },
    { filename: tsx, code: `${box}declare function maybe(): (() => void) | undefined;\nuseEffect(() => maybe() || box.current!.scrollTo({ top: 0 }), []);`, output: null, errors: [{ messageId: "mixed" }] },
    { filename: tsx, code: `${box}declare function maybe(): (() => void) | undefined;\nuseEffect(() => { return maybe() ?? box.current?.scrollTo({ top: 0 }); }, []);`, errors: [{ messageId: "returnedMixed" }] },
    { filename: tsx, code: `enum Mode { Off = 0, On = 1 }\ndeclare const mode: Mode;\ndeclare const stop: () => void;\nuseEffect(() => mode || stop, []);`, output: null, errors: [{ messageId: "mixed" }] },
    // A void call on the left (scrollTo returns a Promise in Chrome), alone or nested.
    { filename: tsx, code: `${box}declare const stop: () => void;\nuseEffect(() => box.current!.scrollTo({ top: 0 }) ?? stop, []);`, output: null, errors: [{ messageId: "mixed" }] },
    { filename: tsx, code: `${box}declare function maybe(): (() => void) | undefined;\ndeclare const stop: () => void;\nuseEffect(() => maybe() ?? box.current!.scrollTo({ top: 0 }) ?? stop, []);`, output: null, errors: [{ messageId: "mixed" }] },
    // A branch of unknown type doesn't hide one that's never a cleanup.
    { filename: tsx, code: `${box}declare function mystery(): any;\ndeclare const on: boolean;\nuseEffect(() => (on ? mystery() : box.current?.scrollTo({ top: 0 })), [on]);`, output: null, errors: [{ messageId: "mixed" }] },
    {
      filename: tsx,
      code: `${box}declare const store: { subscribe(cb: () => void): () => void };\ndeclare const on: boolean;\nuseEffect(() => (on ? store.subscribe(() => {}) : box.current?.scrollTo({ top: 0 })), [on]);`,
      output: null,
      errors: [{ messageId: "mixed" }],
    },
    // The fix keeps a body that can't start a statement an expression.
    {
      filename: tsx,
      code: `useEffect(() => function () { console.log(1); }(), []);`,
      output: `useEffect(() => { (function () { console.log(1); }()); }, []);`,
      errors: [{ messageId: "concise" }],
    },
  ],
});

untyped.run("effect-returns-cleanup-only without types", rules["effect-returns-cleanup-only"], {
  valid: [
    { code: `useEffect(() => () => clearTimeout(timer.current), []);` },
    { code: `useEffect(() => { box.current?.scrollTo({ top: 0 }); }, [key]);` },
    // Without types a returned name may be a cleanup, and so may a block's return.
    { code: `useEffect(() => stop, [stop]);` },
    { code: `useEffect(() => { return store.subscribe(cb); }, []);` },
    // void always gives undefined.
    { code: `useEffect(() => void load(), []);` },
  ],
  invalid: [
    // No fix without types: it might return a cleanup.
    { code: `useEffect(() => box.current?.scrollTo({ top: 0 }), [key]);`, output: null, errors: [{ messageId: "concise" }] },
    { code: `React.useEffect(() => box.current?.scrollTo({ top: 0 }), [key]);`, output: null, errors: [{ messageId: "concise" }] },
    { code: `useInsertionEffect(() => sheet.insert(rule), [rule]);`, output: null, errors: [{ messageId: "concise" }] },
    { code: `useEffect(async () => { await load(); }, []);`, errors: [{ messageId: "async" }] },
  ],
});

untyped.run("no-sleep-in-tests", rules["no-sleep-in-tests"], {
  valid: [
    // Polling: a sleep in a loop that ends when the condition holds.
    { filename: testFile, code: `async function f() { while (!done() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); }` },
    { filename: testFile, code: `async function f() { for (let i = 0; i < 200 && !ok(); i++) await sleep(10); }` },
    // A helper that returns the promise; its callers are what's checked.
    { filename: testFile, code: `const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));` },
    { filename: testFile, code: `async function f() { await vi.waitFor(() => expect(x).toBe(1)); }` },
    // A helper named wait that's handed a condition waits for it.
    { filename: testFile, code: `async function f() { await wait(() => ready()); }` },
    { filename: testFile, code: `setTimeout(() => done(), 10);` },
  ],
  invalid: [
    { filename: testFile, code: `async function f() { await new Promise((r) => setTimeout(r, 50)); }`, errors: [{ messageId: "sleep" }] },
    { filename: testFile, code: `async function f() { await new Promise((resolve) => { setTimeout(resolve, 600); }); }`, errors: [{ messageId: "sleep" }] },
    { filename: testFile, code: `async function f() { await sleep(500); expect(x).toBe(1); }`, errors: [{ messageId: "sleep" }] },
    { filename: testFile, code: `import { setTimeout } from "node:timers/promises";\nasync function f() { await setTimeout(100); }`, errors: [{ messageId: "sleep" }] },
    { filename: testFile, code: `async function f() { await page.waitForTimeout(1000); }`, errors: [{ messageId: "sleep" }] },
    // A sleep inside a callback inside a loop is still not a poll of the loop.
    { filename: testFile, code: `for (const x of xs) it(x, async () => { await sleep(50); });`, errors: [{ messageId: "sleep" }] },
  ],
});

untyped.run("prefer-kind-discriminant", rules["prefer-kind-discriminant"], {
  valid: [
    { code: `type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };` },
    { code: `type Props = { type: string; name: string };` },
    { code: `type T = { type: "a" };` },
    // Already has a kind, so renaming type to kind would collide.
    { code: `type EventBody = { type: "tool.call"; kind: ToolKind } | { type: "error"; message: string };` },
  ],
  invalid: [
    {
      code: `type Shape = { type: "circle"; r: number } | { type: "square"; side: number };`,
      errors: [{ messageId: "kind" }, { messageId: "kind" }],
    },
    { code: `type E = { type: "a" | "b"; x: 1 } | { kind: "c" };`, errors: [{ messageId: "kind" }] },
  ],
});

const loopA = path.join(fixture, "loop-a.ts");
const loopB = path.join(fixture, "loop-b.ts");
const oneWay = path.join(fixture, "one-way.ts");
typed.run("no-import-cycle", rules["no-import-cycle"], {
  valid: [
    // Type-only imports and dynamic imports aren't a loop at runtime, so
    // one-way.ts, which reaches loop-a and loop-b only those ways, is in none.
    { filename: oneWay, code: `import type { a } from "./loop-a";\nimport { type b } from "./loop-b";\nexport type T = typeof a | typeof b;\nexport const lazy = () => import("./loop-a");\n` },
    // A package import is never part of a loop.
    { filename: tsx, code: `import { useState } from "react";\nexport const x = useState;` },
    // Imports that bring in only types are dropped by the build, so these
    // two files aren't a loop at runtime.
    { filename: path.join(fixture, "elide-a.ts"), code: `import { Shape } from "./elide-b";\nexport const area = (s: Shape) => s.r;\n` },
    { filename: path.join(fixture, "elide-b.ts"), code: `import { area } from "./elide-a";\nexport interface Shape { r: number }\nexport const total = (xs: Shape[]) => xs.map(area);\n` },
  ],
  invalid: [
    {
      filename: loopA,
      code: `import { b } from "./loop-b";\nexport const a = () => b;\n`,
      errors: [{ messageId: "cycle", data: { path: "loop-a.ts → loop-b.ts → loop-a.ts" } }],
    },
    {
      filename: loopB,
      code: `import { a } from "./loop-a";\nexport const b = 1;\nexport const c = () => a;\n`,
      errors: [{ messageId: "cycle", data: { path: "loop-b.ts → loop-a.ts → loop-b.ts" } }],
    },
    // With verbatimModuleSyntax, `import { type B }` stays as `import {} from "./b"`, which loads b.
    {
      filename: path.join(fixture, "verbatim", "a.ts"),
      code: `import { type B } from "./b";\nexport const A = 1;\nexport function useB(b: B) { return b; }\n`,
      errors: [{ messageId: "cycle", data: { path: "a.ts → b.ts → a.ts" } }],
    },
  ],
});

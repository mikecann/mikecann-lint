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

untyped.run("no-eyebrow", rules["no-eyebrow"], {
  valid: [
    // A heading on its own, and a label that isn't above one.
    { code: `const x = <header><h1>Our family list</h1><p>Things to do</p></header>;` },
    // An all-caps badge or status not above a heading.
    { code: `const x = <div><span className="uppercase text-xs">New</span><p>Body text</p></div>;` },
    { code: `const x = <div><h2>Plans</h2><span className="uppercase">Beta</span></div>;` },
    // Table headers and buttons in capitals.
    { code: `const x = <tr><th className="uppercase">Name</th><th className="uppercase">Date</th></tr>;` },
    { code: `const x = <div><button className="uppercase">Save</button><h2>Next</h2></div>;` },
    // Computed text: can't tell it's a short label.
    { code: `const x = <div><p className="uppercase">{label}</p><h1>Title</h1></div>;` },
    // Tailwind's overline is a text decoration.
    { code: `const x = <div><p className="overline">Note</p><h1>Title</h1></div>;` },
    // A long all-caps line isn't a label.
    { code: `const x = <div><p className="uppercase">This is a whole sentence of body text in capitals for some reason</p><h1>T</h1></div>;` },
    // Expected false positive avoided: an uppercase heading component itself.
    { code: `const x = <div><CardTitle className="uppercase">Plans</CardTitle><h2>Next</h2></div>;` },
  ],
  invalid: [
    // Cannvas, Dec 2026.
    { code: `const x = <header><p className="eyebrow">Our family list</p><h1>Todos</h1></header>;`, errors: [{ messageId: "named", data: { name: "eyebrow" } }] },
    // Poddle's website, on a link.
    { code: `const x = <div><Link to="/" className="eyebrow">{title}</Link><h1>{name}</h1></div>;`, errors: [{ messageId: "named" }] },
    { code: `const x = <Text style={styles.heroKicker}>Hi</Text>;`, errors: [{ messageId: "named", data: { name: "heroKicker" } }] },
    { code: `const x = <SectionEyebrow>Pricing</SectionEyebrow>;`, errors: [{ messageId: "named" }] },
    { code: `const x = <Typography variant="overline">Step 2</Typography>;`, errors: [{ messageId: "named" }] },
    { code: `const x = <p className={cn("text-xs", "hero-eyebrow")}>Hi</p>;`, errors: [{ messageId: "named" }] },
    // A short all-caps label straight before a heading.
    { code: `const x = <div>\n  <p className="text-xs uppercase tracking-wide">Step 2 of 3</p>\n  <h2>Pick a plan</h2>\n</div>;`, errors: [{ messageId: "uppercase" }] },
    { code: `const x = <>\n  <span className="md:uppercase">Pricing</span>\n  {/* the heading */}\n  <DialogTitle>Plans</DialogTitle>\n</>;`, errors: [{ messageId: "uppercase" }] },
    { code: `const x = <View><Text style={{ textTransform: "uppercase" }}>Today</Text><Heading>Walks</Heading></View>;`, errors: [{ messageId: "uppercase" }] },
    { code: `const x = <View><Text style={[styles.label, { color: "red" }]}>Today</Text><Title>Walks</Title></View>;\nconst styles = StyleSheet.create({ label: { fontSize: 11, textTransform: "uppercase" } });`, errors: [{ messageId: "uppercase" }] },
    // Expected false positive: a real badge above a heading. Say so in a disable comment.
    { code: `const x = <article><span className="badge uppercase">New</span><h3>Dark mode</h3></article>;`, errors: [{ messageId: "uppercase" }] },
  ],
});

untyped.run("no-em-dash-in-ui", rules["no-em-dash-in-ui"], {
  valid: [
    { code: `const x = <p>Saved: 2 files</p>;` },
    // A lone dash as the placeholder for an empty value.
    { code: `const x = <td>—</td>;` },
    { code: `const x = <td>\n  —\n</td>;` },
    { code: `const x = <td>{value ?? "—"}</td>;` },
    { code: `const x = <td>{value ? format(value) : " — "}</td>;` },
    { code: `const x = <Field label="Email" placeholder="—" />;` },
    // Not shown as text.
    { code: `const x = <div className="a—b" key="x—y" />;` },
    // Strings handed to a function aren't checked (they may be keys or logs).
    { code: `const x = <p>{t("intro—title")}</p>;` },
    // En dashes in ranges are fine.
    { code: `const x = <p>9–5</p>;` },
  ],
  invalid: [
    { code: `const x = <p>Saved — 2 files</p>;`, errors: [{ messageId: "dash" }] },
    { code: `const x = <p>Saved&mdash;2 files</p>;`, errors: [{ messageId: "dash" }] },
    { code: `const x = <button title="Delete — can't be undone" />;`, errors: [{ messageId: "dash" }] },
    { code: `const x = <input aria-label={"Search — names or emails"} />;`, errors: [{ messageId: "dash" }] },
    { code: `const x = <p>{busy ? "Saving — hold on" : "Save"}</p>;`, errors: [{ messageId: "dash" }] },
    { code: "const x = <p>{`${name} — ${date}`}</p>;", errors: [{ messageId: "dash" }] },
    // Joining two values in JSX.
    { code: `const x = <p>{name} — {date}</p>;`, errors: [{ messageId: "dash" }] },
    // Expected false positive: a quote's attribution. Rewrite it anyway ("Mike, 2026").
    { code: `const x = <cite>— Mike</cite>;`, errors: [{ messageId: "dash" }] },
  ],
});

const convexFile = path.join(fixture, "convex", "rows.ts");
const db = `import type { GenericDatabaseReader } from "convex/server";\ntype DM = { items: { document: { _id: string; _creationTime: number; done: boolean; n: number }; fieldPaths: "done" | "n" | "_id" | "_creationTime"; indexes: { by_n: ["n", "_creationTime"] }; searchIndexes: {}; vectorIndexes: {} } };\ndeclare const ctx: { db: GenericDatabaseReader<DM> };\ndeclare const cap: number;\n`;
typed.run("no-filter-after-take", rules["no-filter-after-take"], {
  valid: [
    // Filtering in the index.
    { filename: convexFile, code: `${db}export async function f() { return await ctx.db.query("items").withIndex("by_n", (q) => q.gt("n", 3)).take(10); }` },
    // The cap check: take cap + 1, compare with cap.
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").take(cap + 1); const more = rows.length > cap; return { rows: rows.slice(0, cap), more }; }` },
    // Cannvas: room for what's being added, under the cap.
    { filename: convexFile, code: `${db}declare const adding: number[];\nexport async function f() { const rows = await ctx.db.query("items").take(cap + 1); if (rows.length + adding.length > cap) throw new Error("full"); }` },
    // A batch sweep: a full batch means there may be more.
    { filename: convexFile, code: `${db}export async function f() { const batch = await ctx.db.query("items").take(100); if (batch.length === 100) return "again"; return "done"; }` },
    // PGLOA: a few rows sharing an exact key are a lookup, not a capped scan.
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").withIndex("by_n", (q) => q.eq("n", 3)).take(10); return rows.find((r) => r.done); }` },
    // Poddle: skipping one known row, which the extra row covers.
    { filename: convexFile, code: `${db}declare const skip: string;\nexport async function f() { const rows = await ctx.db.query("items").take(cap + 1); return rows.filter((r) => r._id !== skip).slice(0, cap); }` },
    // A batch worked through: its length is how many were done.
    { filename: convexFile, code: `${db}declare const del: (id: string) => Promise<void>;\nexport async function f() { const rows = await ctx.db.query("items").take(100); for (const r of rows) await del(r._id); return rows.length; }` },
    // take(1) lengths are 0 or 1.
    { filename: convexFile, code: `${db}export async function f() { const left = (await ctx.db.query("items").take(1)).length + (await ctx.db.query("items").take(1)).length; return left; }` },
    // Threadbear: checked against the cap first, so the filter sees every row.
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").take(cap + 1); if (rows.length > cap) return { more: true }; return { rows: rows.filter((r) => r.done) }; }` },
    { filename: convexFile, code: `${db}export async function f() { const count = (await ctx.db.query("items").take(cap + 1)).length; return count > cap; }` },
    // Emptiness checks.
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").take(1); if (rows.length === 0) return null; return !rows.length; }` },
    // Mapping the rows is fine.
    { filename: convexFile, code: `${db}export async function f() { return (await ctx.db.query("items").take(10)).map((r) => r.n); }` },
    // Not a Convex query's take.
    { filename: convexFile, code: `declare const stream: { take(n: number): Promise<number[]> };\nexport async function f() { return (await stream.take(5)).filter((x) => x > 1); }` },
    // Reassigned: can't tell which rows a use sees.
    { filename: convexFile, code: `${db}declare const all: boolean;\nexport async function f() { let rows = await ctx.db.query("items").take(10); if (all) rows = []; return rows.filter((r) => r.done); }` },
  ],
  invalid: [
    // Earshot, Dec 2026.
    { filename: convexFile, code: `${db}export async function f() { return (await ctx.db.query("items").take(500)).filter((c) => !c.done); }`, errors: [{ messageId: "search", data: { method: "filter", cap: "500" } }] },
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").withIndex("by_n").order("desc").take(10); return rows.find((r) => r.done); }`, errors: [{ messageId: "search" }] },
    // Counting (Walkies' deletion counts), and a length used as the next number (Earshot's truth.ts).
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").take(1000); return { count: rows.length }; }`, errors: [{ messageId: "count", data: { cap: "1000" } }] },
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").take(100); return rows.length + 1; }`, errors: [{ messageId: "count" }] },
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").take(cap); return rows.reduce((s, r) => s + r.n, 0) + Number(rows.some((r) => r.done)); }`, errors: [{ messageId: "search" }, { messageId: "search" }] },
    // A range on the index is still a capped scan.
    { filename: convexFile, code: `${db}export async function f() { const rows = await ctx.db.query("items").withIndex("by_n", (q) => q.gt("n", 3)).take(10); return rows.find((r) => r.done); }`, errors: [{ messageId: "search" }] },
    // Expected false positive: a filter on a capped read that's meant to be capped. Take cap + 1 and say what happens past it.
    { filename: convexFile, code: `${db}export async function f() { const recent = await ctx.db.query("items").order("desc").take(20); return recent.filter((r) => r.done); }`, errors: [{ messageId: "search" }] },
  ],
});

untyped.run("no-filter-after-take without types", rules["no-filter-after-take"], {
  valid: [
    { code: `async function f(ctx) { return (await other.take(5)).filter(Boolean); }` },
    { code: `async function f(ctx) { const rows = await ctx.db.query("x").take(cap + 1); return rows.length > cap; }` },
  ],
  invalid: [
    { code: `async function f(ctx) { return (await ctx.db.query("x").withIndex("i").take(5)).filter(Boolean); }`, errors: [{ messageId: "search" }] },
    { code: `async function f(db) { const rows = await db.query("x").take(5); return rows.length; }`, errors: [{ messageId: "count" }] },
  ],
});

const schemaFile = path.join(fixture, "convex", "schema.ts");
const head = `import { defineSchema, defineTable } from "convex/server";\nimport { v } from "convex/values";\n`;
typed.run("status-on-state-machine", rules["status-on-state-machine"], {
  valid: [
    // A machine's own state field: a union of objects tagged with kind.
    { filename: schemaFile, code: `${head}export default defineSchema({ orders: defineTable({ state: v.union(v.object({ kind: v.literal("paid") }), v.object({ kind: v.literal("shipped"), at: v.number() })), stateTimers: v.any() }) });` },
    { filename: schemaFile, code: `${head}const powerState = v.union(v.object({ kind: v.literal("on") }), v.object({ kind: v.literal("off") }));\nexport default defineSchema({ lamps: defineTable({ powerState }) });` },
    // Booleans, numbers and single literals.
    { filename: schemaFile, code: `${head}export default defineSchema({ jobs: defineTable({ isActive: v.boolean(), phase: v.number(), status: v.literal("done") }) });` },
    // Other names.
    { filename: schemaFile, code: `${head}export default defineSchema({ jobs: defineTable({ kind: v.union(v.literal("a"), v.literal("b")), title: v.string() }) });` },
    // Part of an address.
    { filename: schemaFile, code: `${head}export default defineSchema({ members: defineTable({ suburb: v.string(), state: v.string(), postcode: v.string() }) });` },
    // In the ignore option.
    { filename: schemaFile, code: `${head}export default defineSchema({ projects: defineTable({ state: v.string() }) });`, options: [{ ignore: ["projects.state"] }] },
  ],
  invalid: [
    { filename: schemaFile, code: `${head}export default defineSchema({ orders: defineTable({ state: v.union(v.literal("draft"), v.literal("paid"), v.literal("printed")) }) });`, errors: [{ messageId: "lifecycle", data: { table: "orders", field: "state", what: "a union of strings" } }] },
    { filename: schemaFile, code: `${head}export const accountDeletionsTable = defineTable({ stage: v.string() }).index("by_stage", ["stage"]);`, errors: [{ messageId: "lifecycle", data: { table: "accountDeletions", field: "stage", what: "a string" } }] },
    { filename: schemaFile, code: `${head}const emailStatus = v.union(v.literal("queued"), v.literal("sent"), v.literal("failed"));\nexport default defineSchema({ newsletterEmails: defineTable({ deliveryStatus: v.optional(emailStatus) }) });`, errors: [{ messageId: "lifecycle", data: { table: "newsletterEmails", field: "deliveryStatus", what: "a union of strings" } }] },
    { filename: schemaFile, code: `${head}export default defineSchema({ tasks: defineTable(v.union(v.object({ kind: v.literal("a"), status: v.union(v.literal("open"), v.literal("closed"), v.null()) }), v.object({ kind: v.literal("b") }))) });`, errors: [{ messageId: "lifecycle" }] },
    // A validator from another file, through types.
    { filename: schemaFile, code: `${head}declare const imported: ReturnType<typeof v.union<[ReturnType<typeof v.literal<"a">>, ReturnType<typeof v.literal<"b">>]>>;\nexport default defineSchema({ jobs: defineTable({ phase: imported }) });`, errors: [{ messageId: "lifecycle", data: { table: "jobs", field: "phase", what: "a union of strings" } }] },
    // Expected false positive: free text that isn't a lifecycle. Put it in the ignore option.
    { filename: schemaFile, code: `${head}export default defineSchema({ projects: defineTable({ state: v.string() }) });`, errors: [{ messageId: "lifecycle" }] },
  ],
});

# mikecann-lint

A small, strict ESLint setup for my Convex + TypeScript + React apps.

The idea comes from Lauren Tan's talk [All Code Is Slop (Except Mine)](https://www.youtube.com/watch?v=O_zcc6Xl12g): when you correct an agent, turn the correction into a check with an error message that says how to fix the cause, rather than another line in AGENTS.md. So every rule here is in because it caught a real bug or a correction I kept making, and the table below says which.

## Setup

```sh
npx mikecann-lint init              # a new app
npx mikecann-lint init --baseline   # an existing app: today's problems are recorded as exempt
```

`init` installs `eslint` and `mikecann-lint`, writes `eslint.config.mjs`, and adds `"lint": "eslint . --max-warnings 0 --pass-on-unpruned-suppressions"`. With `--baseline` it also runs `eslint --suppress-all`, which records every current error in `eslint-suppressions.json`. Only new code has to pass, and you can burn the old ones down whenever. Run `npx eslint . --fix` first to clear the ones that fix themselves. Parse errors (files no tsconfig includes, see `untyped` below) can't be recorded, so `init` fails until they're fixed. If the app already has an eslint config, `init` prints what to add to it; add that, then run `npx eslint . --suppress-all --max-warnings 0` yourself.

The config, if you'd rather write it yourself:

```js
// eslint.config.mjs
import mikecannLint from "mikecann-lint";

export default [
  ...(await mikecannLint({ root: import.meta.dirname })),
  // the app's own blocks
];
```

Don't import `typescript-eslint`, `@convex-dev/eslint-plugin` or `eslint-plugin-react-hooks` in the config yourself: take them from this package (`import mikecannLint, { tseslint, convexPlugin, reactHooks } from "mikecann-lint"`), so everything uses the same TypeScript (see TypeScript 7 below). If something loads a second TypeScript anyway, the config stops with an error saying so, as mixing them makes rules fail in odd ways. Options:

- `root` (required): the app's folder.
- `react`, `convex`: on when the app depends on react / react-native or convex.
- `untyped`: more globs to lint without type information, for files no tsconfig includes ("was not found by the project service").
- `ignores`: more globs to skip.
- `notReact`: files that aren't React, such as server code with functions named `use...`, which the hook rules would take for hooks.
- `allowSecondTypeScript`: skip the check for a second TypeScript, for a config that loads the app's TypeScript for its own use (the lint tooling must still come from this package).

Fields that hold a step but aren't a lifecycle go in `status-on-state-machine`'s `ignore`, in a block of the app's own after the pack, with a comment saying why: `{ files: ["**/convex/**"], rules: { "mikecann-lint/status-on-state-machine": ["error", { ignore: ["projects.state"] }] } }`.

## The rules

| Rule | Why it's here |
|---|---|
| React Compiler rules from `eslint-plugin-react-hooks` 7 (`set-state-in-effect`, `refs`, `purity`, `immutability`, `exhaustive-deps` and the rest of `recommended-latest`), all errors, except `incompatible-library` and `unsupported-syntax`, which only say the compiler can't optimise something | Effects that set state caused real bugs, and Opus 5.5 still writes them: a render loop on the new tab dashboard (Oct 2026), an audio blip in Cannvas, a 30 ms timer loop in Let's Build It, inventory saving 55 tools to an old location, a production "too many re-renders" in cann-finances. Run on the files before those fixes, these rules flagged the bad line in 3 of 8. |
| `@convex-dev/eslint-plugin` recommended, warnings as errors, except `no-process-env` | The Convex team's rules. On Threadbear's schema they found 10 indexes that duplicate the start of another. |
| `@convex-dev/no-collect-in-query` | Unbounded `.collect()` in queries: corrected in May 2026 and fixed again in Let's Build It (#918, #990), Cannvas and Agent Archive. |
| State machine rules, when the app uses `@convex-dev/state-machines` | Nothing writes a machine's state around it. Picked up from the app's own copy of the library, with type information. |
| `mikecann-lint/effect-returns-cleanup-only` | An effect's return value is its cleanup. Earshot's website (25 Nov 2026) had `useEffect(() => box.current?.scrollTo({ top: 0 }), [key])`; current Chrome makes `scrollTo`, `scrollBy` and `scrollIntoView` return a Promise, so React got a promise as the cleanup and leaving the page blanked the app with "destroy is not a function". TypeScript's DOM types still say `void`, so typecheck passed. Flags a concise-body effect (`() => expr`) unless `expr` is a function, or typed as one (`() => store.subscribe(cb)`); with types also a block body's `return` of a non-function, and any `async` effect. Fix: wrap the body in braces, `() => { expr; }`; `--fix` does it where the type says it's not a cleanup. An effect that returns a cleanup only some of the time (`() => on && subscribe(cb)`) is reported without a fix, as braces would drop the cleanup. Measured: 2 in mikes-new-tab, 2 in Stash It, all `setX(...)` or a focus. |
| `mikecann-lint/no-sleep-in-tests` | Fixed sleeps in tests failed under load four times in Threadbear (Oct-Nov 2026). Sleeps inside a loop are polling, which is the fix, so they pass. |
| `mikecann-lint/no-render-wait-timer` | `setTimeout(..., 0-100)` in a component guesses when a render has landed: a robot that slid and jumped back, "wait 50 ms then focus". Longer timers are real waits and pass. |
| `mikecann-lint/click-shows-progress` | Every click shows something at once and can't be pressed twice. Flags an `onClick`/`onPress` that starts async work on a control with no `disabled` (or `aria-busy`, `loading`, React Aria's `isDisabled`/`isPending`) prop. A component whose prop type returns a promise is trusted to show its own progress, as long as the handler hands it the promise. react-router's `navigate` doesn't count as async work. If the change is optimistic, say so in a disable comment. |
| `mikecann-lint/prefer-kind-discriminant` | Unions are tagged with `kind`, as the state machines library tags its states. Asked for in at least five threads. Where something else fixes the name (the state machines library's events, a protocol's wire format), keep `type` and say so in a disable comment. A union whose tagged members already have a `kind` field is left alone. |
| `mikecann-lint/no-eyebrow` | No eyebrows or kickers: the small label above a heading that says what the heading says, a very common AI design smell. Corrected by hand in PGLOA's PageHeader (Jul 2026), about 20 places in Let's Build It (Aug 2026) and Threadbear (4 Nov 2026), and in Mike's global instructions. Flags an element whose class, style or component name says eyebrow or kicker (or a longer name with overline, or MUI's `variant="overline"`), and a short all-caps label (Tailwind `uppercase`, or `textTransform: "uppercase"` inline or in the file's `StyleSheet`) that comes straight before a heading (h1-h3, or a component named `...Title`/`...Heading`). Measured (Dec 2026): Cannvas 7 (`<p className="eyebrow">` above an `<h1>`), Poddle's website 6, PGLOA's mailing list syncer 4, all real; all-caps badges, table headers and buttons found nothing. Fix: drop the label, or put what it says in the heading. |
| `mikecann-lint/no-em-dash-in-ui` | No em dashes in UI copy (Threadbear's AGENTS.md, Mike's taste): they read as AI-written. Flags JSX text and the strings in JSX attributes and children (including both sides of `a ? "x" : "y"` and template literals) that use "—" to join words; a lone "—" as an empty-value placeholder passes. Measured: Earshot 2, Photobook 1, Port Geo 1, all real. No `--fix`: the right punctuation depends on the sentence. |
| `mikecann-lint/no-filter-after-take` | A Convex query's `.take(N)` stops at N, so `.filter`, `.find`, `.some`, `.every`, `.reduce` or a `.length` count on its rows silently misses everything past the cap. Let's Build It fixed it four times (#201, #225, #413, #431) and a review on 3 Oct 2026 found a `.take(100)` undercount that could over-grant credits; Walkies' account deletion counted teams with `.take(1000)).length`. It's the workaround `no-collect-in-query` pushes towards. Passes a `.take(cap + 1)` whose length is compared (the cap check), lengths that are compared or used as a position, the length of a batch the function deletes or schedules row by row, `.take(1)`, `.find((r) => r._id !== skip)`, and searching 25 rows or fewer that share an exact index key. Measured after narrowing: Earshot 51 (contacts filtered by `goneAt` after `.take(MAX_CONTACTS)`, review totals, summed durations), Threadbear 10, cann-finances 13, Sammy Cam 5, Let's Build It 4, Poddle 3, Cannvas, Walkies and Stash It 1 each. Fix: filter in the index (a `withIndex` range, or a new index) or paginate; if capping is intended, take cap + 1 and say what happens past it. |
| `mikecann-lint/status-on-state-machine` | Any row that moves through steps runs on `@convex-dev/state-machines` (Mike's standing order, 17 Nov 2026). On only when the app uses the library. In a `defineTable`, flags a field named `status`, `state`, `stage`, `phase` (or ending `Status`, `State`, `Stage`, `Phase`) held as `v.string()` or a union of string literals, followed through a `const` in the file or, with types, an imported validator. A machine's own state field (a union of objects tagged with `kind`) isn't either, so it passes; a `state` beside `postcode`/`suburb`-style fields is an address. Measured: PGLOA's member portal 4 (newsletter emails, link and removal requests, members), Threadbear 5 (commands, runner requests; `projects.state` is free text and `threadIndex.waitState` is derived, so they go in `ignore`), Poddle's and Walkies' `accountDeletions.stage`, Earshot's contact writes. Fix: put the lifecycle on a machine (`defineMachine`, a description on every state and transition; see Let's Build It's `convex/*/machine.ts`), or add `"table.field"` to the rule's `ignore` option with a comment saying why. |
| `@typescript-eslint/no-floating-promises`, `no-misused-promises` | A promise nobody awaits fails silently, or as an "unhandled rejection" in a log nobody reads. On Threadbear (Nov 2026) they found two thread filters testing a cleanup promise for truthiness, always true, and a push send in Convex left unawaited. Fix the cause: `await` it, end it with `.catch(...)`, or mark it `void` when its failure really doesn't matter. An async `onClick` becomes `() => void save()` (and `click-shows-progress` still wants it disabled while it works). Typed, so off in tests, tool configs and `untyped` files. |
| `@typescript-eslint/switch-exhaustiveness-check` | A switch with no default must name every case of the union it switches on, so adding a `kind` shows every place that has to handle it. A `default:` counts as handling the rest on purpose. Fix: add the missing cases (or a `default` that says why the rest need nothing). |
| `mikecann-lint/no-import-cycle` | Files that import each other in a circle can't be read or changed alone, and at runtime one sees the other half-loaded. [deslop-please](https://github.com/deterministic-machines/deslop-please) found eight such loops between Threadbear's Rust modules (Nov 2026); six were a shared helper put beside one of its users. Measured: none in Let's Build It or Cannvas, 45 imports in Threadbear's runner, where `runner.ts` and the files split out of it import constants both ways. Read from the TypeScript program, so it costs one walk of the imports per run. Imports the build drops don't count: `import type`, and imports whose names are all types (unless `verbatimModuleSyntax` keeps them as `import {} from`, which does load the file). Nor do dynamic `import()`, packages and generated files. Fix: move what both sides share into a file of its own, or pass one side a callback. Typed, so off in tests, tool configs and `untyped` files. |
| `@typescript-eslint/no-unused-vars` | Imports and locals left behind after code moves mislead the next reader: Threadbear's runner had dozens after its methods moved out of `runner.ts`. Delete it, or start its name with `_` when a signature needs it. |
| `eslint-comments/require-description`, `no-unlimited-disable`, `ban-ts-comment`, unused disables as errors | Every way out of a rule says why. Agents write justifications for skipping the right fix; at least they're visible this way. |

## Deliberately not in it

- **`@convex-dev/no-process-env`.** On in 0.1-0.5. In two weeks of blocking Threadbear landings it was wrong all three times it fired, and agents got round it by routing a new read through one already exempt rather than moving anything.

- **A ban on `useEffect` or `setTimeout`.** The bugs came from setting state in effects and from fixed sleeps in tests, and both have rules above. A ban would hit about 530 effects and 85 component timers across the apps, and mostly teach agents to wrap their way around it. Timers in Convex actions are abort and retry delays, which are fine.
- **typescript-eslint's `strictTypeChecked`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `as`, no `switch`, `max-lines`.** Measured on Cannvas they add about 650 lint problems and 135 type errors, mostly from rules no bug traces back to. Apps can still turn them on for themselves.

## Adding a rule

When an agent gets something wrong that a rule could catch:

1. If it's about this app only, add it to the app's own `eslint-rules/`. If it would apply to any of the apps, add it here.
2. Write the message for the agent: what's wrong and how to fix the cause.
3. Add valid and invalid cases to `test/rules.test.js`, including a false positive you expect.
4. Measure it on a couple of apps before turning it on. If most hits are fine code, it isn't ready.
5. Add a line to the table above saying what happened.

## Upgrading

`npm install -D mikecann-lint@latest`, then `npx eslint . --prune-suppressions` to drop exemptions for problems that no longer happen (a rule got narrower, or someone fixed an old problem). Lint doesn't fail on those leftovers (`--pass-on-unpruned-suppressions`, in the script `init` writes and in `changed`), so pruning can wait. Before 0.6 it did fail, with "suppressions left that do not occur anymore", three times in two weeks; add the flag to an older app's lint script.

When an upgrade adds a rule, record what it finds today without touching the other exemptions: `npx eslint . --suppress-rule <rule>` for each new rule (0.2.0 added `@typescript-eslint/no-floating-promises`, `no-misused-promises`, `switch-exhaustiveness-check` and `no-unused-vars`; 0.3.0 added `mikecann-lint/no-import-cycle`; 0.4.0 added `mikecann-lint/effect-returns-cleanup-only`, which `npx eslint . --fix` mostly clears instead; 0.7.0 added `no-eyebrow`, `no-em-dash-in-ui`, `no-filter-after-take` and `status-on-state-machine`). If the app's own config already sets one of them, its setting still wins, as it comes after the pack.

From 0.1.0 with npm: 0.1.0 linked its TypeScript 6's `tsc` over the app's, and upgrading deletes that link without putting the app's back. Run `npm rebuild typescript` and check `node_modules/.bin/tsc -v` is the app's again. Fresh installs (CI) aren't affected.

## In the agent's loop

A rule only helps if it runs while the agent works. Threadbear runs `mikecann-lint changed` at the end of every turn that edits code (a home patch in `~/.threadbear/patches/lint.ts`), and tells the agent about failures. It lints only the files the checkout changed, so it takes a few seconds. Untracked files count only if they changed since the last commit, so an old scratch file lying about doesn't fail every turn (it did, four times, in Port Geo).

## TypeScript 7

typescript-eslint supports TypeScript up to 6.0. This package carries its own TypeScript 6, bundled inside it so npm never links its `tsc` over the app's, and points typescript-eslint, the Convex plugin and the state machines rules at it, so apps on TypeScript 7 lint fine without an alias. The app's own `tsc` is untouched. It needs Node 22.15+ or 23.5+ (`module.registerHooks`).

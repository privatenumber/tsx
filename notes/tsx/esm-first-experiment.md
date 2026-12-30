# ESM-first experiment

**Running ESM-syntax files as ESM instead of converting them to CommonJS breaks 23 of tsx's 251 tests on Node 24.15.0.** Swapping esbuild for Oxc on that ESM-only path breaks 7 more, and cuts cold startup on a 1,000-module tree from roughly 0.7-1.0 s to roughly 0.23 s. Unmodified `master` (`a03a32d`) passes all 251 tests in the same environment. These are experiment results on one machine, not a decision. The [Node 22 floor](./node-support-policy.md) and per-file CommonJS conversion remain the current next-major plan.

## What was changed

The experiment branch [`experiment/esm-first-no-cjs-conversion`](https://github.com/privatenumber/tsx/tree/experiment/esm-first-no-cjs-conversion) (`a0d68a1396a664bf029235d43132501f1b3cc31b`) is not intended to merge:

- **ESM-first:** a `.js`, `.mjs`, `.jsx`, `.ts`, `.tsx`, or `.mts` file whose source still contains static `import`/`export` declarations after esbuild erases types is transformed to ESM. A dynamic `import()` alone does not qualify. Detection lowers JSX to plain `h()` calls and ignores tsconfig JSX settings. Both matter: the automatic JSX runtime would add an `import` the source lacks, and preserved JSX can make `es-module-lexer` fail to parse, which tsx's `isESM()` treats as ESM. The CommonJS loader passes it to Node's `require(esm)` with `module._compile(code, filename, 'module')` ([Node v24.15.0 `loader.js#L1782-L1813`](https://github.com/nodejs/node/blob/v24.15.0/lib/internal/modules/cjs/loader.js#L1782-L1813)). Both ESM load hooks return `format: 'module'` for those files when the preceding loader reports a `file:` `responseURL`, except that the synchronous hook hands `require` contexts to the CommonJS loader first while it is active. Detection reads the file from disk, not the source the preceding hook returned. A composed hook that supplies `commonjs-typescript` source without a `file:` `responseURL` still goes through CommonJS conversion, and one that supplies modified or virtual source with a `file:` URL is classified by the file on disk instead. The counts below can miss failures on both paths. Explicit `.cjs` and `.cts` files keep today's handling. Checking the esbuild ESM output instead would be wrong: esbuild can wrap CommonJS input such as `module.exports = 1` in `export default`, so a CommonJS file would look like ESM.
- **Oxc:** with `TSX_EXPERIMENT_OXC=1`, ESM transforms of JavaScript and TypeScript files go through `oxc-transform@0.157.0` with `target: 'esnext'` (no target-driven lowering; TypeScript, JSX, and `useDefineForClassFields: false` class fields are still rewritten), source maps, and tsconfig decorator, class-field, `verbatimModuleSyntax`, and JSX options. tsx's own dynamic-import interop transform still runs after Oxc. esbuild still produces JSON named exports and performs the type-erasing ESM-syntax check above. This path is not cached. Oxc's maps keep `sourcesContent`, which tsx [removes outside coverage and debugger mode](../../src/utils/transform/get-esbuild-options.ts#L21-L32), so the Oxc path emits larger maps than a finished adapter would. The adapter maps an explicit `useDefineForClassFields` but does not derive it from `compilerOptions.target`. With `target: "ES2021"` alone, a subclass field `x = 1` over an inherited `set x()` behaves differently on Node 24.15.0: esbuild assigns, so the setter runs and no own property is created, while Oxc defines an own property and the setter never runs.

## Test results

Run with `node ./dist/cli.mjs tests/index.ts` after `pnpm build` on Node 24.15.0, macOS arm64, 2026-11-06. Locally the suite runs only the current Node version. The baseline and the 23-failure ESM-first run used esbuild 0.28.0. Adding `oxc-transform` in experiment commit `0da0e91` also re-resolved esbuild to 0.28.2; the Oxc runs, the later ESM-first reruns, and the timing rows used 0.28.2, and those reruns reproduced the same 23 failures. The ESM-first failures group by cause:

| Cause | Tests | Assessment |
| --- | ---: | --- |
| `require`/`__dirname` used in a file with ESM syntax throws `ReferenceError: require is not defined in ES module scope`: hybrid `import` + `require()` in `.js`/`.ts`, `export` with bare `require()`, all four smoke tests, `tsImport` CommonJS inputs, CommonJS-classified ESM imports | 9 | Inherent. These files need migration. |
| Extensionless `import './foo'` fails with `ERR_MODULE_NOT_FOUND` when only the CommonJS API is registered (`tsx/cjs`, `--require`, `register()`, `tsx.require()`), because Node's ESM resolver now resolves those imports without tsx hooks | 7 | Design cost. The CommonJS API would also have to register ESM hooks. |
| `require()` returns the ESM namespace, or the value of an export named `module.exports` when one exists ([Node `loader.js#L1704-L1706`](https://github.com/nodejs/node/blob/v24.15.0/lib/internal/modules/cjs/loader.js#L1704-L1706)). The CommonJS namespace import shape and the `module.exports` interop result change | 2 | Inherent. Node's semantics, but different from today's tsx output. |
| `append-transform` (nyc) no longer sees a `.ts` file reached through an ESM `import`. Before, tsx converted the importing file to CommonJS, so the import became a `require()` through `Module._extensions` | 1 | Inherent for instrumentation that hooks `Module._extensions`, for files that are no longer converted. A direct `require()` still goes through the hook. |
| A top-level-await `require()` now fails with Node's `ERR_REQUIRE_ASYNC_MODULE` (`Error`) instead of tsx's `TransformError` | 1 | Inherent, minor. |
| A composed `registerHooks` loader sees `./value.ts` instead of an absolute URL; the `tsImport` namespace query leaks into a filename; a `.ts` entry run with only the CommonJS patch prints nothing, because Node's `loadESMFromCJS` re-imports a main entry from disk instead of using the transformed source ([`loader.js#L1590-L1599`](https://github.com/nodejs/node/blob/v24.15.0/lib/internal/modules/cjs/loader.js#L1590-L1599)) | 3 | Gaps in this minimal experiment, not evidence about ESM-first itself. |

With Oxc enabled, the same 23 fail plus 7 more:

- Six fail because Oxc ignores `jsxFragmentFactory: "null"` and emits `React.Fragment` (`ReferenceError: React is not defined`). The [Oxc note](../oxc-transform/release-status.md#local-transform-evidence) records the reproduction.
- One fails because Oxc's source map has an empty `names` array where esbuild records `named`. The [backend contract](./transform-backend.md) does not treat a names array as a runtime contract, so this is a test-level difference unless a stack-location or naming failure shows up.

The suite does not cover every known Oxc gap. The [mutable namespace export](../oxc-transform/release-status.md#local-transform-evidence) returns `1` instead of `2` under the Oxc path and no test fails.

## Startup timing

`pnpm benchmark esm-ts --cold --runs 10` (with `TSX_DISABLE_CACHE=1` and `TSX_EXPERIMENT_OXC=1` set per row as labeled; the populated-cache row omits `--cold`) measures the tsx CLI on a 1,000-module TypeScript tree in a `type: module` package. That tree is ESM already, so it measures the Oxc transform path, not the `require(esm)` handoff or the ESM-syntax check. Means and minimums, two rounds each, same machine, run one after another:

| Configuration | Round 1 | Round 2 |
| --- | --- | --- |
| esbuild, cache cleared each run | 902±53 ms (min 815) | 1152±640 ms (min 798) |
| esbuild, `TSX_DISABLE_CACHE=1` | 973±314 ms (min 777) | 761±93 ms (min 704) |
| Oxc, `TSX_DISABLE_CACHE=1` | 235±3 ms (min 229) | 227±14 ms (min 217) |
| esbuild, populated cache | 242±10 ms (min 226) | not repeated |

Oxc without any cache starts about as fast as esbuild with a populated cache. The esbuild rows vary widely between runs, so only the size of the gap is meaningful, not the exact ratio. The benchmark does not separate transform time from resolution and loader work.

## What the results imply

- **CommonJS conversion is the main source of breakage, not the compiler.** Twenty of the 23 ESM-first failures follow from dropping conversion; the other three are experiment gaps. Oxc adds only JSX-fragment and source-map-name test failures on top.
- **ESM-first and Oxc have compatible floors.** `require(esm)` is enabled by default from Node 20.19.0 and 22.12.0, Oxc 0.157.0 declares `^20.19.0 || >=22.12.0`, and `module.registerHooks()` arrived in 22.15.0 and 23.5.0 ([module hooks](../node/module-hooks.md)). An ESM-first major would raise the floor for its own reasons, which removes Oxc's [engine-range failure](./compiler-distribution-v3.md).
- **Remaining Oxc gaps under ESM-first:** explicit `.cts` files written with ESM syntax still need a CommonJS emitter; legacy decorators and decorator metadata need runtime helpers; standard decorators stay unlowered at `esnext` and fail on Node 24.15.0 with `Invalid or unexpected token` ([retained parity run](../../scripts/benchmark/compiler-audit/evidence/2026-11-03/parity.json)), where esbuild lowers them for the running Node version; class auto-accessors stay unlowered (`class A { accessor x = 1 }` throws `Unexpected identifier 'x'` on Node 24.15.0, while esbuild lowers it); mutable namespace exports are unsupported; `jsxFragmentFactory: "null"` is ignored; maps keep `sourcesContent` until the adapter strips it.
- **A behavior change that is not an Oxc gap:** an import used only by an `import T = N.T` alias is removed by Oxc but kept by esbuild, so the dependency's side effects run once under esbuild and not at all under Oxc. Oxc matches TypeScript's cascading elision, which the [backend contract](./transform-backend.md) requires, and the [retained parity run](../../scripts/benchmark/compiler-audit/evidence/2026-11-03/parity.json) marks esbuild as failing. Projects that depend on esbuild's retained side effect would still see a change.

Reevaluate if Node's or Oxc's behavior changes in any of these points, or if the product decides to adopt ESM-first loading.

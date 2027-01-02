# Node integration

How tsx integrates with Node. The underlying Node evidence is owned by [notes/node](../node/README.md).

## Feature gates

The current gates are defined in [`src/utils/node-features.ts`](../../src/utils/node-features.ts).

| tsx feature | Node reference |
| --- | --- |
| `moduleRegister` | [Async module hooks](../node/module-hooks.md#moduleregister) |
| `moduleRegisterHooksCjsReload` | [CJS reload support](../node/module-hooks.md#cjs-reload-support) |
| `esmLoadReadFile` | [CJS source from load hooks](../node/cjs-esm-interop.md#esm-importing-cjs) |
| `importAttributes` | [Import attributes](../node/feature-boundaries.md#import-attributes) |
| `importMetaPathProperties` | [`import.meta` path properties](../node/feature-boundaries.md#importmeta-path-properties) |
| `requireEsm` | [CJS requiring ESM](../node/cjs-esm-interop.md#cjs-requiring-esm) |
| `requireEsmNoWarning` | [CJS requiring ESM](../node/cjs-esm-interop.md#cjs-requiring-esm) |
| `cjsNamespaceModuleExports` | [CJS synthetic namespaces](../node/cjs-esm-interop.md#cjs-preparse-and-synthetic-namespaces) |
| `cjsNamespaceFromLoadHook` | [CJS source from load hooks](../node/cjs-esm-interop.md#esm-importing-cjs) |
| `requireEsmExtensionlessMjs` | [CJS requiring ESM](../node/cjs-esm-interop.md#cjs-requiring-esm) |
| `wasmModules` | [WASM modules](../node/feature-boundaries.md#wasm-modules) |
| `modulePackageMainResolution` | [Package `main` assertion fix](../node/feature-boundaries.md#package-main-assertion-fix) |
| `cliTestFlag` and `testRunnerGlob` | [Test runner](../node/feature-boundaries.md#test-runner) |
| `nativeTypeScript` | [Native type stripping](../node/type-stripping.md) |

## Watch child lifecycle

The [child runner](../../src/watch/child-process.ts) observes exit at spawn time and retains one result for all stop requests. Each child owns its stop state and one plain force-kill timer, cleared on exit or spawn failure. The [watch command](../../src/watch/index.ts) owns restart scheduling and diagnostic messages.

### Exit-code policy

- Ctrl+C after child exit returns 130.
- Shutdown of a running child preserves its numeric exit code; a null code maps to 0.
- Spawn failures retain the error with a null code and signal. Watch logs the error and waits for another edit to retry.

### Error handling and compatibility

An error from a child with a PID does not settle its exit promise. Keep explicit exit/error listeners: `events.once(child, 'exit')` rejects and removes its exit listener on any error, including a failed kill of a running child.

Keep the runner compatible with Node 18.0. The [watch suite](../../tests/specs/watch.ts) covers late stops, concurrent escalation, force-kill deadlines, shutdown status, and spawn-error recovery.

## Module hooks

tsx uses the async `module.register()` path below the CJS-reload-safe boundary and sync `module.registerHooks()` at or above it ([selection](../../src/esm/index.ts), [registration](../../src/esm/api/register.ts)). The sync path requires the CJS reload handshake, not only the existence of `registerHooks()`.

Node v22.22.3 is included in this gate through the reload-handshake backport ([gate](../../src/utils/node-features.ts)). Gate changes must run the CJS interop and watch suites at each newly supported boundary.

The async worker path adds measurable fixed startup cost. In the `hooks-passthrough` benchmark with 1000 modules on an M5 Pro, Node 24.10.0 async hooks took 200ms and Node 24.15.0 sync hooks took 145ms. The benchmark documentation is in [`scripts/benchmark/README.md`](../../scripts/benchmark/README.md#node-version-axis-async-vs-sync-hooks).

## CommonJS loader integration

tsx patches `Module._resolveFilename`, registers TypeScript extension handlers, and preserves cache identity across transformed data URLs and internal queries ([registration](../../src/cjs/api/register.ts)). The integration points are:

- [`module-resolve-filename/index.ts`](../../src/cjs/api/module-resolve-filename/index.ts) for path and alias resolution;
- [`interop-cjs-exports.ts`](../../src/cjs/api/module-resolve-filename/interop-cjs-exports.ts) and [`preserve-query.ts`](../../src/cjs/api/module-resolve-filename/preserve-query.ts) for CJS cache identity;
- [`module-extensions.ts`](../../src/cjs/api/module-extensions.ts) for extension handlers;
- [`cjs-loader-state.ts`](../../src/utils/cjs-loader-state.ts) for sync-hook CJS pass-through.

Namespaced CommonJS modules use a namespace-suffixed `module.path` to isolate Node's directory/request cache without rewriting child requests ([Node contract](../node/cjs-loader.md#cache-identity)). The resolver inherits the namespace from `parent.filename`; filesystem lookup uses the clean filename and `module.paths`. Built-ins retain native identity; JSON and native addons remain shared because their native extension handlers do not accept query strings ([registration](../../src/cjs/api/register.ts), [regression coverage](../../tests/specs/version-sensitive.ts)).

The [CommonJS Register API](../../docs/dev-api/register-cjs.md) defines unregister behavior; [API tests](../../tests/specs/api.ts) cover cached, uncached, and evicted dependencies.

The [compatibility decision](./cjs-hook-compatibility.md) explains why request rewriting was rejected and documents the observable `module.path` trade-off. [Compatibility tests](../../tests/specs/compat/cjs-namespace.ts) cover exact-match hooks, native aliases, loader restoration, parent identity, and filesystem paths.

Candidate hygiene avoids resolution candidates that cannot win before calling Node ([ESM resolver](../../src/esm/hook/resolve.ts)). This reduces the cost of Node's eager CJS hint decoration while retaining Node as the final authority for package exports, symlinks, and format detection. The resolver-policy owner is [module-resolution.md](./module-resolution.md).

### Cached `require()` scaling

The [cached-require benchmark](../../scripts/benchmark/README.md#cached-require-after-repeated-tsimport-calls) measures actual cost through 200 imports without CI timing thresholds.

## CJS/ESM interop

tsx transforms TypeScript before Node's CJS preparse stage so Node constructs the namespace from JavaScript source ([load hook](../../src/esm/hook/load.ts)). [`parentImportsCommonJsExports`](../../src/esm/hook/utils.ts) coordinates resolve and load hooks when a parent needs CJS named or namespace exports.

When Node evaluates namespaced CommonJS source itself instead of re-entering `Module._load`, it supplies a reduced `require` without `cache` or `extensions` ([Node contract](../node/cjs-esm-interop.md#load-hook-cjs-evaluation)). The [compatibility decision](./cjs-hook-compatibility.md#decision) explains how the load hook's banner restores require helpers, parent identity, and filesystem paths. `createRequire()` receives an OS-native path with the query because a file URL loses its query ([Node contract](../node/cjs-loader.md#createrequire-parent-identity)).

Both file-response CommonJS transform branches and the synchronous composed `commonjs-typescript` fallback add the banner; the asynchronous fallback does not. [`tsImport()`](../../src/esm/api/ts-import.ts) registers CommonJS and ESM loaders for the same namespace, so child resolution reaches the paired CommonJS loader. Standalone ESM `register({ namespace })` does not register that paired loader.

For native `require(esm)` interop, tsx distinguishes accessor descriptors emitted for ESM exports from ordinary CJS data descriptors before honoring a `module.exports` escape hatch ([extension handler](../../src/cjs/api/module-extensions.ts)). This preserves ordinary CJS objects that contain a literal `module.exports` key.

When esbuild rejects top-level `await` for CommonJS output, the extension handler recognizes the diagnostic only for module-system candidates that native `require(esm)` could load. It preserves esbuild's `TransformError` name, message, and source location, and adds Node's loader-facing `ERR_REQUIRE_ESM` or `ERR_REQUIRE_ASYNC_MODULE` code so callers can fall back to `import()` ([Node contract](../node/cjs-esm-interop.md#cjs-requiring-esm)). The shared transformer remains context-neutral, so this mapping does not change ESM loader diagnostics.

## Native TypeScript integration

When Node provides `module-typescript` or `commonjs-typescript`, tsx preserves Node's module classification ([load hook](../../src/esm/hook/load.ts)). When Node provides no format, tsx uses its compatibility resolver and legacy CommonJS default.

tsx remains responsible for transformation syntax Node does not support, extension and path behavior Node leaves to tools, and transformed CJS/ESM interop. Node's type-stripping limits are documented in [notes/node/type-stripping.md](../node/type-stripping.md).

## Typeless ESM-syntax JavaScript

Node enables ESM syntax detection by default for `.js` files in packages without `"type"` starting in Node 20.19.0, 22.7.0, and 24.0.0. tsx leaves typeless dependency `.js` files under `node_modules` to Node's detector (`isImplicitJavaScriptDependency` in [resolve.ts](../../src/esm/hook/resolve.ts)), but classifies local typeless `.js` files as CommonJS so `import`/`export` syntax continues to work alongside `__dirname`, `__filename`, and `require()` without emitting `MODULE_TYPELESS_PACKAGE_JSON`.

- **Sync hooks (Node 22.22.3+, 24.11.1+, 25.1.0+, 26.0.0+, unless a TypeScript preload forces async):** `createLoadSync()` in [load.ts](../../src/esm/hook/load.ts) transforms local `.js` files containing ESM syntax into CommonJS with esbuild's export annotation.
- **Async hooks (Node 20.19.0–22.22.2, 24.0.0–24.11.0, 25.0.x, and preloaded-async fallback):**
  - When running standalone `tsx/esm` (`!hookData.hasGlobalCjsLoader`, passed from [register.ts](../../src/esm/api/register.ts)), `createLoad()` in [load.ts](../../src/esm/hook/load.ts) checks `getNearestPackageType()` (served from `packageJsonCache`) for local typeless `.js` files with `hasEsmSyntax` and returns `format: 'module'` directly. Native ESM semantics (`import.meta.resolve`, `export *` re-export chains, `require(esm)` single-evaluation cache sharing, `export { x as 'module.exports' }` alongside named exports, queried `.js` importing `.mjs`/`.ts`, and circular imports) match Node.
  - When the global CommonJS loader is active (`hasGlobalCjsLoader === true`, e.g. `tsx` / `--import tsx`), async `createLoad()` returns `loaded` unchanged (full-loader async support remains open in [#867](https://github.com/privatenumber/tsx/issues/867)).
  - Both `createLoad()` and `createLoadSync()` check `loaded.source === undefined || loaded.source === null` so a preceding load hook's source (including `''`) is preserved instead of re-reading from disk.
- **Rejected full-loader async alternatives:**
  - *Returning `format: 'module'` under the full loader:* Splitting typeless `.js` into native ESM while `tsx/cjs` still intercepts `.js` in `Module._extensions['.js']` caused `import()` and `require()` of the same file to evaluate twice (separate ESM and CJS caches), and heuristic CJS-global scanning false-positived on `{ module: 'esnext' }` and missed `{ ...require(...) }`.
  - *CJS delegation bridge (`Module._extensions['.js']` + `cjs-module-lexer` hints):* Re-exporting another typeless `.js` file (`export * from './leaf.js'`) caused Node's `cjsPreparseModuleExports` to parse `./leaf.js` from disk without calling async `createLoad()`, breaking subsequent direct named imports of `./leaf.js`; and `export { value as 'module.exports' }; export const note = 'a'` lost `note` (`undefined`) because CJS compilation overwrites `module.exports`.
  - *CJS-transforming typeless `.js` inside async `createLoad()`:* Returning esbuild-transformed `format: 'commonjs'` source on async hooks broke `import.meta.resolve`, queried `.js` importing `.mjs`/`.ts`, `require()` after `import` for `export { x as 'module.exports' }`, `module.parent`/`module.children`, and circular `.js` imports on Node 26 async fallback.
- **Rejected v4 alternative (next-major candidate):** Skipping `getFormatFromFileUrl` for all local `.js` files so Node runs typeless ESM-syntax `.js` as native ESM was tested on 2026-12-31 against Node 26.15.1 (`TESTONLY='Smoke'`). `Smoke › package type: undefined › from .js` and `from .ts` failed because `__filename` is undefined in native ESM scope and Node emits `MODULE_TYPELESS_PACKAGE_JSON` warnings. Re-evaluate for v5 if dropping CommonJS globals inside typeless ESM-syntax `.js` is acceptable.

## Re-verification map

### Test coverage for synchronous CommonJS evaluation

The [version-sensitive suite](../../tests/specs/version-sensitive.ts) covers both sides of Node's [synchronous CommonJS evaluation change](../node/cjs-esm-interop.md#load-hook-cjs-evaluation). The composition test checks the exact hook trace for each Node path and verifies that a composed hook's source edit reaches execution. The namespace test requires exactly one non-empty namespace value per URL, distinct namespaces, separate executions, and no plain import loaded. ESM uses `tsx-namespace` and CJS uses `namespace`; accepting either key preserves coverage across both paths while rejecting duplicate tags.

The [runtime matrix](../../tests/utils/node-versions.ts) pins Node 24.15.0 and 24.18.0, plus 26.1.0 and 26.2.0, to cover both sides of the change independently of the development runtime. Node 25.9.0 retains the older path: its [changelog](https://github.com/nodejs/node/blob/v25.9.0/doc/changelogs/CHANGELOG_V25.md) does not list the backport, and its [translator still uses `shouldBeReloadedByCJSLoader`](https://github.com/nodejs/node/blob/v25.9.0/lib/internal/modules/esm/translators.js#L332-L350).

Verified 2026-11-01 on Node 24.15.0, 24.18.0, 25.9.0, 26.1.0, 26.2.0 and 26.13.0 with `CI=1 TESTONLY='Version-sensitive' pnpm test`.

### Integration boundaries

When touching an integration boundary, confirm the matching Node mechanism and run a behavior-level test:

| Integration point | tsx site | Node mechanism |
| --- | --- | --- |
| CJS preparse call stack | [`is-from-cjs-lexer.ts`](../../src/cjs/api/module-resolve-filename/is-from-cjs-lexer.ts) | [CJS preparse](../node/cjs-esm-interop.md#cjs-preparse-and-synthetic-namespaces) |
| CJS lexer grammar | [`src/esm/hook/load.ts`](../../src/esm/hook/load.ts) | [CJS preparse](../node/cjs-esm-interop.md#cjs-preparse-and-synthetic-namespaces) |
| CJS cache identity | [`interop-cjs-exports.ts`](../../src/cjs/api/module-resolve-filename/interop-cjs-exports.ts), [`preserve-query.ts`](../../src/cjs/api/module-resolve-filename/preserve-query.ts) | [CJS cache](../node/cjs-loader.md#cache-identity) |
| Extension dispatch | [`module-extensions.ts`](../../src/cjs/api/module-extensions.ts) | [Extension handlers](../node/cjs-loader.md#extension-handlers) |
| Sync resolve/load hooks | [`src/esm/api/register.ts`](../../src/esm/api/register.ts), [`src/esm/hook/`](../../src/esm/hook/) | [Module hooks](../node/module-hooks.md) |
| CJS reload handshake | [`src/esm/hook/load.ts`](../../src/esm/hook/load.ts) | [CJS reload support](../node/module-hooks.md#cjs-reload-support) |
| Reduced bridge `require` | [`src/esm/hook/load.ts`](../../src/esm/hook/load.ts) | [Load-hook CJS evaluation](../node/cjs-esm-interop.md#load-hook-cjs-evaluation) |
| CJS bridge namespace encoding | [`preserve-query.ts`](../../src/cjs/api/module-resolve-filename/preserve-query.ts), [`resolve.ts`](../../src/esm/hook/resolve.ts) | [Load-hook CJS evaluation](../node/cjs-esm-interop.md#load-hook-cjs-evaluation) |

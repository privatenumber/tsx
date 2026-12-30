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

Candidate hygiene avoids resolution candidates that cannot win before calling Node ([ESM resolver](../../src/esm/hook/resolve.ts)). This reduces the cost of Node's eager CJS hint decoration while retaining Node as the final authority for package exports, symlinks, and format detection. The resolver-policy owner is [module-resolution.md](./module-resolution.md).

## CJS/ESM interop

tsx transforms TypeScript before Node's CJS preparse stage so Node constructs the namespace from JavaScript source ([load hook](../../src/esm/hook/load.ts)). [`parentImportsCommonJsExports`](../../src/esm/hook/utils.ts) coordinates resolve and load hooks when a parent needs CJS named or namespace exports.

When Node evaluates namespaced CommonJS source itself instead of re-entering `Module._load`, it supplies a reduced `require` without `cache` or `extensions` ([Node contract](../node/cjs-esm-interop.md#load-hook-cjs-evaluation)). For namespaced imports, the file-response CommonJS transform branches add a `createRequire()` banner in both the async and sync hooks ([async transform](../../src/esm/hook/load.ts#L376-L387), [sync transform](../../src/esm/hook/load.ts#L529-L546)). The synchronous composed `commonjs-typescript` fallback adds it too, while the asynchronous fallback does not ([sync fallback](../../src/esm/hook/load.ts#L578-L589), [async fallback](../../src/esm/hook/load.ts#L411-L424)). The banner's parent is an OS-native path with an encoded `?namespace=` suffix rather than a `file:` URL, because a `file:` URL's query is dropped from `parent.filename`, which tsx's patched CJS resolver reads ([Node contract](../node/cjs-loader.md#createrequire-parent-identity)). `tsImport()` registers the CommonJS loader and the ESM loader for the same namespace ([ts-import.ts](../../src/esm/api/ts-import.ts#L28-L62)), so the banner's `createRequire` resolves children through the namespaced CJS loader. Standalone `register({ namespace })` does not register that paired loader, so the child-resolution guarantee is scoped to `tsImport()`.

For native `require(esm)` interop, tsx distinguishes accessor descriptors emitted for ESM exports from ordinary CJS data descriptors before honoring a `module.exports` escape hatch ([extension handler](../../src/cjs/api/module-extensions.ts)). This preserves ordinary CJS objects that contain a literal `module.exports` key.

When esbuild rejects top-level `await` for CommonJS output, the extension handler recognizes the diagnostic only for module-system candidates that native `require(esm)` could load. It preserves esbuild's `TransformError` name, message, and source location, and adds Node's loader-facing `ERR_REQUIRE_ESM` or `ERR_REQUIRE_ASYNC_MODULE` code so callers can fall back to `import()` ([Node contract](../node/cjs-esm-interop.md#cjs-requiring-esm)). The shared transformer remains context-neutral, so this mapping does not change ESM loader diagnostics.

## Native TypeScript integration

When Node provides `module-typescript` or `commonjs-typescript`, tsx preserves Node's module classification ([load hook](../../src/esm/hook/load.ts)). When Node provides no format, tsx uses its compatibility resolver and legacy CommonJS default.

tsx remains responsible for transformation syntax Node does not support, extension and path behavior Node leaves to tools, and transformed CJS/ESM interop. Node's type-stripping limits are documented in [notes/node/type-stripping.md](../node/type-stripping.md).

## Typeless ESM-syntax JavaScript

Node enables ESM syntax detection by default for `.js` files in packages without `"type"` starting in Node 20.19.0, 22.7.0, and 24.0.0. tsx leaves typeless dependency `.js` files under `node_modules` to Node's detector (`isImplicitJavaScriptDependency` in [resolve.ts](../../src/esm/hook/resolve.ts)), but classifies local typeless `.js` files as CommonJS so `import`/`export` syntax continues to work alongside `__dirname`, `__filename`, and `require()` without emitting `MODULE_TYPELESS_PACKAGE_JSON`.

- **Sync hooks (Node 22.22.3+, 24.11.1+, 25.1.0+, 26.0.0+, unless a TypeScript preload forces async):** `createLoadSync()` in [load.ts](../../src/esm/hook/load.ts) transforms local `.js` files containing ESM syntax into CommonJS with esbuild's export annotation.
- **Async hooks (Node 20.19.0–22.22.2, 24.0.0–24.11.0, 25.0.x, and preloaded-async fallback):** `createLoad()` in [load.ts](../../src/esm/hook/load.ts) transforms typeless ESM-syntax `.js` files directly where `code` and `hasEsmSyntax` are already computed, using `getNearestPackageType()` (served from `packageJsonCache` populated during `resolve`) and keeping Node's bridge `require` so child `.ts` imports still flow through tsx's ESM hooks under `--import tsx/esm`. Doing this in `load` instead of `resolve` avoids a second file read/lex pass, avoids URL query rewriting (`?tsx-commonjs-export-preparse=1`) that would split module singleton identity between named and default/dynamic imports, and covers dynamic `import()`.
- **Rejected alternative for v4 (next-major candidate):** Skipping `getFormatFromFileUrl` for all local `.js` files so Node runs typeless ESM-syntax `.js` as native ESM was tested on 2026-12-31 against Node 26.15.1 (`TESTONLY='Smoke'`). `Smoke › package type: undefined › from .js` and `from .ts` failed because `__filename` is undefined in native ESM scope and Node emits `MODULE_TYPELESS_PACKAGE_JSON` warnings. Re-evaluate for v5 if dropping CommonJS globals inside typeless ESM-syntax `.js` is acceptable.

## Re-verification map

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

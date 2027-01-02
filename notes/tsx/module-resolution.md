# Module-resolution policy

tsx executes runtime code, so its resolver must preserve Node's runtime contract while supporting source TypeScript where tsx explicitly provides that feature. The upstream evidence is owned by [Node](../node/module-resolution.md), [TypeScript](../typescript/module-resolution.md), [esbuild](../esbuild/module-resolution.md), and [Bun](../bun/module-resolution.md).

## Resolution phases

1. **Exact resolution** loads the path written in the specifier, such as `./value.js`.
2. **Implicit extension search** appends an extension to a path, such as `./value` to `./value.js`.
3. **Extension substitution** replaces a known emitted extension, such as `./value.js` with `./value.ts`.

These phases have different runtime consequences. A dependency that explicitly requests `./metadata.min.json` has selected a runtime asset. tsx must not substitute a sibling JavaScript wrapper before trying that asset.

## Current policy boundary

| Parent and request | Both files exist | Only TypeScript fallback exists | Decision owner |
| --- | --- | --- | --- |
| Local TypeScript or `allowJs` JavaScript parent, `./value.js` | `value.ts` | `value.ts` | Existing source-development behavior ([contract](../../tests/specs/tsconfig.ts)) |
| ESM JavaScript parent in `node_modules`, `./value.js` | `value.js` | `value.ts` | Runtime dependency policy |
| Patched-CJS JavaScript parent in `node_modules`, `./value.js` | `value.js` | Strict Node failure | Patched-CJS compatibility boundary |
| JavaScript parent in `node_modules`, `./asset.json` | `asset.json` | Strict Node failure | Runtime asset policy |

Runtime dependency JavaScript resolves an existing requested file before any TypeScript fallback. ESM can retry a missing emitted JavaScript target as TypeScript source, preserving source-only packages without replacing a published runtime file; patched CJS does not perform that retry. This is runtime policy, not TypeScript type resolution.

The JSON decision is independent. `metadata.min.json` must win when it exists, and a missing explicit JSON request fails rather than reaching `metadata.min.json.js`. This is an asset-selection policy, not TypeScript extension substitution.

## Dependency package subpaths

tsx delegates dependency-root `exports` and local `imports` maps to Node. These maps are authoritative: tsx must not infer a nested directory entry or index when Node rejects an exported directory target or a `#` import target ([Node contract](../node/module-resolution.md#esm), [regression coverage](../../tests/specs/version-sensitive.ts)).

When Node ESM rejects a bare dependency subpath as a directory and the dependency root has no exports map, tsx intentionally supports a legacy compatibility sequence. Relative and absolute directory imports remain on tsx's ordinary directory-index path, even when their enclosing dependency has root exports.

1. Read the exact subdirectory's `package.json#main`.
2. Resolve the exact main target before tsx's extension fallback.
3. If the main target misses, try the existing `index.*` candidates.
4. If neither resolves, rethrow Node's original `ERR_UNSUPPORTED_DIR_IMPORT` unchanged.

This preserves package layouts such as `fp-ts/Option`, where `Option/package.json` points to `../lib/Option.js` and no `Option/index.*` exists. It follows Node CommonJS and TypeScript's main-before-index precedence while retaining tsx's deliberate ESM directory-index extension ([upstream evidence](../node/module-resolution.md#commonjs), [TypeScript evidence](../typescript/module-resolution.md#package-subpaths)). A nested `package.json#exports` is ignored because Node and TypeScript only use the dependency root's exports map.

## CommonJS import-condition fallback

When a CommonJS-classified file imports a package whose `package.json#exports` only defines `import` (no `require` or `default` condition), Node's `Module._resolveFilename()` throws `ERR_PACKAGE_PATH_NOT_EXPORTED`. tsx recovers on that error by resolving the package's `exports` map with the active `import` condition set ([fallback](../../src/cjs/api/module-resolve-filename/resolve-import-exports.ts), [wiring](../../src/cjs/api/module-resolve-filename/index.ts#L119-L125)).

Key invariants:

- **Layering outside retry middleware:** `createImportExportsResolver` wraps *outside* `createImplicitResolver` and `createTsExtensionResolver`, and passes the selected file directly to the native resolver. Once `exports` selects a target, a missing file fails with `MODULE_NOT_FOUND` rather than retrying `${request}/index` or `${request}.ts` (which are distinct export subpaths), and an existing `.js` target is never shadowed by a sibling `.ts` file.
- **Active Node conditions:** The condition set is derived from `get-option-value` (`conditionsFlag`, `addonsFlag` for `node-addons`) and `process.features.require_module` (for `module-sync`), never a hardcoded list, so `--conditions=...`, `--no-addons`, and Node's `require(esm)` support match native resolution across Node 18–26.
- **Package scope and `options.paths`:** Self-reference runs on the caller's package scope before `options.paths` or `parent.paths` (matching Node's `trySelf`), and stops the upward `package.json` walk at `node_modules` so dependencies without their own `package.json` do not cross into the host application.
- **Exact targets and non-empty wildcards:** Targets must point to an existing file inside the package directory (`statSync(...).isFile()`), and `*` patterns require at least one matched character (`subpath.length >= patternKey.length`).
- **Why matching is implemented in tsx:** `Module._resolveFilename()` honors `options.conditions` on [Node 22.22.3](https://github.com/nodejs/node/blob/v22.22.3/lib/internal/modules/cjs/loader.js#L1346-L1350), but [Node 18](https://github.com/nodejs/node/blob/v18.20.8/lib/internal/modules/cjs/loader.js#L588-L592) and [Node 20](https://github.com/nodejs/node/blob/v20.20.2/lib/internal/modules/cjs/loader.js#L636-L640) use the built-in CommonJS conditions. `import.meta.resolve()` has been synchronous since [Node 18.19](https://github.com/nodejs/node/blob/v18.20.8/doc/api/esm.md#L354-L356), but doesn't accept CommonJS `options.paths`. Neither API covers both requirements across the supported Node versions. Revisit this once Node 18 and 20 support are dropped.

## Emitted-extension substitution

The shared mapping is `.js -> [.ts, .tsx, .js, .jsx]`, `.jsx -> [.tsx, .ts, .jsx, .js]`, `.mjs -> [.mts]`, and `.cjs -> [.cts]` ([mapping](../../src/utils/extension-resolution.ts#L4-L23)). ESM TypeScript parents and local `allowJs` JavaScript parents probe source candidates before the exact emitted path; other ESM JavaScript parents try the exact path first and retry TypeScript only after a missing-path error ([classification](../../src/esm/hook/resolve.ts#L175-L192), [retry](../../src/esm/hook/resolve.ts#L328-L401)). Patched-CJS TypeScript/local-`allowJs` parents and namespaced `tsx.require()` graphs are TypeScript-first, while ordinary JavaScript parents do not retry a missing emitted path ([CJS classification](../../src/cjs/api/module-resolve-filename/index.ts#L88-L112), [CJS flow](../../src/cjs/api/module-resolve-filename/resolve-ts-extensions.ts#L76-L150)).

| Resolver path and parent | Exact + source | Exact only | Source only | Neither |
| --- | --- | --- | --- | --- |
| ESM, TypeScript parent or local `allowJs` JavaScript | Source | Exact | Source | Fail |
| ESM, other local/dependency JavaScript | Exact | Exact | Source | Fail |
| Patched CJS, TypeScript parent or local `allowJs` JavaScript | Source | Exact | Source | Fail |
| Patched CJS, other local/dependency JavaScript | Exact | Exact | Fail | Fail |

Dependency TypeScript parents remain TypeScript-first; consumer `allowJs` never promotes dependency JavaScript. The sync ESM hook defers CommonJS requests to the patched resolver only when the global CJS loader is active, so ESM-only registration can expose the ESM fallback row to `require()` ([hook boundary](../../src/esm/hook/resolve.ts#L924-L938)).

## Parent classification

Dependency classification must inspect `new URL(parentURL).pathname`, not a substring of the serialized URL ([ESM resolver](../../src/esm/hook/resolve.ts)). URL queries and fragments are not filesystem location. A local parent URL containing `?source=/node_modules/` must retain local tsconfig path behavior, while a real dependency pathname must not receive the consumer's aliases.

## Namespaced `tsx.require()` parent

Namespaced `require(id, fromFile)` and `resolve(id, fromFile)` (`tsx.require` and `register({ namespace })`) resolve with a synthetic parent module for `fromFile`: its `filename` is the caller's path and its `paths` come from `Module._nodeModulePaths()` of the caller's directory ([registration](../../src/cjs/api/register.ts)). Relative ids are made absolute against `fromFile` first, so the parent only decides:

- **Bare specifiers** search the caller's `node_modules` chain.
- **tsconfig paths** apply unless the caller itself is a dependency, because [parent classification](#parent-classification) reads `parent.filename`.

`require` and `resolve` share the parent, so they always pick the same file.

Using tsx's own module as the parent was rejected:

- The ESM build of `tsx/cjs/api` has no CommonJS `module` binding, so `resolve()` threw `ReferenceError` when the API was imported from ESM.
- In the CJS build, bare specifiers searched from tsx's `dist/` instead of the caller.
- When tsx was installed under `node_modules`, the parent counted as a dependency, so the caller's tsconfig paths were skipped.

The parent is cached per caller path ([performance policy](./performance.md#per-call-work)). Building a `Module` and its lookup paths on every call made builtin resolves about 4× slower and cached requires about 2× slower than resolving against a fixed parent. The cache keeps one module per distinct `fromFile` for the life of the process. Because Node keys its relative-resolve fast path by `parent.path` ([Node contract](../node/cjs-loader.md#cache-identity)), cached requests are now shared per caller directory; namespaced requests still differ by their `?namespace=` query.

The source must not read the free `require` or `module` bindings in code that ships in the ESM build. pkgroll 2.28.1 only injects its `createRequire(import.meta.url)` shim for a chunk with a bare `require` reference outside a member expression. `require.resolve.paths` alone gets no shim and throws in ESM. `module` is never shimmed. [`require.ts`](../../src/cjs/api/require.ts) creates its own require with `Module.createRequire(import.meta.url)`.

## Namespaced URLs

`tsImport()` isolates each registration with a namespace. File URLs carry that namespace in their query, while `data:` URLs carry it in a trailing fragment parameter so Node does not include the metadata in the data payload. Data URLs bypass file-oriented resolver logic because their payload can contain query and directory-like text. The trailing marker is removed only when it matches the active registration, leaving user fragments opaque. It lets absolute TypeScript imports from a `data:` module retain the registration namespace ([Node contract](../node/data-url-modules.md), [resolver](../../src/esm/hook/resolve.ts), [lookup](../../src/esm/hook/utils.ts)).

The CommonJS bridge appends `?namespace=<id>` to a resolved filename for cache isolation ([preserve-query](../../src/cjs/api/module-resolve-filename/preserve-query.ts)). When `require(esm)` hands that filename back to ESM resolution, `pathToFileURL()` encodes the `?` into the pathname (`dep.mjs%3Fnamespace=<id>`), which Node's default resolver reads as a literal filename ([Node contract](../node/cjs-esm-interop.md#load-hook-cjs-evaluation)). The resolver restores that encoded suffix to a real namespace query before resolution ([restoreCjsBridgeNamespace](../../src/esm/hook/resolve.ts#L841-L884)). It reverses only the `%25` layer `pathToFileURL()` added to the already-encoded query, then parses with `URLSearchParams`, and rewrites the pathname only when the recovered `namespace` matches the active registration. Foreign namespaces, percent-encoded `?` pathnames that do not decode to the active namespace, directory crossings, and marked virtual-query URLs are left untouched. A literal filename whose suffix decodes to the active namespace is indistinguishable from bridge metadata and is rewritten.

Namespace inheritance excludes builtins on either `format === 'builtin'` or a `node:` URL prefix ([resolver](../../src/esm/hook/resolve.ts#L999-L1004)). In a `require` context a bare builtin resolves through the CommonJS path with no format and a `node:` URL ([Node contract](../node/module-hooks.md#resolve-result-shape)), so the prefix check is what catches it. Excluding every non-`file:` URL instead would drop namespace inheritance for composed `data:` resolutions, which must still isolate per registration.

## Required test matrix

Before changing resolver code, cover each policy row through every execution boundary:

1. CommonJS `require()` through the patched `Module._resolveFilename` path.
2. ESM async hooks on Node versions without `module.registerHooks()`.
3. ESM sync hooks on Node versions with `module.registerHooks()`.
4. A TypeScript pre-import that forces the modern async hook path.
5. Local `allowJs` behavior, so a dependency fix cannot globally reorder `.js` and `.ts` candidates.
6. Parent URL classification with no query, a `/node_modules/` query, and a real `node_modules` pathname.
7. Dependency subpaths with conditional root exports, package imports, scoped nested mains, an exact main before extension fallbacks, a missing main that falls through to index, a main directory, and an all-miss native-error comparison.
8. A relative dependency directory beneath root exports, so the package-subpath boundary cannot block ordinary index fallback.
9. A namespaced `tsImport()` graph containing base64 and raw `data:` modules, an opaque user fragment, and an absolute TypeScript child across async and sync hooks.
10. An active-namespace resolver given a literal percent-encoded `?` pathname and a bridge-shaped suffix with a foreign namespace, across async and sync hooks, so the active-namespace match is exercised rather than a no-namespace early return.
11. A composed `load` hook that supplies `commonjs-typescript` source without a `responseURL`, so the fallback path is exercised directly rather than inferred from disk loading.
12. Synthetic file URLs built from OS-native absolute paths (`pathToFileURL('/...')`), so the resolver's `fileURLToPath()` accepts them on Windows as well as POSIX.
13. The CJS bridge end-to-end: a CommonJS-context `.ts` under `tsImport()` re-exporting from an `.mjs` child ([api.ts](../../tests/specs/api.ts)); and, at the resolver boundary, custom encoded namespaces and dependency query values round-tripping with a stubbed downstream resolver ([esm-hook-resolve.ts](../../tests/specs/esm-hook-resolve.ts)).
14. `require.cache` and `require.extensions` present on a namespaced CommonJS module whose child requires transformation, including the composed `commonjs-typescript` fallback ([api.ts](../../tests/specs/api.ts)).
15. The ESM build of `tsx/cjs/api` imported from an `.mjs` file: `tsx.require.resolve()` and a namespaced `register().resolve()` for a builtin, a relative TypeScript file (path and URL `fromFile`), and a bare package resolved from the caller's `node_modules`, with `require()` loading the same file ([api.ts](../../tests/specs/api.ts)).
16. Any CommonJS or ESM fallback that emulates a Node resolution mode must include differential tests comparing tsx directly against native Node with the equivalent flag (such as `node --conditions=import` for CJS import-only exports across `--conditions`, `--no-addons`, `options.paths`, self-reference, `node_modules` boundaries, and exact export misses in [commonjs-mode-contracts.ts](../../tests/specs/commonjs-mode-contracts.ts) and [version-sensitive.ts](../../tests/specs/version-sensitive.ts)).

## Non-goals

- Reimplement TypeScript's declaration-first or `@types` lookup.
- Reimplement TypeScript's output-to-input path remapping.
- Apply tsconfig path aliases inside actual dependencies.
- Change Node's ESM requirement for explicit relative file extensions.
- Treat JSON load transformation and JSON path selection as one problem.
- Treat a nested package manifest's `exports` as a package entry-point map.

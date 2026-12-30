# Namespaced CommonJS hook compatibility

## Decision

Keep child requests unchanged and put the namespace in `module.path`. Node's [directory/request cache](../node/cjs-loader.md#cache-identity) runs before `_resolveFilename`, so resolver-only propagation cannot isolate a cache hit. The extension handler, data-URL parent normalization, and [ESM CommonJS banner](../../src/esm/hook/cjs-require-banner.ts) use [`getNamespacedPath()`](../../src/utils/cjs-namespace-path.ts) for the directory cache identity while keeping `module.paths` rooted in the real directory. Namespaced filenames remain separate: they carry resolver metadata rather than the directory cache key.

The banner calls `module.require()` with the real module to preserve parent/child relationships. It copies require helpers from `createRequire()`: handwritten `_resolveFilename` calls bypass native resolve hooks on [Node 24.15.0](https://github.com/nodejs/node/blob/v24.15.0/lib/internal/modules/helpers.js#L162-L180). It also moves a plain cache alias to the namespaced filename; otherwise repeated `tsImport()` calls can reuse the first evaluated config.

The legacy data-URL bridge on Node 20.20.2 supplies `"data:text"` as `__dirname`. The banner restores the real directory; the parent identity and filesystem test covers this alongside package search paths.

Unregister disables the registration's resolution and transformation hooks without unloading modules. Cached dependencies can remain namespaced; uncached or evicted dependencies resolve through the remaining loaders. [API tests](../../tests/specs/api.ts) cover all three cases.

## Rejected approach: rewriting requests in `_load`

The request-rewriting implementation at `abf56cf` was compared with published tsx 4.23.15 on Node 22.18.0 and 24.15.0 on 2026-10-31, using Mockery 2.1.0 and real `.cts` configs:

| Boundary | Observed request-rewriting failure |
| --- | --- |
| Mockery enabled before tsx | Exact `dep` mock missed the suffixed request |
| Native alias hooks | Exact aliases failed in both scoped-require hook orders and several `tsImport()` orders |
| Mockery disabled between loads | Restoring the saved `_load` detached isolation for the second config |

A first path-based prototype rebuilt require helpers by hand. Its `require.resolve()` bypassed native aliases on Node 24.15.0; this is why the selected banner copies Node's helpers instead.

Mockery [matches raw requests](https://github.com/mfncooper/mockery/blob/822f0566fd6d72af8c943ae5ca2aa92e516aa2cf/mockery.js#L75-L84) and [restores its saved loader unconditionally](https://github.com/mfncooper/mockery/blob/822f0566fd6d72af8c943ae5ca2aa92e516aa2cf/mockery.js#L140-L166). Changing dispatcher ownership does not fix those input and restoration conflicts.

The executable reproductions now live in [CommonJS namespace compatibility tests](../../tests/specs/compat/cjs-namespace.ts), using an exact-request hook with the same lookup/restoration behavior. Run `pnpm build`, then `TESTONLY='CommonJS namespace compatibility' node ./dist/cli.mjs tests/index.ts`. Native alias cases skip runtimes without `registerHooks()` and compare resolve helpers against that runtime's native behavior.

## Observable trade-off

Node documents [`module.path` as the module directory](https://github.com/nodejs/node/blob/v24.15.0/doc/api/modules.md#L1207-L1216). Namespaced modules instead expose `<directory>?namespace=<encoded namespace>`. `__dirname`, `__filename`, and package search paths retain filesystem paths. Code that treats `module.path` as a filesystem path can be affected; this is a deliberate compatibility trade-off, not a universal loader-composition guarantee.

Revisit the decision if Node changes its cache key or provides a supported isolated CommonJS cache API. The original isolation matrix, hook compatibility tests, and [cached-require benchmark](../../scripts/benchmark/README.md#cached-require-after-repeated-tsimport-calls) cover the boundaries that a replacement must preserve.

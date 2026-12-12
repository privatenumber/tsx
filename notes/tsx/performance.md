# Performance policy

tsx runs in the request path of every module a program loads, so a small per-call cost multiplies across a dependency graph. This note defines which code is hot, what that code must not do per call, and how changes are checked. Startup measurements and their scenarios are documented with the [benchmark harness](../../scripts/benchmark/README.md).

## Hot paths

Code here runs once per request rather than once per registration:

| Path | Source |
| --- | --- |
| Patched CommonJS resolution | [`createResolveFilename`](../../src/cjs/api/module-resolve-filename/index.ts) and the resolvers it composes |
| CommonJS extension handlers | [`module-extensions.ts`](../../src/cjs/api/module-extensions.ts) |
| ESM resolve and load hooks | [`resolve.ts`](../../src/esm/hook/resolve.ts), [`load.ts`](../../src/esm/hook/load.ts) |
| Require helpers injected into transformed CommonJS | [`cjs-require-banner.ts`](../../src/esm/hook/cjs-require-banner.ts) |
| `tsx.require()`, `.resolve()`, and namespaced `register()` calls | [`register.ts`](../../src/cjs/api/register.ts) |
| `tsImport()` | [`ts-import.ts`](../../src/esm/api/ts-import.ts) |

## Per-call work

Work that depends only on the registration, the caller file, or the package must be computed once and reused, not rebuilt per request. On a hot path, avoid per-call:

- `Module` construction, `createRequire()`, or `Module._nodeModulePaths()` for a parent that repeats.
- tsconfig loading or `package.json` reads. [`packageJsonCache`](../../src/esm/hook/package-json.ts) is the existing precedent.
- Filesystem probes for candidates that cannot win. Candidate hygiene is described in the [integration notes](./node-integration.md).
- Regular expression or closure construction that does not depend on the request.

Each cache documents three things at its definition: its key, how large it can grow, and when it is cleared. A cache keyed by caller or package path that is never cleared is acceptable when the key space is the program's own files. It is not acceptable when keys can come from generated or user-controlled strings. The [namespaced `tsx.require()` parent](./module-resolution.md#namespaced-tsxrequire-parent) cache is an example.

### Transform cache maintenance

The [transform cache](../../src/utils/transform/cache.ts) probes the current time bucket and seven older buckets by key. Scanning the directory on every write would make parallel processes repeat work proportional to the entire cache ([exit delay report](https://github.com/privatenumber/tsx/issues/876)). Instead, writers compete to create one `<bucket>-expiry` file exclusively inside the cache. Checking a timestamp before writing it would let several processes start a sweep. If the winner exits early, cleanup can wait until the next bucket (about 28 hours). Reads still enforce the age limit.

Records use exclusive creation too. A creation mode of `0600` cannot protect a write through an existing hard link. If a writer leaves a partial record, readers try older entries or recompute the transform; they never overwrite the record or delete a file another process may still be writing.

Legacy cleanup is independent of expiry. Older installations can leave readable transforms between warm runs, so the first default disk-cache access schedules cleanup even on a hit or when the new directory fails its [privacy checks](../../src/utils/temporary-directory.ts). Cleanup skips Windows, unsafe parents, and symlinked or foreign-owned legacy directories. Records in those locations can remain. The [cache tests](../../tests/specs/transform-cache.ts) cover competing writers, rollover, links, and warm runs.

## Regression checks

CI does not assert timings. Run-to-run variation on shared runners exceeds the regressions that matter, so a timing threshold would be either flaky or too loose to catch them. The benchmark README records about 6% median variation for startup, and sub-microsecond per-call cases vary more.

Instead, tests count work. When a change makes a hot path reuse state, a test makes many warm calls and asserts that the rebuilt operation was not invoked again. The test patches a property Node looks up at call time, such as `Module._nodeModulePaths`. That check is deterministic and fails on the regressed implementation, while a timing check would not. Example: ["repeated calls reuse the caller parent"](../../tests/specs/api.ts), which fails with one rebuild per call when the parent cache is removed.

Benchmarks are for manual comparison. A pull request that changes a hot path runs the matching benchmark against its base build on the same machine and reports both results:

| Change | Benchmark |
| --- | --- |
| Startup, hook registration, transform, or resolution | `pnpm benchmark <scenario> --compare <base>` |
| CommonJS cache hits after `tsImport()` | [`cached-require.ts`](../../scripts/benchmark/README.md#cached-require-after-repeated-tsimport-calls) |
| `tsx.require()`, `.resolve()`, and namespaced `register()` calls | [`tsx-require.ts`](../../scripts/benchmark/README.md#tsxrequire-and-resolve-per-call-cost) |

Repeat a run when the difference between builds is near the spread of one build's samples.

## Watch restarts on macOS

Count listeners and close callbacks per path when checking `tsx watch` with a fixed import graph. A stable native stream count can hide a leak: [chokidar 3.6.0 shares FSEvents streams but adds a listener for each registration](https://github.com/paulmillr/chokidar/blob/3.6.0/lib/fsevents-handler.js#L107-L177). Each child reports its imports again, so [the parent](../../src/watch/dependencies.ts) deduplicates paths for the lifetime of each FSEvents watcher.

Check recovery with imports in two directories on the same watcher. Delete one file, recreate it, press Return, then edit it again. Repeat with both imports explicitly negated by `--include` to exercise the separate dependency watcher. [Chokidar closes removed files on fallback backends and can automatically watch the parent when only one directory is tracked](https://github.com/paulmillr/chokidar/blob/3.6.0/index.js#L841-L939). A single-directory test can therefore miss a lost watch if the parent suppresses repeated registrations on `fs.watch` or polling.

## Example: namespaced `tsx.require()` parent

Making the ESM build of `tsx/cjs/api` work introduced a synthetic parent module for each call. Results stayed correct, so every existing test passed. Compared with the base build, builtin `tsx.require.resolve()` became about 4× slower and cached `tsx.require()` about 2× slower. Caching the parent per caller restored base-build timings. The work-counting test above now covers it ([decision](./module-resolution.md#namespaced-tsxrequire-parent)).

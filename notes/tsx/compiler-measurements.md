# Local compiler measurements

Verified 2026-11-03. These experiments justify investigating tsrs adapter feasibility, but do not rank equivalent-functionality replacements for esbuild. All three TypeScript-family transpilers need module-semantics adaptation; tsc-rs also shows substantial memory growth. No production runtime behavior changes follow from this evaluation.

## Environment and reproducibility

The [plain evidence files](../../scripts/benchmark/compiler-audit/evidence/2026-11-03/) retain every original sample and observation, plus the dependency manifest and installation lockfile. See the [harness README](../../scripts/benchmark/compiler-audit/README.md) for provenance and checksums. They support auditing these tables without rerunning the compilers.

Node 24.15.0, macOS arm64, Apple M2 Max, 12 logical CPUs, 64 GiB RAM. Packages: TypeScript 7.1.0-beta, tsrs 0.20.1-ts7.1.0-beta, tsc-rs 0.8.0, tsc-ts 0.1.0, TypeScript 7.0.2, esbuild 0.28.0, Oxc transform 0.157.0. See the [commands, fixtures, adapters, and measurement definitions](../../scripts/benchmark/compiler-audit/README.md).

## Per-file transformation time

This is not a like-for-like feature comparison. esbuild pays for `keepNames: true`, matching tsx's configuration; equivalent function-name behavior has not been established for the other outputs. The source consists of 80 near-identical classes. Different syntax distributions, module graphs, and adapter work may change the ranking. Every local result is from macOS arm64; Windows/Linux performance and the async APIs were not measured.

Each cell is milliseconds. First means module import/client startup plus first transform, excluding Node launch. Steady means the median of per-process medians of warmed batch means, across seven processes. Input is 8,379 bytes, ES2022 output with source maps; these results must not be described as whole-project compilation or tsx startup benchmarks.

| Backend | ESM first | ESM steady | CJS first | CJS steady |
| --- | ---: | ---: | ---: | ---: |
| TypeScript | 42.92 | 1.684 | 40.26 | 2.058 |
| tsrs | 37.48 | 0.753 | 37.40 | 0.827 |
| tsc-rs | 37.10 | 2.420 | 39.07 | 2.942 |
| esbuild | 32.33 | 1.391 | 32.25 | 1.446 |
| Oxc | 3.70 | 0.131 | Unsupported | Unsupported |

The range of ESM steady values across processes was 1.672-1.739 ms for TypeScript, 0.737-0.799 for tsrs, 2.383-2.427 for tsc-rs, 1.335-1.416 for esbuild, and 0.130-0.135 for Oxc. This narrow within-machine range does not establish cross-workload generality. tsrs beats esbuild on this repeated source shape but has higher first-call cost. Oxc's speed does not compensate for missing CJS output or semantic differences.

## Resident memory during repeated transformation

MiB of summed process-tree RSS, sampled in a separate run. Each cell is `after 1,000 / after 5,000` unique transforms. This includes Node and native compiler descendants. It is not peak RSS or proportional set size, and it is not comparable directly to upstream compiler-only memory measurements.

| Backend | ESM MiB | CJS MiB |
| --- | ---: | ---: |
| TypeScript | 101.6 / 113.2 | 101.5 / 113.4 |
| tsrs | 85.4 / 95.4 | 85.8 / 96.8 |
| tsc-rs | 386.2 / 1566.0 | 387.0 / 1567.3 |
| esbuild | 233.7 / 315.7 | 231.8 / 318.9 |
| Oxc | 53.5 / 57.2 | Unsupported |

tsc-rs ESM checkpoints were 386.2, 678.9, 972.1, 1264.5, and 1566.0 MiB. This is evidence of sustained growth in this request path, not proof of its allocation owner or an unbounded leak. The adapter does not retain transform results. A production recommendation would require understanding reclamation and repeating the experiment over a longer lifecycle. Neither an editor benchmark nor an API `close()` method proves bounded memory while the process stays alive.

## Runtime configuration probes

The [16 fixtures](../../scripts/benchmark/compiler-audit/fixtures.mjs) cover enum/const enum, parameter properties, mutable namespaces, define/assign class fields, private fields, classic JSX with a custom factory, legacy/standard decorators, decorator metadata, type-only/unused/verbatim imports, qualified aliases, and optional chaining. Each runs at ES2015, ES2022, and ESNext in requested ESM and CJS modes: 480 observations total.

| Backend | ES2015 ESM / CJS | ES2022 ESM / CJS | ESNext ESM / CJS |
| --- | --- | --- | --- |
| TypeScript, tsrs, tsc-rs, each | 16/16 / 16/16 | 16/16 / 16/16 | 15/16 / 15/16 |
| esbuild | 14/16 / 14/16 | 14/16 / 14/16 | 13/16 / 13/16 |
| Oxc | 10/16 / 0/16 | 12/16 / 0/16 | 12/16 / 0/16 |

These counts describe deliberately chosen runtime expectations, not percentages of TypeScript compatibility. TypeScript-family and esbuild ESNext output preserves standard decorators that Node 24.15.0 cannot parse. esbuild does not emit decorator metadata, and its qualified alias fixture evaluates the dependency where TypeScript removes it. Oxc preserves ESM in CJS mode; its ESM differences include mutable namespace state, decorators, and external helpers. See the tool-owned notes for interpretation.

## Loader boundaries

The [loader probes](../../scripts/benchmark/compiler-audit/loader.mjs) produce 60 observations, including output captures and real Node source-map traces.

| Boundary | TypeScript / tsrs / tsc-rs | esbuild | Oxc |
| --- | --- | --- | --- |
| `.mts` requested as CJS | Emits ESM; fails CJS execution | Exports correctly | Emits ESM; fails CJS execution |
| `.cts` requested as ESM | Emits CJS; fails ESM execution | Exports correctly | Exports correctly |
| Dynamic import in CJS output | Rewrites to `require()` in a Promise | Preserves `import()` | No CJS output |
| `import.meta.url` in CJS output | Leaves invalid CJS syntax | Warns and substitutes an empty object | No CJS output |
| Original throw line in Node trace | Correct in ESM and CJS | Correct in ESM and CJS | Correct in ESM; CJS fails before execution |

The TypeScript-family results agree with each other, yet violate the loader's need to select output format independently of the filename. Rewriting dynamic import also changes the loading boundary. Passing the simple runtime matrix therefore does not establish suitability inside tsx. Source-map results validate one throw location, not composition, names, columns, or every transform.

## Project configuration probes

The [checker harness](../../scripts/benchmark/compiler-audit/checker.mjs) exercises 18 configurations through five CLIs, with single-threaded checking. TypeScript beta, tsrs, and tsc-rs matched diagnostic text, codes, exit statuses, and declaration output in all 18. That agreement is bounded to these fixtures, and tsc-rs's own upstream revision remains the proper oracle for a suspected discrepancy.

| Configuration | Observed result across all five compilers |
| --- | --- |
| `strictNullChecks` off / on | Accept / TS2322 |
| `noUncheckedIndexedAccess` off / on under strict mode | Accept / TS2322 |
| `exactOptionalPropertyTypes` off / on under strict mode | Accept / TS2375 |
| `skipLibCheck` off / on with conflicting declarations | TS2717 / accept |
| `allowJs` with `checkJs` off / on | Accept / TS2322 |
| `paths` plus bundler resolution | Resolves the synthetic alias |
| NodeNext extensionless import from `.mts` | TS2835 |
| `resolveJsonModule` | Accepts the typed JSON import |
| `isolatedDeclarations`, explicit exported type | Emits `export declare const value: number;` |
| `isolatedDeclarations`, inferred `Math.random()` return | TS9013, no declaration output |
| `noEmitOnError` | TS2322, no output |
| Removed AMD / ES5 options | Reject; ES5 diagnostic sets differ for tsc-ts |

tsc-ts matches TypeScript 7.0.2's diagnostic text and declaration output in 17/18 cases. For ES5 it additionally reports eight TS2318 missing-global errors. In all eight error cases under `noEmit`, TypeScript 7.0.2 exits 1 while TypeScript 7.1 beta, tsrs, tsc-rs, and tsc-ts all exit 2. The status difference is not specific to tsc-ts: TypeScript documents a [restoration of whole-program noEmit status semantics](../typescript/v7.1.md#locally-observed-transpilation-and-configuration) between the inspected tags. This does not establish which change tsc-ts adopted internally. This is not an exhaustive cross-product: project references, incremental invalidation, package export conditions, JSX automatic runtime, and every option combination remain outside the local experiment.

# Native stripping comparison

The [API benchmark](../../scripts/benchmark/compiler-audit/strip-api/README.md) evaluates Node's type stripper as a potential source-processing backend. The [startup benchmark](../../scripts/benchmark/compiler-audit/strip-startup/README.md) separately measures complete execution with native Node and tsx. Neither changes the production backend.

## Why the measurements are separate

Node's [v26.13.0 implementation](https://github.com/nodejs/node/blob/v26.13.0/lib/internal/modules/typescript.js) loads Amaro lazily. The public `stripTypeScriptTypes` function calls the parser without consulting the loader's compile cache. The internal `stripTypeScriptModuleTypes` function can return cached stripped source before invoking the parser. Repeated process startup with populated caches therefore cannot establish parser throughput.

The API experiment disables Node's compile cache and measures first initialization separately from warmed transformations. The process experiment distinguishes disabled persistent caches, enabled empty caches, and enabled seeded caches. Cache file counts verify population, not hit rates. Fresh processes do not imply cold OS filesystem caches.

## Compiler API results

The [raw API report](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/api.json) contains 126 fresh-process measurements on the same Node 26.13.0 machine. Each cell is `first / warmed` milliseconds. First is the median initialization-plus-first-transform time across seven processes. Warmed is the median of seven per-process medians of five 100-transform batch means, after 30 warmup transforms. Every process passed runtime assertions. Input sizes are 247, 6,548, and 101,909 bytes.

| Backend | Small expressions | Medium functions | Large type-heavy |
| --- | ---: | ---: | ---: |
| Node strip, Amaro 1.1.11 | 21.140 / 0.031 | 22.162 / 0.162 | 29.435 / 2.371 |
| TypeScript 7.1.0-beta | 38.477 / 0.152 | 38.512 / 0.797 | 41.851 / 3.924 |
| tsrs 0.20.1-ts7.1.0-beta | 36.459 / 0.054 | 36.296 / 0.383 | 37.343 / 1.429 |
| tsc-rs 0.8.0 | 34.295 / 0.533 | 34.638 / 1.058 | 36.876 / 3.259 |
| esbuild 0.28.0 | 25.544 / 0.312 | 25.384 / 0.839 | 25.775 / 1.619 |
| Oxc 0.157.0 | 3.905 / 0.012 | 3.911 / 0.082 | 4.904 / 0.709 |

With the measured settings, bare native stripping was faster than esbuild with maps and `keepNames` for the small and medium inputs, but slower for the large type-heavy input, both initially and warmed. The large-input warmed ranges across processes were 2.346-2.402 ms for Node and 1.608-1.754 ms for esbuild. The experiment does not isolate parsing, printing, source-map generation, or name preservation, so it cannot attribute the gap or establish a per-byte parser cost. An esbuild control varying maps and `keepNames` independently would measure their contribution, not replace the production-settings comparison.

Oxc was fastest in all three API workloads, but this experiment supplies neither its missing CJS conversion nor its runtime helpers. tsrs beat esbuild on warmed transformations across these inputs, while its initialization remained slower. These results strengthen the case for investigating compatible adapters; they do not remove the [existing module-semantics and helper blockers](./compiler-measurements.md#loader-boundaries). For native stripping, the relevant existing design is an eligible-file fast path, not a universal replacement; see the gate assessment below.

The experiment reuses the exact dependency installation represented by the [2026-11-03 manifest and lockfile](../../scripts/benchmark/compiler-audit/evidence/2026-11-03/). The new reports have [per-file checksums](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/SHA256SUMS). Reproduce with the two linked harness READMEs; for startup, build tsx at `d07992a` using its lockfile, then select that checkout with `--tsx-root`. No API timing includes Node launch. No result is a full-feature compatibility claim.

## Process results

Measured 2026-11-04 on Node 26.13.0 (Amaro 1.1.11), macOS arm64, Apple M2 Max, 12 logical CPUs. The tsx checkout was built from `d07992a` with the repository lockfile and esbuild 0.28.0. No production files changed during this experiment. The [raw startup report](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/startup.json) includes entry-artifact hashes, cache file counts, all 360 observations, and exact fixture sizes. Each cell below is the median of ten fresh processes, in milliseconds.

| Workload | Cache | JavaScript | Native TS | tsx import | tsx CLI |
| --- | --- | ---: | ---: | ---: | ---: |
| Tiny, 2 modules / 185 bytes TS | Disabled | 31.76 | 52.53 | 72.50 | 117.04 |
| Tiny | Empty | 32.96 | 54.42 | 79.32 | 125.31 |
| Tiny | Populated | 32.64 | 32.43 | 47.78 | 88.51 |
| Many small, 101 modules / 25,390 bytes TS | Disabled | 41.28 | 77.60 | 130.06 | 174.63 |
| Many small | Empty | 57.44 | 101.41 | 156.38 | 201.19 |
| Many small | Populated | 40.93 | 44.62 | 61.94 | 103.10 |
| Larger, 9 modules / 318,396 bytes TS | Disabled | 37.67 | 74.78 | 105.11 | 149.18 |
| Larger | Empty | 40.41 | 78.25 | 112.78 | 159.91 |
| Larger | Populated | 35.12 | 34.61 | 51.58 | 93.94 |

Native TS was faster than both tsx entry paths in these synthetic workloads. With populated caches, native execution was near the JavaScript baseline. This does not imply its stripping API is faster than esbuild: startup includes initialization, module loading, and CLI orchestration. Cache population adds measurable work, especially for the many-small-module graph.

The larger-module disabled native case ranged from 71.96 to 339.70 ms, and its JavaScript baseline ranged from 35.44 to 88.64 ms. Both maxima occurred in sample 7 at adjacent execution positions 5 and 6, after a slower populated-cache tsx CLI run. The clustering across runners is consistent with transient machine interference, not evidence of a native-stripping-specific regression; no system trace establishes the cause. These outliers remain in the raw data; medians are not latency guarantees. No CPU isolation or filesystem-cache flushing was used. All cases returned the expected result, enabled caches contained files, and disabled cases produced zero Node and tsx cache files.

For the populated tiny graph, tsx import adds 15.35 ms and the CLI adds 56.08 ms relative to native Node (differences of medians, not paired causal estimates). This makes startup overhead worth profiling independently of compiler selection. The report verifies cache population, not hits or absence of transforms. It cannot assign that residual cost specifically to hook registration, cache lookup, resolution, or CLI child-process startup, and does not establish a cache redesign. Dividing the many-small graph's total time or JavaScript-baseline difference by its module count mixes fixed initialization, reading, resolving, compilation, and evaluation. It is not an esbuild per-transform measurement. The large API input is also type-heavy, whereas the startup graph is primarily executable constant declarations; their source shapes are not interchangeable.

## Interpretation boundary

All API backends receive the same erasable ESM corpus and must produce the expected runtime exports. Node preserves positions without source maps; the other adapters retain source maps, and esbuild retains `keepNames`. These are useful operational comparisons, not equivalent-functionality compiler rankings. The previous parameter-property corpus is unsupported by native stripping and its measurements must not be combined with this corpus.

### Existing native-strip gate

The [backend contract already specifies a native-strip gate](./transform-backend.md#native-strip-gate): use public strip mode only when no module conversion is needed and `verbatimModuleSyntax` is enabled, pass the original URL as `sourceUrl`, and fall back to the configured backend on every throw. This hybrid design already exists in the contract; it does not need to be invented as a new architecture. The restriction on adding another compiler to fill Oxc's missing capabilities does not apply to this gate.

The small/medium API results support investigating whether eligible files benefit from the gate. The large-input result warns against assuming every eligible file benefits. It does not establish a byte-size threshold: size and syntax distribution change together across just three inputs. A size-based condition needs a size sweep within several source shapes, including real files, before it can be justified.

This benchmark omits `sourceUrl`, eligibility checks, cache lookup, and failed-strip fallback costs. It is therefore not a measurement of the complete gate. No cost is assumed negligible. A gate evaluation must include those operations and verify original-source stack locations and unsupported-syntax fallback, while retaining esbuild for files requiring its transformations. The recorded Node 26.13.0 results do not establish Node 24 performance or compatibility: parser versions and initialization can differ. Cross-version runs are an evidence requirement before enabling the fast path, not completed work in this report.

The [follow-up gate evaluation](./native-gate-evaluation.md) records a Node 24 startup run and a class-field counterexample that requires an additional eligibility condition. It keeps those findings separate from this original bare-API corpus.

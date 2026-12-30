# Native-strip gate evaluation

## Additional eligibility gap: JavaScript lowering

Successful stripping does not prove that the running Node version can parse the result. Verified with Node 24.15.0 and 26.13.0 plus esbuild 0.28.0: standard decorators and class auto-accessors both strip successfully, but importing the stripped JavaScript throws `SyntaxError`. esbuild targeting the same runtime lowers both and their exported result evaluates to 1. The [reproducer](../../scripts/benchmark/compiler-audit/native-js-lowering.mjs) and [Node 24](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/js-lowering-node24.json) / [Node 26](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/js-lowering-node26.json) evidence retain the exact sources and errors. Reproduce with `node scripts/benchmark/compiler-audit/native-js-lowering.mjs DEPENDENCIES NEW_OUTPUT_JSON`.

These are successful-strip/runtime-parse failures, not failed-strip fallback cases. The pre-resolved gate benchmark does not detect this category and is not a complete eligibility implementation. Before any bounded integration accepts these files, exclude syntax requiring JavaScript lowering. Bypass `experimentalDecorators: true`; standard decorators and auto-accessors need source-level exclusion even when that setting is absent. A conservative exclusion can reject harmless identifiers or comments. Catching a runtime parse failure would require a separate design: loader transforms finish before evaluation, and retrying an arbitrary evaluation failure could repeat side effects. No additional parser or evaluation retry is approved by this finding.

Two other boundaries remain explicit. Omitted `useDefineForClassFields` is not proof of define semantics; requiring a resolved explicit true value is a conservative option that avoids duplicating esbuild's defaults. Name checks must distinguish observable `.name` values from serialized function bodies: stripped functions retain source text, while esbuild can add `__name` helper references. Byte-identical `toString()` output is not the contract; fresh-realm execution requirements are recorded in [transform-backend.md](./transform-backend.md#invariants).

Successful esbuild fallback results are already stored in the existing transform cache. A warm cache hit avoids the native attempt as well as esbuild; a separate persistent failure cache is not justified by the first-call penalty alone. Profiling the residual startup overhead remains separate work, and its cause is not established by these measurements. Large timing outliers are consistent with host interference, not proof of that cause.

The existing [native-strip gate](./transform-backend.md#native-strip-gate) can reduce warmed per-file work for the measured eligible inputs, even compared with esbuild controls that disable maps and name preservation. It still loses on large type-heavy input and imposes extra initialization when stripping fails. A class-field configuration also requires an eligibility exclusion. These findings support a bounded integration experiment, not enabling the fast path by default. Production transformation remains on esbuild.

## Controlled API measurements

Measured 2026-11-04 on the same macOS arm64/M2 Max machine with esbuild 0.28.0. The [control harness](../../scripts/benchmark/compiler-audit/native-gate/README.md) ran sequentially on Node 24.15.0 and 26.13.0, retaining [340 observations per runtime](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/). All 68 combinations per version passed runtime assertions in five independent processes. Native URL checks verified the original line 3 and column 9; counters verified lazy esbuild initialization, failed-strip fallback, and bypass behavior.

The gate receives already-resolved ESM/module/configuration policy, attempts strip mode with `sourceUrl`, and lazily invokes full esbuild on a stripping failure. It bypasses TSX, requested CJS conversion, non-verbatim imports, and assignment-style fields. It does not resolve tsconfig, classify real modules, integrate with tsx caches, or run the production loader. These policy inputs and the source corpus are synthetic. No claim of complete production eligibility follows.

Each cell below is warmed milliseconds: median of five per-process medians of three 30-operation batch means after ten warmup transforms. Full esbuild uses maps and `keepNames`; neither disables both. Both use whitespace minification, no embedded source contents, and the running Node target. These options and corpus differ from the original ES2022 benchmark; do not combine their numbers.

| Family / units | Bytes | Node 24 gate | Node 24 full | Node 24 neither | Node 26 gate | Node 26 full | Node 26 neither |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Functions / 1 | 157 | 0.035 | 0.347 | 0.326 | 0.033 | 0.369 | 0.316 |
| Functions / 16 | 1,465 | 0.121 | 0.455 | 0.400 | 0.107 | 0.460 | 0.391 |
| Functions / 128 | 11,517 | 0.399 | 1.063 | 0.818 | 0.339 | 1.053 | 0.847 |
| Functions / 512 | 46,845 | 1.305 | 2.872 | 2.148 | 1.086 | 2.746 | 2.148 |
| Type-heavy / 1 | 285 | 0.041 | 0.318 | 0.296 | 0.040 | 0.308 | 0.321 |
| Type-heavy / 16 | 3,522 | 0.234 | 0.402 | 0.388 | 0.189 | 0.400 | 0.375 |
| Type-heavy / 128 | 28,358 | 0.861 | 0.910 | 0.833 | 0.720 | 0.901 | 0.797 |
| Type-heavy / 512 | 115,526 | 3.261 | 2.504 | 2.124 | 2.696 | 2.367 | 2.053 |

Native benefits on functions persist after removing esbuild maps and name preservation. On the largest type-heavy input, native loses even to full esbuild on both runtimes. At 28 KB on Node 24, the gate/full ranges overlap (0.847-0.947 versus 0.875-0.979 ms), so the small median difference is weak evidence. No universal size threshold follows from two synthetic families.

### Maps, names, and source URL

The four esbuild controls vary maps and names independently. Representative Node 26 warmed medians:

| Input | Maps + names | Maps only | Names only | Neither |
| --- | ---: | ---: | ---: | ---: |
| Functions / 1 | 0.369 | 0.317 | 0.347 | 0.316 |
| Functions / 512 | 2.746 | 2.500 | 2.431 | 2.148 |
| Type-heavy / 512 | 2.367 | 2.405 | 2.052 | 2.053 |

Removing both features reduces the 46.8 KB function median by 0.598 ms, but the gate remains 1.062 ms faster than that reduced-work control. Map/name settings therefore do not fully explain the advantage on this input. On type-heavy input, name preservation adds little visible work because the corpus has no runtime function declarations to rename; small reversals between control medians are not evidence that extra features speed up compilation. These end-to-end API controls still do not isolate parser CPU time.

The direct Node controls include both bare strip mode and `sourceUrl`. For the 157-byte function input on Node 26, warmed medians are 0.030 and 0.033 ms; on Node 24 they are 0.032 and 0.036 ms. The gate medians are 0.033 and 0.035 ms respectively. URL conversion and appended comments are included, but small differences near measurement variability are not a stable per-call cost estimate. At 46.8 KB on Node 26, direct stripping with a URL is 1.108 ms versus 1.086 ms through the gate, with overlapping ranges. The gate is not intrinsically faster than its parser call.

### First-call and fallback costs

First-call timing includes lazy parser or esbuild initialization but excludes Node launch. Node 26's gate first-call medians span 20.331-28.276 ms across eligible inputs, versus 20.887-23.384 ms for full esbuild. The largest type-heavy input costs 28.276 versus 22.502 ms. Warmed throughput gains are not a short-lived CLI startup guarantee.

| Failed-strip input | Node 24 full first | Node 24 gate first | Node 26 full first | Node 26 gate first | Node 26 full warmed | Node 26 gate warmed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Enum | 29.719 | 48.175 | 21.187 | 42.992 | 0.331 | 0.425 |
| Parameter property | 29.715 | 49.668 | 20.853 | 43.605 | 0.365 | 0.471 |

When the first input fails stripping, both backends initialize. On Node 26 the observed penalty is 21.805-22.752 ms initially and 0.094-0.106 ms warmed. Explicit bypass cases never initialize the native parser. A real project's eligibility and failure mix is therefore a required input to the decision; timing only successful stripping overstates likely benefit. The experiment uses one backend/corpus per process and does not measure a mixed graph or amortization across that graph.

## Integration decision

Retain esbuild in production. A bounded gate integration experiment is justified for resolved eligible ESM files, with the class-field exclusion below and existing fallback semantics. Before selecting a size policy or enabling it, measure real module graphs through tsx's sync/async paths, include cache lookup and eligibility resolution, exercise mixed eligible/ineligible/failing files, and run the source-location/name/configuration contracts. No arbitrary byte cutoff is adopted. No startup cache redesign follows from the residual timings.

The raw [Node 24](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/gate-controls-node24.json) and [Node 26](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/gate-controls-node26.json) reports retain every batch mean, first call, corpus hash, effective options, branch counts, and runtime version. [Checksums](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/SHA256SUMS) cover both. The custom harness controls its own concurrency but not host scheduling, GC, or CPU frequency. The bare Node 26 largest type-heavy case includes a per-process median outlier of 3.994 ms (others 2.683-2.747 ms); it remains in the evidence. Cross-version differences cannot be assigned solely to Amaro because Node and measurement time also differ.

## Class-field correctness

Verified 2026-11-04 with Node 24.15.0 (Amaro 1.1.8), Node 26.13.0 (Amaro 1.1.11), and esbuild 0.28.0. `verbatimModuleSyntax: true` and unchanged ESM format do not suffice when `useDefineForClassFields: false`: Node strips the source successfully but leaves native class-field semantics, whereas esbuild emits assignment semantics.

| Input | Native stripping | esbuild, define false | esbuild, define true |
| --- | --- | --- | --- |
| Derived initialized field with an inherited setter | Setter calls 0, own property true | Setter calls 1, own property false | Setter calls 0, own property true |
| Uninitialized typed field | Own property true | Own property false | Own property true |

Both runtimes gave the same results. With the class-field option omitted and no tsconfig target supplied to the probe, esbuild matched native behavior. This does not prove equivalence for omitted options after project configuration is resolved. The conservative eligibility decision is to bypass stripping when the effective mode requires assignment behavior, without adding a second parser to inspect whether each source happens to contain fields.

The [reproducer](../../scripts/benchmark/compiler-audit/native-gate-semantics.mjs) records source, configuration, and both runtime results in [Node 24 evidence](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/gate-semantics-node24.json) and [Node 26 evidence](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/gate-semantics-node26.json). It compares emitted modules through actual ESM evaluation, not emitted text. Run each selected Node binary with:

```sh
node scripts/benchmark/compiler-audit/native-gate-semantics.mjs DEPENDENCY_DIRECTORY NEW_OUTPUT_JSON
```

## Node 24 startup baseline

The [Node 24.15.0 startup report](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/startup-node24.json) adds 360 checked observations using the same built tsx artifacts, esbuild 0.28.0, fixtures, and cache controls as the [Node 26 run](./native-stripping-measurements.md#process-results). Measured sequentially on the same macOS arm64/M2 Max machine. Cells are medians of ten complete processes, in milliseconds.

| Workload | Cache | JavaScript | Native TS | tsx import | tsx CLI |
| --- | --- | ---: | ---: | ---: | ---: |
| Tiny | Disabled | 27.14 | 46.57 | 72.35 | 110.79 |
| Tiny | Empty | 28.34 | 47.08 | 78.53 | 118.77 |
| Tiny | Populated | 26.56 | 26.74 | 41.29 | 77.73 |
| Many small | Disabled | 37.18 | 76.03 | 128.52 | 168.85 |
| Many small | Empty | 53.61 | 95.20 | 164.44 | 205.50 |
| Many small | Populated | 36.20 | 39.54 | 58.17 | 95.37 |
| Larger | Disabled | 32.50 | 70.32 | 107.89 | 147.81 |
| Larger | Empty | 35.15 | 72.38 | 116.30 | 157.98 |
| Larger | Populated | 28.38 | 30.57 | 48.91 | 85.13 |

The ordering persists on Node 24: native startup is faster across these workloads, and populated native caches approach the JavaScript baseline. This does not isolate Amaro improvements or regressions between releases: the Node runtime also changes, and the version runs were separate rather than interleaved. For the populated tiny graph, tsx import adds 14.55 ms and the CLI adds 50.99 ms relative to native Node. These residuals still require profiling before attribution or cache-policy changes. Cache population does not establish hit rates.

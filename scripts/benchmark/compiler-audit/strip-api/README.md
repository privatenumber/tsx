# Erasable TypeScript compiler API benchmark

This separate experiment compares Node's `module.stripTypeScriptTypes` in strip mode with the existing TypeScript, tsrs, tsc-rs, esbuild, and Oxc adapters. It does not modify or replace the original compiler-audit evidence.

## Reproduce

Use a Node version that exposes `module.stripTypeScriptTypes` and a dependency directory installed as described in the [parent README](../README.md). The dependency directory is read-only to this harness.

```sh
node scripts/benchmark/compiler-audit/strip-api/run.mjs DEPENDENCY_DIRECTORY NEW_OUTPUT_JSON smoke
node scripts/benchmark/compiler-audit/strip-api/run.mjs DEPENDENCY_DIRECTORY NEW_OUTPUT_JSON timing
```

`smoke` checks all 18 backend/corpus combinations with one warmup and one single-operation batch. Do not interpret its times. `timing` uses seven independent processes per combination, 30 warmup transforms, and five batches of 100 transforms. Runs are sequential, with backend order rotated between repetitions. Run on an otherwise idle machine. Existing output files are never overwritten. Invalid arguments, worker failures, diagnostics, invalid output, or runtime assertion failures abort the run without writing results.

Workers remove inherited `NODE_OPTIONS`, `NODE_V8_COVERAGE`, and `NODE_COMPILE_CACHE`, and set `NODE_DISABLE_COMPILE_CACHE=1`. This prevents inherited preloads, coverage instrumentation, and Node's compile cache from changing first-initialization measurements. The runner itself still uses its launching environment; launch it without instrumentation too.

## Inputs and correctness

All backends receive identical ESM-only `.ts` input, with no enums, parameter properties, decorators, JSX, or imports. The deterministic synthetic corpus contains three different sizes and syntax distributions:

- `small-expressions`: tuple assertions, `satisfies`, an interface, and typed object expressions.
- `medium-functions`: 80 generic functions and a typed callback reduction.
- `large-type-heavy`: 600 interfaces and mapped utility type aliases, plus a generic class with explicit field initialization.

JSON records exact UTF-8 input sizes. Before accepting any process's timings, the worker imports its first transformed output as real ESM and asserts both exported runtime values. It rejects transform diagnostics and missing compiler source maps. Node output must preserve source length and line count. These assertions cover every backend/corpus pair, not just a representative backend. Later inputs vary filenames and append unique comments; their outputs are consumed by length and a character checksum. Runtime evaluation occurs outside timed regions and checks the base corpus, not each comment-only variant.

## Timing definitions

- `firstMilliseconds`: backend import/client startup plus first transform, including lazy initialization. It excludes Node launch, corpus construction, runtime validation, version reads, and cleanup. No preliminary transform warms the backend.
- `samples`: milliseconds per operation for each repeated batch after explicit warmup. Includes unique input construction, adapter calls, diagnostics checks, and output consumption. Excludes runtime evaluation.
- `processMilliseconds`: parent wall time for the complete worker, including Node launch, correctness checks, warmup, all batches, version reads, and backend cleanup. This is not first-call latency.

Raw JSON retains every batch mean, first-call sample, process time, settings, package versions, Node component versions, hardware metadata, and effective adapter settings. It contains no dependency/output paths. For summaries, calculate the median of batch means per process, then the median and range of these process medians. Keep first-call and warmed statistics separate.

## Interpretation and limits

The Node adapter does not pass `sourceUrl`. It therefore measures the bare API, not the complete [native-strip gate](../../../../notes/tsx/transform-backend.md#native-strip-gate), which requires the original URL. A gate evaluation must include that option, eligibility checks, and fallback costs. The data cannot quantify how much of the esbuild difference comes from source-map generation or name preservation; neither option was varied independently.

This is **not equivalent compiler work**. Existing adapters retain their ES2022/ESM production-oriented settings: source maps for all five compilers, inline sources for the TypeScript family, and `keepNames: true` only for esbuild. No equivalent name-preservation claim is made for the other compilers. Node strip mode preserves ESM and source positions without maps, does not downlevel JavaScript, and does not support non-erasable TypeScript. Its no-map work is deliberately labeled rather than treated as equivalent functionality.

The custom repeated-batch harness follows the existing experiment, not a statistical microbenchmark framework. It reports batch means rather than individual operation distributions, does not control GC or CPU frequency, and does not estimate confidence intervals. Fresh processes do not flush OS filesystem caches. Appending comments discourages exact-input caching but does not model a real changing project. The corpus is synthetic, contains no module graph, and establishes neither full TypeScript compatibility nor tsx startup or end-to-end loader performance. Memory, source-map fidelity, diagnostic quality, and cross-platform behavior are not measured. Do not merge these results with the previous non-erasable class corpus.

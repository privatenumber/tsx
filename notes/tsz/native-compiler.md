# tsz compatibility status

Verified 2026-11-03 at `0b4641ac285f5991a3e805e395e7e4f9ef71f90e`. The project describes a performance-first Rust TypeScript compiler with native and WASM goals. Its installation warning explicitly says it is pre-release and **not yet a drop-in replacement**: diagnostics, inference, and emit may differ ([README](https://github.com/tsz-org/tsz/blob/0b4641ac285f5991a3e805e395e7e4f9ef71f90e/README.md#L16-L48)).

## Reading the compatibility figures

The snapshot targets TypeScript 7.0.2. It reports 11,667 passing checker cases out of 12,043 runnable cases, with 507 unsupported and 35 skipped out of 12,585 candidates. Its JavaScript emit display rounds 11,562/11,563 to `100.0%`; the fraction still contains a failure. Reported declaration and language-service results have different denominators ([corpus figures](https://github.com/tsz-org/tsz/blob/0b4641ac285f5991a3e805e395e7e4f9ef71f90e/README.md#L62-L98)). These are project-reported results, not universal compatibility or independently rerun tests.

The performance section distinguishes a goal for all benchmarks from small-file results and work still underway on larger projects ([performance scope](https://github.com/tsz-org/tsz/blob/0b4641ac285f5991a3e805e395e7e4f9ef71f90e/README.md#L22-L35)). No cross-project speed conclusion follows from the small-file claim alone.

## Package identity and evidence limits

The documented trial entry point is `npx try-tsz`, with separate platform installers ([installation](https://github.com/tsz-org/tsz/blob/0b4641ac285f5991a3e805e395e7e4f9ef71f90e/README.md#L37-L60)). The npm package named `tsz` is an unrelated 0.0.0 package published in 2016, not evidence of this compiler's release status ([registry](https://registry.npmjs.org/tsz), accessed 2026-11-03).

The Checker/Solver architecture, embeddable transformation API, and persistent WASM lifecycle were not audited here. See the [tsx assessment](../tsx/typescript-tooling.md) for integration conclusions.

## Historical benchmark and memory evidence

The inspected snapshot contains a [benchmark artifact](https://github.com/tsz-org/tsz/blob/0b4641ac285f5991a3e805e395e7e4f9ef71f90e/crates/tsz-website/bench-snapshot.json#L1-L50) generated **2026-07-24**, at source `f29f6adc478b9feb3aa031c37d08cf934ba2143a`. It must not be presented as a measurement of the November source. The recorded host is an M1 Max, 10 cores, 32 GiB, with PGO. Of 138 rows, 100 name tsz as winner, 10 name tsgo, and 28 are error cases. The mix includes synthetic cases, library files, and projects, so counting wins does not measure a representative project speedup.

Historical counterexamples include hotscript at 529.07 ms for tsz versus 138.93 ms for tsgo, a TypeBox timeout after 120 seconds, and failed decorator/generic-heavy projects. These demonstrate why successful small-file timings cannot establish general compatibility or speed; they are not newly reproduced regressions in the current compiler. The artifact's memory fields are null and say memory was not measured on the platform.

The [benchmark page](https://github.com/tsz-org/tsz/blob/0b4641ac285f5991a3e805e395e7e4f9ef71f90e/crates/tsz-website/content/benchmarks.md#L1-L9) requires zero exit status for timed rows and separates known-red compile-readiness canaries. Zero exit status on a valid project does not establish agreement on erroneous programs or emitted JavaScript. No current per-file timing, configuration cross-product, process-memory measurement, or Node embedding experiment was run.

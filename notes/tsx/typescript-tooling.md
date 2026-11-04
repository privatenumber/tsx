# TypeScript tooling landscape

As of 2026-11-03, keep esbuild as tsx's backend. tsrs warrants an adapter feasibility experiment, not a replacement recommendation. Its lower repeated-transform cost and memory on one synthetic fixture do not include equivalent function-name guarantees or the work needed to preserve tsx's module semantics. First-call cost is higher. No runtime behavior changes follow from this research.

tsx needs source-to-JavaScript transformation inside Node's loading paths, including synchronous CommonJS loading, loader-selected output format, runtime semantics, source maps, and resource cleanup. Whole-project checking and compiling an application into a standalone binary solve different problems ([backend contract](./transform-backend.md)).

## Integration assessment

| Tool and inspected baseline | Relevant boundary | Assessment for tsx |
| --- | --- | --- |
| [TypeScript 7.1 beta](../typescript/v7.1.md) | Native server with sync/async transpilation API | Runtime/configuration probes pass within scope; filename-driven format, dynamic import, and CJS `import.meta` need adaptation |
| [Oxc transform 0.157.0](../oxc-transform/release-status.md) | Native per-file transformer | General CJS output and self-contained helper gates remain unmet; newer WASI builds do not resolve these |
| [tsrs 0.20.1](../tsrs/native-compiler.md) | TypeScript-beta-style native server; separate WASM host | Worth an adapter feasibility experiment; equivalent semantics and full loader costs remain untested |
| [tsc-rs 0.8.0](../tsc-rs/native-compiler.md) | Native compiler pinned to an earlier TypeScript development build | Slower local per-file transforms than esbuild and about 1.5 GiB RSS after 5,000 calls; investigate reclamation before integration |
| [scriptc 0.4.7](../scriptc/native-compiler.md) | Whole-application native/WASM compilation | Different execution model, not a Node loader transform backend |
| [tsc-ts 0.1.0](../tsc-ts/native-compiler.md) | Native server plus distinct local JavaScript API | CLI emission demonstrated; no public per-file transpile export established; native retained allocations and observed CLI differences need attention |
| [tsz source snapshot](../tsz/native-compiler.md) | Experimental compiler with explicit compatibility gaps | Insufficient API and compatibility evidence for a backend recommendation |
| [Bun checking documentation](../bun/type-checking.md) | Check-only command and runtime/build gates | Useful workflow comparison; not evidence of an embeddable emission backend |

## Performance and memory evidence

The [local measurements](./compiler-measurements.md) cover 480 runtime observations, 90 CLI/configuration observations, 60 loader-boundary observations, 63 timing runs, and nine memory runs. The [harness](../../scripts/benchmark/compiler-audit/README.md) pins packages and documents the input, option mapping, commands, sampling, and exclusions.

On one 8,379-byte ES2022 source with maps, warmed ESM transforms took 0.131 ms for Oxc, 0.753 for tsrs, 1.391 for esbuild, 1.684 for TypeScript, and 2.420 for tsc-rs. Oxc cannot produce general CJS output. First calls favor esbuild over the TypeScript-family servers, and the tsc-rs memory trace grows substantially. These results rank this workload, not full tsx startup or realistic module graphs.

Upstream project-checking tables remain separate evidence. [TypeScript beta](../typescript/v7.1.md#performance-evidence) improves both time and memory on Microsoft's reported projects; [tsrs](../tsrs/native-compiler.md#benchmark-scope) separates default and fast modes; [tsc-rs](../tsc-rs/native-compiler.md#benchmark-comparability) measures an older binary and includes Effect diagnostics in its headline. [tsz's stored benchmark](../tsz/native-compiler.md#historical-benchmark-and-memory-evidence) is historical, includes failures, and has no memory measurement. [scriptc](../scriptc/native-compiler.md#benchmark-evidence) measures compiled application execution, not loader transformation. tsc-ts's checked-in whole-check benchmark does not include native tsc-ts. The available Bun binary lacks the documented check command. Missing measurements are evidence gaps, not zero-cost results.

## TypeScript parity across configuration

Three different contracts matter: accepting tsconfig options, matching checker diagnostics and declarations, and executing emitted JavaScript with the expected behavior. A tool can pass one and fail another.

The local [configuration matrix](./compiler-measurements.md#project-configuration-probes) tests strict nulls, indexed access, optional properties, library checking, JavaScript checking, paths, NodeNext, JSON, isolated declarations, error-gated emission, and removed options. TypeScript beta, tsrs, and tsc-rs agree on all selected cases. tsc-ts differs from its 7.0.2 oracle on ES5 diagnostics and several error exit statuses. Oxc and esbuild are transformers, so checker parity is not their contract. Bun deliberately differs on project references, script dispatch, and emission; scriptc uses its own declarations/runtime; tsz explicitly reports incomplete compatibility.

The [runtime and loader matrix](./compiler-measurements.md#runtime-configuration-probes) explains why checker parity is insufficient. TypeScript-style transpilers preserve source-extension module identity and rewrite CJS dynamic imports. tsx needs loader-selected format and its existing dynamic-import behavior. Oxc's mutable namespace and helper gaps are runtime blockers; esbuild's lack of decorator metadata is an existing feature boundary, not a newly introduced regression.

## Recommendation and evidence limits

Any backend change must satisfy the [existing semantic gates](./transform-backend.md#backend-migration-contracts), including import behavior, function identity, helper isolation, map composition, diagnostics, supported runtimes, and registration cleanup. The next useful integration would compare a semantics-correct tsrs/TypeScript adapter against esbuild on real module graphs, with both sync and async paths. Adapter cost must be included; the bare API numbers are not a production forecast.

This assessment combines release-pinned source and upstream benchmark/conformance reports with the local probes. It does not rerun the complete upstream suites, install across platforms, or integrate an alternate backend into tsx. The detailed August TypeScript audit and older Oxc suites remain version-scoped. Revisit when the identified module/helper capabilities, API ownership, memory reclamation, or supported runtime constraints change.

An adapter may need a synthetic filename to override `.mts`/`.cts` format selection. That is an untested approach, not a minor adjustment: maps, diagnostics, module identity, and dynamic-import lowering require independent validation. Renaming alone does not preserve dynamic imports in CJS. No equivalent-functionality adapter timing or acceptable startup regression budget has been established. Measure complete short-lived CLI invocations against esbuild before choosing that budget; the first-call numbers exclude Node launch. Async transport behavior and memory are also unmeasured.

Recheck the affected evidence when TypeScript 7.1 stabilizes or changes its API, tsrs changes module-format controls or transpilation ownership, Oxc adds CJS/self-contained helpers, or tsc-rs changes request-memory reclamation. A version milestone alone does not establish that a blocker is fixed. The harness is a manually invoked research tool, not a CI performance gate.

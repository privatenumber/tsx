# TypeScript tooling landscape

As of 2026-11-04, production remains on esbuild. [Revision 4](./swc-acceptance-criteria.md) permits semantic testing despite the [revision 3 distribution failures](./compiler-distribution-v3.md), which remain shipping blockers. [SWC 1.16.21](./swc-loader-evaluation.md) passes format selection and dynamic imports, but both tested CommonJS `import.meta` mappings fail: object substitution breaks identity, and a [wrapper binding](./swc-banner-evaluation.md) collides with user bindings. Oxc leads measured API performance, but it has no CommonJS emitter, it needs runtime helpers, and it has a [documented mutable-namespace limitation](../oxc-transform/release-status.md#local-transform-evidence) that applies to ESM output too. CommonJS conversion is the obstacle all three candidates share, and the [20-project usage pilot](./commonjs-usage-sample.md) cannot justify dropping it.

tsx needs source-to-JavaScript transformation inside Node's loading paths, including synchronous CommonJS loading, loader-selected output format, runtime semantics, source maps, and resource cleanup. Whole-project checking and compiling an application into a standalone binary solve different problems ([backend contract](./transform-backend.md)).

## Integration assessment

| Tool and inspected baseline | Relevant boundary | Assessment for tsx |
| --- | --- | --- |
| [SWC 1.16.21](./swc-loader-evaluation.md) | Candidate per-file transformer | Native loader probes executed; tested CJS meta mapping fails; Tier 2 fallback blocker retained; later stages unrun |
| [TypeScript 7.1 beta](../typescript/v7.1.md) | Native server with sync/async transpilation API | Runtime/configuration probes pass within scope; filename-driven format, dynamic import, and CJS `import.meta` need adaptation |
| [Oxc transform 0.157.0](../oxc-transform/release-status.md) | Native per-file transformer | General CJS output and self-contained helper gates remain unmet; newer WASI builds do not resolve these |
| [tsrs 0.20.1](../tsrs/native-compiler.md) | TypeScript-beta-style native server; separate WASM host | Deprioritized: observed module-output incompatibilities and higher first-call cost remain unresolved |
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

### Candidate selection decision, 2026-11-04

The [SWC acceptance criteria](./swc-acceptance-criteria.md) define ordered gates, source-map checks, memory limits, and numerical performance budgets. Revision 4 permits semantic testing despite edge-cell distribution blockers; it retains the Tier 1/Tier 2 evidence standards. The Node 22 floor is a separate next-major decision; it does not alter today's runtime support. Passing the standalone audit means promising for integration, not ready to replace esbuild. The loader audit now verifies the discussed SWC options against release-tagged source.

Evaluate compiler replacements against today's module behavior. Changing per-file ESM-to-CJS conversion is a separate major-version product decision, not a prerequisite for measuring SWC and not a compatibility concession justified by Oxc's speed. Node's `require(esm)` does not preserve tsx's hybrid import/require behavior, CommonJS globals, or export interop. Oxc's observed mutable-namespace issue remains independent of that decision.

SWC's audit must resolve or explicitly accept retained distribution blockers before timing: supported Node versions and platforms, and behavior without a prebuilt binary. Package size is recorded but does not block. Loader probes precede runtime checks, function/class names, fresh-realm serialization, and [default-import interop](./cjs-default-import-interop.md). The availability of `ignoreDynamic`, `keepClassNames`, and inline-helper settings is not proof of compatibility; each contract requires execution.

Generate helper inventories from emitted SWC and Oxc output across the tested syntax/configuration corpus and every supported Node target. Record helper definitions, free references, and external imports, then execute the relevant outputs. Such an inventory is complete only for those inputs, options, and versions; it does not establish coverage of every construct the compiler accepts. Auto-accessors, both decorator styles, and other lowering cases belong in the coverage description. Decorator metadata is an existing esbuild feature boundary, not a preservation requirement.

Hook/CLI startup profiling is independent of the SWC audit. Populated-cache timings alone neither establish cache-hit counts nor identify the source of residual overhead. Claims about benefit to most users require workload evidence; compiler API timings cannot supply it.

The [native-stripping experiment](./native-stripping-measurements.md) adds 126 API measurements and 360 complete-process observations. Bare Node stripping beats the configured esbuild adapter on small and medium erasable inputs, but loses on the large type-heavy input (2.371 versus 1.619 ms warmed). Maps and name-preservation costs are not isolated. Native startup wins in the synthetic module graphs, especially with populated caches, but cached loader execution can bypass stripping. The relevant integration is the [existing native-strip gate](./transform-backend.md#native-strip-gate): these results justify evaluating that eligible-file fast path alongside general-backend candidates. They do not measure its required `sourceUrl`, eligibility, or fallback work, and do not establish a size threshold or older-Node performance.

Oxc is the fastest API in all three new workloads, but an adapter-only integration is rejected at the inspected 0.157.0 boundary. Its public API has no general ESM-to-CJS emitter and exposes only runtime-import or global-object helper modes, not self-contained inline helpers ([release audit](../oxc-transform/release-status.md), [module output](../oxc-transform/commonjs-output.md), [helper ownership](../oxc-transform/generated-helpers.md)). These are missing compiler capabilities, not option-mapping tasks. Supplying another parser/compiler pass or rewriting generated helper code would violate the [backend invariants](./transform-backend.md#invariants); it must not be introduced as routine adapter plumbing. Upstream CJS and inline-helper support would justify reevaluation. A separate approval would be needed to evaluate a multi-compiler architecture.

#### Revisit tsrs when

- The supported API lets the caller choose output format independently of the source extension.
- Dynamic `import()` is preserved in CJS output.
- `import.meta` is handled in CJS output according to tsx's contract.
- First-call and complete-process startup costs are competitive with esbuild under equivalent semantics.

The existing tsrs probes show filename-controlled output, dynamic-import rewriting, and invalid preserved `import.meta` in CJS. A synthetic filename only addresses the first issue. No supported option resolving the other two boundaries has been established. Targeted open/closed GitHub issue searches in `oxc-project/tsrs` for `dynamic import`, `import.meta`, and `transpileModule` on 2026-11-04 found no relevant report; this does not establish that none exists. The existing [loader probes](../../scripts/benchmark/compiler-audit/loader.mjs) provide the recorded evidence. Source rewriting and a second parser are outside the approved integration constraints. The presence of a CJS emitter and lower warmed API timings are insufficient reasons to prioritize adapter work while these requirements remain unmet.

#### Integration evidence requirements

Any viable adapter must then demonstrate names, source locations, lazy startup, cleanup, and both sync/async loading through the existing tsx suites. Measure the complete adapter only after those gates pass. No such adapter has been implemented or validated by the current measurements.

The [follow-up native-gate controls](./native-gate-evaluation.md) establish a narrower experiment for eligible ESM files. Native gains persist on function-shaped inputs even against esbuild without maps or name preservation, but large type-heavy input and failed-strip initialization remain costs on both Node 24 and 26. Assignment-style class fields must bypass the gate. These pre-resolved per-file measurements do not enable a production fast path or establish a byte cutoff.

Any backend change must satisfy the [existing semantic gates](./transform-backend.md#backend-migration-contracts), including import behavior, function identity, helper isolation, map composition, diagnostics, supported runtimes, and registration cleanup. A candidate that clears the distribution and semantic checks can then be compared with esbuild on actual module graphs through both sync and async paths. Adapter cost must be included; the bare API numbers are not a production forecast.

This assessment combines release-pinned source and upstream benchmark/conformance reports with the local probes. It does not rerun the complete upstream suites, install across platforms, or integrate an alternate backend into tsx. The detailed August TypeScript audit and older Oxc suites remain version-scoped. Revisit when the identified module/helper capabilities, API ownership, memory reclamation, or supported runtime constraints change.

An adapter may need a synthetic filename to override `.mts`/`.cts` format selection. That is an untested approach, not a minor adjustment: maps, diagnostics, module identity, and dynamic-import lowering require independent validation. Renaming alone does not preserve dynamic imports in CJS. No equivalent-functionality adapter timing has been established. The proposed acceptance criteria fix startup budgets before new measurements; complete short-lived CLI invocations must still be measured because API first-call numbers exclude Node launch. Async transport behavior and memory are also unmeasured.

Recheck the affected evidence when TypeScript 7.1 stabilizes or changes its API, tsrs changes module-format controls or transpilation ownership, Oxc adds CJS/self-contained helpers, or tsc-rs changes request-memory reclamation. A version milestone alone does not establish that a blocker is fixed. The harness is a manually invoked research tool, not a CI performance gate.

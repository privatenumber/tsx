# scriptc native application compiler

Verified 2026-11-03 against `v0.4.7`. scriptc compiles TypeScript and JavaScript applications to native executables or WebAssembly, using checked types to generate machine code. Imported npm packages compile with the application. It supports a subset of JavaScript, TypeScript, and Node APIs; unsupported code produces build-time diagnostics, with rewrite hints where available ([release README](https://github.com/vercel-labs/scriptc/blob/v0.4.7/README.md#L10-L24)).

## Runtime boundary

The executable uses scriptc's native runtime rather than requiring Node to execute the source. Package support remains partial; bundling npm source into an executable does not imply arbitrary Node package compatibility ([package behavior](https://github.com/vercel-labs/scriptc/blob/v0.4.7/README.md#L77-L96)).

QuickJS is **not** the runtime fallback for unsupported application code in this release. The vendored dependency reference states: "The QuickJS-ng engine is used only by the native compiler's isolated `comptime` evaluator. Compiled user programs never link it." The compiler bootstrap archive is excluded from executable runtime-pack selection. Standalone regex and Unicode code from the same vendor tree still supports native operations ([vendor ownership](https://github.com/vercel-labs/scriptc/blob/v0.4.7/packages/runtime/vendor/README.md#L26-L37)).

## Installation and evaluation limits

The documented npm installation requires Node 24+. The installed compiler runs natively; Node is also used to run WASI modules through `scriptc run`. Executable builds require a linker and platform SDK or sysroot ([requirements](https://github.com/vercel-labs/scriptc/blob/v0.4.7/README.md#L14-L24)). These are distinct requirements for installation, building, and executing the resulting program.

`scriptc coverage` is the documented pre-build way to inspect whether a particular program compiles ([usage](https://github.com/vercel-labs/scriptc/blob/v0.4.7/README.md#L35-L52)). No applications were compiled for this audit, and no executable-size, startup, or Node compatibility claims were independently measured.

## TypeScript configuration is not the runtime contract

scriptc checks against ES2025, selected ESNext declarations, and its own ambient declarations. `JSON.parse` returns `unknown`, and Promise reject reasons are typed as `Error`. Passing the project's TypeScript check does not guarantee compilability; unsupported operations can produce SC2020 ([checking limits](https://github.com/vercel-labs/scriptc/blob/v0.4.7/docs/content/limitations/type-checking.mdx#L1-L6)). This is not a TypeScript tsconfig-parity claim.

Compiled programs cannot evaluate JavaScript source: `eval` and `Function` throw an `EvalError`, and `vm` is refused ([runtime evaluation](https://github.com/vercel-labs/scriptc/blob/v0.4.7/docs/content/limitations/runtime-code-evaluation.mdx#L1-L7)).

Memory uses reference counting with cycle collection at defined points. Opaque capsule cycles can remain allocated. `FinalizationRegistry` callbacks never run, so resources freed only by those callbacks can persist until exit; wasm-bindgen wrappers may need explicit `free()` ([memory contract](https://github.com/vercel-labs/scriptc/blob/v0.4.7/docs/content/limitations/weak-collections-and-memory.mdx#L1-L18)). These are documented runtime limitations, not measured memory totals.

## Benchmark evidence

The release includes an application runtime harness covering CPU, startup, and HTTP workloads. It checks output against Node before timing, interleaves runs, and reports bootstrap 95% confidence intervals. Whole-process timing includes launch; HTTP results separate throughput, latency, client CPU, and peak RSS ([method](https://github.com/vercel-labs/scriptc/blob/v0.4.7/benchmarks/runtime/README.md#L55-L80)). Node executes `.ts` directly, including stripping and module detection, while scriptc executes already-built code. Build cost is therefore not part of that runtime comparison.

No release-specific result table was established in this audit. The harness specifies a measurement procedure, not a speed or size guarantee for an arbitrary application. See the [tsx assessment](../tsx/typescript-tooling.md) for the integration boundary.

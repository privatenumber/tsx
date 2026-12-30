# tsc-ts compiler and API boundaries

Verified 2026-11-03 against `v0.1.0`. tsc-ts ports TypeScript 7.0.2's Go compiler into TypeScript and compiles it to native code with pinned scriptc 0.4.7 ([identity](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/README.md#L8-L19), [build pin](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/README.md#L50-L69)). It does not target the TypeScript 7.1 beta API merely because both are native compilers.

## Two programmatic interfaces

The native `--api` server exposes the TypeScript 7.0.2 protocol through stdio, with Windows named-pipe and POSIX socket modes. The project's response-comparison and corpus results are upstream claims, not independently rerun validation. CPU/heap profiling methods are explicitly unsupported ([server contract](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/README.md#L87-L114)).

Separately, `tsc-ts/api` ships a JavaScript build, declarations, and a source export. It provides `createProgram`, `createProgramFromConfigFile`, parsing, checker, and AST operations on the calling thread. Nodes and type objects are local objects, not wrappers for the native server. `program.dispose()` releases program checkers; subsequent program/checker calls throw `DisposedProgramError` ([programmatic API](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/packages/tsc-ts/README.md#L46-L86)). Do not attribute native binary benchmark performance or allocation behavior to this JavaScript API.

## Native lifetime and concurrency

The native executable retains syntax trees, types, signatures, and symbols until process exit. A long-running `--api` process grows with project updates and must be restarted to reclaim that memory. Watch mode and the persistent socket mode implement their own process-exit/replacement policies ([native lifetime](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/packages/tsc-ts/README.md#L33-L44)). An API that can serve repeated requests is not necessarily a bounded-memory resident compiler.

The native default checker count is adaptive and differs from the Node-hosted implementation; incremental, watch, and build modes check on one thread. Performance comparisons must specify the execution form, thread count, mode, and whether startup or process recycling is included ([concurrency contract](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/packages/tsc-ts/README.md#L35-L41)).

## Distribution

The published layout uses optional native packages for macOS arm64/x64, Linux arm64/x64 with glibc or musl, and Windows x64. The glibc builds require 2.34 or newer ([platform table](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/packages/tsc-ts/README.md#L11-L23)). Contributor requirements of Node 24+, Go, and native linking tools describe building the compiler, not all package consumers ([build requirements](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/README.md#L50-L65)). No installation matrix or long-lived memory experiment was run for this audit.

## Configuration parity and measured differences

The [upstream compatibility document](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/apps/web/content/docs/compiler/compatibility.mdx) separates scanner, parser, binder, checker, resolution, configuration, emit, incremental, and API comparisons. Known differences include widened-union declaration member ordering and JavaScript `require` dependency tracking in `.tsbuildinfo`. A passing checker corpus does not cover those separate outputs.

The [18 local CLI probes](../tsx/compiler-measurements.md#project-configuration-probes) used the native 0.1.0 binary and TypeScript 7.0.2 as its baseline. Diagnostic text and emitted declarations agreed in 17 cases, including strictness toggles, paths, JSON, NodeNext extension errors, isolated declarations, and `noEmitOnError`. For removed ES5 output, tsc-ts emitted eight additional TS2318 missing-global errors. All eight error cases under `noEmit` exited 2. See the [cross-tool results](../tsx/compiler-measurements.md#project-configuration-probes) for the version-dependent status comparison.

## Performance and emission evidence

The release's benchmark script measures native scanning, but its whole-project check table contains only tsgo and JavaScript TypeScript. It cannot substantiate a native tsc-ts whole-check speedup ([benchmark implementation](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/packages/tsc-ts/scripts/bench.mjs#L78-L115)). No numerical transform or memory result is claimed here for tsc-ts.

The local public API exports program, parser, checker, and AST utilities, without a `transpileModule` export ([exports](https://github.com/vercel-labs/tsc-ts/blob/v0.1.0/packages/tsc-ts/src/library/index.ts#L1-L65)). CLI declaration emission works in the local probes. Native program-based emission latency and ownership were not measured. See the [tsx assessment](../tsx/typescript-tooling.md) for integration conclusions.

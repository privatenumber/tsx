# tsc-rs native compiler

Verified 2026-11-03 against `pingdotgg/ts-rust` tag `v0.8.0`. The repository name is `ts-rust`; the npm command/package is `tsc-rs`. It ports the native TypeScript compiler, CLI, language server, and API ([README](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L66-L96)).

## Compatibility baseline

This release targets TypeScript commit `fed0bf24149fb1ed36039212648bafdafc1ea10e`, the October 8 development build, not TypeScript 7.0 or the October 20 beta. Its recommended oracle is `typescript@7.1.0-dev.20261008.1` ([pin](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L124-L135)). Newer repository claims must not be attributed to the published 0.8.0 binary.

The release offers per-platform archives and a separate `@tsc-rs/typescript` package intended for installation under the `typescript` name. That alias changes package resolution; it does not independently prove parity for every compiler API consumer ([installation](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L73-L96)). The README labels the release early and bounds its compatibility claim to tested projects ([warning](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L33-L43)).

## Benchmark comparability

The headline T3 Code table is a check with Effect diagnostics, and even within the 0.8.0 README its measured tsc-rs version is **0.6.0**. TypeScript 7 uses `@effect/tsgo`, Bun adds a separate `effect-tsgo diagnostics` invocation, and TypeScript 6 uses a JavaScript plugin. The total is the sum of medians for five projects ([table and qualifications](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L7-L24)). This is a workflow comparison, not an isolated compiler-transform comparison.

The announced coordination with tsrs does not remove the separate release pin or establish package consolidation ([Cloudflare announcement](https://blog.cloudflare.com/typescript-rust-port/), accessed 2026-11-03).

The README's measured 0.6.0 build uses PGO without BOLT, 16 AMD EPYC vCPUs, and five runs after warmup. Selected whole-workflow totals in seconds:

| T3 Code workload | tsc-rs default | tsc-rs fast | TypeScript 7 | Bun |
| --- | ---: | ---: | ---: | ---: |
| With Effect diagnostics | 14.30 | 9.77 | 42.55 | 59.24 |
| Without Effect diagnostics | 7.95 | 6.91 | 19.45 | 6.24 |

The Effect row uses patched TypeScript and a separate Effect pass for Bun. The non-Effect Bun diagnostics differ, so it is not a like-for-like correct-output race ([results and methodology](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L7-L32), [detailed benchmark record](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/docs/benchmarks/2026-10-13-blacksmith.json)).

Fast mode can use up to 2.2 times the CPU and 1.9 times peak memory ([resource trade-offs](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L145-L161)). Upstream editor measurements report 3.1-4.6 MiB growth per 1,000 edits, versus 2.6-2.8 for TypeScript. After 10,000 edits in two sessions per project, tsc-rs used 232/249 MiB for Query core and 314/324 MiB for Hono, versus TypeScript's 291/305 and 417/422 MiB ([editor results](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L339-L343)). These are repeated sessions, not default/fast-mode comparisons. Editor project reuse is not the same allocation path as standalone transpilation.

## Local transform and configuration evidence

The [local audit](../tsx/compiler-measurements.md) records 18 CLI configurations and 16 runtime fixtures at ES2015/ES2022. The release's own upstream pin remains the oracle for compatibility. The loader probes record filename-driven output format, dynamic-import lowering, and preserved CJS `import.meta` syntax.

The published 0.8.0 synchronous transpiler took 2.420 ms per warmed ESM transform and 2.942 ms for CJS. ESM process-tree RSS grew through 386.2, 678.9, 972.1, 1264.5, and 1566.0 MiB at successive 1,000-transform checkpoints; CJS reached 1567.3 MiB. No transform outputs were retained by the harness. The aggregate does not identify whether the Node client, native server, or both retain memory, and does not establish a leak root cause. The experiment closes the client at the end but does not recycle it between calls ([reproduction](../../scripts/benchmark/compiler-audit/README.md)). See the [tsx assessment](../tsx/typescript-tooling.md) for comparisons and integration decisions.

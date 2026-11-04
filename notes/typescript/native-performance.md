# Native compiler performance

Version scope: August 2026 audit of TypeScript 7.0 claims and native API behavior. See [TypeScript 7.1 beta](./v7.1.md#performance-evidence) for the October beta benchmark scope.

Microsoft reports full-build speedups of roughly 8x to 12x for TypeScript 7 over TypeScript 6. Published examples include VS Code, Sentry, Bluesky, Playwright, and tldraw, using four checker workers by default ([7.0 results](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#performance)). These measurements run complete compiler projects; they do not measure one-file parsing, transpilation, bundling, or JavaScript execution.

## Parallelism

Parsing and emit can run independently across files. Type checking uses a configurable worker pool, and solution builds can run eligible project references concurrently ([parallelization](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#custom-scaling-parallelization-and-controls)). `--checkers` controls checker workers, `--builders` controls concurrent project builders, and `--singleThreaded` disables parallel parsing, checking, and emit.

Checker workers can duplicate work and increase aggregate memory. Builder and checker counts multiply, so four builders with four checkers can permit sixteen checker workers. Dependency graphs constrain project concurrency, and Microsoft notes that changing checker counts can expose rare order-dependent output; reproducible environments should keep the count fixed.

The headline speedup combines native execution, shared-memory parallelism, and other implementation changes. It does not isolate a language-runtime multiplier or guarantee the same ratio for small projects, incremental changes, single-threaded use, or resource-constrained environments.

## Programmatic API benchmark scope

The checked-in API benchmarks compare sync and async clients on the TypeScript compiler fixture. They measure process spawn, project snapshot loading, large source-file transfer, AST materialization, individual and batched symbol queries, and selected TypeScript 6 program/checker baselines ([sync benchmark](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/test/sync/api.bench.ts#L1-L170), [async benchmark](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/test/async/api.bench.ts#L1-L170)).

These benchmarks make process and transport costs explicit, and include batched query forms to avoid one RPC round trip per node. They do not measure `transpileModule`, emit throughput, source-map generation, JSX or decorator transforms, repeated independent files, or comparison with syntax-only transformers. Project-build speedups therefore do not establish per-file API performance.

The clients include optional timing collection that separates client round-trip time, server processing time, estimated transport overhead, bytes transferred, and node materialization ([sync timing](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/src/api/sync/client.ts#L96-L139), [async timing](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/src/api/async/client.ts#L177-L231)). This instrumentation is disabled by default and measures API requests, not complete consumer startup unless the consumer records that separately.

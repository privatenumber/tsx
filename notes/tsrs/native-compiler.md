# tsrs native compiler

Verified 2026-11-03 against `v0.20.1`, published as `tsrs@0.20.1-ts7.1.0-beta`. The compiler and copied JavaScript SDK target TypeScript's beta commit `3e9236361fa97a9e6c685f4833ac457ae2d8c50a` ([API documentation](https://github.com/oxc-project/tsrs/blob/v0.20.1/docs/NODE_API.md#L5-L20)). This is a Rust port with a TypeScript-conformance goal, not proof that every supported upstream operation is interchangeable.

## Native API and compatibility

The npm package exposes `tsrs/sync`, `tsrs/async`, AST utilities, filesystem helpers, and other TypeScript 7-style subpaths. The sync client uses MessagePack and the async client uses JSON-RPC to a `tsrs --api` process. Callers must close the API and dispose owned objects; these are not TypeScript 5 `createProgram` objects ([API and ownership](https://github.com/oxc-project/tsrs/blob/v0.20.1/docs/NODE_API.md#L13-L95)).

Upstream records 968 passing SDK tests for each compiler but explicitly distinguishes successful client assertions from byte-level protocol parity. Its inventory records successful responses for 170 of 177 methods. Use the method coverage matrix rather than a package-level "drop-in" description to judge an integration ([coverage explanation](https://github.com/oxc-project/tsrs/blob/v0.20.1/docs/NODE_API.md#L78-L95)). These are upstream results, not independently rerun tests.

Default checker behavior and the opt-in `--fast`/`TSRS_FAST=1` preset are separate contracts. Since 0.20.0, fast mode is opt-in; it can affect diagnostics near checker history/depth limits and invalidate incremental caches ([release README](https://github.com/oxc-project/tsrs/blob/v0.20.1/README.md)). Compatibility documentation also records feature-specific gaps; CLI, API, LSP, and WASM coverage must be checked independently ([compatibility](https://github.com/oxc-project/tsrs/blob/v0.20.1/docs/COMPATIBILITY.md)).

Some transport documentation is stale: `crates/tsrs_api_transport/INTEGRATION.md` calls Windows named pipes unsupported, but the same release contains `CreateNamedPipeW` and `ConnectNamedPipe` handling in its Windows transport ([implementation](https://github.com/oxc-project/tsrs/blob/v0.20.1/crates/tsrs_api_transport/src/transport_windows.rs#L145-L210)). This establishes an implementation, not a Windows runtime verification. Do not repeat the blanket "unported" claim.

## WASM is a separate hosting contract

`@tsrs/wasm` targets `wasm32-wasip1`, runs single-threaded, and supports checking, JavaScript/declaration emit, maps, and sequential project-reference builds. The Node host requires Node 22+, unlike the native package's Node 16.20 minimum ([WASM package](https://github.com/oxc-project/tsrs/blob/v0.20.1/npm/tsrs-wasm/README.md#L1-L35), [native API runtime](https://github.com/oxc-project/tsrs/blob/v0.20.1/docs/NODE_API.md#L72-L76)).

The Node host starts a fresh worker per call. Hosts cache the compiled WASM module but instantiate it anew for each invocation; compiler state is not reused. In browsers, the caller must create a worker to avoid blocking the calling thread. Its `memoryBytes` field describes linear memory including the shadow stack, not total process memory ([hosting and measurement](https://github.com/oxc-project/tsrs/blob/v0.20.1/npm/tsrs-wasm/README.md#L55-L105)). WASM availability alone does not establish persistent editor-session or low-latency per-file API suitability.

## Benchmark scope

The October 27 published benchmark compares tsrs **0.20.0**, both default and fast modes, with TypeScript 7.1 beta on an M3 Max. It measures `--noEmit --incremental false`, with warmed file caches and interleaved runs across 19 projects. Default runs let each compiler choose its checker count. The chart selects the six largest fast-mode wins; the tables include all projects ([method and results](https://github.com/oxc-project/tsrs/blob/v0.20.1/bench/RESULTS.md#L1-L39)). Do not describe this as an equal-thread experiment or a 0.20.1 measurement.

Cloudflare's October 20 announcement uses a different baseline and states an intention to combine efforts with Theo's compiler port ([announcement](https://blog.cloudflare.com/typescript-rust-port/), accessed 2026-11-03). The inspected release evidence does not establish a completed consolidation. A collaboration announcement and separate package releases are not a single compiler/version contract.

Selected upstream measurements from the [19-project table](https://github.com/oxc-project/tsrs/blob/v0.20.1/bench/RESULTS.md#L13-L61), on an M3 Max with 14 cores and 36 GB:

| Project | TypeScript / tsrs default / tsrs fast seconds | TypeScript / default / fast memory |
| --- | --- | --- |
| VS Code | 5.08 / 1.98 / 0.85 | 5.48 / 2.36 / 2.00 GiB |
| t3code-server | 7.12 / 1.70 / 1.19 | 4.38 / 1.82 / 1.95 GiB |
| date-fns | 0.31 / 0.16 / 0.13 | 406 / 182 / 192 MiB |

The runner uses 10 interleaved Rust runs and five TypeScript runs after warming the file cache. It clears `TSRS_FAST` and adds `--fast` only for that mode. Its prose says all cores are available; that is not the checker count. The default command passes no `--checkers` ([runner](https://github.com/oxc-project/tsrs/blob/v0.20.1/bench/release.mjs#L30-L45), [environment](https://github.com/oxc-project/tsrs/blob/v0.20.1/bench/release.mjs#L88-L103)). Fast mode's memory advantage is not uniform, as the t3code row illustrates.

## Configuration and emit coverage

The compatibility record reports 13,700 error baselines, 12,998 type baselines, 12,998 symbol baselines, 13,626 JavaScript/declaration baselines, 149 JavaScript-map baselines, and 156 source-map baselines. These are separate suites, not an all-options Cartesian product. The full emit sequence matters; the checking-only harness leaves four emit-related artifacts. Content-mapper and language-server fixtures have explicit skips, while fast mode can change depth/history-limit diagnostics ([suite definitions and exceptions](https://github.com/oxc-project/tsrs/blob/v0.20.1/docs/COMPATIBILITY.md)).

Locally, the published 0.20.1 package produced the recorded outcomes in all 18 CLI configuration cases and runtime fixtures, including preserved ESNext decorator syntax. Its filename-driven module format, CJS dynamic-import lowering, and invalid CJS `import.meta` output are captured in the [shared experiment](../../scripts/benchmark/compiler-audit/README.md). Cross-tool comparisons and integration conclusions belong in the [tsx assessment](../tsx/typescript-tooling.md).

Its measured ESM first/warmed transform was 37.48/0.753 ms; CJS was 37.40/0.827 ms. Process-tree RSS was 95.4/96.8 MiB after 5,000 unique ESM/CJS transforms. These measurements use the native sync client, not WASM or fast-mode project checking.

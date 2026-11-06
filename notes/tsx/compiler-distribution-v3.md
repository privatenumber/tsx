# Compiler distribution checks under revision 3

**Neither inspected Rust candidate clears the revision 3 paper gate.** esbuild 0.28.0 passes. Oxc 0.157.0 excludes Node 22.0-22.11, and SWC 1.16.21 has no reachable portable fallback on hosts without a native binding. [Revision 4](./swc-acceptance-criteria.md) later reclassified both failures as edge-cell shipping blockers, so they no longer prohibit semantic testing.

The [criteria and platform policy were merged first](https://github.com/privatenumber/tsx/commit/0feb7ffb298a326e23cdc90396c5d311608f6ecc), including the [independent next-major Node `>=22.0.0` decision](./node-support-policy.md). Checks ran in the prescribed order on 2026-11-04: esbuild, Oxc, SWC. The [v1 criteria](https://github.com/privatenumber/tsx/blob/research/swc-criteria-v1/notes/tsx/swc-acceptance-criteria.md) and [v1 SWC failure](https://github.com/privatenumber/tsx/blob/research/swc-distribution-v1/notes/tsx/swc-distribution-evaluation.md) remain unchanged under their annotated tags.

## Dispositions

| Candidate | Seven Tier 1 native cells | Node 22.0 floor | Tier 2 paper result | Disposition |
| --- | --- | --- | --- | --- |
| esbuild 0.28.0 | Native packages for Linux x64/arm64, macOS x64/arm64, Windows x64; Linux packages serve both libc variants | Declares `>=18` | Published native packages plus the three existing portable WASM packages; runtime requirements identified | Paper eligibility passes; operational/ABI validation remains distinct |
| oxc-transform 0.157.0 | Lists all seven, including separate GNU/musl Linux packages | Declares `^20.19.0 \|\| >=22.12.0`; excludes 22.0-22.11 | Not needed to decide the failure | Fails the fixed Node contract |
| @swc/core 1.16.21 | Lists all seven, including separate GNU/musl Linux packages | Declares `>=10` | Import fails on native-package gaps before its `@swc/wasm` fallback runs; that fallback would also run WASM in-process, which `--jitless` disables | Fails the fallback contract |

These are pinned-package and source checks, not installations. [New raw evidence](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/distribution-v3/README.md) includes Oxc and SWC-WASM manifests, hashes of the published fallback loaders, verified tarball identities, and the Node-only flag probe. The [v1 evidence](https://github.com/privatenumber/tsx/tree/research/swc-distribution-v1/scripts/benchmark/compiler-audit/evidence/2026-11-04/swc-distribution) supplies the existing esbuild/SWC manifests and SWC native loader/postinstall sources.

## esbuild: incumbent passes paper eligibility

The [0.28.0 platform map](https://github.com/evanw/esbuild/blob/v0.28.0/lib/npm/node-platform.ts#L22-L83) names the retained native packages and exactly three WASM packages: Android arm/x64 and OpenHarmony arm64. The version manifests record their published artifacts. This is the existing distribution, including its Linux glibc/musl use, not evidence that every target has been tested locally. Exact native ABI verification remains confined to Tier 1.

All three fallback tarballs were integrity-verified and inspected as data. Their `bin/esbuild`, `wasm_exec_node.js`, `wasm_exec.js`, and `esbuild.wasm` bytes are identical across the three packages. This permits one representative portable-backend test path; it does not prove different hosts behave identically.

The loaders require standard Node filesystem/process/path APIs, text encoding, performance timing, crypto, and the global `WebAssembly` API. They use Go's JavaScript host imports, not `node:wasi`, so no WASI platform claim is necessary. Node documents [WebAssembly](https://nodejs.org/en/learn/getting-started/nodejs-with-webassembly), [globals](https://nodejs.org/download/release/v22.0.0/docs/api/globals.html), and [child processes](https://nodejs.org/download/release/v22.0.0/docs/api/child_process.html). The WebAssembly guide was accessed 2026-11-04. A custom Node build omitting required APIs does not satisfy the documented runtime prerequisites; this does not require purchasing Tier 2 hardware or auditing a native libc ABI for portable WASM.

The existing WASM path's process boundary matters. [Command selection](https://github.com/evanw/esbuild/blob/v0.28.0/lib/npm/node.ts#L69-L77) starts `node <binPath>`, and the [async](https://github.com/evanw/esbuild/blob/v0.28.0/lib/npm/node.ts#L256-L263) and [sync](https://github.com/evanw/esbuild/blob/v0.28.0/lib/npm/node.ts#L386-L396) launch paths do not forward the parent's `process.execArgv`. Direct parent CLI `--jitless` therefore differs from inherited `NODE_OPTIONS=--jitless`. Neither is a newly introduced limitation of the incumbent distribution.

Paper eligibility does not claim the representative WASM semantics/maps/helpers/memory suite has run. It permits those checks under the same standard used for challengers. No new compiler performance measurement is claimed.

## Oxc: native coverage is not the blocker

The [retained 0.157.0 registry manifest](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/distribution-v3/oxc-transform.json) lists every Tier 1 native package, including musl x64/arm64. Its declared engine range is `^20.19.0 || >=22.12.0`. Node 22.0.0 does not satisfy either arm, so this package does not cover the chosen floor.

The floor was chosen before this check because Node 22 is the oldest maintained major, not to match Oxc. Declared incompatibility is enough to stop; bypassing the engine check and trying execution would not establish supported compatibility. Tier 2 WASI and exact native ABI checks cannot repair this failure and were not extended. Existing module/helper blockers remain independent.

## SWC: no reachable fallback, and in-process WASM under jitless

SWC 1.16.21 covers Tier 1 nominal native targets. Its [wrapper source](https://github.com/swc-project/swc/blob/v1.16.21/packages/core/src/index.ts#L26-L43) contains a `require("@swc/wasm")` fallback, but the fallback cannot run on gaps such as NetBSD, OpenBSD, AIX, and SunOS. The wrapper first [re-exports from `./binding` at top level](https://github.com/swc-project/swc/blob/v1.16.21/packages/core/src/index.ts#L15), which the published `index.js` compiles to a top-level `require("./binding")` outside that `try`. When no native or WASI binding loads, [`binding.js` throws](https://github.com/swc-project/swc/blob/v1.16.21/packages/core/binding.js#L318-L347) `Failed to load native binding`, so importing `@swc/core` fails before the fallback block. The WASI package `@swc/core-wasm32-wasi` is not among `@swc/core`'s optional dependencies. Postinstall may install `@swc/wasm`, but that does not make the import succeed. Loading `@swc/wasm` directly from tsx would be a new fallback architecture, which the criteria leave to a separate decision.

Even if the fallback were reachable, it would conflict with `--jitless`. The matching `@swc/wasm@1.16.21` tarball is published with no OS/CPU restriction. Its integrity-verified [initializer](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/distribution-v3/README.md#swc-wasm-initializer) reads `wasm_bg.wasm` at line 765 and executes `new WebAssembly.Module(bytes)` at line 767. Node 22's [V8 flag source](https://github.com/nodejs/node/blob/v22.0.0/deps/v8/src/flags/flag-definitions.h#L1530-L1534) states that `--jitless` implies `--no-expose-wasm`.

On those cells, esbuild runs a child process instead: a native executable on hosts such as NetBSD, OpenBSD, AIX, and SunOS, and a WASM build in a child Node process on Android arm/x64 and OpenHarmony arm64. Neither path needs WebAssembly in the calling Node process. The WASM child still loses WebAssembly under inherited `NODE_OPTIONS=--jitless`, as the probe below shows. SWC's same-process WASM initialization therefore cannot preserve this behavior. No source rewriting, custom native build, new subprocess architecture, or second compiler has been adopted to work around the conflict.

## Node-only discriminating probe

On Node 24.15.0, a small probe tested flag inheritance without loading any compiler:

| Invocation | Parent `typeof WebAssembly` | Fresh child `typeof WebAssembly` |
| --- | --- | --- |
| `node --jitless ...` | `undefined` | `object` |
| `NODE_OPTIONS=--jitless node ...` | `undefined` | `undefined` |

The exact commands and output are retained in the evidence index. This corroborates the process-boundary interpretation on that runtime; it is not a SWC transform probe or cross-platform validation. Earlier shorthand that esbuild's WASM paths simply "have the jitless restriction" omitted this distinction and is corrected in the platform policy.

## Remaining verification boundary

Under revision 3, no challenger passed paper eligibility, so installation, native ABI execution, fallback semantic suites, timing, and memory were gated. [Revision 4](./swc-acceptance-criteria.md) later permitted semantic testing on supported configurations, and [SWC was installed and probed](./swc-loader-evaluation.md) under it. Do not spend effort on Tier 2 native ABI matrices. A future eligible candidate requires exact ABI verification on the seven Tier 1 cells, representative portable-backend checks on Tier 1, and only the documented runtime prerequisites for Tier 2.

Reevaluate when Oxc supports the independently selected Node floor or SWC provides a reachable supported fallback that preserves the jitless contract. If the product changes either requirement for its own reasons, record a new criteria revision before evaluating candidates again. Neither favorable speed nor lack of Tier 2 hardware is a reason to change the contract.

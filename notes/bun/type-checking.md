# Bun type checking

Verified against the [official checking documentation](https://bun.com/docs/runtime/check) on 2026-11-03. This is a living-documentation audit, not a release-pinned source or executable audit. The page does not establish the first release containing every described feature.

## Checking is separate from emission

`bun check` reads TypeScript configuration and reports diagnostics but writes no JavaScript, declarations, maps, or `.tsbuildinfo`. It has no persistent checking cache; each invocation checks the project again. The default is one thread per CPU core, adjustable with `--threads` ([CI behavior](https://bun.com/docs/runtime/check#what-to-expect-in-ci), [compiler differences](https://bun.com/docs/runtime/check#differences-from-tsc)). `bun build` remains a separate emission operation.

The exact TypeScript compatibility target is exposed through `process.versions.typescript`, independent of the project's installed TypeScript package. Matching editor and command-line behavior requires matching that version, not merely using TypeScript 7 somewhere in the project ([editor alignment](https://bun.com/docs/runtime/check#bun-check-and-my-editor-disagree)).

## Intentional differences and dispatch

Referenced projects are read from source without requiring prior declaration builds. File arguments still use project configuration; a references-only configuration is followed automatically. Language-service plugins do not load. These documented differences qualify the page's general claim of reporting the same errors as TypeScript ([differences](https://bun.com/docs/runtime/check#differences-from-tsc)).

A package script named `check` takes precedence over the built-in command. Automation that needs the checker must use `bun check --no-script` ([dispatch rules](https://bun.com/docs/runtime/check#if-packagejson-has-a-check-script)). `bun --check`, `bun test --check`, and `bun build --check` gate their operations on a successful check, but entry-point checking follows static imports and is not equivalent to checking every file selected by a project configuration ([coverage](https://bun.com/docs/runtime/check#what-check-covers)).

No implementation-language, port-lineage, API embedding, or speed claim was independently established by this documentation audit. Do not infer those properties from the presence of an integrated native checker.

## Executable and benchmark evidence limits

The available executable reported `bun --version` as **1.4.2**; `bun check --help` returned `error: Script not found "check"`. Consequently, this executable cannot validate the newer living documentation, and it was not included in the local configuration/performance matrix. This observation does not establish the first Bun release with built-in checking.

The [tsc-rs upstream comparison](../tsc-rs/native-compiler.md#benchmark-comparability) includes Bun, but its Effect row adds a separate diagnostic pass and its non-Effect diagnostics differ. It is third-party workflow evidence, not a release-pinned Bun-versus-TypeScript parity benchmark. No matched Bun peak-memory or per-file Node-hosted transform measurement was established. Bun's integrated checker, Bun's runtime transpilation, and a transformer callable synchronously from Node are three separate boundaries; the checked documentation establishes only the first.

That upstream run identifies Bun as `1.4.4-canary.1+c69a636b9`. On 16 AMD EPYC vCPUs, medians of five warmed runs gave VS Code 2.32 seconds for Bun versus 9.57 for pinned TypeScript 7, and Sentry 6.93 versus 13.49. Bun reported no diagnostics on either, while TypeScript reported 10 and two respectively ([version, timings, and diagnostic differences](https://github.com/pingdotgg/ts-rust/blob/v0.8.0/README.md#L259-L289)). These concrete results support investigating Bun's checker throughput, while also showing why the timings alone cannot establish TypeScript parity.

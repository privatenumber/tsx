# Pre-resolved native gate controls

This is a standalone synchronous per-file API experiment, **not complete tsx integration or a verified production eligibility rule**. It compares native TypeScript stripping with configurable esbuild work, and measures a gate that attempts stripping or selects esbuild using already-resolved policy inputs. It has no loader, resolution, cache, or tsconfig normalization integration. Previous benchmark scripts and evidence remain unchanged.

## Reproduce

Use a Node runtime with `module.stripTypeScriptTypes` and a dependency directory containing esbuild, installed as described in the [parent README](../README.md). No dependencies are installed or modified by this harness.

```sh
node scripts/benchmark/compiler-audit/native-gate/run.mjs DEPENDENCY_DIRECTORY NEW_OUTPUT_JSON smoke
node scripts/benchmark/compiler-audit/native-gate/run.mjs DEPENDENCY_DIRECTORY NEW_OUTPUT_JSON timing
```

`smoke` exercises all 68 case/corpus combinations with one warmup and one single-operation batch. Its times are not performance evidence. `timing` uses five independent processes per combination, 10 warmup operations, and three batches of 30 operations. Workers run sequentially, with case ordering rotated between repetitions. Do not run alongside other measurements.

Output uses exclusive `wx` creation and never replaces an existing result. Invalid CLI arguments, worker failures, runtime mismatches, or incorrect gate counters abort without writing results. Worker failures include an error name, optional error code, and bounded first-line message with path-like strings removed. Raw stack traces and compiler diagnostics are not published.

Workers clear `NODE_OPTIONS`, `NODE_V8_COVERAGE`, and `NODE_COMPILE_CACHE`, and set `NODE_DISABLE_COMPILE_CACHE=1`. Launch the parent without instrumentation too. OS filesystem caches are not cleared.

## Controlled comparisons

The eight scaling inputs contain two deterministic families at 1, 16, 128, and 512 units. Each family repeats the same structure as it grows:

- `functions`: generic typed functions, followed by a sum of calls.
- `type-heavy`: interfaces, utility type aliases, and typed object values, followed by a sum of their IDs.

All scaling inputs are ESM with erasable syntax, explicit effective `verbatimModuleSyntax: true`, and `useDefineForClassFields: true`. Every module exports `result` and `marker`.

Each scaling input runs seven cases:

| Case | Native source URL | esbuild maps | esbuild keepNames |
| --- | --- | --- | --- |
| `node-bare` | No | Not applicable | Not applicable |
| `node-source-url` | Yes | Not applicable | Not applicable |
| `esbuild-full` | Not applicable | External | true |
| `esbuild-map-only` | Not applicable | External | false |
| `esbuild-names-only` | Not applicable | Disabled | true |
| `esbuild-neither` | Not applicable | Disabled | false |
| `gate` | Yes, on success | External on fallback/bypass | true on fallback/bypass |

The four esbuild cases form a 2x2 map/name control. No-map cases are timing controls, **not source-location correctness parity promises**. All esbuild cases use the running Node version as target, `minifyWhitespace: true`, `sourcesContent: false`, the correct synthetic source filename/loader, and the policy's output format and effective compiler options. Scaling output is ESM; the explicit CJS behavior case requests conversion.

Compared with the older [ES2022 adapter](../transform.mjs), these controls change target from ES2022 to the executing Node version, enable whitespace minification, explicitly omit source contents, and vary maps/name preservation independently. The old adapter always requested external maps and `keepNames: true`; its tsconfig options depended on the calling harness. Results must not be combined or described as an isolated change to that adapter.

## Gate policy and behavior checks

The experimental gate attempts synchronous strip mode with a source URL only when the caller supplies unchanged ESM, ESM output, verbatim module syntax, a non-TSX extension, and effective class-field semantics other than explicit `false`. It catches **every** exception from stripping, then lazily loads esbuild and performs the full transform. Bypasses load esbuild without attempting stripping. Successful native paths never load esbuild, including during version metadata collection; package versions are read as JSON after timing.

These are pre-resolved effective inputs, not raw tsconfig values. Omitted-option and target-dependent normalization has not been verified. The supplied criteria do not establish complete production eligibility, module-semantic parity, or compatibility with every tsx option.

Six behavior inputs run only `gate` and `esbuild-full`:

- Enum and parameter-property inputs must attempt stripping, fail, and fall back.
- TSX, non-verbatim policy, and CJS conversion must bypass stripping.
- Effective `useDefineForClassFields: false` must bypass stripping. Its fixture checks an inherited setter call and absence of initialized/uninitialized own fields, preserving esbuild assignment semantics rather than native class-field definition semantics.

Each worker executes its first result as real ESM, or in an isolated CommonJS context for conversion, and asserts both exported values. It asserts the branch plus parser-attempt, native-success, fallback, bypass, esbuild-load, and esbuild-transform counters after the first operation and after all batches. This checks that every measured enum/parameter-property strip failure reaches esbuild and that successful native cases do not initialize esbuild. These bounded cases do not prove every unsupported syntax feature is covered, though the catch has no error-code allowlist.

A separate untimed native fixture asserts that sourceURL-backed execution reports the original synthetic file URL at line 3, column 9. It runs for `node-source-url` and successful native `gate` processes. It does not establish source-map fidelity, name parity, or every source-location edge case for esbuild or native stripping.

## Timing and metadata

- `firstMilliseconds` includes gate/adapter construction and first transform, including lazy native parser initialization or esbuild import/service startup. It excludes Node process launch, corpus generation, runtime validation, and metadata reads.
- `samples` are per-operation batch means after warmup. They include unique comment/filename construction, synchronous transform and gate work, counter increments, and minimal output consumption. Assertions and runtime evaluation are outside timing.
- `processMilliseconds` includes Node launch, first transform, correctness checks, warmup, batches, location fixture, metadata, and owned esbuild service cleanup. It is not cold-transform latency.

Comments and synthetic source URLs/filenames vary per operation to discourage exact-input caches. The first output and every timed result contribute code length and a character to a consumed checksum. Only the first result is executed; subsequent source changes are comments. Counters in JSON cover the first transform, warmup, and batches, excluding the later location fixture.

JSON retains each first-call result and batch mean, settings, gate policy, effective options, package/runtime versions, corpus UTF-8 bytes and SHA-256, hardware metadata, branch/counters, and correctness status. Source filenames are synthetic `/benchmark/native-gate/` paths, never checkout or dependency locations. The runner records environment isolation but does not copy the ambient environment.

For summaries, use the median of batch means within each process, then the median and range across process medians. Keep first-call values separate. This custom harness provides no operation-level latency distribution, confidence intervals, GC control, CPU-frequency control, or memory measurements. Synthetic scaling curves do not establish real-project crossover points. No loader startup, graph traversal, full tsx cache path, cross-platform behavior, full TypeScript compatibility, or production recommendation follows from this experiment.

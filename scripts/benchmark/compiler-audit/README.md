# Compiler audit experiments

The [SWC loader probe](./swc-loader.mjs) compares esbuild and SWC format selection, dynamic imports, and whole-object `import.meta` behavior. Run `node --experimental-vm-modules scripts/benchmark/compiler-audit/swc-loader.mjs DEPENDENCIES OUTPUT_JSON`. Inspect `results[].pass`; the script records failures rather than exiting nonzero. [Pinned evidence and reproduction](./evidence/2026-11-04/swc-semantics/README.md) document the loader-stage stop. The SWC adapter is not validated for the later runtime or timing modes.

The [banner probe](./swc-banner.mjs) tests shared-object identity and user-binding collisions using the same pinned dependencies. The [namespace probe](./oxc-namespace.mjs) reproduces Oxc 0.157.0's warned mutable-export limitation. [Usage collection and classification](./evidence/2026-11-04/usage-sample/README.md) inspect public project manifests and TypeScript syntax without executing project code. These are manually invoked research tools, not production paths.

These probes compare compiler boundaries relevant to tsx. They do not replace tsx's loader suite or the upstream TypeScript conformance suite. Recorded results and interpretation are in [the tooling evaluation](../../../notes/tsx/typescript-tooling.md) and [local measurements](../../../notes/tsx/compiler-measurements.md).

This is an experimental, manually invoked research harness, not a supported benchmark service or CI gate. The [2026-11-03 evidence directory](./evidence/2026-11-03/) contains the five original result JSON files, dependency manifest, installation lockfile, and installation policy file as plain, reviewable files. Their bytes match the original archive; per-file SHA-256 values are in [SHA256SUMS](./evidence/SHA256SUMS). There are no compiler binaries or node_modules. Paths in diagnostics were normalized by the harness; warning process IDs are retained.

The original measurement predates explicit-binary selection. Each pinned compiler manifest has exactly one `bin` entry: `tsc` for `typescript@7.1.0-beta` and `ts70` (TypeScript 7.0.2), `tsrs` for tsrs, `tsc-rs` for tsc-rs, and `tsc-ts` for tsc-ts. Thus the original first-entry lookup selected the same executable as the named lookup. Reverification after the change produced identical cases and all 90 result objects, including full diagnostics, statuses, and emitted declarations. The dead-branch cleanup does not change any accepted benchmark mode.

The repository lint command excludes the evidence directory to preserve captured bytes, including original JSON indentation and package metadata. Validate evidence with its checksums and JSON parsing rather than formatting it. Both VM probe scripts deliberately use experimental module APIs; their invocation must include `--experimental-vm-modules` (the worker runner supplies it automatically).

The timing configurations are not feature-equivalent: only esbuild uses `keepNames: true`, and other backends have not demonstrated equivalent name preservation. All recorded measurements are macOS arm64; the `ps` memory collector is not Windows-compatible. First-call time excludes Node launch, and no acceptable end-to-end startup regression budget is implied.

## Reproduce

For native Node stripping, use the separate [API comparison](./strip-api/README.md) and [cache-controlled startup comparison](./strip-startup/README.md). Their erasable inputs differ from the parameter-property fixture below; compare backends within each experiment, not across the two corpora. The API comparison measures compiler initialization and repeated source transforms. The startup comparison measures complete processes, including loader work and cache writes.

The follow-up [native-gate controls](./native-gate/README.md) measure `sourceUrl`, pre-resolved eligibility and fallback, same-family size sweeps, and independent esbuild map/name settings. The [gate evaluation](../../../notes/tsx/native-gate-evaluation.md) records results on Node 24 and 26 plus the class-field configuration counterexample. This remains a per-file experiment, not an integrated loader fast path.

Run from the repository root with Node 24.15.0 on macOS for the recorded environment. The memory mode uses `ps` resident-set sizes in KiB. Install dependencies outside the repository so the experiment does not change tsx's dependency graph:

```sh
audit=$(mktemp -d)
printf '{"private":true,"type":"module"}\n' > "$audit/package.json"
pnpm --dir "$audit" add --ignore-scripts --save-exact typescript@7.1.0-beta tsrs@0.20.1-ts7.1.0-beta tsc-rs@0.8.0 tsc-ts@0.1.0 ts70@npm:typescript@7.0.2 esbuild@0.28.0 oxc-transform@0.157.0
node scripts/benchmark/compiler-audit/run.mjs "$audit" "$audit/parity.json" parity
node --experimental-vm-modules scripts/benchmark/compiler-audit/loader.mjs "$audit" "$audit/loader.json"
node scripts/benchmark/compiler-audit/checker.mjs "$audit" "$audit/checker.json"
node scripts/benchmark/compiler-audit/run.mjs "$audit" "$audit/timing.json" timing
node scripts/benchmark/compiler-audit/run.mjs "$audit" "$audit/memory.json" memory
```

Keep the generated lockfile with any result archive. Timing and memory experiments must run sequentially on an otherwise quiet machine. Do not run competing benchmark processes. The scripts leave their synthetic checker and loader fixtures in the temporary dependency directory for inspection.

## What each command measures

- `parity`: 16 selected fixtures, three targets, two module formats, five backends. Executes emitted JavaScript in an isolated VM context. Records runtime values, diagnostics, and basic map shape. A failed TypeScript-style expectation is not necessarily a tsx regression: metadata is not an esbuild feature, and ESNext can deliberately preserve syntax Node does not support.
- `loader`: tests `.ts`, `.mts`, and `.cts` export behavior against the requested format, captures dynamic-import and `import.meta` output, and checks a real Node stack trace against original source line 3. Captured output is evidence for module lowering, not an end-to-end resolution test.
- `checker`: 18 separate tsconfig cases across five native CLI packages. Uses `--singleThreaded`; retains diagnostic text, codes, exit statuses, and emitted declarations. `ts70` is the TypeScript 7.0.2 oracle for tsc-ts. tsc-rs targets a different development revision, so differences from the beta would need confirmation against its own pin.
- `timing`: seven sequential, rotated-order runs per backend/format. Each fresh process measures module loading, client startup, and first transform, then five batches of 100 distinct transforms. The first-transform timer starts after harness imports; it excludes Node process launch. `processMilliseconds` includes launch, every batch, and cleanup, so it is not a cold-transform metric. Summaries discard the first batch, take the median of four batch means per process, then the median of seven processes.
- `memory`: a separate fresh process for each backend/format performs 5,000 distinct transforms. Samples summed RSS for the Node process and descendants after each 1,000 transforms, excluding the sampling `ps` process. Shared pages can be counted twice; transient peaks can be missed. This is neither PSS nor peak memory. There is one run per backend/format and no forced GC.

The timing source is 8,379 bytes: 80 exported classes with parameter properties and methods. Output is ES2022 with source maps; filenames and trailing comments change per invocation. esbuild uses `keepNames: true`, as tsx does. Native compiler adapters use numeric API enums and include source text in maps. Oxc maps configuration manually and has no CJS emitter; its CJS probes intentionally expose that limitation, and its timings exclude CJS. No helper packages are supplied to the VM, so unexpected runtime imports fail rather than silently changing the self-contained-output requirement.

These are synchronous API measurements on one synthetic source shape. They do not measure async throughput, disk caches, a real module graph, project checking, function-name parity, all JSX modes, map composition, every supported Node version, or installation across operating systems. API clients are closed after each worker; watch-mode registration and teardown are not exercised.

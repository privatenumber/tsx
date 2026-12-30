# Compiler audit baseline

Verified 2026-11-03 with esbuild 0.28.0 on Node 24.15.0/macOS arm64. The [shared experiment](../../scripts/benchmark/compiler-audit/README.md) uses synchronous transformation, source maps, and `keepNames: true`. Its role in cross-tool evaluation is described in the [tsx assessment](../tsx/typescript-tooling.md).

On the 8,379-byte ES2022 input, first/warmed transformations measured 32.33/1.391 ms for ESM and 32.25/1.446 ms for CJS. Process-tree RSS was 233.7/315.7 MiB after 1,000/5,000 ESM transforms and 231.8/318.9 MiB for CJS. This includes Node and compiler descendants; it is checkpoint RSS, not peak memory. See [sampling and comparison](../tsx/compiler-measurements.md).

The runtime fixtures observe decorator metadata as `"none"` and dependency evaluation for a qualified import alias as `loads = 1`. ESNext preserves standard decorator syntax that Node rejects. Other selected fixtures pass at ES2015 and ES2022. The [comparison matrix](../tsx/compiler-measurements.md) interprets these observations across tools.

The loader probe confirms output format wins over `.mts`/`.cts` names and dynamic `import()` remains in CJS. Bare esbuild replaces CJS `import.meta` with an empty object and warns. A thrown error maps to original source line 3 in both formats. These findings cover selected transform behaviors, not every API option or source-map case.

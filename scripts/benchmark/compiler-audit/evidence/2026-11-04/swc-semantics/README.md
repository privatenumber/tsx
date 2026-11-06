# SWC semantic probe evidence

Collected 2026-11-04, after revision 4 commit `e25fb35`. Native `@swc/core@1.16.21` and `esbuild@0.28.0`, Node 26.13.0, macOS arm64. This is correctness evidence, not a benchmark. No fallback compiler was installed or executed.

## Reproduce

Copy this directory's `package.json` and `pnpm-lock.yaml` to an empty dependency directory. Run `corepack pnpm@12.15.0 install --ignore-scripts --frozen-lockfile` there. This runs that pnpm version without changing the manifest or installing first. The recorded original install used `pnpm install --ignore-scripts` and generated that lockfile. Native optional packages were available without package lifecycle scripts; this does not validate normal postinstall or fallback installation.

Run from the repository root with Node 26.13.0:

```sh
SWC_NATIVE_BINDING_CACHE="$DEPENDENCIES/native-cache" node --experimental-vm-modules scripts/benchmark/compiler-audit/swc-loader.mjs "$DEPENDENCIES" "$OUTPUT"
```

The dependency and output paths are caller-supplied. `/audit/entry.*` paths inside results are synthetic source identities. The harness records emitted code, maps, diagnostics, expected values, observed values, and errors. JSON omits `undefined` object fields and converts array `undefined` values to `null`; assertion messages preserve the `undefined` mismatch. The script records failing rows without a nonzero exit status; inspect `results[].pass` rather than treating process exit as a semantic pass.

## Runs and limitations

1. `loader-node26.json`: initial run. esbuild 36/36, SWC 28/36. The format probe checked execution but did not assert the exported value.
2. `loader-node26-exports-verified.json`: despite its filename, this run contains a defective export assertion. It checked `exports.value`, which misses esbuild's reassigned `module.exports`. The three baseline format failures are harness errors, not compiler failures. SWC's eight meta failures remain.
3. `loader-node26-final.json`: reads `module.exports.value`, with the initial alias correctly linked. esbuild 36/36, SWC 28/36. This is the authoritative run. Repetition corrected a harness gap and then a demonstrated assertion defect; it did not change the semantic expectation to obtain a pass.

The final harness also removes unused decorator/runtime configuration from the initial adapter. The loader sources contain no decorators, fields, or JSX. Later runtime, map, helper, memory, and timing stages stopped at the loader failure. No checks on Node 22 or 24 or other hosts are claimed.

`swc-source-ranges.json` records the inspected line ranges with each file's full-source SHA-256, repository, path, and release tag. It does not copy the Apache-2.0 source. Read each range with `gh api 'repos/swc-project/swc/contents/PATH?ref=v1.16.21' --jq .content | base64 -d`. Options and the expression-cloning implementation were inspected before execution. The [interpretation](../../../../../../notes/tsx/swc-loader-evaluation.md) links each claim to its source.

`SHA256SUMS` covers retained evidence. `harness-sha256.json` identifies the final adapter and loader script. Verify evidence with `shasum -a 256 -c SHA256SUMS` from this directory.

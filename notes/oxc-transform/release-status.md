# Oxc transform 0.157.0

Verified 2026-11-03 against `crates_v0.157.0`, including selected runtime probes of the published `oxc-transform@0.157.0` package.

## Node engine range

Verified 2026-11-04: `^20.19.0 || >=22.12.0` is deliberate, not merely an unexplained convention. [Upstream #13879](https://github.com/oxc-project/oxc/pull/13879), merged as `b52389a5691e682aa198ba3b1aa27d75bee552f0`, says the range supports "require(ESM) for lazy-loading ESM modules without async". It changed eight manifests after [the transformer/minifier ESM conversion](https://github.com/oxc-project/oxc/pull/13349).

The [release manifest](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/napi/transform/package.json#L33-L35) declares `"type": "module"` and `"main": "index.js"`. The [generated entry](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/napi/transform/index.js#L5-L8) imports `createRequire` and uses it for native/CommonJS loading. The [retained published manifest](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/distribution-v3/oxc-transform.json) routes Node/import/default export conditions to the ESM entry. A synchronous CommonJS consumer therefore needs `require(ESM)` to load that entry; the internal `createRequire` does not convert the entry itself to CommonJS.

Whether earlier 22.x ESM consumers face additional native/runtime requirements is not established. The rationale alone does not establish supported compatibility outside the declared range, and no earlier-minor runtime execution was performed for this inquiry.

## Public transform boundary

The public API provides sync and async per-file transformation. `TransformOptions` controls parsing, TypeScript, JSX, target lowering, plugins, helpers, and source maps, but exposes no general ESM-to-CommonJS output selection. `sourceType` selects parsing mode, not an output module format ([declarations](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/napi/transform/index.d.ts#L475-L650)). The separate module-runner API is explicitly deprecated with the warning "Only works for Vite"; it is not a Node CommonJS emitter ([declarations](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/napi/transform/index.d.ts#L313-L370)).

Helper loading still distinguishes runtime imports from `@oxc-project/runtime`, a global `babelHelpers` object, and an unimplemented inline mode ([implementation](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/crates/oxc_transformer/src/common/helper_loader.rs#L1-L110)). A native transformer does not by itself make emitted helper dependencies self-contained.

## Distribution changes

The package requires Node `^20.19.0 || >=22.12.0` ([manifest](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/napi/transform/package.json)). The changelog records threadless WASI builds in 0.152.0 ([changelog](https://github.com/oxc-project/oxc/blob/crates_v0.157.0/napi/transform/CHANGELOG.md)). That adds a distribution option; it does not lower the declared Node requirement or establish fallback performance.

## Evidence limits

The earlier [module-output](./commonjs-output.md) and [helper](./generated-helpers.md) findings remain supported by the 0.157.0 public interface and source. The older detailed diagnostic, map-composition, and function-identity suites were not rerun in full. No installation-platform matrix was run.

## Local transform evidence

The [reproducible 0.157.0 probes](../tsx/compiler-measurements.md) passed 10/16 TypeScript-style ESM expectations at ES2015 and 12/16 at ES2022/ESNext. All requested-CJS cases retain ESM syntax. Mutable namespace exports return 1 instead of 2 after an exported increment function runs. Standard decorator syntax remains. Legacy decorators and metadata introduce runtime helpers at every tested target; define-style public fields and private fields also require helpers at ES2015. These four fixtures fail with `Unexpected runtime dependency` because the self-contained-output harness deliberately does not supply helpers. These are distinct semantic, syntax, and helper-dependency failures, not interchangeable missing-feature counts.

The [standalone namespace reproduction](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/oxc-namespace/result.json), rerun on 2026-11-04 with native 0.157.0 and Node 26.13.0/macOS arm64, confirms `expected: 2`, `actual: 1`. The API also emits `Warning: Namespaces exporting non-const are not supported by Oxc`. Its linked [documentation](https://oxc.rs/docs/guide/usage/transformer/typescript.html#partial-namespace-support), accessed the same day, explicitly excludes exported `let`/`var`. This is a documented TypeScript compatibility gap. It is independent of CommonJS output and remains relevant under ESM-first loading.

Two further 0.157.0 differences surfaced in the [ESM-first experiment](../tsx/esm-first-experiment.md), verified on 2026-11-06 with Node 24.15.0:

- `jsx: { runtime: 'classic', pragma: 'h', pragmaFrag: 'null' }` on `<>hi</>` emits `h(React.Fragment, null, "hi")` with no diagnostic. Oxc silently replaces the `null` fragment factory with its default. With the same factory settings, TypeScript 5.5.2 `transpileModule` and esbuild 0.28.0 both emit `h(null, null, "hi")`.
- With `sourcemap: true`, `export const named: string = (function named() {}).name;` produces a map whose `names` array is empty. esbuild 0.28.0 records `["named"]` for the same input.

The adapter explicitly maps `useDefineForClassFields`, `verbatimModuleSyntax`, legacy decorators/metadata, and classic JSX factory options. Oxc is a transformer rather than a checker, so strict null checking, declaration diagnostics, and project-resolution parity do not follow from this API. One mapped throw resolves to original source line 3 under Node in ESM mode; this does not prove complete source-map composition.

On the 8,379-byte ES2022 fixture, first/warmed ESM transformation measured 3.70/0.131 ms. Process RSS grew from 53.5 to 57.2 MiB between 1,000 and 5,000 transforms. These measurements cover only the exposed transform operation. See the [tsx assessment](../tsx/typescript-tooling.md) for integration conclusions.

The `class-assign` fixture passed at ES2015, ES2022, and ESNext: the observed value was `[1, false]`, meaning the inherited setter ran once and the instance had no own `x` property. This verifies the adapter's assignment behavior for that fixture even at ES2022; it does not establish that every class-field case behaves the same.

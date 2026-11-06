# SWC 1.16.21 loader semantics

**Two tested mappings fail different parts of tsx's CommonJS `import.meta` contract.** Object-literal substitution breaks shared identity and mutation; the later [banner-bound identifier mapping](./swc-banner-evaluation.md) restores those but fails the existing shadowing case and two additional binding-collision cases. The four historical `.cts` failures are now classified as incidental empty-object behavior, permitted to become Node-aligned rejection in the next-major audit. Do not summarize the historical 28/36 score as eight outstanding compatibility blockers or as proof that every SWC integration fails.

The [revision 4 policy](./swc-acceptance-criteria.md) was committed as `e25fb35` before installation or execution. This is a standalone compiler-boundary probe, not tsx loader integration or a cross-platform pass. esbuild 0.28.0 is the contemporaneous baseline. Raw outputs, options in the harness, dependency pins, upstream source ranges with hashes, and checksums are [retained together](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/swc-semantics/README.md).

## Supported option mapping

Sources were inspected at `v1.16.21` before execution; the release resolves to `836adfa15847a48e5649a429426e4a9a6d62af0a`. The [SWC reference](../swc/loader-semantics.md) records the expression-cloning mechanism. No SWC plugins, source rewriting, output surgery, or second compiler are used.

| Contract | SWC option and pinned evidence |
| --- | --- |
| Caller selects ESM or CJS regardless of extension | `module.type: "es6"` or `"commonjs"`; [types](https://github.com/swc-project/swc/blob/v1.16.21/packages/types/index.ts#L1373-L1383) |
| Native dynamic import in CJS | `module.ignoreDynamic: true`; [types](https://github.com/swc-project/swc/blob/v1.16.21/packages/types/index.ts#L1361-L1366), [transform condition](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc_ecma_transforms_module/src/common_js.rs#L159-L170) |
| Preserve meta for caller-owned replacement | `module.preserveImportMeta: true`; [CJS implementation](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc_ecma_transforms_module/src/common_js.rs#L203-L290) |
| Inline helpers, retain class names | `jsc.externalHelpers: false`, `jsc.keepClassNames: true`; [types](https://github.com/swc-project/swc/blob/v1.16.21/packages/types/index.ts#L632-L645). These settings do not establish helper or name parity. |
| Whole-expression replacement | `jsc.transform.optimizer.globals.vars["import.meta"]` contains the JSON object expression; [types](https://github.com/swc-project/swc/blob/v1.16.21/packages/types/index.ts#L1148-L1184), [dotted-key parsing](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc/src/config/mod.rs#L2360-L2389), [replacement](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc_ecma_transforms_optimization/src/inline_globals.rs#L66-L81) |

The [adapter](../../scripts/benchmark/compiler-audit/transform.mjs) disables external config discovery and requests maps with source content. Its SWC branch currently serves loader probes only; it is not a validated runtime-fixture or timing adapter. The test uses ES2022 output. No source-content or map-location pass is claimed.

tsx [defines the complete meta object for CJS `.ts`/`.mts`](../../src/utils/transform/index.ts#L110-L120), including the URL query and runtime-dependent path properties. `.cts` does not receive that override, so esbuild's CJS lowering provides the empty-object behavior. `.cjs` is not passed through esbuild at all. The probe reproduces that distinction. It tests query preservation, whole-object use, computed properties, identity, and mutation, not just a literal `.url` access.

## Observed results

The final run has 36 cases per backend: six probes, three source extensions, and two output formats. esbuild passes all 36. SWC passes 28 and fails eight:

- CJS `.ts` and `.mts`: object identity and mutation fail, four cases total.
- CJS `.cts`: four meta probes fail to parse because `import.meta` remains in emitted CommonJS.
- All six format/export cases and six dynamic-import cases pass for both backends. ESM's 18 cases pass for both. ESM meta values are provided by the VM host, so these results establish preservation, not Node host initialization.

For `globalThis.audit = import.meta === import.meta`, esbuild emits a shared binding and returns `true`. SWC emits two object literals and returns `false`. For `const meta = import.meta; meta.audit = 3; globalThis.audit = import.meta.audit`, esbuild returns `3`; SWC returns `undefined`. Both emitted outputs are retained. The source explains the result: `*expr = value.clone()` replaces each occurrence independently.

The `.cts` failure is specific to the tested preservation setting. SWC's default CJS transform handles selected members (`url`, `resolve`, `filename`, `dirname`, `main`), but its [match handles member expressions rather than bare meta objects](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc_ecma_transforms_module/src/common_js.rs#L203-L290). That default is not equivalent to tsx's whole-object and empty-object rules. The shared-object failure in `.ts`/`.mts` is sufficient to stop regardless of how `.cts` options are changed.

## Integration boundary and disposition

The [banner follow-up](./swc-banner-evaluation.md) later tested a shared variable declared in tsx's existing wrapper. It restored identity and mutation but failed on binding collisions. A correct design needs compiler-controlled name hygiene or an equivalent collision-safe mechanism. The global-expression pass does not provide one, and the types describe minifier `preamble` as [currently a no-op](https://github.com/swc-project/swc/blob/v1.16.21/packages/types/index.ts#L141-L144), so `preamble` is not an established injection API.

These results reject the tested mappings, not every possible SWC integration. Reopen the loader gate with a supported collision-safe replacement mechanism, a release that changes this behavior, or an explicitly approved integration design. A custom source transform or plugin is outside the current evaluation constraint.

The runtime matrix, name/serialization/interop checks, map composition, generated helper inventory, memory, and timing were not run. No helper-completeness claim is made. The Tier 2 fallback blocker remains unaccepted because the semantic prerequisite for weighing it did not pass.

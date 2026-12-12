# Transform backend

The transform-backend contract owns tsx's per-file integration semantics and backend re-verification requirements. Upstream implementation evidence belongs to the corresponding tool folder.

## Current integration boundary

tsx uses esbuild's per-file APIs with CommonJS options in `transformSync()` and ESM options in `transform()` ([CJS path](../../src/utils/transform/index.ts#L60-L94), [ESM path](../../src/utils/transform/index.ts#L142-L180)). The target is the running Node version ([configuration](../../src/utils/transform/get-esbuild-options.ts#L7-L13)); cache keys include source identity, transform options, esbuild version, and dynamic-import transformer version ([sync key](../../src/utils/transform/index.ts#L108-L114), [async key](../../src/utils/transform/index.ts#L155-L160)).

The shared configuration enables source maps, whitespace minification, and `keepNames` without identifier or syntax minification ([options](../../src/utils/transform/get-esbuild-options.ts#L21-L50)).

## Backend migration contracts

A transform backend can differ in emitted text, source-map names, helper spelling, and property insertion order. tsx preserves runtime behavior, not generated-byte equality. The executable contracts belong in the test suites named below; this note records why a backend replacement must continue to run them.

- Loader-selected CJS or ESM mode is authoritative. A backend must not let a filename extension or its own package-scope lookup override Node's format classification or tsx's compatibility policy ([Node integration](./node-integration.md#native-typescript-integration), [TypeScript filename behavior](../typescript/transpilation.md#options), [CommonJS mode contracts](../../tests/specs/commonjs-mode-contracts.ts)).
- CJS output must preserve tsx's `import.meta` object contract without colliding with user bindings, and must preserve native `import()` rather than lowering it to a compatibility helper ([transform tests](../../tests/specs/transform.ts), [CJS default-import policy](./cjs-default-import-interop.md)).
- Transformed CJS must remain readable by Node's preparse step so ESM named imports, namespaces, and `require(esm)` keep their Node-defined behavior. This includes the `module.exports` escape hatch without changing ordinary CJS data properties that happen to use that key ([Node integration](./node-integration.md#cjsesm-interop), [version-sensitive tests](../../tests/specs/version-sensitive.ts)).
- JSON loading must expose the default export and all JSON object keys as named exports. Generated bindings must not collide with JSON keys ([smoke tests](../../tests/specs/smoke.ts)).
- The extension hook must compose with existing `require.extensions` users exactly once and must preserve synthetic module support used by coverage tools ([API tests](../../tests/specs/api.ts)).
- Source-map composition must preserve original source identity and observable stack locations. A backend-specific map structure, names array, or generated column is not itself a runtime contract ([transform tests](../../tests/specs/transform.ts), [CLI tests](../../tests/specs/cli.ts)).
- The [inline source-map prefix](../../src/source-map.ts) belongs to transformed user code. Keep its leading newline separate: a minifier can emit a literal newline inside a template string, leaving `//# sourceMappingURL=data:` at the start of a line in tsx's own bundle. Tools scanning for directives can then try to decode an incomplete map and [hide the application error](https://github.com/privatenumber/tsx/issues/877). The [bundle regression test](../../tests/specs/transform.ts) checks the minified files because runtime map tests alone cannot catch this.
- Cache keys must include every input that changes emitted output, including backend identity and version, normalized compiler options, and tsx post-transform versions ([transform cache tests](../../tests/specs/transform-cache.ts)).
- The normal JavaScript CLI path must not initialize a transform backend that it does not need. Backends that own native processes must also have an explicit process-exit cleanup boundary ([CLI tests](../../tests/specs/cli.ts), [TypeScript API lifecycle](../typescript/native-api.md#cleanup-and-failure-boundaries)).

## Transform selection

The CommonJS extension hook transforms TypeScript-family files and JavaScript with static ESM syntax; `.cjs` receives only the targeted dynamic-import rewrite ([extensions](../../src/cjs/api/module-extensions.ts#L17-L29), [selection](../../src/cjs/api/module-extensions.ts#L155-L205)). The ESM hook transforms TypeScript formats and TypeScript-extension URLs, conditionally transforms CommonJS source for interop, and otherwise limits JavaScript changes to dynamic-import rewriting ([async path](../../src/esm/hook/load.ts#L289-L429), [sync path](../../src/esm/hook/load.ts#L486-L577)).

## Backend capability matrix

| Path | Import elision | Function identity | Role |
| --- | --- | --- | --- |
| [esbuild](../esbuild/import-elision.md) | Removes unused qualified aliases but retains originating external imports | [`keepNames`](../esbuild/function-identity.md) restores renamed symbols through module-scoped helpers | Current general backend |
| [Oxc transform](../oxc-transform/import-elision.md) | Cascades type-only status to originating imports by default | [Ordinary transform](../oxc-transform/function-identity.md) avoids name-restoration helpers; downleveling can add root-scope helpers | Blocked general-backend candidate |
| [TypeScript](../typescript/import-elision.md) | Cascading elision uses one-file binding/reference analysis | Not evaluated as a runtime backend | Semantic reference |
| [Node stripping](../node/type-stripping.md) | Rejects non-erasable import aliases | Erasure-only path does not lower supported syntax | Gated fast path only |

## TypeScript native candidate gates

The [tooling landscape](./typescript-tooling.md) covers the November 2026 release audit. The detailed TypeScript references below retain their stated source versions; they are integration requirements, not proof that a beta adapter has passed them.

TypeScript's native API is an evaluated backend candidate, not the current tsx transform path. Its compiler behavior, process model, and package constraints are recorded in [`notes/typescript/`](../typescript/README.md). A future integration must satisfy these tsx-owned gates before replacing the current backend.

| Gate | Status | tsx requirement |
| --- | --- | --- |
| Process lifecycle | Adapter required | Reuse an API client across transforms, close it at process exit, and verify that normal JavaScript startup remains lazy ([API lifecycle](../typescript/native-api.md#cleanup-and-failure-boundaries)) |
| Filename and module mode | Adapter required | Preserve loader-selected format when TypeScript uses filename extensions to select parsing or emit behavior ([transpilation](../typescript/transpilation.md#options)) |
| Compiler options | Adapter required | Normalize tsconfig values at the backend boundary and make explicit CJS/ESM mode win over incompatible project options ([transpilation](../typescript/transpilation.md#options)) |
| Dynamic import and `import.meta` | Adapter required | Preserve Node runtime semantics before applying tsx's CJS compatibility transforms ([CJS default-import policy](./cjs-default-import-interop.md)) |
| CJS namespace and `require(esm)` interop | Adapter required | Keep Node preparse and accessor/data-property distinctions intact ([Node integration](./node-integration.md#cjsesm-interop)) |
| JSON exports | tsx-owned transform required | Emit default and arbitrary named JSON exports without relying on compiler output |
| Source maps and diagnostics | Composition required | Compose backend and tsx transforms, then preserve observable locations and loader-facing error contracts ([transpilation diagnostics](../typescript/transpilation.md#diagnostics)) |
| Distribution | Verify per release | Confirm optional native packages cover tsx's supported platforms and that unsupported installations fail clearly ([native distribution](../typescript/native-distribution.md)) |
| Performance | Measure in tsx | Use tsx startup and module-graph benchmarks; project-build speedups do not establish per-file runtime performance ([native performance](../typescript/native-performance.md#programmatic-api-benchmark-scope)) |

## Oxc candidate gates

The [0.157.0 audit](../oxc-transform/release-status.md) rechecks module output, helpers, and the Node engine floor. The semantic, diagnostic, and map probes linked below retain their older version scope and were not rerun for 0.157.0.

| Gate | Status | Evidence |
| --- | --- | --- |
| Distribution | Blocked | Node engines, native targets, and fallback behavior do not cover tsx's package contract ([distribution](../oxc-transform/distribution.md), [tsx engines](../../package.json#L71-L76)) |
| Module output | Blocked | Public NAPI preserves ordinary ESM and exposes no complete ESM-to-CJS output ([module output](../oxc-transform/commonjs-output.md)) |
| Helpers | Blocked | Runtime-helper resolution is not guaranteed from arbitrary user files; external mode requires a global, and inline mode is unavailable ([helpers](../oxc-transform/generated-helpers.md)) |
| Runtime semantics | Blocked | Stage 3 decorators and namespace behavior do not satisfy the current contract ([compatibility](../oxc-transform/semantic-compatibility.md)) |
| Configuration | Partial | Filename, target, JSX, decorator, class-field, and import-elision options require a tsx-owned adapter ([configuration](../oxc-transform/configuration.md)) |
| Diagnostics | Blocked before adapter | CommonJS `import.meta` can retain a stale parser error after replacement; resolve source-type/pre-parse behavior before converting remaining severity `Error` results to fatal failures ([diagnostics](../oxc-transform/diagnostics.md)) |
| Source maps | Adapter required | Normalize the parsed v3 map and remove `sourcesContent` outside coverage/debugger mode ([source maps](../oxc-transform/source-maps.md), [tsx policy](../../src/utils/transform/get-esbuild-options.ts#L21-L32)) |

## Current compatibility boundaries

Qualified import-equals aliases are removed by esbuild, but their originating external imports remain ([esbuild analysis](../esbuild/import-elision.md)); current CommonJS output therefore retains module evaluation, while ESM output can retain named-export validation for bindings used only by erased TypeScript syntax.

tsx enables esbuild's `keepNames`, whose restoration calls depend on a module-scoped helper ([esbuild identity](../esbuild/function-identity.md)); a transformed function containing nested restoration calls is not self-contained when serialized without its enclosing module.

## Invariants

- Evaluate backends in per-file, external-module mode; bundle-only output does not establish loader compatibility.
- Target the running Node version so supported syntax is not lowered unnecessarily.
- Preserve observable function and class names; disabling name preservation is not a default fix.
- Current-target TypeScript transformation must not add free helper dependencies to otherwise self-contained functions.
- A replacement backend must match TypeScript's default cascading elision, including removal of an emptied import and its side effects; explicit/verbatim imports preserve runtime intent.
- Keep public configuration backend-neutral; do not expose backend escape hatches or make cache settings alter semantics.
- Do not add library detection, output regexes, helper surgery, or a second parser to patch one backend gap.
- Select native stripping only when a gate proves equivalent behavior; gate misses fall back to the configured transform backend.
- Validate source maps through observable locations instead of generated byte equality.
- Preserve CJS hook composition and synthetic-module support when a backend changes generated output or compile dispatch.
- Keep backend process creation lazy for paths that do not transform TypeScript, and close owned backend resources at process exit.

## Native strip gate

A native-stripping path is eligible only through Node's public `stripTypeScriptTypes()` in explicit strip mode when the file needs no module conversion, the applicable tsconfig enables `verbatimModuleSyntax`, and the original URL is supplied as `sourceUrl`; every throw falls back to the configured transform backend ([Node contract](../node/type-stripping.md), [TypeScript contract](../typescript/type-stripping.md)). Qualified import-equals, TSX, and transform-required syntax are never native-fast-path eligible.

These are necessary conditions, not a complete proof of equivalence. The effective class-field mode must also retain native define semantics. In particular, `useDefineForClassFields: false` must bypass stripping: stripping succeeds but does not perform the assignment-style lowering required by that configuration. The [gate evaluation](./native-gate-evaluation.md#class-field-correctness) reproduces inherited-setter and uninitialized-field differences on Node 24 and 26. Resolve effective compiler options before gating; an omitted raw option is not proof of its effective value when tsconfig defaults or inheritance apply. A speed/size policy cannot replace this semantic condition.

Stripping success is not a JavaScript-runtime compatibility check. Standard decorators and auto-accessors survive stripping but fail to parse on Node 24.15.0 and 26.13.0; esbuild lowers them for those targets. Exclude transform-required JavaScript as well as non-erasable TypeScript. The [lowering probes](./native-gate-evaluation.md#additional-eligibility-gap-javascript-lowering) demonstrate why catching only `stripTypeScriptTypes()` errors is insufficient. Runtime parse/evaluation retries would require a separate design rather than an implicit exception to the no-second-parser invariant.

## Re-verification matrix

| Contract | Required coverage | Reverify when |
| --- | --- | --- |
| Import elision | ESM/CJS; type-only/runtime-use twins; explicit side-effect assertion | Backend or import analysis changes |
| Name preservation | Unchanged and collision-renamed function/class names | Renamer or name policy changes |
| Fresh-realm execution | Nested arrow, function, and class serialized into `node:vm` | Backend, target, or helper changes |
| Module output | Async ESM, sync ESM, sync CJS, `import.meta`, dynamic import, loader-selected format | Backend replacement |
| CJS hook composition | append-transform/nyc ordering and synthetic modules | Backend or extension-handler changes |
| JSON exports | Default export, arbitrary keys, and generated-name collisions | Backend or JSON transform changes |
| Source maps | Sync/async maps plus stack line and column | Backend or map composition changes |
| Syntax/config | JSX factories, decorators, `allowJs`, tsconfig inclusion | Syntax or config adapter changes |
| CJS/ESM interop | Namespace shape, preparse annotations, `require(esm)`, sync/async hooks | Backend or Node gate changes |
| Native fast path | Unsupported syntax falls back; supported output is behaviorally equivalent | Every supported Node major |
| Operational fit | Lazy JavaScript startup, backend process cleanup, package size, install/build smoke across supported platforms | Backend dependency or packaging changes |

## Non-goals

- Guarantee arbitrary `Function.prototype.toString()` portability after required syntax lowering introduces external helpers.
- Treat a backend-specific option or partial prepass as a substitute for the full backend contract.

# Single-file transpilation

Version scope: August 2026 source audit at `8ac035a394c79e693a3a7d74cb170448503ee894`. See [TypeScript 7.1 beta](./v7.1.md) for the beta's rechecked single-file dispatch and program boundary; the detailed option and diagnostic audit below remains scoped to the older source.

The native API exposes string and file forms of `transpileModule` and `transpileDeclaration` through both sync and async clients ([sync surface](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/src/api/sync/api.ts#L204-L294)). Each call sends source and options to the Go process, which creates a synthetic one-file filesystem and a normal compiler `Program`, then captures emit output in memory ([implementation](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L116-L257)). Calls do not reuse a program, module graph, or semantic state from prior transpilation requests.

## Options

The API accepts `compilerOptions`, `fileName`, and `reportDiagnostics`. It clones the supplied compiler options before normalization ([options and clone](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L22-L43), [clone](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L116-L123)).

Both operations clear incremental, composite, output-path, project-resolution, type-root, and no-emit settings that do not apply to isolated in-memory output. They force `noCheck`, `noResolve`, and `allowNonTsExtensions`, and force `isolatedModules` unless `verbatimModuleSyntax` already makes it redundant ([normalization](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L125-L160)).

`transpileModule` forces `declaration: false`, `declarationMap: false`, and `noLib: true`. `transpileDeclaration` instead forces `declaration`, `emitDeclarationOnly`, `isolatedDeclarations`, and a library ([mode options](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L162-L179)). Declaration transpilation uses a minimal synthetic library defining core primitives, `Array`, and part of `Symbol`; it does not load the complete target library, so inference involving other built-ins can differ from full-program declaration emit ([barebones library](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L49-L74)).

If `fileName` is absent, the input is named `module.tsx` when a JSX emit mode is configured and `module.ts` otherwise. An explicit extension controls parser and module-format behavior ([filename selection](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L181-L195)). Because the synthetic filesystem contains no package manifest, extension-driven `.mts` and `.cts` behavior is available, but surrounding `package.json#type` inference is not.

## Emit

Module kind, target, JSX, decorator, class-field, helper, import-elision, and comment behavior use the ordinary compiler pipeline. The API test verifies that CommonJS mode rewrites an exported binding to `exports.x` in both string and file forms ([test](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/test/sync/api.test.ts#L282-L306)). Module resolution is disabled, but syntax transformation and local reference analysis still run.

The writer accepts one primary output and one external map. Files ending in `.map` become `sourceMapText`; the other output becomes `outputText` ([capture](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L224-L253)). `sourceMap: true` therefore returns a separate JavaScript map, while `inlineSourceMap` embeds its map in `outputText`. `declarationMap` can produce `sourceMapText` for declaration transpilation but is forced off for JavaScript transpilation.

The native transpile baseline runner covers TypeScript-family and JavaScript-family extensions, independent units from multi-file cases, JavaScript and declaration emit, and source-map option combinations ([runner](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/testrunner/transpile_runner.go#L16-L187)). The JavaScript-facing API tests are narrower smoke tests and do not independently lock every module, JSX, decorator, target, or map combination.

## Diagnostics

With `reportDiagnostics: true`, transpilation collects syntactic diagnostics, config parsing diagnostics, and program diagnostics. It does not collect ordinary semantic diagnostics because `noCheck` is forced ([collection](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L211-L218)). Emit diagnostics are appended regardless of `reportDiagnostics`, which is especially relevant to `isolatedDeclarations` errors ([emit diagnostics](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/tsc/internal/transpile/transpile.go#L237-L244)).

The API returns diagnostics rather than throwing for ordinary invalid input. A compiler panic, native process exit, callback failure, or protocol failure instead becomes a transport failure and leaves no documented recovery path on the existing client instance.

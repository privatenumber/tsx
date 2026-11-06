# Public tsx usage sample

**This pilot does not estimate how many tsx users run TypeScript as CommonJS.** It covers 20 public repositories. In 18, the selected manifest declares `"type": "module"`. The other two omit `type`, and none declares `"commonjs"`. All 20 have ESM syntax in at least one sampled `.ts` file. The main finding: neither the root manifest `type` nor TypeScript syntax shows whether tsx actually executes files as CommonJS.

## Protocol

The protocol was drafted on 2026-11-04 before collection ran. It was first committed together with the results in `5d5e47a` and reworded later, so the repository cannot independently show that ordering:

- **Search:** take the first page of 100 GitHub REST code-search hits, keeping public repositories, for `"tsx" filename:package.json extension:json`, in default relevance order. The query also matches mentions such as `.tsx` filenames, so every hit must be checked for a `tsx` dependency key.
- **Selection:** keep the first exact `package.json` per repository that lists `tsx` in `dependencies`, `devDependencies`, `optionalDependencies`, or `peerDependencies`. Stop at 20 repositories.
- **Files:** inspect up to three tracked, non-declaration `.ts` files under the selected package, pinned to the search-result commit. Files named in a script that runs `tsx` come first, then lexical path order. Record each file's nearest package scope, because the root `type` does not control nested workspaces.
- **Parsing:** parse with TypeScript without executing project code, and record value-bearing ESM syntax separately from type-only syntax.

This is a convenience sample, not a random or representative one. It cannot see shell indirection, dynamic file discovery, API registration, CI-only invocations, configuration overrides, transitive loading, private repositories, or usage volume. A project may use tsx only for tooling while a bundler handles its application code. Three files cannot characterize a whole repository.

## Observations

The [retained evidence](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/usage-sample/README.md) records every candidate, exclusion, and per-repository result by blob identity:

- **Selection:** 77 of 100 hits lacked a `tsx` dependency key. The first 20 of the remaining 23 were selected. No tree was truncated and no retrieval failed.
- **Syntax:** TypeScript 5.5.2 parsed all 55 files without diagnostics. 54 of them contain value-bearing ESM syntax. Type elision may still remove some of those imports.
- **Script links:** 16 sampled files across 13 projects are named in tsx-related scripts, and all 16 have `type: module` in their nearest scope. The commands use `tsx`, `npx tsx`, and `node --import tsx`. They are declared invocation paths, not observed executions.
- **Nested scopes:** eight sampled files are in packages without `type`. Five are in nested demo or docs packages under module roots. The other three are in the untyped `aglabsid/nextalism` root, whose scripts run Next.js and Drizzle, not tsx directly. No selected manifest's tsx command names any of the eight. In the other direction, all three sampled files in the untyped `Picrew/Daily-blog` root have module scopes.

None of the sampled files is a proven case of tsx executing TypeScript as CommonJS.

## Implication for compiler selection

The obstacle shared by tsrs, Oxc, and the tested SWC mappings is per-file ESM-to-CommonJS conversion. It is not their only obstacle. Oxc's mutable-namespace limitation is independent of output format, and the helper and later gates are still unrun. ESM-first loading would reopen part of the comparison, but it would not make any candidate ready to replace esbuild.

This pilot cannot justify dropping CommonJS conversion. Its ESM-heavy selection also cannot rule out substantial CommonJS use outside the sample. Concrete migration costs need a separate sample of explicit CommonJS and untyped packages with direct tsx entry scripts, followed through nested scopes and imports. A prevalence estimate also needs a defensible sampling frame and usage weighting, which ranked search hits do not provide.

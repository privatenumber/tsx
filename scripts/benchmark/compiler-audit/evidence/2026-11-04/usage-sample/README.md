# Public-project sample evidence

Collected 2026-11-04. The [protocol and interpretation](../../../../../../notes/tsx/commonjs-usage-sample.md) distinguish selected package types, source syntax, and declared invocation paths from actual runtime use.

Retained files record identities, not third-party source or manifest files. The only copied third-party text is the short `tsx`-related script commands from each selected manifest. Every manifest and source is identified by repository, commit, path, and Git blob SHA-1. The SHA-1 was verified against the fetched bytes.

- `search.json`: exact REST query, totals, and the public hits from the first page of 100 results, in returned order, with commit URLs. The collector drops private repositories after fetching that page, so a page containing private hits would yield fewer than 100. This run had 100 public hits.
- `candidates.json`: dependency-key validation and exclusions. A package's `private: true` field does not mean its GitHub repository is private; all sampled repositories are public.
- `projects.json`: selected package type, pinned commit, tsx-related script commands, up to three source identities, and nearest-scope manifest identities. Declaration files and files over 50,000 bytes are excluded. Tree truncation and retrieval failures are explicit fields.
- `classification.json`: TypeScript 5.5.2 AST classification with statement kinds, line numbers, scope types, and script-path matches. Explicit type-only syntax is separated from value-bearing syntax, not from actual emitted/runtime imports.
- `SHA256SUMS`: retained evidence identities.

Reclassify the retained sample from the repository root:

```sh
node scripts/benchmark/compiler-audit/usage-sample.mjs hydrate scripts/benchmark/compiler-audit/evidence/2026-11-04/usage-sample/projects.json HYDRATED.json
node scripts/benchmark/compiler-audit/usage-sample.mjs classify HYDRATED.json CLASSIFICATION.json
```

`hydrate` refetches each source by blob SHA through authenticated read-only `gh api` calls and verifies it, so the output stays identical while the repositories exist. `classify` uses the repository's installed `typescript` devDependency and records its version. The retained classification used 5.5.2, so a newer parser may produce different output.

To collect a new sample, run `node scripts/benchmark/compiler-audit/usage-sample.mjs collect NEW_OUTPUT_DIRECTORY`. Search ranking changes over time, so collection does not reproduce this sample. A collection on 2026-11-06 matched 19 of the 20 retained projects exactly; ranking changes replaced the 20th.

Script path matching is deliberately simple. It does not evaluate shell syntax, expand globs, follow `cd`, or inspect indirect commands. Static ESM classification does not count dynamic `import()` or CommonJS `import = require()` as ESM syntax. No sampled project code was executed.

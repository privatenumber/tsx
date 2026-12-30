# Native compiler compatibility

Version scope: August 2026 audit. See [TypeScript 7.1 beta](./v7.1.md) for the October beta's API names and selected implementation updates; roadmap status below is historical.

TypeScript 7 is a structural Go port of the TypeScript 6 compiler rather than a new type system. Microsoft states that code compiling under TypeScript 6 with stable type ordering and without ignored deprecations should compile identically under TypeScript 7 ([7.0 compatibility](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#updates-since-5x-and-new-behaviors-from-60)). This claim covers compiler behavior, not source compatibility for programs importing TypeScript's old JavaScript API.

## Compiler boundary

TypeScript 7 adopts TypeScript 6 defaults and turns TypeScript 6 deprecations into hard errors or removes their behavior. Material boundaries include an ES2015 minimum target, removal of deprecated module formats and legacy module resolution modes, strictness and library defaults, and changed default type inclusion. These are CLI/configuration compatibility concerns even when source-level checking is otherwise equivalent ([7.0 changes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#updates-since-5x-and-new-behaviors-from-60)).

The native compiler intentionally differs in parts of JavaScript/JSDoc analysis and declaration emit from JavaScript source. Its porting notes describe exact JavaScript declaration-output parity as a non-goal while retaining supported-tag semantics ([native changes](https://github.com/microsoft/typescript-go/blob/072f7f720064d1b1f9cff0cd1c53f7c8fee2b9be/CHANGES.md#declaration-emit-from-javascript)). TypeScript-source declaration emit and type checking remain parity goals, but output text can differ where ordering or printing is not semantic.

## API boundary

TypeScript 7.0 does not provide a stable API. TypeScript 7.1 is expected to provide a new and different API, while `@typescript/typescript6` keeps the old in-process API available for existing tools ([transition](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-60)). Current native entry points are explicitly named `unstable` and use a spawned-process RPC model rather than exposing compiler objects directly from the imported package.

The old `createProgram`/custom `CompilerHost` model is not reproduced by the current snapshot API. The roadmap plans a snapshot-backed `createProgram(options)` and discusses how its project, disposal, and host boundaries should work ([roadmap](https://github.com/microsoft/TypeScript/issues/63875)). Solution builders, incremental programs, custom transforms, diagnostic formatting, and richer VFS overlays are also remaining roadmap areas.

Custom transforms are expected to fetch emitted JavaScript as an AST, transform it client-side, and send the result back for printing. The roadmap notes that emit-node metadata needed for comment preservation and formatting may still be incomplete. This differs from TypeScript 6 transformers running directly inside the compiler process.

## Editor and framework boundary

The native language server uses LSP rather than TS Server's protocol. Existing editor extensions cannot assume TS Server plugin hooks continue to exist. Content mappers replace virtual-file integrations by running an external projection process and mapping LSP operations between original and generated text ([content mappers](https://github.com/microsoft/TypeScript/pull/63936)).

Content mapping does not let an extension filter or modify regular TypeScript LSP traffic. The roadmap proposes client middleware registration for that separate plugin capability, with Angular diagnostic filtering as an example. Until that exists, content mapper support alone does not establish replacement coverage for every TS Server plugin.

The programmatic API can also connect to an LSP-owned API session instead of spawning its own server ([LSP connection](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/src/api/sync/api.ts#L231-L249)). The sync client itself cannot attach to a socket, so in-process synchronous consumers and shared server sessions have different integration constraints.

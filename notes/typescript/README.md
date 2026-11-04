# TypeScript research

TypeScript compiler and checker behavior. TypeScript resolves files for type information; it is not a JavaScript runtime resolver.

| File | Covers |
| --- | --- |
| [module-resolution.md](./module-resolution.md) | Type and declaration resolution candidate order |
| [cjs-esm-interop.md](./cjs-esm-interop.md) | CommonJS default-import behavior in CJS and Node-aware ESM emit |
| [import-elision.md](./import-elision.md) | Import-equals reference analysis and JavaScript emit |
| [type-stripping.md](./type-stripping.md) | Checker options for Node-compatible TypeScript |
| [v7.1.md](./v7.1.md) | TypeScript 7.1 beta entry points, features, and selected native API boundaries |
| [native-api.md](./native-api.md) | Native compiler API process, transport, snapshots, handles, and VFS |
| [transpilation.md](./transpilation.md) | Native single-file JavaScript and declaration emit |
| [native-compatibility.md](./native-compatibility.md) | TypeScript 6 compatibility boundary and ecosystem integration model |
| [native-performance.md](./native-performance.md) | Native compiler performance claims, parallelism, and API benchmark scope |
| [native-distribution.md](./native-distribution.md) | Native npm package layout, platform coverage, and executable discovery |

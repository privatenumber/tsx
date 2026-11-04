# tsx research and policy

Cross-tool synthesis, tsx decisions, compatibility boundaries, and implementation maps. Upstream evidence belongs in the owning tool folder.

| File | Covers |
| --- | --- |
| [module-resolution.md](./module-resolution.md) | Runtime extension and package-subpath policy, the namespaced `tsx.require()` parent, and required resolver tests |
| [node-integration.md](./node-integration.md) | Node feature gates, loader integration, and re-verification points |
| [cjs-hook-compatibility.md](./cjs-hook-compatibility.md) | Path-based CommonJS cache isolation, rejected request rewriting, and compatibility trade-offs |
| [cjs-default-import-interop.md](./cjs-default-import-interop.md) | Default-import policy for ambiguous CommonJS `__esModule` exports |
| [performance.md](./performance.md) | Hot paths, per-call work rules, and how regressions are checked without CI timing thresholds |
| [transform-backend.md](./transform-backend.md) | Per-file transform semantics and backend re-verification contract |
| [typescript-tooling.md](./typescript-tooling.md) | Native compiler landscape, comparison boundaries, and integration assessment |
| [compiler-measurements.md](./compiler-measurements.md) | Reproducible transform timing, memory, runtime semantics, and tsconfig probes |
| [native-stripping-measurements.md](./native-stripping-measurements.md) | Native stripping API versus full-process startup, cache boundaries, and comparison limits |
| [native-gate-evaluation.md](./native-gate-evaluation.md) | Native-strip eligibility counterexamples and cross-version measurement evidence |

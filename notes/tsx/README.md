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
| [swc-acceptance-criteria.md](./swc-acceptance-criteria.md) | Staged distribution, compatibility, map, helper, timing, and memory gates |
| [platform-policy.md](./platform-policy.md) | Native-required and fallback-capable platform tiers, evidence standards, and size rule |
| [platform-policy-evidence.md](./platform-policy-evidence.md) | npm platform-package counts, issue/discussion searches, and actual CI coverage |
| [node-support-policy.md](./node-support-policy.md) | Next-major Node 22 minimum chosen independently of compiler selection |
| [compiler-distribution-v3.md](./compiler-distribution-v3.md) | Ordered incumbent, Oxc, and SWC paper checks under the revised policy |
| [swc-loader-evaluation.md](./swc-loader-evaluation.md) | Executed SWC loader probes and the CommonJS meta-object blocker |
| [swc-banner-evaluation.md](./swc-banner-evaluation.md) | Banner scope decision, binding collisions, and explicit CommonJS meta policy |
| [commonjs-usage-sample.md](./commonjs-usage-sample.md) | Public-project pilot, package scopes, ESM syntax, and sampling limitations |
| [compiler-measurements.md](./compiler-measurements.md) | Reproducible transform timing, memory, runtime semantics, and tsconfig probes |
| [native-stripping-measurements.md](./native-stripping-measurements.md) | Native stripping API versus full-process startup, cache boundaries, and comparison limits |
| [esm-first-experiment.md](./esm-first-experiment.md) | Test breakage and startup timing with `require(esm)` instead of CommonJS conversion, with and without Oxc |
| [native-gate-evaluation.md](./native-gate-evaluation.md) | Native-strip eligibility counterexamples and cross-version measurement evidence |

# SWC banner mapping decision

## Decision before execution

Recorded 2026-11-04 before executing the banner mapping: **a per-file meta object in tsx's existing CJS wrapper is in scope for a diagnostic integration probe**. The existing banner/footer already constructs a wrapper around compiled output. Adding a declaration there, with a supported compiler expression replacement referring to it, does not inspect or rewrite emitted user code. This interpretation permits wrapper construction, not arbitrary output surgery, a plugin, a second compiler, or production enablement. Source-map offsets and cache identity would need separate integration verification if the loader gate passes.

SWC 1.16.21 supports an identifier as the replacement expression. Its [configuration implementation](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc/src/config/mod.rs#L2258-L2284) parses replacement strings with `parse_file_as_expr`; the [dotted-key map](https://github.com/swc-project/swc/blob/v1.16.21/crates/swc/src/config/mod.rs#L2360-L2389) parses both `import.meta` and its replacement as expressions. This is source verification, not a claim that the identifier is collision-safe.

No fixed or random identifier is inherently collision-proof. The probe deliberately uses `define_import_meta_default`, including the [existing shadowing-test source](../../tests/specs/transform.ts#L68-L87), nested parameters, and an existing free reference with that name. It must establish whether SWC's compiler-managed name hygiene preserves the externally supplied binding and user bindings. Passing one collision case cannot establish a universal guarantee. A failure stops this mapping; no source scan, random-name probability argument, or helper renaming will conceal it.

## Explicit CommonJS extension classification

The `.cts`/`.cjs` exclusion is deliberate: it appears in the original [loader implementation](https://github.com/privatenumber/tsx/blob/e46366d2308afdf2dd197165854ff48f94a4b753/src/utils/transform/index.ts#L22-L37), and remains in [current source](../../src/utils/transform/index.ts#L110-L120). The two extensions then behave differently today. `.cts` goes through esbuild, which lowers bare `import.meta` to an empty object; tsx does not implement that. `.cjs` is not passed through esbuild: the [CommonJS loader](../../src/cjs/api/module-extensions.ts#L189-L198) applies only the dynamic-import transform before `module._compile`, and the [ESM hook](../../src/esm/hook/load.ts#L306) also skips `.cjs`. Bare `import.meta` in `.cjs` is therefore already a `SyntaxError`, as in Node.

Inspection of `tests/specs/transform.ts`, the `import.meta` references across `tests/` and `docs/`, the module documentation, and the relevant implementation history found no assertion or documented promise that meta in CJS `.cts` evaluates to `{}`. The `.cts` case in the transform suite explicitly requests ESM output; it does not establish CommonJS behavior. This is an evidence-bounded negative finding, not proof that no downstream consumer relies on it.

**Next-major audit decision:** classify the `.cts` empty object as incidental compatibility behavior, and permit Node-aligned rejection of `import.meta` there. For `.cjs` this is no change. This is a narrow, post-hoc product decision after the SWC result, not a claim that revision 4 always allowed it. It does not change today's published behavior, the `.ts`/`.mts` shim contract, or adopt ESM-first loading. Shipping such a change requires dedicated tests and release documentation. The four previous `.cts` failures remain historical observations but no longer establish a next-major replacement blocker by themselves.

## Executed banner probe

The scope/classification decision was committed as `67cf7a7` before the run. On Node 26.13.0/macOS arm64, the [probe](../../scripts/benchmark/compiler-audit/swc-banner.mjs) used `globals.vars["import.meta"] = "define_import_meta_default"` and added one `const` declaration inside the existing wrapper shape. No user source or emitted user code was rewritten. The [raw result](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/swc-banner/results.json) retains source, emitted code, wrapper, expected/observed values, maps, and errors.

| Probe | esbuild | SWC banner mapping |
| --- | --- | --- |
| Repeated-object identity | `true` | `true` |
| Mutation visible through another reference | `3` | `3` |
| Existing shadowing-test source and export assertions | Pass | Duplicate declaration of `define_import_meta_default` |
| Nested parameter with helper's name | Original local value plus module URL | Both accesses return the local `"shadowed"` value |
| Existing free reference to the helper's name | Original global value plus module URL | Both accesses return the injected module URL |

SWC's name hygiene does not protect a binding declared outside the compiled output. A longer or random identifier only lowers the collision probability, so it cannot satisfy the contract. These probes ran as a standalone mapping, not inside a production tsx SWC integration.

The probe's wrapper also has a strict-mode defect. SWC's CommonJS output starts with `"use strict";`, and the probe placed the `const` declaration before it, so the string is no longer a directive and the wrapped code runs in sloppy mode. The collision results do not depend on strict mode, but they also do not show strict-mode parity. Any later collision-safe design must keep the directive first and test strict-mode behavior.

**Disposition:** the loader stop stands because of the binding collisions, independent of the `.cts` decision. The historical 28/36 result tested only object-literal substitution, and both mappings are now rejected in their tested forms. A compiler-owned injected binding remains untested. Runtime, map, and helper stages remain unrun.

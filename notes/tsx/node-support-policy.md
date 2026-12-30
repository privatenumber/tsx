# Node minimum for the next major release

**Decision, 2026-11-04: use Node `>=22.0.0` for the next tsx major release and its compiler-replacement audit.** This is independent of the compiler choice. The published line retains its existing `>=18.0.0` contract; changing that line in a minor or patch release is not authorized by this decision. No manifest, runtime behavior, or existing CI matrix is changed here.

## Why Node 22

The [upstream Node release schedule](https://github.com/nodejs/Release/blob/6065a837c0c151577f449c666fec019069ffba77/schedule.json) ends Node 18 security support on 2025-04-30 and Node 20 on 2026-04-30. Node 22 remains supported until 2027-04-30, Node 24 until 2028-04-30, and Node 26 until 2029-04-30. The exact schedule used is [retained with the evidence](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/platform-policy/node-release-schedule.json); the endoflife.date API independently agreed on these EOL dates when checked on 2026-11-04.

Choose the oldest major still receiving upstream security support. This reduces the next major's maintenance scope while retaining users of maintained Node 22. Choosing Node 24 would remove a still-maintained major without a demonstrated tsx requirement. The data collected here do not measure how many tsx users still run Node 18 or 20, so no user-share claim justifies this change.

Use the major's initial version, `22.0.0`, as the compatibility floor. No tsx API requirement has been established that needs a later 22.x release. Consumers should run current security patches; an engine compatibility range is not a recommendation to deploy obsolete patches. A compiler's engine range must cover this floor, not determine it. A demand for 22.12 or another later minor is a candidate limitation unless separately justified by tsx's own requirements.

## Timing and release boundary

Revisited after Oxc's revision 3 failure on 2026-11-04: retain `>=22.0.0`. Oxc's [engine-range change](https://github.com/oxc-project/oxc/pull/13879) explicitly targets synchronous `require(ESM)`. That is relevant to a possible ESM-first tsx design, but that design is not adopted and would change module behavior independently of compiler choice. No independent tsx requirement justifies raising the floor now. Earlier-minor ESM loading of Oxc is not established as supported merely because the stated rationale concerns synchronous loading.

This decision is fixed before the esbuild, Oxc, and SWC paper checks under revision 3. It is a next-major product decision, not a retroactive reinterpretation of the current contract or the v1 SWC audit. Existing hybrid import/require behavior, CommonJS globals, and interop remain independent requirements.

Before shipping that major, implement the manifest and CI change in a dedicated release-bound change, test the exact minimum plus maintained release lines, and publish the dropped-version notice. If release timing passes Node 22's EOL, explicitly review this decision before another audit round; do not silently advance the floor in response to a compiler failure.

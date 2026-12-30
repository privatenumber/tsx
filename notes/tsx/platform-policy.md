# Platform support policy

Require native compilers on seven primary OS/CPU/libc targets, retain the other existing esbuild targets as fallback-capable, and exclude platforms outside that enumerated matrix. Add the missing primary-target CI coverage before claiming Tier 1 compliance. The [evidence](./platform-policy-evidence.md) supports this prioritization but cannot establish a safe cutoff for dropping existing targets.

This policy is independent of compiler selection. The [separate Node-floor decision](./node-support-policy.md) selects `>=22.0.0` for the next major and its replacement audit. The published `node >=18.0.0` contract remains unchanged until that major release. This policy does not approve a new runtime fallback implementation or claim that any candidate has passed.

## Tiers

| Tier | OS / CPU / ABI | Required support |
| --- | --- | --- |
| 1 | Linux x64 and arm64, each with glibc and musl; macOS x64 and arm64; Windows x64 | Prebuilt native backend, loader/API behavior tested in CI, existing cold/warm performance budgets |
| 2 | Linux arm, ia32, loong64, mips64el, ppc64 little-endian, riscv64, s390x on Node-supported libc/ABI variants; Windows ia32/arm64; FreeBSD, NetBSD, and OpenBSD x64/arm64; AIX ppc64 big-endian; SunOS x64; Android arm/arm64/x64; OpenHarmony arm64 | Published native artifact or portable fallback, Tier 1-host verification of the fallback, documented runtime prerequisites, disclosed speed cost |
| Unsupported | OS/CPU combinations outside the two rows above; host OS/ABI versions not supported by the selected Node release | No compatibility commitment; working by accident does not add a platform to the policy |

Tier 1 has two currently CI-tested targets, Linux glibc x64 and Windows x64. Linux glibc arm64, both musl architectures, and both macOS architectures require additional coverage. Their selection follows download prioritization, concrete Linux ARM64/Alpine/macOS reports, and the explicit macOS support statement. esbuild aggregates glibc and musl downloads into the same packages, so the counts cannot justify demoting musl. Windows ARM64 remains Tier 2 because the evidence does not distinguish its demand strongly from the common download cluster and there is no current CI coverage. This is a maintenance-priority judgment, not a claim that those users matter less.

Tier 2 retains esbuild's existing breadth because neither download counts nor absent reports justify withdrawing support. In particular, NetBSD, OpenBSD, AIX, SunOS, and ia32 are not declared unsupported merely because the inspected Rust addons omit them. Android arm/x64 and OpenHarmony arm64 are explicitly fallback-capable, matching esbuild's existing WASM selection. Retaining a target does not establish that a replacement's generic WASM package actually works there.

## ABI and runtime boundaries

Each tier applies only where the selected Node version supports the host. On community-port platforms, identify the Node build supplier and its documented host requirements rather than requiring an official nodejs.org binary that the incumbent did not require. For **Tier 1**, verify the exact Node release, minimum OS/kernel/libc version, architecture variant, endianness, and native artifact requirements before integration. For Linux, glibc and musl are distinct cells. Compare candidate requirements to the incumbent; a candidate cannot silently raise the host minimum.

Tier 2 does not require hardware access, per-host installation tests, or a native ABI investigation for a portable artifact. Its evidence standard is the published artifact and runtime-prerequisite check below, applied equally to esbuild and challengers. Real Tier 2 hardware tests are supplementary. Unknown required runtime capabilities remain inconclusive, but absence of hardware is not itself missing evidence. A demonstrated missing requirement is failure even if other cells remain unknown; the v1 failure remains valid under its own rule.

## Fallback requirements and speed

Tier 2 permits a fallback, not a weaker language or loader contract. Its verification standard has three parts:

1. A native artifact is published for the cell, or a published portable fallback has an identified installation path and sync/async entry points. Building from source on the user's machine is not the default supported installation path.
2. Test the portable fallback's installation, initialization, correctness, maps, helpers, and memory on a Tier 1 host. This is representative fallback verification, not a requirement to repeat the suite on every Tier 2 machine. Distribution paper checks identify eligibility for these tests; they cannot claim unrun tests passed.
3. Cite the selected Node release's documentation and, where needed, documented community-build configuration for the APIs the fallback actually needs: WebAssembly, WASI version, workers/shared memory, filesystem access, and process spawning. Do not require WASI for a backend that does not use it. Portable bytecode does not establish portable host integration. Check `--jitless` against the incumbent path for that cell.

After semantic checks pass, document cold startup, warmed transforms, and memory for the actual fallback, alongside the incumbent on the **same Tier 1 verification host** and workload. Do not require unavailable Tier 2 hardware to disclose cost. Fallback speed is informational, not subject to Tier 1's native no-cold-regression/10%-warm-regression limits. Label these representative fallback measurements, not forecasts for every Tier 2 machine. Publish absolute values and ratios before recommending replacement. esbuild's [warning that WASM can sometimes be 10x slower](https://github.com/evanw/esbuild/blob/v0.28.0/lib/npm/node-platform.ts#L203-L206) is a general warning, not a measurement for Android or OpenHarmony.

A fallback must document unavailable capabilities, including WebAssembly under `--jitless`. Compare actual process boundaries: esbuild's Android arm/x64 and OpenHarmony arm64 WASM paths start a child Node without forwarding parent CLI flags, while inherited `NODE_OPTIONS=--jitless` affects that child. An in-process fallback can introduce a conflict even on those cells. Replacing an incumbent native path with WASM must likewise preserve `--jitless` through a compatible path or fail the contract. The [revision 3 paper check](./compiler-distribution-v3.md) records the source and Node-only flag probe. An exception requires its own explicit decision. The policy does not authorize adding a second compiler, network installation at runtime, or a new fallback lifecycle to tsx; those implementation choices need separate review.

## Package size rule

Package size is **informational, not pass/fail**, for this audit. Record wrapper and per-target native/fallback unpacked sizes against esbuild, plus download and installed footprint when measured. Keep the units distinct. There is no evidence-backed installation-size budget to justify an arbitrary cap.

Consequently SWC's approximately 24-26 MB Linux ARM/ppc64/s390x native packages versus esbuild's approximately 11 MB do not independently reject the candidate. They remain visible costs in the replacement decision. This rule is chosen before any new candidate timing, not in exchange for a measured speed benefit. A future size cap requires a new criteria revision before another evaluation.

## CI feasibility and commitment

On 2026-11-04, GitHub lists `macos-15-intel` and `macos-26-intel` as standard x64 runners for public and private repositories ([runner image inventory](https://github.com/actions/runner-images/blob/7bd6abcc2268f92fea54cb38fe020bd414e29ff7/README.md#available-images), [hosted runner documentation](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)). The retired `macos-14` label is not the entire Intel fleet. Use `macos-26-intel` for native x64 and `macos-26` for arm64; do not infer architecture from `macos-latest`.

The inventory confirms current availability, not an indefinite reservation. Recheck retirement announcements when wiring the jobs and before replacement. Rosetta x64 execution may provide supplemental compatibility evidence, but does **not** substitute for native Intel performance or native Tier 1 CI under this policy. If native Intel runners become unavailable, stop the replacement decision and revise the coverage policy explicitly; do not silently relabel emulation as native coverage.

Use Alpine containers on `ubuntu-24.04` and `ubuntu-24.04-arm` for musl x64/arm64. Run the tested Node process inside the container, not a glibc binary on the host. The Node Docker project [documents musl and its different upstream test coverage](https://github.com/nodejs/docker-node/blob/14b1d124e21d312c46b30db98985ab7e58a89594/README.md#musl-builds-for-alpine); arm64's missing upstream pre-release testing makes tsx's own test obligation more important. Pin Node/Alpine versions and image digests when implementing these jobs.

No workflow is changed by this policy. Native coverage on all seven cells is required before replacement, not before a standalone distribution paper check. Apply the separately settled Node floor to esbuild and Oxc on paper before reassessing SWC. If no inspected Rust candidate qualifies, keep esbuild and state the reason rather than weakening the policy.

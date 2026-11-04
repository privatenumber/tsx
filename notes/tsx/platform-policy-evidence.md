# Platform policy evidence

The available evidence supports prioritizing Linux, macOS, and Windows, but does not establish a safe cutoff for dropping other platforms. Download counts are an ecosystem proxy; issue searches are not a census. Current CI covers only Linux x64 and Windows x64. The [proposed policy](./platform-policy.md) therefore separates native-required targets from retained fallback-capable targets rather than interpreting missing reports as permission to remove support.

Verified 2026-11-04. [Raw evidence](../../scripts/benchmark/compiler-audit/evidence/2026-11-04/platform-policy/README.md) retains every download response, search result, relevant issue conversation, and CI reference with checksums.

## npm downloads

The window is **2026-10-01 through 2026-10-31 inclusive**, the latest complete calendar month before collection. Queries use npm's [download-count API](https://github.com/npm/registry/blob/main/docs/download-counts.md), accessed 2026-11-04. The package list is the 26 optional dependencies of `esbuild@0.28.0`; counts cover **all versions** of each package, not just 0.28.0.

| `@esbuild/` package suffix | Downloads |
| --- | ---: |
| linux-x64 | 1,106,186,197 |
| linux-arm64 | 112,497,537 |
| darwin-arm64 | 63,867,524 |
| win32-x64 | 58,706,124 |
| darwin-x64 | 46,660,292 |
| win32-arm64 | 39,939,337 |
| linux-loong64 | 38,356,481 |
| android-arm | 37,498,839 |
| linux-arm | 37,385,553 |
| linux-ia32 | 37,353,700 |
| android-arm64 | 37,314,106 |
| win32-ia32 | 37,299,103 |
| linux-ppc64 | 37,282,140 |
| linux-s390x | 37,280,140 |
| freebsd-x64 | 37,263,799 |
| freebsd-arm64 | 37,253,558 |
| openbsd-x64 | 37,235,516 |
| android-x64 | 37,181,837 |
| sunos-x64 | 37,152,887 |
| linux-riscv64 | 37,097,727 |
| linux-mips64el | 37,093,144 |
| netbsd-x64 | 37,066,856 |
| aix-ppc64 | 33,358,326 |
| openbsd-arm64 | 28,294,458 |
| netbsd-arm64 | 27,318,126 |
| openharmony-arm64 | 24,729,562 |

These total 2,138,672,869 package downloads, not installations or distinct users. Counts include esbuild's broader ecosystem and CI machines, repeated installs, and cache effects. They do not identify tsx users, successful execution, host architecture, libc, or whether a package was downloaded for use on another machine.

Seventeen packages, from `win32-arm64` through `netbsd-x64`, fall between 37.1 and 40.0 million downloads. This is measured clustering; treating it as a common download floor is a reasonable **estimate**, though the counts do not identify its cause. Use 37.3 million as a rounded cluster estimate: excess downloads are approximately 1,068.9 million for Linux x64, 75.2 million for Linux arm64, 26.6 million for Darwin arm64, 21.4 million for Windows x64, 9.4 million for Darwin x64, and 2.6 million for Windows arm64. Bulk fetching or mirrors are plausible explanations, not verified attribution.

These baseline-adjusted values are a sensitivity view, not corrected install counts or user shares. Do not clip negative estimates into proof of zero users or define an unsupported cutoff from them. The estimate does not change the tier assignments. esbuild does not split Linux packages by libc, so neither raw nor adjusted counts rank musl against glibc.

## Issue and discussion searches

The public `privatenumber/tsx` repository was searched across open and closed issues **and pull requests**, including titles, bodies, and comments. Every query returned `incomplete_results: false`; no query reached the 100-result limit. GitHub search indexing, wording, deleted/private material, and unreported usage remain limitations.

| Term | Results | Interpretation |
| --- | ---: | --- |
| NetBSD | 0 | No indexed mention found |
| OpenBSD | 0 | No indexed mention found |
| AIX | 1 | [#677](https://github.com/privatenumber/tsx/pull/677) copies a Node build changelog entry, not a tsx usage report |
| SunOS | 0 | No indexed mention found |
| ia32 | 0 | No indexed mention found |
| WASM | 14 | Mostly application WASM, dependency changelogs, or quoted esbuild diagnostics |
| FreeBSD | 0 | No indexed mention found |
| Alpine | 2 | [#266](https://github.com/privatenumber/tsx/issues/266) and [#596](https://github.com/privatenumber/tsx/issues/596) demonstrate reported container use |
| musl | 0 | Does not negate the Alpine reports |
| Termux | 0 | No indexed mention found |
| WebAssembly | 4 | Includes the `--jitless` compatibility fix |
| 32-bit | 4 | Changelogs, diagnostics, and unrelated stack-trace reports; no native platform support commitment established |

Discussion access was checked separately: `hasDiscussionsEnabled: false` and `discussions.totalCount: 0`. This does not establish that no discussion ever existed before deletion or migration.

The findings that affect policy are:

- **macOS is explicitly supported.** In [#44](https://github.com/privatenumber/tsx/issues/44), the maintainer states "It supports macOS." Reports include Apple Silicon ([#156](https://github.com/privatenumber/tsx/issues/156), [#45](https://github.com/privatenumber/tsx/issues/45)) and Intel ([#279](https://github.com/privatenumber/tsx/issues/279)). Lack of a macOS CI job is a coverage gap, not evidence for withdrawing support.
- **Linux ARM64 and Alpine have concrete usage evidence.** [#492](https://github.com/privatenumber/tsx/issues/492) reports a Linux ARM64 VM receiving macOS-installed dependencies. [#596](https://github.com/privatenumber/tsx/issues/596) includes Alpine reproduction attempts and was closed after identifying pnpm behavior; [#266](https://github.com/privatenumber/tsx/issues/266) includes Alpine watcher reports. These do not establish minimum libc versions or performance guarantees.
- **Application WASM and compiler WASM are different contracts.** [#147](https://github.com/privatenumber/tsx/pull/147) adds tests for importing `.wasm` application modules. [#758](https://github.com/privatenumber/tsx/issues/758), [#761](https://github.com/privatenumber/tsx/issues/761), and [#156](https://github.com/privatenumber/tsx/issues/156) likewise do not establish demand for a WASM compiler backend.
- **A fallback must not silently break `--jitless`.** [#716](https://github.com/privatenumber/tsx/pull/716) was merged and released in 4.19.4 to use the lexer's JavaScript implementation when WebAssembly is unavailable. Moving a native-supported host to a WASM compiler could reintroduce that limitation. A fallback policy must record such runtime constraints; permission to use WASM is not automatic semantic approval.

## CI coverage

The public workflow at [`4473971f4b3261de253209b148d8fdc43269fcc4`](https://github.com/privatenumber/tsx/blob/4473971f4b3261de253209b148d8fdc43269fcc4/.github/workflows/test.yml#L10-L61) has `os: [ubuntu-latest, windows-latest]`. It runs `pnpm test` on both, and type checking/lint on Ubuntu. The [release workflow](https://github.com/privatenumber/tsx/blob/4473971f4b3261de253209b148d8fdc43269fcc4/.github/workflows/release.yml#L14-L25) reuses it. The criteria branch has the same two-OS matrix.

The latest successful public Test run returned by the query was [35489237575](https://github.com/privatenumber/tsx/actions/runs/35489237575), dated 2026-09-20 at `f7e111625be0f4381ac02aba82d9636a96b133fc`. Both jobs passed. Its logs identify Ubuntu 24.04 and Windows Server 2025, with Node 24.15.0 **x64** acquired on each. This is observed CI execution, not proof that the current branch passed. More recent listed runs required approval.

There is no macOS, ARM64, musl, BSD, AIX, SunOS, Android, OpenHarmony, or ia32 job in that matrix. A platform cannot become "tested in CI" merely by appearing in a dependency's package list.

The [current Node-version selector](../../tests/utils/node-versions.ts) exercises additional Node versions only when `CI` is set and the platform is not Windows. Thus even the two tested hosts do not currently receive identical Node-version coverage. Tier 1 adoption needs explicit host/Node/ABI test coverage, not a blanket "Linux and Windows pass" claim.

# Native compiler distribution

Version scope: August 2026 source audit at `8ac035a394c79e693a3a7d74cb170448503ee894`. See [TypeScript 7.1 beta](./v7.1.md) for current beta export names. The platform and packaging details below have not been fully re-audited against that beta.

TypeScript 7's npm distribution separates portable JavaScript/API files from the native executable. The `typescript` package declares platform-specific optional dependencies and resolves the matching package at runtime from `@typescript/typescript-<platform>-<architecture>` ([executable resolution](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/lib/getExePath.js#L1-L69)). Missing or unsupported platform packages produce an executable-resolution error rather than a JavaScript fallback.

The launcher uses `process.execve` where Node provides it and otherwise invokes the native executable synchronously as a child process ([launcher](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/lib/tsc.js#L1-L28)). Programmatic APIs resolve the same executable and start it with `--api` rather than loading a shared library.

## Package contract

The package declares Node `>=16.20.0`, ESM package semantics, `preferUnplugged: true`, and one `tsc` binary entry ([manifest](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/packages/typescript/package.json#L1-L29)). Node remains part of the distribution and API contract even though compiler work runs in native code.

Stable TypeScript 7.0.2 publishes native packages for Windows x64/arm64; macOS x64/arm64; Linux arm, arm64, x64, loong64, mips64el, ppc64, riscv64, and s390x; AIX ppc64; FreeBSD x64/arm64; NetBSD x64/arm64; OpenBSD x64/arm64; and SunOS x64 ([release platform list](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/Herebyfile.mjs#L1550-L1601)). Linux packages do not encode a libc variant in their package names, and the manifest alone does not establish kernel or libc minimums.

Nightly publishing is narrower. `typescript@next` 7.1.0-dev.20260824.1 lists Windows, macOS, and Linux x64/arm64 plus Linux arm platform packages. The release build script intentionally limits `next` to the mainstream extension targets, while stable releases publish the complete configured platform list ([selection](https://github.com/microsoft/TypeScript/blob/8ac035a394c79e693a3a7d74cb170448503ee894/Herebyfile.mjs#L1652-L1669)). Nightly platform coverage therefore does not imply stable coverage, or vice versa.

## Size

Registry metadata reports `typescript@7.0.2` at about 2.5 MB unpacked and its macOS arm64 executable package at about 27.5 MB unpacked. A normal installation includes the main package and one matching native package, approximately 30 MB before package-manager metadata and filesystem overhead. These are unpacked sizes, not compressed transfer sizes, and vary by platform and release.

`typescript@next` 7.1.0-dev.20260824.1 reports about 2.9 MB for the main package. The larger API surface and daily build contents can change without a stable package-size contract.

## Release channels

Stable and prerelease TypeScript 7 use the ordinary `typescript` package and `tsc` command. Native nightlies also moved to `typescript@next`. The older `@typescript/native-preview` package and `tsgo` command are frozen transition artifacts intended for testing and eventual replacement ([7.0 release channels](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#nightly-builds-and-typescriptnative-preview)).

TypeScript 6 remains available as `@typescript/typescript6` with a `tsc6` command and the old JavaScript API. Package aliases allow TypeScript 6 API consumers and the TypeScript 7 compiler to coexist during the API transition ([side-by-side installation](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-60)).

# Oxc namespace reproduction

Native `oxc-transform@0.157.0`, Node 26.13.0/macOS arm64, 2026-11-04. Installation ran `pnpm install --ignore-scripts` with pnpm 12.15.0 in an isolated directory; the manifest and lockfile are retained here. No project dependency changed.

```sh
node scripts/benchmark/compiler-audit/oxc-namespace.mjs DEPENDENCIES OUTPUT
```

Run from the repository root. `result.json` retains source, options, output, full warning, and expected/actual values: `2` versus `1`. The warning explicitly states that non-const namespace exports are unsupported. This is a known documented limitation, not a claim of a silent regression. `verification.json` records the probe hash. Verify retained bytes with `shasum -a 256 -c SHA256SUMS` from this directory.

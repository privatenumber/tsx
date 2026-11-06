# Banner mapping probe

Scope and `.cts` classification were committed as `67cf7a7` before execution. `results.json` records five probes per backend on Node 26.13.0/macOS arm64. esbuild passes 5/5; SWC restores identity/mutation but fails all three collision probes (2/5).

Use the [earlier pinned dependency manifest and lockfile](../swc-semantics/README.md). From the repository root:

```sh
SWC_NATIVE_BINDING_CACHE="$DEPENDENCIES/native-cache" node scripts/benchmark/compiler-audit/swc-banner.mjs "$DEPENDENCIES" "$OUTPUT"
```

No compiler version or production code changed. The wrapper is constructed around output without inspecting or rewriting it. Because the declaration precedes SWC's `"use strict";`, the wrapped SWC code runs in sloppy mode; the [note](../../../../../../notes/tsx/swc-banner-evaluation.md#executed-banner-probe) records this limitation. `verification.json` identifies the final probe and adapter and records verification. The output includes the exact wrapped code, making the binding failure reproducible independently of its summary. No map composition pass is claimed. See [the decision and result](../../../../../../notes/tsx/swc-banner-evaluation.md).

The original loader artifacts remain unchanged. Their `harness-sha256.json` identifies the harness at commit `33fb07f`, before the warning-only formatting changes and the additional banner option; it is not a checksum of the current harness. Run `shasum -a 256 -c SHA256SUMS` here to verify this evidence.

# Distribution revision 3 evidence

Collected 2026-11-04 after criteria merge `0feb7ffb298a326e23cdc90396c5d311608f6ecc`. The [decision note](../../../../../../notes/tsx/compiler-distribution-v3.md) distinguishes paper eligibility from runtime verification. No compiler package was installed, imported, or executed. Native binaries and WASM binaries were not retained.

## Files and provenance

- `esbuild-fallback-artifacts.json`: registry tarball URLs/integrities, archive members, and SHA-256 hashes for the executable wrapper, two Go host shims, and WASM bytes of all three fallback packages. All four hashed files are identical across the three packages.
- `oxc-transform.json`: raw registry version response for `oxc-transform@0.157.0`.
- `swc-wasm.json`: raw registry version response for `@swc/wasm@1.16.21`.
- `SHA256SUMS`: checksums of these files and this index.

The published loader sources were read but are not redistributed here, because their licenses (MIT for esbuild, BSD-3-Clause for Go's `wasm_exec` shims, Apache-2.0 for SWC) require license copies with redistributed source. Their SHA-256 values identify the inspected bytes. Rerun the script below to read them.

## SWC WASM initializer

`package/wasm.js` in `@swc/wasm@1.16.21` has SHA-256 `102d413c6471360e93c50904b6103fc39a706fc94e61e02a765d104c92775868`. Lines 765 and 767 read:

```js
const bytes = require('fs').readFileSync(path);
const wasmModule = new WebAssembly.Module(bytes);
```

The wrapper/native metadata already retained in the [v1 audit](https://github.com/privatenumber/tsx/tree/research/swc-distribution-v1/scripts/benchmark/compiler-audit/evidence/2026-11-04/swc-distribution) is reused rather than recollected. The Oxc manifest was checked after esbuild's paper pass; the SWC-WASM artifact was inspected after the Oxc engine failure.

## Reproduce static artifact inspection

Save as `reproduce.mjs` in an empty directory and run `node reproduce.mjs` (Node 22+, with `tar` on `PATH`). It downloads the tarballs and reads members through `tar -O` without extracting or executing binaries. It writes the retained JSON files and prints the SWC initializer's hash and lines. Rerunning on 2026-11-06 reproduced every retained file byte for byte:

```js
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';

const fetchJson = async url => (await fetch(url)).json();
const fetchBytes = async url => Buffer.from(await (await fetch(url)).arrayBuffer());
const integrityOf = data => `sha512-${crypto.createHash('sha512').update(data).digest('base64')}`;
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
// `tar -O` writes a member to stdout, so nothing is extracted to disk
const readMember = (archive, member) => execFileSync('tar', ['-xOzf', '-', `package/${member}`], { input: archive, maxBuffer: 1 << 28 });
const listMembers = archive => execFileSync('tar', ['-tzf', '-'], { input: archive, encoding: 'utf8' }).trim().split('\n');

const results = [];
for (const suffix of ['android-arm', 'android-x64', 'openharmony-arm64']) {
	const manifest = await fetchJson(`https://registry.npmjs.org/@esbuild/${suffix}/0.28.0`);
	const archive = await fetchBytes(manifest.dist.tarball);
	const integrity = integrityOf(archive);
	if (integrity !== manifest.dist.integrity) {
		throw new Error(`Integrity mismatch: ${manifest.name}`);
	}
	const files = Object.fromEntries(['bin/esbuild', 'wasm_exec_node.js', 'wasm_exec.js', 'esbuild.wasm']
		.map(member => [member, readMember(archive, member)]));
	results.push({
		package: manifest.name,
		version: manifest.version,
		tarball: manifest.dist.tarball,
		integrity,
		members: listMembers(archive),
		sha256: Object.fromEntries(Object.entries(files).map(([member, content]) => [member, sha256(content)])),
	});
}
if (new Set(results.map(result => JSON.stringify(result.sha256))).size !== 1) {
	throw new Error('Fallback packages differ');
}
fs.writeFileSync('esbuild-fallback-artifacts.json', `${JSON.stringify(results, null, 2)}\n`);

for (const [name, version, filename] of [['oxc-transform', '0.157.0', 'oxc-transform.json'], ['@swc/wasm', '1.16.21', 'swc-wasm.json']]) {
	const data = await fetchBytes(`https://registry.npmjs.org/${name}/${version}`);
	fs.writeFileSync(filename, data);
	if (name === '@swc/wasm') {
		const manifest = JSON.parse(data);
		const archive = await fetchBytes(manifest.dist.tarball);
		if (integrityOf(archive) !== manifest.dist.integrity) {
			throw new Error(`Integrity mismatch: ${name}`);
		}
		const source = readMember(archive, 'wasm.js');
		console.log(sha256(source));
		console.log(source.toString('utf8').split('\n').slice(764, 767).join('\n'));
	}
}
```

## Node-only flag inheritance probe

These commands use Node built-ins, not esbuild or SWC:

```sh
node --jitless -e 'const childProcess = require("node:child_process"); console.log(JSON.stringify({node:process.version,parent:typeof WebAssembly,child:childProcess.execFileSync(process.execPath,["-p","typeof WebAssembly"],{encoding:"utf8"}).trim()}))'
NODE_OPTIONS=--jitless node -e 'const childProcess = require("node:child_process"); console.log(JSON.stringify({node:process.version,parent:typeof WebAssembly,child:childProcess.execFileSync(process.execPath,["-p","typeof WebAssembly"],{encoding:"utf8"}).trim()}))'
```

Observed output, in order:

```json
{"node":"v24.15.0","parent":"undefined","child":"object"}
{"node":"v24.15.0","parent":"undefined","child":"undefined"}
```

The probe does not demonstrate a compiler transform, fallback correctness, platform-wide behavior, or performance. Node 22's pinned V8 source independently documents `--jitless` implying `--no-expose-wasm`; the decision note links it.

Verify retained bytes with `shasum -a 256 -c SHA256SUMS` in this directory. The collection preserves original source bytes, including any upstream formatting.

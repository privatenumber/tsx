import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

const [dependencyDirectory, outputFile, mode = 'parity'] = process.argv.slice(2);
if (!dependencyDirectory || !outputFile) { throw new Error('Usage: node run.mjs DEPENDENCY_DIRECTORY OUTPUT_JSON [parity|timing|memory]'); }
if (!['parity', 'timing', 'memory'].includes(mode)) { throw new Error(`Unknown mode: ${mode}`); }
const worker = url.fileURLToPath(new URL('worker.mjs', import.meta.url));
const backends = ['typescript', 'tsrs', 'tsc-rs', 'esbuild', 'oxc-transform'];
const results = [];
// Sequential interleaved runs avoid self-contention between measured backends.
for (let repetition = 0; repetition < (mode === 'timing' ? 7 : 1); repetition += 1) {
	const offset = repetition % backends.length;
	for (const name of [...backends.slice(offset), ...backends.slice(0, offset)]) {
		for (const format of ['esm', 'cjs']) {
			if (mode !== 'parity' && name === 'oxc-transform' && format === 'cjs') { continue; }
			for (const target of mode === 'parity' ? ['es2015', 'es2022', 'esnext'] : ['es2022']) {
				const start = performance.now();
				const child = childProcess.spawnSync(process.execPath, ['--experimental-vm-modules', worker, path.resolve(dependencyDirectory), name, mode, format, target], {
					encoding: 'utf8',
					timeout: 120_000,
					maxBuffer: 10 * 1024 * 1024,
				});
				if (child.status !== 0) { throw new Error(`${name}: ${child.error?.message ?? child.stderr}`); }
				results.push({
					repetition,
					processMilliseconds: performance.now() - start,
					...JSON.parse(child.stdout),
				});
			}
		}
	}
}
await fs.writeFile(outputFile, `${JSON.stringify({
	node: process.version,
	platform: process.platform,
	architecture: process.arch,
	cpu: os.cpus()[0].model,
	logicalCpus: os.cpus().length,
	totalMemoryGiB: os.totalmem() / 2 ** 30,
	mode,
	results,
}, null, 2)}\n`);
console.log(`Wrote ${results.length} measurements to ${outputFile}`);

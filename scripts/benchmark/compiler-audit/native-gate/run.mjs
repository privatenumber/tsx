import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { cases, corpora, casesFor } from './corpus.mjs';

const [directory, output, mode = 'timing', ...extra] = process.argv.slice(2);
if (!directory || !output || extra.length > 0 || !['timing', 'smoke'].includes(mode)) {
	throw new Error('Usage: node run.mjs DEPENDENCY_DIRECTORY NEW_OUTPUT_JSON [timing|smoke]');
}
const settings = mode === 'smoke'
	? {
		repetitions: 1,
		warmup: 1,
		batches: 1,
		batchSize: 1,
	}
	: {
		repetitions: 5,
		warmup: 10,
		batches: 3,
		batchSize: 30,
	};
const worker = url.fileURLToPath(new URL('worker.mjs', import.meta.url));
const workerEnvironment = { ...process.env };
delete workerEnvironment.NODE_OPTIONS;
delete workerEnvironment.NODE_V8_COVERAGE;
delete workerEnvironment.NODE_COMPILE_CACHE;
workerEnvironment.NODE_DISABLE_COMPILE_CACHE = '1';
const results = [];
for (let repetition = 0; repetition < settings.repetitions; repetition += 1) {
	const offset = repetition % cases.length;
	// Run one worker at a time; rotate cases so concurrent compiler services cannot compete.
	for (const name of [...cases.slice(offset), ...cases.slice(0, offset)]) {
		for (const corpus of corpora) {
			if (!casesFor(corpus).includes(name)) { continue; }
			const arguments_ = [
				worker,
				path.resolve(directory),
				name,
				corpus.name,
				JSON.stringify(settings),
			];
			const start = performance.now();
			const child = childProcess.spawnSync(process.execPath, arguments_, {
				env: workerEnvironment,
				encoding: 'utf8',
				timeout: 120_000,
				maxBuffer: 1024 * 1024,
			});
			if (child.error || child.status !== 0) {
				const reason = child.error?.code ?? child.signal ?? child.status;
				// Only emit the dedicated safe diagnostic, never raw compiler output or stack paths.
				const diagnostic = child.stderr.split('\n').find(line => line.startsWith('BENCHMARK_ERROR '));
				throw new Error(`${name}/${corpus.name} failed (${reason}): ${diagnostic ?? 'no safe diagnostic'}`);
			}
			results.push({
				repetition,
				processMilliseconds: performance.now() - start,
				...JSON.parse(child.stdout),
			});
		}
	}
}
await fs.writeFile(output, `${JSON.stringify({
	schemaVersion: 1,
	benchmark: 'native-gate-controls',
	mode,
	settings,
	createdAt: new Date().toISOString(),
	versions: process.versions,
	platform: process.platform,
	architecture: process.arch,
	cpu: os.cpus()[0]?.model,
	logicalCpus: os.cpus().length,
	environment: {
		NODE_OPTIONS: 'removed',
		NODE_V8_COVERAGE: 'removed',
		NODE_COMPILE_CACHE: 'removed',
		NODE_DISABLE_COMPILE_CACHE: '1',
	},
	results,
}, null, 2)}\n`, { flag: 'wx' });
console.log(`Wrote ${results.length} validated measurements`);

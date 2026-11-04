import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { backends, corpora } from './corpus.mjs';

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
		repetitions: 7,
		warmup: 30,
		batches: 5,
		batchSize: 100,
	};
const worker = url.fileURLToPath(new URL('worker.mjs', import.meta.url));
const workerEnvironment = { ...process.env };
delete workerEnvironment.NODE_OPTIONS;
delete workerEnvironment.NODE_V8_COVERAGE;
delete workerEnvironment.NODE_COMPILE_CACHE;
workerEnvironment.NODE_DISABLE_COMPILE_CACHE = '1';
const results = [];
for (let repetition = 0; repetition < settings.repetitions; repetition += 1) {
	const offset = repetition % backends.length;
	// Independent sequential processes avoid benchmark self-contention; rotate ordering each round.
	for (const name of [...backends.slice(offset), ...backends.slice(0, offset)]) {
		for (const corpus of corpora) {
			const start = performance.now();
			const arguments_ = [
				worker,
				path.resolve(directory),
				name,
				corpus.name,
				JSON.stringify(settings),
			];
			const child = childProcess.spawnSync(process.execPath, arguments_, {
				env: workerEnvironment,
				encoding: 'utf8',
				timeout: 120_000,
				maxBuffer: 1024 * 1024,
			});
			if (child.error || child.status !== 0) {
				// Keep dependency paths, native traces, and source text out of distributable output.
				const reason = child.error?.code ?? child.signal ?? child.status;
				throw new Error(`${name}/${corpus.name} worker failed (${reason}); no results written`);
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
	benchmark: 'strip-api',
	mode,
	settings,
	createdAt: new Date().toISOString(),
	node: process.version,
	versions: process.versions,
	platform: process.platform,
	architecture: process.arch,
	cpu: os.cpus()[0]?.model,
	logicalCpus: os.cpus().length,
	totalMemoryGiB: os.totalmem() / 2 ** 30,
	results,
}, null, 2)}\n`, { flag: 'wx' });
console.log(`Wrote ${results.length} validated measurements`);

import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import vm from 'node:vm';
import { fixtures, benchmarkSource } from './fixtures.mjs';
import { loadBackend } from './transform.mjs';

const [directory, name, mode, format = 'esm', target = 'es2022'] = process.argv.slice(2);
const start = performance.now();
const backend = await loadBackend(name, directory);
const baseOptions = {
	module: format === 'cjs' ? 'commonjs' : 'esnext',
	target,
	useDefineForClassFields: true,
};

const execute = async (code) => {
	const context = vm.createContext({ loads: 0 });
	if (format === 'cjs') {
		context.exports = {};
		context.module = { exports: context.exports };
		context.require = (specifier) => {
			assert.equal(specifier, 'dep', 'Unexpected runtime dependency');
			context.loads += 1;
			return {
				T: 1,
				N: {},
			};
		};
		vm.runInContext(code, context, { timeout: 1000 });
	} else {
		// run.mjs supplies --experimental-vm-modules for isolated ESM execution.
		// eslint-disable-next-line n/no-unsupported-features/node-builtins
		const entry = new vm.SourceTextModule(code, { context });
		await entry.link((specifier) => {
			assert.equal(specifier, 'dep', 'Unexpected runtime dependency');
			// The same VM flag enables synthetic dependency modules.
			// eslint-disable-next-line n/no-unsupported-features/node-builtins
			return new vm.SyntheticModule(['T', 'N'], function initialize() {
				context.loads += 1;
				this.setExport('T', 1);
				this.setExport('N', {});
			}, { context });
		});
		await entry.evaluate({ timeout: 1000 });
	}
	return structuredClone(context.audit);
};

// Sum resident sets at checkpoints, including compiler child processes. This is
// not PSS or peak RSS: shared pages can be counted twice and between-sample peaks missed.
const residentMemory = () => {
	const snapshot = childProcess.spawnSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' });
	assert.equal(snapshot.status, 0, 'Process memory snapshot failed');
	const rows = snapshot.stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter(([pid]) => pid !== snapshot.pid);
	const owned = new Set([process.pid]);
	for (let pass = 0; pass < rows.length; pass += 1) {
		const previous = owned.size;
		for (const [pid, parent] of rows) {
			if (owned.has(parent)) { owned.add(pid); }
		}
		if (previous === owned.size) { break; }
	}
	return rows.filter(([pid]) => owned.has(pid)).reduce((sum, row) => sum + row[2], 0) / 1024;
};

try {
	if (mode === 'parity') {
		const results = [];
		for (const fixture of fixtures) {
			const fileName = `entry.${fixture.extension ?? 'ts'}`;
			try {
				const result = backend.transform(`${fixture.source}\nexport {};`, fileName, {
					...baseOptions,
					...fixture.options,
				});
				const map = typeof result.map === 'string' ? JSON.parse(result.map) : result.map;
				const value = await execute(result.code);
				results.push({
					fixture: fixture.name,
					pass: JSON.stringify(value) === JSON.stringify(fixture.expected),
					value,
					map: map?.version === 3 && map.sources.length > 0 && map.mappings.length > 0,
					diagnostics: result.diagnostics,
				});
			} catch (error) {
				results.push({
					fixture: fixture.name,
					pass: false,
					error: error.message.split('\n')[0],
				});
			}
		}
		console.log(JSON.stringify({
			name,
			format,
			target,
			results,
		}));
	} else {
		const first = backend.transform(benchmarkSource, 'entry.ts', baseOptions);
		assert(first.code.length > 0 && first.map, 'Benchmark requires emitted code and a map');
		assert.equal(first.diagnostics.length, 0, 'Benchmark must have no diagnostics');
		const firstMilliseconds = performance.now() - start;
		const samples = [];
		const memory = [];
		const batchSize = mode === 'memory' ? 1000 : 100;
		for (let batch = 0; batch < 5; batch += 1) {
			const batchStart = performance.now();
			for (let index = 0; index < batchSize; index += 1) {
				// Distinct filenames/content avoid measuring a repeated-input cache hit.
				const identity = batch * batchSize + index;
				backend.transform(`${benchmarkSource}\n// ${identity}`, `entry-${identity}.ts`, baseOptions);
			}
			samples.push((performance.now() - batchStart) / batchSize);
			if (mode === 'memory') {
				memory.push({
					transforms: (batch + 1) * batchSize,
					rssMiB: residentMemory(),
				});
			}
		}
		console.log(JSON.stringify({
			name,
			format,
			target,
			mode,
			bytes: Buffer.byteLength(benchmarkSource),
			firstMilliseconds,
			samples,
			memory,
		}));
	}
} finally {
	backend.close();
}

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inspect } from 'node:util';
import vm from 'node:vm';
import { createBackend, esbuildOptions } from './backend.mjs';
import { corpora, casesFor } from './corpus.mjs';

const sanitizeDiagnostic = value => String(value)
	.replaceAll(/(?:file:\/\/)?\/[\w./@%:+-]+/g, '[path]').slice(0, 400);

process.on('uncaughtException', (error) => {
	console.error(`BENCHMARK_ERROR ${JSON.stringify({
		name: error.name,
		code: error.code ?? null,
		message: sanitizeDiagnostic(String(error.message).split('\n')[0]),
		operator: error.operator ?? null,
		actual: error.actual === undefined ? null : sanitizeDiagnostic(inspect(error.actual)),
		expected: error.expected === undefined ? null : sanitizeDiagnostic(inspect(error.expected)),
		compilerErrors: error.errors?.slice(0, 3).map(issue => sanitizeDiagnostic(issue.text)) ?? [],
	})}`);
	process.exitCode = 1;
});

const [directory, name, corpusName, configuration, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0, 'Unexpected worker arguments');
const corpus = corpora.find(candidate => candidate.name === corpusName);
assert(corpus, 'Unknown corpus');
assert(casesFor(corpus).includes(name), 'Unknown case for corpus');
const settings = JSON.parse(configuration);
for (const key of ['warmup', 'batches', 'batchSize']) {
	assert(Number.isSafeInteger(settings[key]) && settings[key] > 0, `Invalid ${key}`);
}
const fileName = `/benchmark/native-gate/${corpus.name}/entry.${corpus.policy.extension}`;
const start = performance.now();
const backend = createBackend(name, directory, corpus.policy);

const execute = async (code, format) => {
	if (format === 'cjs') {
		const context = {
			exports: {},
		};
		context.module = { exports: context.exports };
		vm.runInNewContext(code, context, { timeout: 1000 });
		return context.module.exports;
	}
	return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
};

const assertCounters = (count) => {
	const native = name.startsWith('node-') || (name === 'gate' && corpus.branch === 'native');
	const fallback = name === 'gate' && corpus.branch === 'fallback';
	const bypass = name === 'gate' && corpus.branch === 'bypass';
	const compiled = name.startsWith('esbuild-') || fallback || bypass;
	assert.deepEqual(backend.counters, {
		parserAttempts: native || fallback ? count : 0,
		nativeSuccesses: native ? count : 0,
		fallbacks: fallback ? count : 0,
		bypasses: bypass ? count : 0,
		esbuildLoads: compiled ? 1 : 0,
		esbuildTransforms: compiled ? count : 0,
	});
};

let consumed = 0;
const consume = (result) => {
	consumed = (consumed + result.code.length
		+ result.code.codePointAt(Math.floor(result.code.length / 2))) % (2 ** 32);
};

try {
	const first = backend.transform(corpus.source, fileName);
	const firstMilliseconds = performance.now() - start;
	assert.equal(first.branch, name === 'gate' ? corpus.branch : (name.startsWith('node-') ? 'native' : 'esbuild'));
	assert.equal(first.warnings.length, 0);
	assert(first.code.length > 0);
	const namespace = await execute(first.code, corpus.policy.format);
	assert.deepEqual({
		result: namespace.result,
		marker: namespace.marker,
	}, corpus.expected);
	assertCounters(1);
	if (first.branch !== 'native' && !['esbuild-names-only', 'esbuild-neither'].includes(name)) {
		assert.equal(JSON.parse(first.map).version, 3);
	}
	consume(first);
	let identity = 0;
	const transform = () => {
		identity += 1;
		consume(backend.transform(`${corpus.source}\n// input ${identity}`,
			`/benchmark/native-gate/${corpus.name}/entry-${identity}.${corpus.policy.extension}`));
	};
	for (let index = 0; index < settings.warmup; index += 1) {
		transform();
	}
	const samples = [];
	for (let batch = 0; batch < settings.batches; batch += 1) {
		const batchStart = performance.now();
		for (let index = 0; index < settings.batchSize; index += 1) {
			transform();
		}
		samples.push((performance.now() - batchStart) / settings.batchSize);
	}
	assertCounters(1 + settings.warmup + settings.batches * settings.batchSize);
	const measuredCounters = { ...backend.counters };
	// A separate untimed fixture checks the native sourceURL stack, not transformed-map parity.
	let nativeLocation = 'not applicable';
	if (name === 'node-source-url' || (name === 'gate' && corpus.branch === 'native')) {
		const fixture = "type Value = number;\nexport const fail = (): never => {\n  throw new Error('native-location');\n};\nfail();";
		const result = backend.transform(fixture, '/benchmark/native-gate/location.ts');
		await assert.rejects(execute(result.code, 'esm'), (error) => {
			assert.match(error.stack, /file:\/\/\/benchmark\/native-gate\/location\.ts:3:9/);
			return true;
		});
		nativeLocation = 'original line 3, column 9 passed';
	}
	const esbuildVersion = JSON.parse(await fs.readFile(path.join(directory, 'node_modules/esbuild/package.json'), 'utf8')).version;
	console.log(JSON.stringify({
		name,
		corpus: corpus.name,
		family: corpus.family ?? 'behavior',
		units: corpus.units ?? null,
		bytes: Buffer.byteLength(corpus.source),
		sourceHash: crypto.createHash('sha256').update(corpus.source).digest('hex'),
		policy: corpus.policy,
		versions: {
			node: process.version,
			esbuild: esbuildVersion,
		},
		options: {
			native: name.startsWith('node-') || name === 'gate'
				? {
					mode: 'strip',
					sourceUrl: name === 'node-bare' ? null : `file://${fileName}`,
				}
				: null,
			esbuild: name.startsWith('esbuild-') || name === 'gate'
				? esbuildOptions(name, corpus.policy, fileName)
				: null,
		},
		correctness: 'passed',
		nativeLocation,
		branch: first.branch,
		counters: measuredCounters,
		firstMilliseconds,
		samples,
		consumed,
	}));
} finally {
	backend.close();
}

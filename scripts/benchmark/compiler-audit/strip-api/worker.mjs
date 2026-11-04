import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import module from 'node:module';
import path from 'node:path';
import { loadBackend } from '../transform.mjs';
import { backends, compilerOptions, corpora } from './corpus.mjs';

const [directory, name, corpusName, configuration, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0, 'Unexpected worker arguments');
assert(backends.includes(name), 'Unknown backend');
const corpus = corpora.find(candidate => candidate.name === corpusName);
assert(corpus, 'Unknown corpus');
const settings = JSON.parse(configuration);
for (const key of ['warmup', 'batches', 'batchSize']) {
	assert(Number.isSafeInteger(settings[key]) && settings[key] > 0, `Invalid ${key}`);
}
assert.equal(typeof module.stripTypeScriptTypes, 'function', 'Node must expose module.stripTypeScriptTypes');

// Neither backend import/client initialization nor Node's lazy parser load precedes this timer.
const start = performance.now();
const backend = name === 'node-strip'
	? {
		transform: source => ({
			code: module.stripTypeScriptTypes(source, {
				mode: 'strip',
			}),
			diagnostics: [],
		}),
		close: () => {},
	}
	: await loadBackend(name, directory);

let consumed = 0;
const consume = (result) => {
	assert.equal(result.diagnostics.length, 0, 'Transform diagnostics');
	assert.equal(typeof result.code, 'string');
	assert(result.code.length > 0, 'Empty output');
	const character = result.code.codePointAt(Math.floor(result.code.length / 2));
	consumed = (consumed + result.code.length + character) % (2 ** 32);
};

try {
	const first = backend.transform(corpus.source, 'entry.ts', compilerOptions);
	const firstMilliseconds = performance.now() - start;
	consume(first);
	const namespace = await import(`data:text/javascript;base64,${Buffer.from(first.code).toString('base64')}`);
	assert.deepEqual({
		result: namespace.result,
		marker: namespace.marker,
	}, corpus.expected);
	if (name === 'node-strip') {
		assert.equal(first.code.length, corpus.source.length, 'Strip mode must preserve positions');
		assert.equal(first.code.split('\n').length, corpus.source.split('\n').length);
	} else {
		const map = typeof first.map === 'string' ? JSON.parse(first.map) : first.map;
		assert.equal(map?.version, 3, 'Existing adapters must emit maps');
	}
	let identity = 0;
	const transform = () => {
		identity += 1;
		consume(backend.transform(`${corpus.source}\n// input ${identity}`, `entry-${identity}.ts`, compilerOptions));
	};
	for (let index = 0; index < settings.warmup; index += 1) { transform(); }
	const samples = [];
	for (let batch = 0; batch < settings.batches; batch += 1) {
		const batchStart = performance.now();
		for (let index = 0; index < settings.batchSize; index += 1) { transform(); }
		samples.push((performance.now() - batchStart) / settings.batchSize);
	}
	const version = name === 'node-strip' ? process.version : JSON.parse(await fs.readFile(path.join(directory, 'node_modules', name, 'package.json'), 'utf8')).version;
	console.log(JSON.stringify({
		name,
		version,
		corpus: corpus.name,
		bytes: Buffer.byteLength(corpus.source),
		correctness: 'passed',
		options: name === 'node-strip'
			? {
				mode: 'strip',
			}
			: compilerOptions,
		adapter: name === 'node-strip'
			? {
				sourceMaps: false,
				preservePositions: true,
				keepNames: 'unchanged',
			}
			: {
				sourceMaps: true,
				inlineSources: !['esbuild', 'oxc-transform'].includes(name),
				keepNames: name === 'esbuild' ? true : 'not explicitly enabled',
			},
		firstMilliseconds,
		samples,
		consumed,
	}));
} finally {
	backend.close();
}
